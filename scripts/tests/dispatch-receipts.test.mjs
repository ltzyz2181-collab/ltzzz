import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {buildDispatchReceipts, isSelfEchoSubject} from '../lib/dispatch-receipts.mjs';
import {checkDispatchReceipts} from '../check-dispatch-receipts.mjs';

const NOW = '2026-12-02T10:00:00Z';
const deadline = '2026-12-02T12:00:00Z';

function item(overrides = {}) {
  return {
    task_id: 'LTZZZ-TEST-1',
    seat: 'doubao',
    channel: 'agent_mail',
    message_id: '<abc@126.com>',
    deadline,
    ...overrides,
  };
}

function receipts(items, mailItems, now = NOW) {
  return buildDispatchReceipts({dispatch: {items}, mailItems, now, date: '2026-12-01'});
}

test('ack：引用 task_id 且不是自产派单邮件 → ack', () => {
  const result = receipts([item()], [{ref: 'r1', task_ids: ['LTZZZ-TEST-1'], subject_short: 'Re: LTZZZ-TEST-1 回执'}, {ref: 'r2', task_ids: ['LTZZZ-TEST-1'], subject_short: '[LTZZZ][派单] LTZZZ-TEST-1'}]);
  assert.equal(result.items[0].state, 'ack');
  assert.equal(result.items[0].matched_refs.length, 2);
  assert.deepEqual(result.items[0].matched_refs.map(ref => ref.ref), ['r1', 'r2']);
  assert.deepEqual(result.summary, {dispatched: 1, ack: 1, self_echo_only: 0, silent: 0, overdue: 0});
  assert.equal(result.ok, true);
});

test('self_echo_only：只匹配到 Deep 自己发出的派单/日报 → 不算回执', () => {
  const result = receipts([item()], [
    {ref: 'r1', task_ids: ['LTZZZ-TEST-1'], subject_short: '[seat:doubao] [LTZZZ][派单] LTZZZ-TEST-1'},
    {ref: 'r2', task_ids: ['LTZZZ-TEST-1'], subject_short: '[LTZZZ]日报 2026-12-01'},
  ]);
  assert.equal(result.items[0].state, 'self_echo_only');
  assert.equal(result.items[0].matched_refs.every(ref => ref.self_echo === true), true);
  assert.deepEqual(result.summary, {dispatched: 1, ack: 0, self_echo_only: 1, silent: 0, overdue: 0});
  assert.equal(result.ok, true);
});

test('silent：完全没有匹配 → silent', () => {
  const result = receipts([item()], [{ref: 'r1', task_ids: ['OTHER'], subject_short: '无关邮件'}]);
  assert.equal(result.items[0].state, 'silent');
  assert.deepEqual(result.items[0].matched_refs, []);
  assert.deepEqual(result.summary, {dispatched: 1, ack: 0, self_echo_only: 0, silent: 1, overdue: 0});
  assert.equal(result.ok, true);
});

test('overdue：已过 deadline 且不是 ack → overdue，且优先于 self_echo_only/silent', () => {
  const late = '2026-12-02T13:00:00Z';
  const selfEcho = receipts([item()], [{ref: 'r1', task_ids: ['LTZZZ-TEST-1'], subject_short: '[LTZZZ][派单] X'}], late);
  assert.equal(selfEcho.items[0].state, 'overdue');
  assert.equal(selfEcho.ok, false);
  assert.deepEqual(selfEcho.summary, {dispatched: 1, ack: 0, self_echo_only: 0, silent: 0, overdue: 1});
  const silent = receipts([item()], [], late);
  assert.equal(silent.items[0].state, 'overdue');
});

test('已过 deadline 但已有 ack → 仍记 ack，不误报 overdue', () => {
  const result = receipts([item()], [{ref: 'r1', task_ids: ['LTZZZ-TEST-1'], subject_short: 'Re: 交付回执'}], '2026-12-02T13:00:00Z');
  assert.equal(result.items[0].state, 'ack');
  assert.equal(result.summary.overdue, 0);
  assert.equal(result.ok, true);
});

test('非邮件通道（dispatch_queue）不参与回执判定', () => {
  const result = receipts([
    item({task_id: 'Q-1', channel: 'dispatch_queue', message_id: null}),
    item({task_id: 'M-1', channel: 'shared_mailbox'}),
  ], [{ref: 'r1', task_ids: ['Q-1'], subject_short: 'queue ack'}, {ref: 'r2', task_ids: ['M-1'], subject_short: 'Re: ack'}]);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].task_id, 'M-1');
  assert.equal(result.summary.dispatched, 1);
  assert.equal(result.items[0].state, 'ack');
});

test('self-echo 主题规则覆盖派单/部署/日报三类', () => {
  assert.equal(isSelfEchoSubject('[LTZZZ][派单] X'), true);
  assert.equal(isSelfEchoSubject('[seat:doubao] [LTZZZ][派单] X'), true);
  assert.equal(isSelfEchoSubject('[LTZZZ][部署] X'), true);
  assert.equal(isSelfEchoSubject('[LTZZZ]日报 2026-12-01'), true);
  assert.equal(isSelfEchoSubject('Re: [LTZZZ][派单] X 回执'), true, '引用原主题的回信也会命中派单标记');
  assert.equal(isSelfEchoSubject('Re: LTZZZ-TEST-1 交付'), false);
});

test('CLI：写 dispatch-receipts-<date>.json；有 overdue 时 ok=false', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-receipts-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  fs.mkdirSync(path.join(root, 'knowledge/results/deep-superagent/mail-intake'), {recursive: true});
  fs.writeFileSync(path.join(root, 'knowledge/results/deep-superagent/dispatch-2026-12-01.json'), JSON.stringify({items: [item()]}) + '\n');
  fs.writeFileSync(path.join(root, 'knowledge/results/deep-superagent/mail-intake/latest.json'), JSON.stringify({open_items: []}) + '\n');
  const report = checkDispatchReceipts({cwd: root, dates: ['2026-12-01'], now: '2026-12-02T13:00:00Z'});
  assert.equal(report.ok, false);
  assert.equal(report.results[0].status, 'measured');
  assert.equal(report.results[0].summary.overdue, 1);
  const written = JSON.parse(fs.readFileSync(path.join(root, 'knowledge/results/deep-superagent/dispatch-receipts-2026-12-01.json'), 'utf8'));
  assert.equal(written.summary.overdue, 1);
  const missing = checkDispatchReceipts({cwd: root, dates: ['2026-11-30'], now: NOW});
  assert.equal(missing.ok, true);
  assert.equal(missing.results[0].status, 'skipped_no_dispatch_file');
});
