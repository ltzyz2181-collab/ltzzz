import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  checkOwnerEscalation,
  findOwnerEscalations,
  isOwnerEscalation,
  isReservedJustification,
} from '../check-owner-escalation.mjs';

function tempDir(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-escalation-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
}

function writeJson(root, rel, value) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
}

test('通过：needs_owner_decision 的理由命中五类保留关键词', (t) => {
  const root = tempDir(t);
  const file = writeJson(root, 'dispatch.json', {
    items: [
      {task_id: 'T-FUNDS', needs_owner_decision: true, reason: '退款终态需要裁决，金额与暂停口径由 GPT 定'},
      {task_id: 'T-WALLET', status: 'needs_owner_decision', detail: '钱包（含五签 Safe）签名人变更'},
      {task_id: 'T-CRED', decision: 'needs_owner_decision', summary: '生产凭据轮换范围'},
    ],
  });
  const report = checkOwnerEscalation({cwd: root, files: [file]});
  assert.equal(report.ok, true);
  assert.equal(report.flagged, 3);
  assert.equal(report.violations.length, 0);
});

test('违规：工程问题被上抛 owner 判红', (t) => {
  const root = tempDir(t);
  const file = writeJson(root, 'dispatch.json', {
    items: [{task_id: 'T-ENG', needs_owner_decision: true, reason: '测试失败，需要 owner 决定先修哪个'}],
  });
  const report = checkOwnerEscalation({cwd: root, files: [file]});
  assert.equal(report.ok, false);
  assert.equal(report.status, 'owner_escalation_violation');
  assert.equal(report.violation, 'owner_escalation_violation');
  assert.equal(report.violations.length, 1);
  assert.equal(report.violations[0].task_id, 'T-ENG');
  assert.equal(report.violations[0].code, 'owner_escalation_violation');
});

test('边界：没有 needs_owner_decision 条目时通过且不误报', (t) => {
  const root = tempDir(t);
  const file = writeJson(root, 'dispatch.json', {
    items: [
      {task_id: 'T-1', status: 'sent_pending_reply', summary: '测试失败但已转派给 relay_claude'},
      {task_id: 'T-2', status: 'blocked_evidence_needed', reason: '等待上游回执'},
    ],
  });
  const report = checkOwnerEscalation({cwd: root, files: [file]});
  assert.equal(report.ok, true);
  assert.equal(report.flagged, 0);
});

test('边界：缺理由的上抛视为违规，Safe 大小写不敏感', () => {
  assert.equal(isReservedJustification('五签 Safe 签署'), true);
  assert.equal(isReservedJustification('safety 巡检失败'), false);
  assert.equal(isReservedJustification(''), false);
  assert.equal(isOwnerEscalation({needs_owner_decision: '请裁决'}), true);
  assert.equal(isOwnerEscalation({status: 'NEEDS_OWNER_DECISION'}), true);
  assert.equal(isOwnerEscalation({status: 'needs_owner_decision_pending'}), false);
  const found = findOwnerEscalations({x: {needs_owner_decision: true}});
  assert.equal(found.length, 1);
  assert.equal(found[0].reserved, false);
});

test('默认路径：--date 读取 dispatch-<date>.json 与当日回执', (t) => {
  const root = tempDir(t);
  writeJson(root, 'knowledge/results/deep-superagent/dispatch-2026-12-01.json', {
    items: [{task_id: 'T-OK', needs_owner_decision: true, reason: '付款白名单调整'}],
  });
  writeJson(root, 'knowledge/results/deep-superagent/dispatch-receipts-2026-12-01.json', {
    summary: {dispatched: 1},
    items: [{task_id: 'T-BAD', needs_owner_decision: true, reason: 'CI 红了，先问 owner'}],
  });
  const report = checkOwnerEscalation({cwd: root, dates: ['2026-12-01'], now: '2026-12-02T00:00:00Z'});
  assert.equal(report.ok, false);
  assert.equal(report.violations.length, 1);
  assert.deepEqual(report.checked_files.sort(), [
    'knowledge/results/deep-superagent/dispatch-2026-12-01.json',
    'knowledge/results/deep-superagent/dispatch-receipts-2026-12-01.json',
  ]);
});

test('CLI：违规时退出码为 1', (t) => {
  const root = tempDir(t);
  const file = writeJson(root, 'dispatch.json', {
    items: [{task_id: 'T-ENG', needs_owner_decision: true, reason: '排期冲突'}],
  });
  const script = fileURLToPath(new URL('../check-owner-escalation.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script, '--file', file, '--now', '2026-12-02T00:00:00Z'], {cwd: root, encoding: 'utf8'});
  assert.equal(run.status, 1, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.ok, false);
});
