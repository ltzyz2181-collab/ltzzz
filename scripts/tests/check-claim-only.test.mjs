import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkClaimOnly, classifyTicket, parseTicket} from '../check-claim-only.mjs';

const NOW = '2026-12-02T12:00:00Z';

function tempDir(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-only-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
}

function writeTicket(root, rel, body) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, body);
  return file;
}

function ticket(overrides = {}) {
  const fields = {
    ticket: 'QWEN-CHANNEL-REQUEST-20261201-01-R1',
    source: 'qianwen conversation',
    reported_at: '2026-12-02T09:00:00Z',
    requested_by: 'qianwen',
    status: 'open',
    missing_body: 'true',
    body_filled_at: '',
    ...overrides,
  };
  return Object.entries(fields).map(([key, value]) => `${key}: ${value}`).join('\n') + '\n\n## 诉求\n\n测试。\n';
}

test('无票：只有 README/TEMPLATE 时通过', (t) => {
  const root = tempDir(t);
  writeTicket(root, 'ops/dispatch/inbox/qianwen/README.md', '# 说明\n\n- `ticket`：票号\n');
  writeTicket(root, 'ops/dispatch/inbox/qianwen/TEMPLATE.md', 'ticket: <TASK>-R<n>\nreported_at: YYYY-MM-DDTHH:MM:SSZ\nmissing_body: true\n');
  const report = checkClaimOnly({root, now: NOW});
  assert.equal(report.ok, true);
  assert.equal(report.status, 'no_tickets');
  assert.equal(report.tickets.length, 0);
});

test('未超时：missing_body: true 但 24h 内，列出但不判红', (t) => {
  const root = tempDir(t);
  writeTicket(root, 'ops/dispatch/inbox/qianwen/QWEN-CHANNEL-REQUEST-20261201-01-R1.md', ticket());
  const report = checkClaimOnly({root, now: NOW});
  assert.equal(report.ok, true);
  assert.equal(report.tickets.length, 1);
  assert.equal(report.tickets[0].state, 'missing_body_open');
  assert.equal(report.violations.length, 0);
});

test('超时：missing_body: true 超过 24h 未补，判红并列出', (t) => {
  const root = tempDir(t);
  writeTicket(root, 'ops/dispatch/inbox/qianwen/OLD-R1.md', ticket({reported_at: '2026-11-30T00:00:00Z'}));
  const report = checkClaimOnly({root, now: NOW});
  assert.equal(report.ok, false);
  assert.equal(report.violation, 'missing_body_overdue');
  assert.equal(report.violations.length, 1);
  assert.equal(report.violations[0].ticket, 'QWEN-CHANNEL-REQUEST-20261201-01-R1');
  assert.equal(report.violations[0].code, 'missing_body_overdue');
});

test('边界：补齐正文或显式 false 通过；缺 reported_at 判红', () => {
  const filled = classifyTicket(parseTicket(ticket({missing_body: 'false', body_filled_at: ''})), {now: NOW});
  assert.equal(filled.state, 'complete');
  const supplemented = classifyTicket(parseTicket(ticket({body_filled_at: '2026-12-02T10:00:00Z'})), {now: NOW});
  assert.equal(supplemented.state, 'complete');
  const noTs = classifyTicket(parseTicket(ticket({reported_at: ''})), {now: NOW});
  assert.equal(noTs.state, 'missing_reported_at');
  assert.equal(classifyTicket(parseTicket('ticket: <TASK>-R<n>\nmissing_body: true\n'), {now: NOW}), null);
});

test('CLI：超时票退出码为 1', (t) => {
  const root = tempDir(t);
  writeTicket(root, 'ops/dispatch/inbox/qianwen/OLD-R1.md', ticket({reported_at: '2026-11-01T00:00:00Z'}));
  const script = fileURLToPath(new URL('../check-claim-only.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script, '--root', root, '--now', NOW], {cwd: root, encoding: 'utf8'});
  assert.equal(run.status, 1, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.ok, false);
  assert.equal(out.violations[0].code, 'missing_body_overdue');
});
