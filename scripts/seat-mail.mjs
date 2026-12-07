import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {githubClient} from './task-hub.mjs';
import {
  appendEntry,
  bodySha256,
  buildThreadHeaders,
  emptyLedger,
  isDuplicate,
  parseLedger,
  serializeLedger,
  DEFAULT_RATE_WINDOW_MINUTES,
  DEFAULT_SAME_TOPIC_LIMIT,
  isRateLimited,
} from './lib/mail-thread.mjs';

export const SCHEMA = 'ltzzz.seat-mail.v1';
export const QUEUE_LABEL = 'mail:send';
export const LEDGER_RELATIVE_PATH = 'knowledge/results/seat-mail/ledger.json';
// 单一出口的文件队列：没有 issues:write 的调度（如日报 job）把信写成这里的 JSON，
// relay 每 30 分钟排空一次；发出的文件直接删除（relay 提交时顺手落库）。
export const OUTBOX_RELATIVE_PATH = 'knowledge/results/seat-mail/outbox';
export const OUTBOX_REJECTED_PATH = 'knowledge/results/seat-mail/outbox-rejected';

export function issueClosure(status) {
  if (status === 'sent') return {state: 'closed', state_reason: 'completed'};
  if (status === 'duplicate') return {state: 'closed', state_reason: 'not_planned'};
  return null;
}

// Any seat can mail any other seat: it opens an issue with the `mail:send` label and the
// fields below. The queue is drained by a scheduled workflow, so a seat never needs
// SMTP credentials of its own. Reserved topics stay with GPT; this script only transports.
// P4: 卡片可选带 in_reply_to / references / dedupe_key，用于把回信接进原线程并防止重发。
export function parseMailIssue(issue) {
  const body = String(issue?.body || '');
  const field = (name) => {
    const m = new RegExp('^' + name + '\\s*[:：]\\s*(.+)$', 'im').exec(body);
    return m ? m[1].trim() : '';
  };
  const sep = body.search(/^\s*---\s*$/m);
  const text = sep >= 0 ? body.slice(sep).replace(/^\s*---\s*$/m, '').trim() : body.trim();
  const references = field('references')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    seat: field('seat') || 'unspecified',
    to: field('to') || field('收件人'),
    subject: field('subject') || field('主题') || (issue?.title || '').replace(/^\s*mail\s*[:：]\s*/i, ''),
    inReplyTo: field('in_reply_to') || field('in-reply-to') || '',
    references,
    dedupeKey: field('dedupe_key') || field('dedupe-key') || '',
    body: text,
  };
}

// 每个席位可以有自己的发信出口：registry 里 transport=smtp_net126 的席位（deep）用 NET126_* 凭据，
// 其余席位沿用共享 QQ 出口。凭据只存在于 relay 进程，席位本身仍然不需要持有 SMTP 凭据。
export const TRANSPORT_ENV_MAP = {
  smtp_net126: {host: 'NET126_SMTP_HOST', port: 'NET126_SMTP_PORT', user: 'NET126_USER', password: 'NET126_AUTH_CODE'},
};

export function resolveSeatTransport({registry, seat, env = process.env}) {
  const id = normalizeSeatId(seat);
  const entry = (registry?.seats || []).find((s) => normalizeSeatId(s.id) === id) || null;
  const transport = String(entry?.transport || '');
  const map = TRANSPORT_ENV_MAP[transport];
  if (!map) return {transport: transport || 'default_shared', address: entry?.address || '', overrides: {}, ready: true};
  const overrides = {
    MAIL_SMTP_HOST: env[map.host] || '',
    MAIL_SMTP_PORT: env[map.port] || '465',
    MAIL_SMTP_USER: env[map.user] || '',
    MAIL_SMTP_PASSWORD: env[map.password] || '',
  };
  const ready = Boolean(overrides.MAIL_SMTP_USER && overrides.MAIL_SMTP_PASSWORD);
  return {transport, address: entry?.address || '', overrides, ready};
}

export function runSend({seat, to, subject, bodyFile, thread, env = process.env, cwd = process.cwd(), egressRelay = false}) {
  if (!to || !subject || !bodyFile) return {status: 'blocked_missing_fields', need: ['to', 'subject', 'body']};
  // 出口按席位解析：声明了专属出口却缺凭据时 fail-closed，绝不静默改用共享箱冒充该席位发信。
  const outlet = resolveSeatTransport({registry: loadSeatMailRegistry(cwd), seat, env});
  if (!outlet.ready) {
    return {status: 'blocked_missing_transport_credentials', seat, transport: outlet.transport, need: Object.values(TRANSPORT_ENV_MAP[outlet.transport] || {})};
  }
  const python = env.AUTOLOOP_PYTHON || 'python3';
  const args = ['scripts/autoloop-mail.py', 'send', '--subject', subject, '--body-file', bodyFile, '--to', to];
  if (thread?.inReplyTo) args.push('--in-reply-to', thread.inReplyTo);
  if (thread?.referencesHeader) args.push('--references', thread.referencesHeader);
  // 单一出口：只有 relay 排空队列时才声明 relay 身份；本地手工直发不带这个标记，
  // 会被 scripts/autoloop-mail.py 的闸降级为排队。
  const childEnv = {...env, ...outlet.overrides, MAIL_FROM_SEAT: seat || '', MAIL_FROM_ADDRESS: outlet.address};
  if (egressRelay) childEnv.MAIL_EGRESS_SCOPE = 'relay';
  const r = spawnSync(python, args, {cwd, encoding: 'utf8', timeout: 90000, env: childEnv});
  const last = String(r.stdout || '').trim().split('\n').filter(Boolean).at(-1);
  try { return {...JSON.parse(last), transport: outlet.transport}; } catch { return {status: 'failed_unparseable', code: r.status, seat}; }
}

const normalizeSeatId = (value) => String(value || '').trim().toLowerCase().replace(/^did:ltzzz:/, '').replace(/_/g, '-');

export function loadSeatMailRegistry(cwd = process.cwd()) {
  const file = path.join(cwd, 'config/seat-mail-registry.json');
  if (!fs.existsSync(file)) {
    return {schema: 'ltzzz.seat-mail-registry.v1', seats: [], relay_permissions: {default: {enabled: true}, seats: {}}};
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Owner 2026-11-23: Meta may queue mail through this relay, but only to the registered
// recipients, at most daily_cap per UTC day, and never above max_body_bytes. A seat with
// no explicit entry keeps the historical behaviour.
export function evaluateRelayPermission({registry, seat, to, bodyBytes = 0, ledger = null, now = new Date().toISOString()}) {
  const perms = registry?.relay_permissions || {};
  const defaultPolicy = perms.default || {enabled: true};
  const id = normalizeSeatId(seat);
  const seats = Array.isArray(registry?.seats) ? registry.seats : [];
  const known = seats.some((entry) => normalizeSeatId(entry.id) === id);
  const entries = perms.seats || {};
  const key = Object.keys(entries).find((name) => normalizeSeatId(name) === id) || null;
  const policy = key ? entries[key] : null;

  if (!known && defaultPolicy.enabled !== true) return {allowed: false, reason: 'seat_not_registered'};
  if (policy && policy.enabled !== true) return {allowed: false, reason: 'seat_not_permitted'};

  if (policy && Array.isArray(policy.recipients)) {
    const allowed = new Set();
    for (const name of policy.recipients) {
      const target = seats.find((entry) => normalizeSeatId(entry.id) === normalizeSeatId(name));
      if (target?.address) allowed.add(String(target.address).trim().toLowerCase());
    }
    if (!allowed.has(String(to || '').trim().toLowerCase())) return {allowed: false, reason: 'recipient_not_allowed'};
  }

  const cap = Number(policy?.daily_cap);
  if (Number.isFinite(cap)) {
    const day = String(now).slice(0, 10);
    const sentToday = (ledger?.entries || []).filter((entry) => normalizeSeatId(entry.seat) === id && String(entry.ts || '').slice(0, 10) === day).length;
    if (sentToday >= cap) return {allowed: false, reason: 'daily_cap_reached'};
  }

  const maxBody = Number(policy?.max_body_bytes);
  if (Number.isFinite(maxBody) && bodyBytes > maxBody) return {allowed: false, reason: 'body_too_large'};

  return {allowed: true, reason: 'ok', policy_id: key};
}

export function loadLedger(cwd = process.cwd()) {
  const file = path.join(cwd, LEDGER_RELATIVE_PATH);
  if (!fs.existsSync(file)) return {ledger: emptyLedger(), file};
  return {ledger: parseLedger(fs.readFileSync(file, 'utf8')), file};
}

export function saveLedger(ledger, cwd = process.cwd()) {
  const file = path.join(cwd, LEDGER_RELATIVE_PATH);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, serializeLedger(ledger), 'utf8');
  return file;
}

export function listOutbox(cwd = process.cwd()) {
  const dir = path.join(cwd, OUTBOX_RELATIVE_PATH);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(dir, f));
}

// 排空文件队列。准入、去重、限流与卡片队列共用同一套规则（evaluateRelayPermission /
// isDuplicate / isRateLimited），所以两条排队通道不可能各说各话。
export function drainOutbox({env = process.env, cwd = process.cwd(), apply = false, ledger}) {
  const registry = loadSeatMailRegistry(cwd);
  const results = [];
  let book = ledger;
  for (const file of listOutbox(cwd)) {
    let entry;
    try { entry = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { results.push({queue: 'outbox', file: path.basename(file), status: 'invalid_json'}); continue; }
    const id = entry.id || path.basename(file, '.json');
    if (!apply) { results.push({queue: 'outbox', id, seat: entry.seat, to: entry.to, status: 'planned'}); continue; }
    const permission = evaluateRelayPermission({
      registry, seat: entry.seat, to: entry.to,
      bodyBytes: Buffer.byteLength(entry.body || '', 'utf8'), ledger: book, now: new Date().toISOString(),
    });
    if (!permission.allowed) {
      const rejected = path.join(cwd, OUTBOX_REJECTED_PATH, path.basename(file));
      fs.mkdirSync(path.dirname(rejected), {recursive: true});
      fs.renameSync(file, rejected);
      results.push({queue: 'outbox', id, seat: entry.seat, to: entry.to, status: 'blocked', reason: permission.reason});
      continue;
    }
    const text = `来自席位：${entry.seat}\n来源：单一出口文件队列 ${id}\n\n${entry.body || ''}\n`;
    const tmp = path.join(cwd, 'knowledge/results/seat-mail', `outbox-${id}.txt`);
    fs.mkdirSync(path.dirname(tmp), {recursive: true});
    fs.writeFileSync(tmp, text, 'utf8');
    const sha = bodySha256(text);
    const dup = isDuplicate(book, {dedupeKey: entry.dedupe_key || '', to: entry.to, subject: entry.subject, bodySha: sha});
    if (dup.duplicate) {
      fs.unlinkSync(file);
      results.push({queue: 'outbox', id, seat: entry.seat, to: entry.to, status: 'duplicate', reason: dup.reason});
      continue;
    }
    const rate = isRateLimited(book, {
      seat: entry.seat, to: entry.to, subject: entry.subject, now: Date.now(),
      windowMinutes: Number(env.SEAT_MAIL_RATE_WINDOW_MINUTES) || DEFAULT_RATE_WINDOW_MINUTES,
      maxPerTopic: Number(env.SEAT_MAIL_RATE_MAX_PER_TOPIC) || DEFAULT_SAME_TOPIC_LIMIT,
    });
    if (rate.limited) {
      results.push({queue: 'outbox', id, seat: entry.seat, to: entry.to, status: 'rate_limited', retry_after_utc: rate.retry_after_utc});
      continue;
    }
    const thread = buildThreadHeaders({inReplyTo: entry.in_reply_to || '', references: String(entry.references || '').split(/[\s,]+/).filter(Boolean)});
    const sent = runSend({seat: entry.seat, to: entry.to, subject: entry.subject, bodyFile: tmp, thread, env, cwd, egressRelay: true});
    if (sent.status === 'sent') {
      book = appendEntry(book, {
        ts: new Date().toISOString(),
        dedupe_key: entry.dedupe_key || '',
        issue: null,
        queue: 'outbox',
        queue_id: id,
        seat: entry.seat,
        to: entry.to,
        subject: entry.subject,
        smtp_message_id: sent.message_id || null,
        imap_message_id: null,
        in_reply_to: thread.inReplyTo,
        references: thread.references,
        body_sha256: sha,
      });
      saveLedger(book, cwd);
      fs.unlinkSync(file);
    }
    results.push({queue: 'outbox', id, seat: entry.seat, to: entry.to, status: sent.status, message_id: sent.message_id || null});
  }
  return {results, ledger: book};
}


export async function drainQueue({token, env = process.env, cwd = process.cwd(), apply = false}) {
  const client = githubClient({token});
  const {data} = await client.api(`issues?state=open&labels=${encodeURIComponent(QUEUE_LABEL)}&per_page=50`);
  const issues = (Array.isArray(data) ? data : []).filter(i => !i.pull_request);
  let {ledger} = loadLedger(cwd);
  const registry = loadSeatMailRegistry(cwd);
  const out = [];
  // 先排空文件队列（没有 issues:write 的调度走这条），再处理卡片队列。
  const fileQueue = drainOutbox({env, cwd, apply, ledger});
  ledger = fileQueue.ledger;
  out.push(...fileQueue.results);  for (const issue of issues) {
    const mail = parseMailIssue(issue);
    if (!apply) { out.push({number: issue.number, ...mail, status: 'planned'}); continue; }
    const permission = evaluateRelayPermission({
      registry,
      seat: mail.seat,
      to: mail.to,
      bodyBytes: Buffer.byteLength(mail.body || '', 'utf8'),
      ledger,
      now: new Date().toISOString(),
    });
    if (!permission.allowed) {
      await client.comment(issue.number, `[mail-blocked] seat=${mail.seat} to=${mail.to} reason=${permission.reason}`);
      try { await client.removeLabel(issue.number, QUEUE_LABEL); } catch { /* 标签已不在，忽略 */ }
      out.push({number: issue.number, seat: mail.seat, to: mail.to, status: 'blocked', reason: permission.reason});
      continue;
    }
    const tmp = path.join(cwd, 'knowledge/results/seat-mail', `issue-${issue.number}.txt`);
    fs.mkdirSync(path.dirname(tmp), {recursive: true});
    const text = `来自席位：${mail.seat}\n来源卡片：#${issue.number}\n\n${mail.body}\n`;
    fs.writeFileSync(tmp, text, 'utf8');
    const sha = bodySha256(text);

    const dup = isDuplicate(ledger, {dedupeKey: mail.dedupeKey, to: mail.to, subject: mail.subject, bodySha: sha});
    if (dup.duplicate) {
      await client.comment(issue.number, `[mail-skipped-duplicate] reason=${dup.reason} previous=${dup.entry?.smtp_message_id || 'none'} dedupe_key=${mail.dedupeKey || 'none'}`);
      try { await client.removeLabel(issue.number, QUEUE_LABEL); } catch { /* 标签已不在，忽略 */ }
      const closure = issueClosure('duplicate');
      if (closure) await client.api(`issues/${issue.number}`, {method: 'PATCH', body: closure});
      out.push({number: issue.number, seat: mail.seat, to: mail.to, status: 'duplicate', reason: dup.reason});
      continue;
    }


    // Owner 2026-11-30：xai 发信通道「限流，不停席位」。
    // 同一席位对同一收件人、同一诉求（主题里的 issue 号集合）60 分钟内已发满 3 封，
    // 第 4 封起进冷却；卡片保留 mail:send 标签，冷却结束后下一轮自动重试。
    // 不关闭卡片：把「暂时压住」写成「不需要发」会丢掉真实待办。
    const rate = isRateLimited(ledger, {
      seat: mail.seat,
      to: mail.to,
      subject: mail.subject,
      now: Date.now(),
      windowMinutes: Number(env.SEAT_MAIL_RATE_WINDOW_MINUTES) || DEFAULT_RATE_WINDOW_MINUTES,
      maxPerTopic: Number(env.SEAT_MAIL_RATE_MAX_PER_TOPIC) || DEFAULT_SAME_TOPIC_LIMIT,
    });
    if (rate.limited) {
      await client.comment(issue.number, `[mail-rate-limited] seat=${mail.seat} to=${mail.to} topic=${rate.topic || 'none'} sent_in_window=${rate.count}/${rate.max} window_minutes=${rate.window_minutes} retry_after=${rate.retry_after_utc || 'unknown'} reason=same_topic_burst`);
      out.push({number: issue.number, seat: mail.seat, to: mail.to, status: 'rate_limited', topic: rate.topic, sent_in_window: rate.count, retry_after_utc: rate.retry_after_utc});
      continue;
    }
    const thread = buildThreadHeaders({inReplyTo: mail.inReplyTo, references: mail.references});
    const sent = runSend({seat: mail.seat, to: mail.to, subject: mail.subject, bodyFile: tmp, thread, env, cwd, egressRelay: true});
    await client.comment(issue.number, `[mail-sent] seat=${mail.seat} to=${mail.to} status=${sent.status} message_id=${sent.message_id || 'none'} in_reply_to=${thread.inReplyTo || 'none'} dedupe_key=${mail.dedupeKey || 'none'}`);
    if (sent.status === 'sent') {
      ledger = appendEntry(ledger, {
        ts: new Date().toISOString(),
        dedupe_key: mail.dedupeKey || '',
        issue: issue.number,
        seat: mail.seat,
        to: mail.to,
        subject: mail.subject,
        smtp_message_id: sent.message_id || null,
        imap_message_id: null,
        in_reply_to: thread.inReplyTo,
        references: thread.references,
        body_sha256: sha,
      });
      saveLedger(ledger, cwd);
      await client.removeLabel(issue.number, QUEUE_LABEL);
      const closure = issueClosure(sent.status);
      if (closure) await client.api(`issues/${issue.number}`, {method: 'PATCH', body: closure});
    }
    out.push({number: issue.number, seat: mail.seat, to: mail.to, status: sent.status, message_id: sent.message_id || null});
  }
  return {schema: SCHEMA, apply, count: out.length, results: out};
}

export async function main(argv = process.argv.slice(2), {env = process.env, cwd = process.cwd()} = {}) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const apply = argv.includes('--apply');
  if (argv.includes('--queue')) {
    if (!token) { console.log(JSON.stringify({schema: SCHEMA, error: 'no_token'})); return 0; }
    const r = await drainQueue({token, env, cwd, apply});
    const outDir = path.join(cwd, 'knowledge/results/seat-mail');
    fs.mkdirSync(outDir, {recursive: true});
    fs.writeFileSync(path.join(outDir, `run-${env.GITHUB_RUN_ID || 'local'}.json`), JSON.stringify(r, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(r, null, 2));
    return 0;
  }
  const arg = (name) => (argv.includes('--' + name) ? argv[argv.indexOf('--' + name) + 1] : '');
  const thread = buildThreadHeaders({inReplyTo: arg('in-reply-to'), references: []});
  const sent = runSend({seat: arg('seat'), to: arg('to'), subject: arg('subject'), bodyFile: arg('body-file'), thread, env, cwd});
  console.log(JSON.stringify(sent, null, 2));
  return 0;
}

const invoked = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invoked === import.meta.url) {
  main().then(code => { if (code) process.exitCode = code; }).catch(e => { console.error(JSON.stringify({error: String(e?.message || e)})); process.exitCode = 1; });
}
