import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkBlockerHandoff, findOverdueBlockers, HANDOFF_FIELDS} from '../check-blocker-handoff.mjs';

const NOW = '2026-12-02T12:00:00Z';

function tempDir(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blocker-handoff-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
}

function writeJson(root, rel, value) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
}

test('通过：超 24h 的 blocked_* 已明确转派', (t) => {
  const root = tempDir(t);
  const file = writeJson(root, 'dispatch.json', {
    items: [
      {task_id: 'T-A', status: 'blocked_sync', reported_at: '2026-11-29T00:00:00Z', reassigned_to: 'relay_claude'},
      {task_id: 'T-B', status: 'blocked_evidence_needed', reported_at: '2026-11-20T00:00:00Z', handled_by_task_id: 'LTZZZ-OTHER-01'},
      {task_id: 'T-C', status: 'blocked_network', reported_at: '2026-11-25T00:00:00Z', reassigned_to_task_id: 'LTZZZ-OTHER-02'},
    ],
  });
  const report = checkBlockerHandoff({cwd: root, files: [file], now: NOW});
  assert.equal(report.ok, true);
  assert.equal(report.blocked, 3);
  assert.equal(report.violations.length, 0);
});

test('违规：超 24h 仍原样挂着的阻塞判红', (t) => {
  const root = tempDir(t);
  const file = writeJson(root, 'dispatch.json', {
    items: [
      {task_id: 'T-STUCK', status: 'blocked_sync', reported_at: '2026-12-01T00:00:00Z', reason: '远端同步失败'},
      {task_id: 'T-NEW', status: 'blocked_wait', reported_at: '2026-12-02T06:00:00Z'},
    ],
  });
  const report = checkBlockerHandoff({cwd: root, files: [file], now: NOW});
  assert.equal(report.ok, false);
  assert.equal(report.violation, 'blocker_handoff_overdue');
  assert.equal(report.violations.length, 1);
  assert.equal(report.violations[0].task_id, 'T-STUCK');
  assert.equal(report.violations[0].code, 'blocker_handoff_overdue');
});

test('边界：24h 内不判红；缺 reported_at 视为无法证明已上报', (t) => {
  const root = tempDir(t);
  const file = writeJson(root, 'dispatch.json', {
    items: [
      {task_id: 'T-FRESH', status: 'blocked_wait', reported_at: '2026-12-02T11:00:00Z'},
      {task_id: 'T-NO-TS', status: 'blocked_unknown'},
      {task_id: 'T-NORMAL', status: 'sent_pending_reply', reported_at: '2026-11-01T00:00:00Z'},
    ],
  });
  const report = checkBlockerHandoff({cwd: root, files: [file], now: NOW});
  assert.equal(report.ok, false);
  assert.equal(report.violations.length, 1);
  assert.equal(report.violations[0].task_id, 'T-NO-TS');
  assert.equal(report.violations[0].code, 'blocker_missing_reported_at');
});

test('边界：嵌套结构与各转派字段都被识别', () => {
  const doc = {items: [{children: [{task_id: 'T-N', status: 'blocked_x', reported_at: '2026-11-01T00:00:00Z'}]}]};
  const found = findOverdueBlockers(doc, {now: NOW});
  assert.equal(found.length, 1);
  assert.equal(found[0].task_id, 'T-N');
  assert.deepEqual(HANDOFF_FIELDS.includes('reassigned_to'), true);
  const handled = findOverdueBlockers({items: [{status: 'blocked_x', reported_at: '2026-11-01T00:00:00Z', handled_by_task_id: 'T-X'}]}, {now: NOW});
  assert.equal(handled.length, 0);
});

test('默认路径与 CLI：--date 读取当天台账', (t) => {
  const root = tempDir(t);
  writeJson(root, 'knowledge/results/deep-superagent/dispatch-2026-12-01.json', {
    items: [{task_id: 'T-STUCK', status: 'blocked_io', reported_at: '2026-11-30T00:00:00Z'}],
  });
  const script = fileURLToPath(new URL('../check-blocker-handoff.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script, '--date', '2026-12-01', '--now', NOW], {cwd: root, encoding: 'utf8'});
  assert.equal(run.status, 1, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.ok, false);
  assert.deepEqual(out.checked_files, ['knowledge/results/deep-superagent/dispatch-2026-12-01.json']);
});
