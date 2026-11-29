import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  STUCK_SCHEMA,
  buildStuckTriage,
  classifyTask,
  isReservedTask,
  triageBytes,
  writeStuckTriage,
} from '../task-hub-stuck-triage.mjs';

const NOW = new Date('2026-11-28T08:00:00.000Z');
const task = (overrides = {}) => ({
  number: 700, task_id: 'TASK-DEMO-20261128', seat: 'deep', state: 'new',
  title: '[TASK] ordinary engineering task', attempts: 0, lease_until: null,
  pr: null, invalid_delivered: false, delivered_evidence_problems: [], reopened: null,
  ...overrides,
});

test('普通 blocked 标 BLOCKED_EVIDENCE：只阻断依赖子步骤，不升级 GPT/Owner', () => {
  const r = classifyTask(task({state: 'blocked', title: '[TASK] RELAY QUOTA BROWSER FLOW'}), NOW);
  assert.equal(r.category, 'blocked_evidence');
  assert.equal(r.action, 'block_dependent_substep_only_continue_independent_work');
  assert.equal(r.escalate_to, undefined);
  assert.match(r.action, /dependent_substep/);
});

test('普通 [DECISION] 由执行席自主决定，不构成 GPT 审批依据', () => {
  const r = classifyTask(task({title: '[DECISION] 2026-11-28 three ordinary blockers'}), NOW);
  assert.equal(r.category, 'decision_execution_seat');
  assert.equal(r.action, 'execution_seat_decides_continue_no_gpt_gate');
  assert.equal(r.escalate_to, undefined);
  assert.doesNotMatch(r.action, /gpt_gate_requested|request_gpt_ruling/i);
});

test('五类保留家族只升级 GPT，动作名不带资金类指令', () => {
  const cases = [
    task({title: '[TASK] REFUND finality decision'}),
    task({title: '[TASK] 退款终态裁决'}),
    task({task_id: 'WALLET-P1-VERIFY', title: '[TASK] incremental verify'}),
    task({title: '[TASK] 私钥 助记词 根密钥 托管'}),
    task({title: '[TASK] signing boundary'}),
    task({task_id: 'PAYMENT-CAP', title: '[TASK] budget cap 0.05'}),
  ];
  for (const t of cases) {
    const r = classifyTask(t, NOW);
    assert.equal(r.category, 'reserved_family', `应归入保留家族：${t.title}`);
    assert.equal(r.escalate_to, 'gpt');
    assert.equal(r.action, 'escalate_to_gpt_decision_only');
    assert.ok(r.reserved_family);
    assert.doesNotMatch(r.action, /refund|wallet|sign|pay|资金|退款|签名|钱包/i);
  }
  const reservedDecision = classifyTask(task({title: '[DECISION] 签名边界与范围'}), NOW);
  assert.equal(reservedDecision.category, 'reserved_family', '保留家族优先于普通 DECISION');
  assert.equal(reservedDecision.escalate_to, 'gpt');
});

test('外部强制真人步骤标 BLOCKED_EXTERNAL，普通 blocked 不会误判', () => {
  const external = classifyTask(task({state: 'blocked', title: '[TASK] 实名认证 验证码 需本人柜台办理'}), NOW);
  assert.equal(external.category, 'blocked_external');
  assert.equal(external.action, 'mark_blocked_external_and_continue_independent_work');
  assert.equal(external.escalate_to, undefined);
  const ordinary = classifyTask(task({state: 'blocked', title: '[TASK] 人工复核日志缺失'}), NOW);
  assert.equal(ordinary.category, 'blocked_evidence', '没有明确外部标记时不误判为 BLOCKED_EXTERNAL');
});

test('过期租约标 stale（delivered 除外），未导致重复 claim 动作', () => {
  const stale = classifyTask(task({lease_until: '2026-11-20T09:52:41.260Z'}), NOW);
  assert.equal(stale.category, 'stale_lease');
  assert.match(stale.action, /reconcile_existing_attempt/);
  const delivered = classifyTask(task({state: 'delivered', lease_until: '2026-11-20T09:52:41.260Z'}), NOW);
  assert.equal(delivered.category, 'delivered_verify_evidence');
});

test('unblocked 重开且 0 尝试映射为待原任务号重领', () => {
  const r = classifyTask(task({reopened: {kind: 'unblocked', at: '2026-11-23T19:42:13Z'}}), NOW);
  assert.equal(r.category, 'reopened_awaiting_reclaim');
  assert.match(r.action, /original_task_id/);
});

test('本席 new 卡与未分席卡分开处理', () => {
  assert.equal(classifyTask(task({seat: 'workbuddy'}), NOW).category, 'own_seat_awaiting_claim');
  assert.equal(classifyTask(task({seat: null}), NOW).category, 'unassigned');
  assert.equal(classifyTask(task({seat: 'deep'}), NOW).category, 'new_awaiting_claim');
});

test('isReservedTask 只按五类词表判定', () => {
  assert.equal(isReservedTask({title: '[TASK] 退款终态裁决'}), true);
  assert.equal(isReservedTask({title: '[TASK] ordinary regression fix'}), false);
  assert.equal(isReservedTask({title: '[TASK] 退款人工终判流程说明'}), false, '普通退款说明不等于退款终态裁决');
});

test('buildStuckTriage 兼容 tasks/items 两种字段并统计计数', () => {
  const snapshot = {
    schema: 'ltzzz.task-hub.v1', generated_at: '2026-11-28T07:08:24.335Z',
    counts: {open: 21, by_state: {new: 17, delivered: 3, blocked: 1}},
    tasks: [
      task({number: 703, title: '[DECISION] ordinary blockers', seat: null}),
      task({number: 522, state: 'blocked', title: '[TASK] RELAY BUDGET CAP'}),
      task({number: 473, seat: 'workbuddy'}),
      task({number: 640, state: 'delivered', pr: 'https://github.com/x/y/pull/687'}),
      task({number: 641, state: 'blocked', title: '[TASK] 需要本人完成实名认证'}),
    ],
  };
  const out = buildStuckTriage({snapshot, now: NOW, date: '2026-11-28'});
  assert.equal(out.summary.schema, STUCK_SCHEMA);
  assert.equal(out.summary.source.generated_at, snapshot.generated_at);
  assert.equal(out.rows.length, 5);
  assert.equal(out.summary.by_category.decision_execution_seat, 1);
  assert.equal(out.summary.by_category.blocked_evidence ?? 0, 0, 'blocked 且含 budget 词应归入保留家族');
  assert.equal(out.summary.by_category.reserved_family, 1);
  assert.equal(out.summary.by_category.blocked_external, 1);
  assert.equal(out.summary.by_category.own_seat_awaiting_claim, 1);
  assert.equal(out.summary.by_category.delivered_verify_evidence, 1);
  assert.equal(out.summary.totals.reserved_family_escalations, 1);
  const legacy = buildStuckTriage({snapshot: {items: [task({number: 1})]}, now: NOW, date: '2026-11-28'});
  assert.equal(legacy.rows.length, 1, '旧 items 字段仍可读');
});

test('writeStuckTriage 只写输出目录，不触碰输入快照，且重复写入幂等', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-stuck-triage-'));
  const input = path.join(root, 'snapshot.json');
  const before = JSON.stringify({tasks: [task({number: 9, title: '[TASK] plain'})]});
  fs.writeFileSync(input, before, 'utf8');
  const snapshot = JSON.parse(before);
  const first = writeStuckTriage({root, snapshot, now: NOW, date: '2026-11-28'});
  const latestPath = path.join(root, first.files.latest);
  const firstBytes = fs.readFileSync(latestPath, 'utf8');
  const second = writeStuckTriage({root, snapshot, now: NOW, date: '2026-11-28'});
  assert.equal(first.status, 'written');
  assert.equal(fs.readFileSync(input, 'utf8'), before, '输入快照字节未变');
  assert.equal(fs.readFileSync(latestPath, 'utf8'), firstBytes, '同一输入重复写入字节一致');
  assert.deepEqual(second.bytes, first.bytes);
  const bytes = triageBytes(buildStuckTriage({snapshot, now: NOW, date: '2026-11-28'}));
  assert.ok(bytes.latest.endsWith('\n'));
  assert.equal(JSON.parse(bytes.latest).schema, STUCK_SCHEMA);
  fs.rmSync(root, {recursive: true, force: true});
});

test('missing 快照 fail soft：status missing 且不抛异常', () => {
  const out = buildStuckTriage({snapshot: null, now: NOW, date: '2026-11-28'});
  assert.equal(out.summary.source.status, 'missing');
  assert.equal(out.rows.length, 0);
});

test('脚本不含任何 Issue 写操作或网络调用', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = fs.readFileSync(path.join(here, '../task-hub-stuck-triage.mjs'), 'utf8');
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /githubClient|octokit/i);
  assert.doesNotMatch(source, /addLabels|removeLabel|\.comment\s*\(/);
});
