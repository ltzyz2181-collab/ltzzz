import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyStop, summariseStops, pickWakeTargets, buildWakeCard } from '../audit-task-stops.mjs';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const exists = (p) => p === 'knowledge/results/daily-board/2026-12-07.json';

test('只有 status 字符串 blocked、没有理由与证据，不算阻塞', () => {
  const v = classifyStop({ id: 'X', phase: 'blocked_reconcile_existing_attempt', date: '2026-12-07', due_at: '2026-12-07T06:00:00Z' }, { boardSeat: { status: 'failed_no_repurchase' }, now: NOW, exists });
  assert.equal(v.stop_class, 'unexplained_stop');
  assert.match(v.action, /改派/);
});

test('有理由但证据文件不存在，仍然不算阻塞', () => {
  const v = classifyStop({ id: 'X', phase: 'blocked_reconcile_existing_attempt', evidence: ['knowledge/results/missing.json'] }, { boardSeat: { status: 'blocked', blocker_reason: '等外部回执' }, now: NOW, exists });
  assert.equal(v.stop_class, 'unexplained_stop');
});

test('有理由且有存在的证据文件，才算 blocked_with_evidence', () => {
  const v = classifyStop({ id: 'X', phase: 'blocked_reconcile_existing_attempt' }, { boardSeat: { status: 'blocked', blocker_reason: '等外部回执', blocker_evidence: 'knowledge/results/daily-board/2026-12-07.json' }, now: NOW, exists });
  assert.equal(v.stop_class, 'blocked_with_evidence');
  assert.equal(v.reason, '等外部回执');
});

test('external URL 证据可直接采信', () => {
  const v = classifyStop({ id: 'X', phase: 'blocked' }, { boardSeat: { blocker: '外部平台不可用', blocker_evidence: 'https://example.com/incident' }, now: NOW, exists });
  assert.equal(v.stop_class, 'blocked_with_evidence');
});

test('claim_missing 记为从未认领，是派单侧问题', () => {
  const v = classifyStop({ id: 'X', phase: 'claim_missing', due_at: '2026-12-06T00:00:00Z' }, { now: NOW, exists });
  assert.equal(v.stop_class, 'never_claimed');
});

test('认领后超期无产出记为 stalled_after_claim', () => {
  const v = classifyStop({ id: 'X', phase: 'review_missing', due_at: '2026-12-06T00:00:00Z' }, { now: NOW, exists });
  assert.equal(v.stop_class, 'stalled_after_claim');
});

test('未超期且未停止记为 in_flight', () => {
  const v = classifyStop({ id: 'X', phase: 'review_missing', due_at: '2026-12-08T00:00:00Z' }, { now: NOW, exists });
  assert.equal(v.stop_class, 'in_flight');
});

test('已交付有证据记为 closed', () => {
  const v = classifyStop({ id: 'X', phase: 'deployed_with_evidence' }, { now: NOW, exists });
  assert.equal(v.stop_class, 'closed');
});

test('汇总按类计数并给出待处理清单', () => {
  const s = summariseStops([
    { stop_class: 'closed' },
    { stop_class: 'unexplained_stop', id: 'A', seat: 'qianwen', reason: 'failed', hours_late: 3 },
    { stop_class: 'never_claimed', id: 'B', seat: 'deepseek', hours_late: 30 },
  ]);
  assert.equal(s.counts.closed, 1);
  assert.equal(s.counts.unexplained_stop, 1);
  assert.equal(s.unexplained[0].id, 'A');
  assert.equal(s.never_claimed[0].seat, 'deepseek');
});

test('只叫醒逾期但未超过 72h 的未认领任务，同席位只叫最新一张', () => {
  const items = [
    { id: 'A-old', seat: 'doubao', stop_class: 'never_claimed', hours_late: 90 },
    { id: 'A-new', seat: 'doubao', stop_class: 'never_claimed', hours_late: 16 },
    { id: 'B', seat: 'qianwen', stop_class: 'never_claimed', hours_late: 40 },
    { id: 'C', seat: 'xai', stop_class: 'never_claimed', hours_late: -3 },
    { id: 'D', seat: 'meta', stop_class: 'unexplained_stop', hours_late: 10 },
  ];
  const targets = pickWakeTargets(items, { seatAddress: (s) => (s === 'doubao' ? 'q@agent.qq.com' : null) });
  assert.deepEqual(targets.map((t) => t.id).sort(), ['A-new', 'B']);
  assert.equal(targets.find((t) => t.id === 'A-new').address, 'q@agent.qq.com');
  assert.equal(targets.find((t) => t.id === 'B').wake, 'no_channel');
});

test('已经叫醒过的任务不重复叫', () => {
  const items = [{ id: 'A', seat: 'doubao', stop_class: 'never_claimed', hours_late: 10 }];
  assert.equal(pickWakeTargets(items, { seatAddress: () => 'q@agent.qq.com', alreadyWoken: new Set(['A']) }).length, 0);
});

test('叫醒卡是 mail:send，且不把阻塞写成外部依赖', () => {
  const card = buildWakeCard({ id: 'CONTROL-2026-12-06-doubao', seat: 'doubao', address: 'q@agent.qq.com', hours_late: 16 });
  assert.deepEqual(card.labels, ['mail:send']);
  assert.match(card.body, /seat: deep/);
  assert.match(card.body, /to: q@agent.qq.com/);
  assert.match(card.body, /这不是阻塞，是没人接/);
  assert.match(card.body, /dedupe_key: wake-CONTROL-2026-12-06-doubao/);
});
