import test from 'node:test';
import assert from 'node:assert/strict';
import {auditDispatch, gateStatus, GATE_EFFECTIVE_FROM} from '../lib/dispatch-coverage.mjs';
import {check} from '../check-dispatch-coverage.mjs';

const NOW = '2026-12-01T10:00:00Z';
const SEATS = [{id: 'deep'}, {id: 'doubao'}, {id: 'relay_gpt'}, {id: 'qianwen'}];

function item(overrides = {}) {
  return {
    task_id: 'T-1',
    seat: 'doubao',
    deliverable: '只读复核结论',
    acceptance: '三条判据全中',
    deadline: '2026-12-02T12:00:00Z',
    channel: 'agent_mail',
    message_id: '<abc@126.com>',
    ...overrides,
  };
}
const open = [{ref: 'r1', ruling_status: 'received'}];

test('有 open item 且派单项完整 → 通过', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item()]}, seats: SEATS, now: NOW});
  assert.deepEqual(r.problems, []);
  assert.equal(r.ok, true);
});

test('只登记不派单 → dispatch_required', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: []}, seats: SEATS, now: NOW});
  assert.equal(r.ok, false);
  assert.equal(r.problems[0].code, 'dispatch_required');
});

test('缺验收判据 → item_field_missing', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item({acceptance: ''})]}, seats: SEATS, now: NOW});
  assert.ok(r.problems.some(p => p.code === 'item_field_missing' && p.field === 'acceptance'));
});

test('派给未登记席位 → unknown_seat', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item({seat: 'ghost_seat'})]}, seats: SEATS, now: NOW});
  assert.ok(r.problems.some(p => p.code === 'unknown_seat'));
});

test('邮件通道没有 Message-ID → mail_message_id_missing', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item({message_id: ''})]}, seats: SEATS, now: NOW});
  assert.ok(r.problems.some(p => p.code === 'mail_message_id_missing'));
});

test('队列通道路径不对 → queue_path_missing', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item({channel: 'dispatch_queue', to: 'ops/other/x.json', message_id: ''})]}, seats: SEATS, now: NOW});
  assert.ok(r.problems.some(p => p.code === 'queue_path_missing'));
});

test('期限已过 → deadline_passed_at_dispatch', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item({deadline: '2026-12-01T09:00:00Z'})]}, seats: SEATS, now: NOW});
  assert.ok(r.problems.some(p => p.code === 'deadline_passed_at_dispatch'));
});

test('席位回信但没派单项也没豁免 → seat_reply_unhandled', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {items: [item()], seat_replies: [{seat: 'relay_gpt', message_id: '<x@qq.com>'}]},
    seats: SEATS, now: NOW,
  });
  assert.ok(r.problems.some(p => p.code === 'seat_reply_unhandled'));
});

test('回信被派单项接手或在 not_dispatched 里写明理由 → 通过', () => {
  const handled = auditDispatch({
    openItems: open,
    dispatch: {items: [item()], seat_replies: [{seat: 'doubao', message_id: '<y@qq.com>', handled_by_task_id: 'T-1'}]},
    seats: SEATS, now: NOW,
  });
  assert.deepEqual(handled.problems, []);
  const exempted = auditDispatch({
    openItems: open,
    dispatch: {items: [item()], seat_replies: [{seat: 'relay_gpt', message_id: '<z@qq.com>'}], not_dispatched: [{message_id: '<z@qq.com>', reason: 'GPT 已裁决，无执行面'}]},
    seats: SEATS, now: NOW,
  });
  assert.deepEqual(exempted.problems, []);
});

test('显式声明本次不需要派单 → 允许为空', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [], dispatch_not_required_reason: '全部为已闭环通知'}, seats: SEATS, now: NOW});
  assert.deepEqual(r.problems, []);
});

test('生效日之前（2026-11-30）→ not_measured，不判红', () => {
  assert.equal(GATE_EFFECTIVE_FROM, '2026-12-01');
  assert.deepEqual(gateStatus('2026-11-30'), {measured: false, reason: 'before_gate_effective_from'});
  const r = check({date: '2026-11-30', cwd: process.cwd()});
  assert.equal(r.ok, true);
  assert.equal(r.status, 'not_measured');
  assert.equal(r.reason, 'before_gate_effective_from');
});

test('生效日当天及以后（2026-12-01）→ measured，照常判', () => {
  assert.deepEqual(gateStatus('2026-12-01'), {measured: true, reason: null});
  assert.deepEqual(gateStatus('2026-12-02'), {measured: true, reason: null});
});

test('非法日期 → date_invalid', () => {
  assert.deepEqual(gateStatus('2026-02-30'), {measured: false, reason: 'date_invalid'});
  assert.deepEqual(gateStatus('not-a-date'), {measured: false, reason: 'date_invalid'});
  assert.deepEqual(gateStatus(''), {measured: false, reason: 'date_invalid'});
});

// F1：豁免理由只有空白，等于没写，不能放行
test('F1 空白 dispatch_not_required_reason → dispatch_required', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [], dispatch_not_required_reason: '   '}, seats: SEATS, now: NOW});
  assert.ok(r.problems.some(p => p.code === 'dispatch_required'));
  assert.equal(r.ok, false);
});

// F2：字段类型不对（数组/数字）不能靠 String() 蒙混过关
test('F2 字段不是字符串 → item_field_missing', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {items: [item({acceptance: ['三条判据'], deadline: 1764667200000})]},
    seats: SEATS, now: NOW,
  });
  assert.ok(r.problems.some(p => p.code === 'item_field_missing' && p.field === 'acceptance'));
  assert.ok(r.problems.some(p => p.code === 'item_field_missing' && p.field === 'deadline'));
});

// F3：席位注册表为空时，任何 seat 都无法核对，必须报错而不是静默跳过
test('F3 空注册表 → unknown_seat', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item()]}, seats: [], now: NOW});
  assert.ok(r.problems.some(p => p.code === 'unknown_seat' && p.seat === 'doubao'));
});

// F4：拼错的通道名不能被当成“不是邮件通道”就放过
test('F4 非法通道 → unknown_channel', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {items: [item({channel: 'agent_mail_typo'})]},
    seats: SEATS, now: NOW,
  });
  assert.ok(r.problems.some(p => p.code === 'unknown_channel' && p.channel === 'agent_mail_typo'));
});

// F5：同一个派单项被两封回信同时声称接手，说明有人重复领功或回执错绑
test('F5 重复 handled_by_task_id → duplicate_handled_by_task_id', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {
      items: [item()],
      seat_replies: [
        {seat: 'doubao', message_id: '<a@qq.com>', handled_by_task_id: 'T-1'},
        {seat: 'relay_gpt', message_id: '<b@qq.com>', handled_by_task_id: 'T-1'},
      ],
    },
    seats: SEATS, now: NOW,
  });
  assert.ok(r.problems.some(p => p.code === 'duplicate_handled_by_task_id' && p.handled_by_task_id === 'T-1'));
});

// F6：回看历史派单时，deadline 要对照「派单时点」，不是「今天」。
// 2026-12-05 实测 12-03 派单文件在 12-05 被复查，4 条当时仍在期内的任务全被判逾期。
test('F6 历史派单：派单时点早于 deadline → 不算逾期', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {
      dispatched_at_utc: '2026-12-02T00:00:00Z',
      items: [item({deadline: '2026-12-06T12:00:00Z'})],
    },
    seats: SEATS, now: '2026-12-05T00:00:00Z',
  });
  assert.equal(r.problems.filter(p => p.code === 'deadline_passed_at_dispatch').length, 0);
});

// F7：派单时点本身已晚于 deadline → 仍要报逾期，不能因改了参照就放过真问题
test('F7 派单时就已逾期 → deadline_passed_at_dispatch', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {
      dispatched_at_utc: '2026-12-03T10:00:00Z',
      items: [item({deadline: '2026-12-03T09:00:00Z'})],
    },
    seats: SEATS, now: '2026-12-05T00:00:00Z',
  });
  assert.ok(r.problems.some(p => p.code === 'deadline_passed_at_dispatch' && p.deadline === '2026-12-03T09:00:00Z'));
});

test('回看历史日期且缺 dispatched_at_utc → 只报一条 dispatched_at_missing，不误判逾期', () => {
  const items = [item({task_id: 'T-A', deadline: '2026-12-03T09:00:00Z'}), item({task_id: 'T-B', deadline: '2026-12-03T09:00:00Z'})];
  const r = auditDispatch({openItems: open, dispatch: {items}, seats: SEATS, now: '2026-12-05T10:00:00Z', date: '2026-12-02'});
  assert.equal(r.problems.filter(p => p.code === 'dispatched_at_missing').length, 1);
  assert.equal(r.problems.filter(p => p.code === 'deadline_passed_at_dispatch').length, 0);
});

test('当天检查且缺 dispatched_at_utc → 仍以 now 为派单时刻判逾期', () => {
  const r = auditDispatch({openItems: open, dispatch: {items: [item({deadline: '2026-12-01T09:00:00Z'})]}, seats: SEATS, now: '2026-12-05T10:00:00Z', date: '2026-12-05'});
  assert.ok(r.problems.some(p => p.code === 'deadline_passed_at_dispatch'));
  assert.ok(!r.problems.some(p => p.code === 'dispatched_at_missing'));
});

// #865：Task Hub issue 是一条真实派单通道，但必须有可回读的编号与 canonical URL。
// 新增通道不改变 R1-R6：下面的缺字段/过期用例仍按原判据判红。
test('task_hub_issue 通道：编号 + canonical URL 齐全 → 通过', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {items: [item({
      channel: 'task_hub_issue',
      issue_number: 859,
      issue_url: 'https://github.com/ltzyz2181-collab/ltzzz/issues/859',
    })]},
    seats: SEATS, now: NOW,
  });
  assert.deepEqual(r.problems, []);
});

test('task_hub_issue 通道：缺 issue 编号或 URL 不符 → 判红', () => {
  const missing = auditDispatch({
    openItems: open,
    dispatch: {items: [item({channel: 'task_hub_issue', issue_number: null, issue_url: ''})]},
    seats: SEATS, now: NOW,
  });
  assert.ok(missing.problems.some(p => p.code === 'task_hub_issue_number_missing'));
  const mismatch = auditDispatch({
    openItems: open,
    dispatch: {items: [item({channel: 'task_hub_issue', issue_number: 859, issue_url: 'https://github.com/other/repo/issues/859'})]},
    seats: SEATS, now: NOW,
  });
  assert.ok(mismatch.problems.some(p => p.code === 'task_hub_issue_url_mismatch'));
});

test('task_hub_issue 是唯一新增通道，拼错的通道仍 unknown_channel', () => {
  const r = auditDispatch({
    openItems: open,
    dispatch: {items: [item({channel: 'task_hub'})]},
    seats: SEATS, now: NOW,
  });
  assert.ok(r.problems.some(p => p.code === 'unknown_channel' && p.channel === 'task_hub'));
});
