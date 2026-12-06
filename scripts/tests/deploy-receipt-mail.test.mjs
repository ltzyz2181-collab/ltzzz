import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  META_SCHEMA,
  SCHEMA,
  buildDeployMail,
  notifyReceipt,
  sendMailInputs,
  summarizeDeployReceipt,
  writeMailInputs,
} from '../deploy-receipt-mail.mjs';

const greenReceipt = () => ({
  schema: 'ltzzz.deploy.receipt.v1',
  receipt_id: 'DR-20261205-relay-readonly-probe',
  target: 'relay-proxy',
  deployed_at: '2026-12-05T01:02:03Z',
  task: {task_id: 'OWNER-2026-12-05-ITEMS', run_id: '47612345678'},
  verified: [
    {kind: 'workflow_run', result: 'ok', evidence: 'run 47612345678 success'},
    {kind: 'smoke', result: 'ok', evidence: '401 auth gate passed'},
  ],
  blockers: [],
  next_action: null,
});

const blockedReceipt = () => ({
  ...greenReceipt(),
  receipt_id: 'DR-20261205-relay-blocked',
  verified: [
    {kind: 'workflow_run', result: 'failed', evidence: 'run 47612345679 failed'},
  ],
  blockers: [
    '上游返回 503 model_temporarily_unavailable，未重试',
    '临时凭据 ghp_abcdefghijklmnopqrstuvwxyz0123456789 不应出现；本单金额 $12.34 也不应出现',
  ],
  next_action: '等站点恢复后复跑一次',
});

test('全绿回执只生成 receipt_id / run_id / status / blockers 四项正文', () => {
  const built = buildDeployMail(greenReceipt(), {now: new Date('2026-12-05T02:00:00.000Z')});
  assert.equal(built.summary.status, 'GREEN');
  assert.match(built.subject, /DR-20261205-relay-readonly-probe/);
  assert.match(built.subject, /GREEN/);
  assert.match(built.body, /receipt_id: DR-20261205-relay-readonly-probe/);
  assert.match(built.body, /run_id: 47612345678/);
  assert.match(built.body, /status: GREEN/);
  assert.match(built.body, /blockers: 无/);
  assert.doesNotMatch(built.body, /success|401 auth gate/);
  assert.equal(built.meta.schema, META_SCHEMA);
  assert.equal(built.meta.date, '2026-12-05');
  assert.equal(built.meta.dedupe_key, 'deploy-receipt:DR-20261205-relay-readonly-probe');
  assert.equal(built.meta.contains_mail_body, false);
  assert.equal(built.meta.secrets_included, false);
});

test('非全绿回执写 BLOCKED 与 blockers，并对凭据和金额打码', () => {
  const summary = summarizeDeployReceipt(blockedReceipt());
  assert.equal(summary.status, 'BLOCKED');
  assert.equal(summary.blockers.length, 2);
  const built = buildDeployMail(blockedReceipt());
  assert.match(built.body, /status: BLOCKED/);
  assert.match(built.body, /model_temporarily_unavailable/);
  assert.match(built.body, /<token>/);
  assert.match(built.body, /<amount>/);
  assert.doesNotMatch(built.body, /ghp_abcdefghijklmnopqrstuvwxyz/);
  assert.doesNotMatch(built.body, /\$12\.34/);
});

test('receipt_id 不合规时拒绝生成，避免把任意文件名当回执', () => {
  const bad = {...greenReceipt(), receipt_id: '../etc/passwd'};
  assert.throws(() => buildDeployMail(bad), /invalid_receipt_id/);
});

test('writeMailInputs 落 meta 与正文，meta 的 body_file 指向正文文件', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-mail-'));
  const inputs = writeMailInputs({
    receipt: greenReceipt(),
    outDir: dir,
    now: new Date('2026-12-05T02:00:00.000Z'),
  });
  assert.ok(fs.existsSync(inputs.bodyPath));
  assert.ok(fs.existsSync(inputs.metaPath));
  const meta = JSON.parse(fs.readFileSync(inputs.metaPath, 'utf8'));
  assert.equal(meta.schema, META_SCHEMA);
  assert.match(meta.body_file, /DR-20261205-relay-readonly-probe\.txt$/);
  const body = fs.readFileSync(inputs.bodyPath, 'utf8');
  assert.match(body, /receipt_id: DR-20261205-relay-readonly-probe/);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('notifyReceipt 默认 dry-run：不调用 send-mail.py，写 send_status=dry_run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-mail-'));
  const receiptPath = path.join(dir, 'receipt.json');
  fs.writeFileSync(receiptPath, JSON.stringify(greenReceipt()));
  let called = false;
  const result = notifyReceipt({
    receiptPath,
    outDir: dir,
    execImpl: () => { called = true; },
    now: new Date('2026-12-05T02:00:00.000Z'),
  });
  assert.equal(called, false);
  assert.equal(result.send_status, 'dry_run');
  assert.equal(result.schema, SCHEMA);
  const record = JSON.parse(fs.readFileSync(path.join(dir, 'DR-20261205-relay-readonly-probe.json'), 'utf8'));
  assert.equal(record.send_status, 'dry_run');
  assert.equal(record.paid_calls, 0);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('sendMailInputs 只把文件路径交给 send-mail.py，不传凭据值', () => {
  let captured = null;
  sendMailInputs({
    metaPath: '/tmp/meta.json',
    bodyPath: '/tmp/body.txt',
    receiptPath: '/tmp/send.json',
    execImpl: (command, args) => { captured = {command, args}; },
    python: 'python3',
  });
  assert.equal(captured.command, 'python3');
  assert.deepEqual(captured.args, [
    'scripts/send-mail.py',
    '--meta', '/tmp/meta.json',
    '--body-file', '/tmp/body.txt',
    '--receipt', '/tmp/send.json',
  ]);
  assert.doesNotMatch(JSON.stringify(captured.args), /token|password|auth_code/i);
});
