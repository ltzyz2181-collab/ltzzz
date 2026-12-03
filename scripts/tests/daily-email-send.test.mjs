// 日报发信：持久化去重、回执生命周期、SMTP 接受与回读确认分离、备用队列。
// 全部使用注入的假传输，不连接真实 SMTP/IMAP。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DATE_RE,
  DELIVERED_STATUS,
  FALLBACK_QUEUED_STATUS,
  QUEUED_STATUS,
  READBACK_FAILED,
  dedupeKey,
  legacyReceiptPath,
  recipientSummary,
  runDailyEmail,
  sha256Utf8,
  subjectSha256,
  utcDate,
} from '../lib/daily-email.mjs';

const DATE = '2026-12-03';
const SUBJECT = '[LTZZZ日报] 2026-12-03 完成=1 待GPT裁决=1 阻塞=1';
const TO = 'ltzyz2181@gmail.com';
const CC = '306122054@qq.com';
const MESSAGE_ID = '<daily-20261203@126.com>';

function fixture({subject = SUBJECT, withMeta = true} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-email-'));
  const metaDir = path.join(root, 'daily-merge');
  fs.mkdirSync(metaDir, {recursive: true});
  const bodyFile = path.join(metaDir, 'email-2026-12-03.txt');
  fs.writeFileSync(bodyFile, 'LTZZZ 日报正文\n一、今天完成了什么\n', 'utf8');
  const metaPath = path.join(metaDir, `email-${DATE}.meta.json`);
  if (withMeta) {
    fs.writeFileSync(metaPath, JSON.stringify({
      schema: 'ltzzz.deep-superagent.email-meta.v1',
      date: DATE,
      subject,
      body_file: bodyFile,
      counts: {done: 1, needs_gpt_decision: 1, blocked: 1},
      contains_mail_body: false,
      secrets_included: false,
    }, null, 1), 'utf8');
  }
  return {root, metaDir, bodyFile, metaPath, receiptsDir: path.join(metaDir, 'send-receipts')};
}

function sentResult(overrides = {}) {
  return {status: 'sent', message_id: MESSAGE_ID, smtp_code: 250, channel: 'smtp_tls', refused_count: 0, ...overrides};
}

function readbackFound(overrides = {}) {
  return {
    found: true,
    reason: 'message_id_found',
    matches: [{account: 'gmail', folder: 'INBOX', message_id: MESSAGE_ID}],
    searches: [{account: 'gmail', folder: 'INBOX', status: 'found'}],
    ...overrides,
  };
}

function baseEnv(overrides = {}) {
  return {
    AUTOLOOP_MAIL_TO: TO,
    AUTOLOOP_MAIL_CC: CC,
    ...overrides,
  };
}

function run(ctx, {sendFn, readbackFn, env = baseEnv(), dryRun = false} = {}) {
  return runDailyEmail({
    date: DATE,
    metaDir: ctx.metaDir,
    receiptsDir: ctx.receiptsDir,
    env,
    cwd: ctx.root,
    now: () => new Date('2026-12-03T00:30:00Z'),
    sendFn: sendFn || (() => sentResult()),
    readbackFn: readbackFn || (() => readbackFound()),
    dryRun,
    log: () => {},
  });
}

test('dedupe key: same date/recipients/subject is stable; case and order do not matter', () => {
  const a = dedupeKey({date: DATE, to: ['B@example.com', 'a@example.com'], cc: ['c@example.com'], subject: SUBJECT});
  const b = dedupeKey({date: DATE, to: ['a@example.com', 'b@example.com'], cc: ['C@example.com'], subject: SUBJECT});
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
  const changedSubject = dedupeKey({date: DATE, to: ['a@example.com', 'b@example.com'], cc: ['c@example.com'], subject: SUBJECT + ' 补充'});
  assert.notEqual(a, changedSubject);
  assert.throws(() => dedupeKey({date: '2026/12/03', to: TO, subject: SUBJECT}), /invalid_date/);
  assert.ok(DATE_RE.test(utcDate(new Date('2026-12-03T23:59:00Z'))));
});

test('recipient summary keeps counts/domains/hash only, never full addresses', () => {
  const summary = recipientSummary(`${TO},deputy@example.org`, CC);
  assert.equal(summary.recipients_count, 2);
  assert.equal(summary.cc_count, 1);
  assert.deepEqual(summary.recipient_domains, ['example.org', 'gmail.com', 'qq.com']);
  assert.ok(!JSON.stringify(summary).includes(TO));
});

test('delivered path: sends once, confirms Message-ID via readback, writes both receipts', () => {
  const ctx = fixture();
  let sendCalls = 0;
  let readbackCalls = 0;
  const out = run(ctx, {
    sendFn: () => { sendCalls += 1; return sentResult(); },
    readbackFn: (messageId) => { readbackCalls += 1; assert.equal(messageId, MESSAGE_ID); return readbackFound(); },
  });
  assert.equal(out.exitCode, 0);
  assert.equal(out.status, DELIVERED_STATUS);
  assert.equal(sendCalls, 1);
  assert.equal(readbackCalls, 1);
  assert.ok(fs.existsSync(ctx.receiptsDir), 'receipts dir must be created');
  const receipt = JSON.parse(fs.readFileSync(out.receiptPath, 'utf8'));
  assert.equal(receipt.send_status, DELIVERED_STATUS);
  assert.equal(receipt.smtp_status, 'sent');
  assert.equal(receipt.message_id, MESSAGE_ID);
  assert.equal(receipt.thread_id, null);
  assert.equal(receipt.recipients_count, 1);
  assert.equal(receipt.cc_count, 1);
  assert.equal(receipt.agent_mail, 'not_configured');
  assert.equal(receipt.readback.found, true);
  assert.equal(receipt.secrets_included, false);
  assert.equal(receipt.contains_mail_body, false);
  const raw = fs.readFileSync(out.receiptPath, 'utf8');
  assert.ok(!raw.includes(TO), 'full recipient address must not be persisted');
  assert.ok(!raw.includes('LTZZZ 日报正文'), 'body must not be persisted');
  const legacy = JSON.parse(fs.readFileSync(legacyReceiptPath(ctx.metaDir, DATE), 'utf8'));
  assert.equal(legacy.status, DELIVERED_STATUS);
  assert.equal(legacy.smtp_status, 'sent');
  assert.equal(legacy.subject_sha256, subjectSha256(SUBJECT));
});

test('readback miss: SMTP accepted but must not be reported as sent/delivered', () => {
  const ctx = fixture();
  const out = run(ctx, {readbackFn: () => ({found: false, reason: 'blocked_missing_credentials', matches: [], searches: []})});
  assert.equal(out.exitCode, 3);
  assert.equal(out.status, READBACK_FAILED);
  const receipt = JSON.parse(fs.readFileSync(out.receiptPath, 'utf8'));
  assert.equal(receipt.send_status, READBACK_FAILED);
  assert.equal(receipt.smtp_status, 'sent');
  assert.equal(receipt.readback.found, false);
  assert.equal(receipt.watchdog.alert, true);
  const legacy = JSON.parse(fs.readFileSync(legacyReceiptPath(ctx.metaDir, DATE), 'utf8'));
  assert.equal(legacy.status, READBACK_FAILED);
});

test('same day same subject: second run skips and preserves the delivered evidence', () => {
  const ctx = fixture();
  let sendCalls = 0;
  run(ctx, {sendFn: () => { sendCalls += 1; return sentResult(); }});
  const second = run(ctx, {sendFn: () => { sendCalls += 1; return sentResult(); }});
  assert.equal(sendCalls, 1);
  assert.equal(second.exitCode, 0);
  assert.equal(second.status, 'skipped_duplicate');
  const receipt = JSON.parse(fs.readFileSync(second.receiptPath, 'utf8'));
  assert.equal(receipt.send_status, DELIVERED_STATUS, 'duplicate skip must not clobber delivered status');
  assert.equal(receipt.message_id, MESSAGE_ID);
});

test('same day but a genuinely new subject is allowed to send', () => {
  const ctx = fixture();
  let sendCalls = 0;
  run(ctx, {sendFn: () => { sendCalls += 1; return sentResult(); }});
  const ctx2 = {...ctx, metaDir: ctx.metaDir};
  fs.writeFileSync(ctx.metaPath, JSON.stringify({
    schema: 'ltzzz.deep-superagent.email-meta.v1',
    date: DATE,
    subject: SUBJECT + ' 补充2',
    body_file: ctx.bodyFile,
    counts: {},
    contains_mail_body: false,
  }), 'utf8');
  const second = run(ctx2, {sendFn: () => { sendCalls += 1; return sentResult({message_id: '<second@126.com>'}); }});
  assert.equal(sendCalls, 2);
  assert.equal(second.exitCode, 0);
  assert.equal(second.status, DELIVERED_STATUS);
});

test('legacy send-<date>.json receipt is honored as an already-accepted message', () => {
  const ctx = fixture();
  fs.writeFileSync(legacyReceiptPath(ctx.metaDir, DATE), JSON.stringify({
    schema: 'ltzzz.mail-send.v1',
    status: 'sent',
    smtp_status: 'sent',
    message_id: MESSAGE_ID,
    subject_sha256: subjectSha256(SUBJECT),
  }), 'utf8');
  let sendCalls = 0;
  const out = run(ctx, {
    sendFn: () => { sendCalls += 1; return sentResult(); },
    readbackFn: () => readbackFound(),
  });
  assert.equal(sendCalls, 0, 'legacy sent receipt must suppress a second SMTP send');
  assert.equal(out.status, DELIVERED_STATUS);
  assert.equal(out.receipt.duplicate_of, undefined);
});

test('Agent Mail is never claimed delivered when it is not configured', () => {
  const ctx = fixture();
  const out = run(ctx, {env: baseEnv()});
  assert.equal(out.receipt.agent_mail, 'not_configured');
  assert.notEqual(out.receipt.channel, 'agent_mail');
  assert.equal(out.receipt.channel, 'smtp_tls');
  const configured = run(fixture(), {env: baseEnv({AGENT_MAIL_ENABLED: 'true'})});
  assert.equal(configured.receipt.agent_mail, 'configured_not_used_by_sender');
  assert.notEqual(configured.receipt.channel, 'agent_mail');
});

test('primary failure falls back to the single-egress queue, never reported delivered', () => {
  const ctx = fixture();
  const calls = [];
  const out = run(ctx, {
    sendFn: ({env, fallback}) => {
      calls.push({scope: env.MAIL_EGRESS_SCOPE, fallback});
      if (!fallback) return {status: 'failed', reason: 'smtp_down'};
      return {status: 'queued_issue', queue_id: 1234, channel: 'smtp_tls'};
    },
    readbackFn: () => { throw new Error('readback must not run for a queued fallback'); },
  });
  assert.equal(out.exitCode, 3);
  assert.equal(out.status, FALLBACK_QUEUED_STATUS);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].fallback, true);
  assert.equal(calls[1].scope, '', 'fallback must drop the daily_report egress scope so send-mail.py queues it');
  assert.equal(out.receipt.channel, 'seat_mail_relay_queue');
  assert.equal(out.receipt.watchdog.alert, true);
});

test('egress gate queue is a tracked non-delivery and does not call readback', () => {
  const ctx = fixture();
  let readbackCalls = 0;
  const out = run(ctx, {
    sendFn: () => ({status: 'queued_file', queue_id: 'outbox-1', channel: 'seat_mail_relay_queue'}),
    readbackFn: () => { readbackCalls += 1; return readbackFound(); },
  });
  assert.equal(out.exitCode, 0);
  assert.equal(out.status, QUEUED_STATUS);
  assert.equal(readbackCalls, 0);
  assert.equal(out.receipt.send_status, QUEUED_STATUS);
  assert.equal(out.receipt.channel, 'seat_mail_relay_queue');
});

test('missing meta is recorded as no_body, not silently skipped and not sent', () => {
  const ctx = fixture({withMeta: false});
  let sendCalls = 0;
  const out = run(ctx, {sendFn: () => { sendCalls += 1; return sentResult(); }});
  assert.equal(sendCalls, 0);
  assert.equal(out.exitCode, 0);
  assert.equal(out.status, 'no_body');
  assert.ok(fs.existsSync(out.receiptPath));
  assert.equal(JSON.parse(fs.readFileSync(out.receiptPath, 'utf8')).send_status, 'no_body');
});

test('missing recipients fails closed without sending', () => {
  const ctx = fixture();
  let sendCalls = 0;
  const out = run(ctx, {
    env: {},
    sendFn: () => { sendCalls += 1; return sentResult(); },
  });
  assert.equal(sendCalls, 0);
  assert.equal(out.exitCode, 2);
  assert.equal(out.status, 'invalid_input');
});

test('retry of a readback_failed receipt re-checks the same Message-ID without resending', () => {
  const ctx = fixture();
  let sendCalls = 0;
  run(ctx, {
    sendFn: () => { sendCalls += 1; return sentResult(); },
    readbackFn: () => ({found: false, reason: 'imap_not_indexed_yet'}),
  });
  const second = run(ctx, {
    sendFn: () => { sendCalls += 1; return sentResult(); },
    readbackFn: () => readbackFound(),
  });
  assert.equal(sendCalls, 1, 'readback retry must not resend SMTP');
  assert.equal(second.status, DELIVERED_STATUS);
  assert.equal(sha256Utf8('x').length, 64);
});
