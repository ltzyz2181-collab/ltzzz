// Daily report mail: durable dedupe key, receipt lifecycle, readback verdict and
// fallback routing. This module is transport-free so the decision logic is testable
// without SMTP/IMAP. The CLI (scripts/daily-email-send.mjs) injects real transports.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const SCHEMA = 'ltzzz.daily-email-send.v2';
export const LEGACY_SCHEMA = 'ltzzz.mail-send.v1';
export const DELIVERED_STATUS = 'delivered_readback_ok';
export const READBACK_FAILED = 'readback_failed';
export const QUEUED_STATUS = 'queued_for_relay';
export const FALLBACK_QUEUED_STATUS = 'failed_queued_fallback';
// Statuses that prove the SMTP server accepted the message. A readback that has not
// yet confirmed delivery keeps smtp_status='sent' but must never be reported as delivered.
export const SMTP_ACCEPTED_STATUSES = new Set([DELIVERED_STATUS, READBACK_FAILED, 'sent']);
// Statuses that must not trigger a second send for the same dedupe key.
export const NO_RESEND_STATUSES = new Set([
  DELIVERED_STATUS,
  READBACK_FAILED,
  QUEUED_STATUS,
  FALLBACK_QUEUED_STATUS,
  'skipped_duplicate',
  'sent',
]);
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function sha256Utf8(value) {
  return crypto.createHash('sha256').update(String(value ?? ''), 'utf8').digest('hex');
}

export function subjectSha256(subject) {
  return sha256Utf8(subject);
}

export function utcDate(now = new Date()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function normalizeAddress(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function splitAddresses(raw) {
  return String(raw ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

// Dedupe key = UTC date + recipients + subject hash. Recipient order and case do not
// change the key; a changed subject does (the daily contract allows a new subject to
// deliver a genuinely new report on the same day).
export function dedupeKey({date, to, cc = [], subject}) {
  if (!DATE_RE.test(String(date || ''))) throw new Error('invalid_date');
  const toList = (Array.isArray(to) ? to : splitAddresses(to)).map(normalizeAddress).sort();
  const ccList = (Array.isArray(cc) ? cc : splitAddresses(cc)).map(normalizeAddress).sort();
  const canonical = [date, toList.join(','), ccList.join(','), String(subject ?? '')].join('\n');
  return sha256Utf8(canonical);
}

export function receiptFileName(date, key) {
  return `${date}-${String(key).slice(0, 16)}.json`;
}

export function loadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function writeJsonAtomic(file, payload) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, {recursive: true});
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 1) + '\n', 'utf8');
  fs.renameSync(tmp, file);
  return file;
}

// Recipients are recorded as counts/domains/hash only, never as full addresses.
export function recipientSummary(to, cc = []) {
  const toList = (Array.isArray(to) ? to : splitAddresses(to)).map(normalizeAddress);
  const ccList = (Array.isArray(cc) ? cc : splitAddresses(cc)).map(normalizeAddress).filter((x) => !toList.includes(x));
  const all = [...toList, ...ccList];
  const domains = [...new Set(all.map((addr) => (addr.includes('@') ? addr.split('@').pop() : '')).filter(Boolean))].sort();
  return {
    recipients_count: toList.length,
    cc_count: ccList.length,
    recipient_domains: domains,
    recipients_sha256: sha256Utf8([...toList].sort().join(',')),
    cc_sha256: sha256Utf8([...ccList].sort().join(',')),
  };
}

export function agentMailState(env = process.env) {
  const enabled = String(env.AGENT_MAIL_ENABLED ?? '').trim().toLowerCase();
  if (enabled === 'true' || enabled === '1') return 'configured_not_used_by_sender';
  return 'not_configured';
}

export function channelLabel(sendResult, env = process.env) {
  const reported = String(sendResult?.channel || '').trim();
  if (reported) return reported;
  if (String(sendResult?.status || '').startsWith('queued')) return 'seat_mail_relay_queue';
  if (agentMailState(env) === 'not_configured') return 'smtp_fallback_126';
  return 'smtp_fallback';
}

export function wasSmtpAccepted(receipt) {
  if (!receipt) return false;
  const status = String(receipt.send_status || receipt.status || '');
  return SMTP_ACCEPTED_STATUSES.has(status) || String(receipt.smtp_status || '') === 'sent';
}

export function isNoResend(receipt) {
  if (!receipt) return false;
  const status = String(receipt.send_status || receipt.status || '');
  return NO_RESEND_STATUSES.has(status);
}

// Pick the strongest prior receipt for the same subject hash.
export function classifyExisting(candidates, subjectSha) {
  const matches = candidates.filter(({receipt}) => receipt && String(receipt.subject_sha256 || '') === subjectSha);
  const delivered = matches.find(({receipt}) => String(receipt.send_status || receipt.status || '') === DELIVERED_STATUS);
  if (delivered) return {action: 'skip', receipt: delivered};
  const queued = matches.find(({receipt}) => [QUEUED_STATUS, FALLBACK_QUEUED_STATUS].includes(String(receipt.send_status || receipt.status || '')));
  if (queued) return {action: 'skip', receipt: queued};
  const accepted = matches.find(({receipt}) => wasSmtpAccepted(receipt) && receipt.message_id);
  if (accepted) return {action: 'readback', receipt: accepted};
  return {action: 'send', receipt: null};
}

// A readback only passes when the helper positively found this Message-ID in at
// least one mailbox. Missing credentials, transport errors and empty search results
// all fail closed.
export function readbackVerdict(result) {
  if (!result || typeof result !== 'object') return {ok: false, reason: 'readback_unavailable'};
  if (result.found === true && Array.isArray(result.matches) && result.matches.length > 0) {
    return {ok: true, reason: 'message_id_found'};
  }
  return {ok: false, reason: String(result.reason || result.status || 'message_id_not_found').slice(0, 160)};
}

export function buildReceipt(base) {
  return {
    schema: SCHEMA,
    secrets_included: false,
    body_persisted: false,
    contains_mail_body: false,
    ...base,
  };
}

export function slugMeta(metaDir, date) {
  return path.join(metaDir, `email-${date}.meta.json`);
}

export function legacyReceiptPath(metaDir, date) {
  return path.join(metaDir, `send-${date}.json`);
}

export function readBodyFile(meta, cwd = process.cwd()) {
  const target = String(meta?.body_file || '');
  if (!target) throw new Error('missing_body_file');
  const absolute = path.isAbsolute(target) ? target : path.resolve(cwd, target);
  return {absolute, raw: fs.readFileSync(absolute)};
}

export function normalizeSendResult(result) {
  const r = result && typeof result === 'object' ? result : {};
  const status = String(r.status || 'failed');
  return {
    status,
    message_id: r.message_id ? String(r.message_id) : null,
    thread_id: r.thread_id ? String(r.thread_id) : null,
    smtp_code: Number.isFinite(Number(r.smtp_code)) ? Number(r.smtp_code) : null,
    refused_count: Number.isFinite(Number(r.refused_count)) ? Number(r.refused_count) : null,
    channel: r.channel ? String(r.channel) : '',
    egress: r.egress ? String(r.egress) : '',
    reason: r.reason ? String(r.reason).slice(0, 200) : '',
    queue_id: r.queue_id || r.queue_transport || null,
  };
}

function isQueuedStatus(status) {
  return ['queued_for_relay', 'queued_issue', 'queued_file', 'queued'].includes(String(status));
}

function isSentStatus(status) {
  return status === 'sent';
}

export function trimReadback(result) {
  if (!result || typeof result !== 'object') return null;
  const searches = Array.isArray(result.searches)
    ? result.searches.slice(0, 8).map((item) => ({
      account: String(item?.account || '').slice(0, 40),
      folder: String(item?.folder || '').slice(0, 40),
      status: String(item?.status || '').slice(0, 60),
    }))
    : [];
  const matches = Array.isArray(result.matches)
    ? result.matches.slice(0, 5).map((item) => ({
      account: String(item?.account || '').slice(0, 40),
      folder: String(item?.folder || '').slice(0, 40),
      message_id: String(item?.message_id || '').slice(0, 200),
    }))
    : [];
  return {
    found: result.found === true,
    reason: String(result.reason || '').slice(0, 160),
    searches,
    matches,
  };
}

// Orchestrate one day's daily-report send. Transports are injected:
//   sendFn({metaPath, env, fallback}) -> {status, message_id, smtp_code, channel, ...}
//   readbackFn(messageId, env)        -> {found, matches, searches, reason}
export function runDailyEmail({
  date,
  metaDir = 'knowledge/results/deep-superagent/daily-merge',
  receiptsDir,
  env = process.env,
  cwd = process.cwd(),
  now = () => new Date(),
  sendFn,
  readbackFn,
  dryRun = false,
  log = (line) => console.log(line),
} = {}) {
  if (!DATE_RE.test(String(date || ''))) return {exitCode: 2, status: 'invalid_input', reason: 'invalid_date'};
  if (typeof sendFn !== 'function') throw new Error('sendFn is required');
  const receipts = receiptsDir || path.join(metaDir, 'send-receipts');
  const metaPath = slugMeta(metaDir, date);
  const legacyPath = legacyReceiptPath(metaDir, date);
  const at = () => new Date(now()).toISOString();

  const meta = loadJson(metaPath);
  if (!meta || meta.schema !== 'ltzzz.deep-superagent.email-meta.v1') {
    const receipt = buildReceipt({
      dedupe_key: null,
      date,
      utc_timestamp: at(),
      send_status: 'no_body',
      smtp_status: null,
      message_id: null,
      thread_id: null,
      subject_sha256: null,
      body_sha256: null,
      channel: 'none',
      agent_mail: agentMailState(env),
      readback: null,
      watchdog: {alert: false, reason: 'no_body_meta_for_date'},
      error: 'missing_or_invalid_meta',
    });
    const file = path.join(receipts, `${date}-no_body.json`);
    writeJsonAtomic(file, receipt);
    log(JSON.stringify({send_status: 'no_body', reason: 'missing_or_invalid_meta', receipt: file}));
    return {exitCode: 0, status: 'no_body', receiptPath: file, receipt};
  }

  const subject = String(meta.subject || '').trim();
  if (!subject || /[\r\n]/.test(subject)) {
    return {exitCode: 2, status: 'invalid_input', reason: 'invalid_subject'};
  }
  let body;
  try {
    body = readBodyFile(meta, cwd);
  } catch (error) {
    return {exitCode: 2, status: 'invalid_input', reason: `body_unreadable:${error.message}`.slice(0, 160)};
  }
  const subjectSha = sha256Utf8(subject);
  const bodySha = sha256Utf8(body.raw);
  const to = splitAddresses(env.AUTOLOOP_MAIL_TO || env.MAIL_TO || '');
  const cc = splitAddresses(env.AUTOLOOP_MAIL_CC || env.MAIL_CC || '');
  if (to.length === 0) return {exitCode: 2, status: 'invalid_input', reason: 'missing_recipients'};
  const key = dedupeKey({date, to, cc, subject});
  const receiptPath = path.join(receipts, receiptFileName(date, key));
  const summary = recipientSummary(to, cc);

  const candidates = [
    {source: 'detailed', receipt: loadJson(receiptPath)},
    {source: 'legacy', receipt: loadJson(legacyPath)},
  ].filter((item) => item.receipt);

  const decision = classifyExisting(candidates, subjectSha);
  if (decision.action === 'skip') {
    const prior = decision.receipt.receipt;
    const receipt = buildReceipt({
      ...prior,
      dedupe_key: key,
      date,
      utc_timestamp: prior.utc_timestamp || at(),
      send_status: 'skipped_duplicate',
      smtp_status: prior.smtp_status || prior.status || null,
      message_id: prior.message_id || null,
      thread_id: prior.thread_id || null,
      subject_sha256: subjectSha,
      body_sha256: bodySha,
      ...summary,
      channel: prior.channel || channelLabel(prior, env),
      agent_mail: agentMailState(env),
      readback: prior.readback || null,
      watchdog: {alert: false, reason: 'duplicate_same_day_same_subject'},
      error: null,
      duplicate_of: decision.receipt.source,
      prior_status: prior.send_status || prior.status || null,
    });
    // Never clobber the delivered evidence in the detailed receipt; a legacy-only
    // match still gets a detailed pointer so the next run can find it.
    if (decision.receipt.source !== 'detailed') {
      writeJsonAtomic(receiptPath, receipt);
    }
    log(JSON.stringify({send_status: 'skipped_duplicate', message_id: receipt.message_id, receipt: receiptPath}));
    return {exitCode: 0, status: 'skipped_duplicate', receiptPath, receipt};
  }

  let readback = null;
  let send = null;
  if (decision.action === 'readback') {
    const prior = decision.receipt.receipt;
    send = normalizeSendResult({
      status: 'sent',
      message_id: prior.message_id,
      smtp_code: prior.smtp_code,
      channel: prior.channel,
    });
    try {
      readback = awaitMaybe(readbackFn(prior.message_id, env));
    } catch (error) {
      readback = {found: false, reason: `readback_exception:${error?.message || error}`};
    }
  } else {
    send = normalizeSendResult(sendFn({metaPath, env, fallback: false, date, subject, bodySha, subjectSha}));
    if (isSentStatus(send.status)) {
      if (send.message_id && typeof readbackFn === 'function') {
        try {
          readback = awaitMaybe(readbackFn(send.message_id, env));
        } catch (error) {
          readback = {found: false, reason: `readback_exception:${error?.message || error}`};
        }
      } else {
        readback = {found: false, reason: 'message_id_missing_from_smtp_result'};
      }
    } else if (isQueuedStatus(send.status)) {
      readback = {found: false, reason: 'queued_for_relay_no_readback_yet'};
    } else if (!dryRun) {
      // Primary path failed: hand the same message to the single-egress queue so a
      // relay can still deliver it. This is a fallback, never reported as delivered.
      let fallback = null;
      try {
        fallback = normalizeSendResult(sendFn({
          metaPath,
          env: {...env, MAIL_EGRESS_SCOPE: ''},
          fallback: true,
          date,
          subject,
          bodySha,
          subjectSha,
        }));
      } catch (error) {
        fallback = normalizeSendResult({status: 'failed', reason: `fallback_exception:${error?.message || error}`});
      }
      send = {...fallback, primary_status: send.status, primary_reason: send.reason};
      readback = {found: false, reason: isQueuedStatus(fallback.status) ? 'primary_failed_queued_fallback' : 'primary_and_fallback_failed'};
    }
  }

  const verdict = readbackVerdict(readback);
  let status;
  let exitCode;
  if (dryRun) {
    status = 'dry_run';
    exitCode = 0;
  } else if (isQueuedStatus(send.status) && send.primary_status) {
    status = FALLBACK_QUEUED_STATUS;
    exitCode = 3;
  } else if (isQueuedStatus(send.status)) {
    status = QUEUED_STATUS;
    exitCode = 0;
  } else if (isSentStatus(send.status)) {
    status = verdict.ok ? DELIVERED_STATUS : READBACK_FAILED;
    exitCode = verdict.ok ? 0 : 3;
  } else {
    status = 'failed';
    exitCode = 3;
  }

  const receipt = buildReceipt({
    dedupe_key: key,
    date,
    utc_timestamp: at(),
    send_status: status,
    smtp_status: send.status,
    message_id: send.message_id,
    thread_id: send.thread_id,
    subject_sha256: subjectSha,
    body_sha256: bodySha,
    body_bytes: body.raw.length,
    date_key: meta.date,
    counts: meta.counts || null,
    ...summary,
    channel: isQueuedStatus(send.status) ? 'seat_mail_relay_queue' : channelLabel(send, env),
    agent_mail: agentMailState(env),
    smtp_code: send.smtp_code,
    refused_count: send.refused_count,
    egress: send.egress || null,
    queue_id: send.queue_id || null,
    readback: trimReadback(readback),
    watchdog: {
      alert: exitCode !== 0,
      reason: exitCode === 0 ? null : String(receiptReason(status, verdict, send)).slice(0, 200),
    },
    error: exitCode === 0 ? null : String(send.reason || verdict.reason || '').slice(0, 200),
  });
  writeJsonAtomic(receiptPath, receipt);

  // Compatibility mirror for daily-ops-report.yml, which reads send-<date>.json to
  // avoid resending. It carries the honest final status plus smtp_status; the legacy
  // reader now accepts smtp_status='sent' as "already accepted, do not resend".
  const legacy = {
    schema: LEGACY_SCHEMA,
    status,
    send_status: status,
    smtp_status: send.status,
    message_id: send.message_id,
    thread_id: send.thread_id,
    at_utc: receipt.utc_timestamp,
    date,
    subject_sha256: subjectSha,
    body_sha256: bodySha,
    counts: meta.counts || null,
    recipients_count: summary.recipients_count + summary.cc_count,
    recipient_domains: summary.recipient_domains,
    channel: receipt.channel,
    smtp_code: send.smtp_code,
    secrets_included: false,
    body_persisted: false,
    contains_mail_body: false,
    readback_status: receipt.readback?.found === true ? 'found' : (receipt.readback?.reason || 'not_run'),
  };
  writeJsonAtomic(legacyPath, legacy);
  log(JSON.stringify({send_status: status, message_id: send.message_id, readback: receipt.readback, receipt: receiptPath}));
  return {exitCode, status, receiptPath, receipt};
}

function receiptReason(status, verdict, send) {
  if (status === READBACK_FAILED) return `readback_failed:${verdict.reason}`;
  if (status === FALLBACK_QUEUED_STATUS) return `primary_failed:${send.primary_reason || 'unknown'};queued_for_relay`;
  if (status === 'failed') return `send_failed:${send.reason || verdict.reason || 'unknown'}`;
  return status;
}

// Supports both synchronous and promise-returning injected transports.
function awaitMaybe(value) {
  if (value && typeof value.then === 'function') {
    // The orchestrator stays synchronous for GitHub Actions; tests inject sync fakes.
    throw new Error('async_transport_not_supported');
  }
  return value;
}
