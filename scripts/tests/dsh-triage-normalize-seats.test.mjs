import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSeats} from '../dsh-triage-normalize-seats.mjs';

const sample = {
  tasks: [
    {number: 1300, task_id: 'DEEP-SUPERAGENT-20261231-DAILY-1', seat: 'deep', seat_label: 'deep', title: '[TASK][deep] x'},
    {number: 1301, task_id: 'DOUBAO-PATROL-20261231', seat: 'doubao', seat_label: 'doubao', title: '[TASK][doubao] y'},
  ],
};

test('复核席移出 seats，只留原卡标签', () => {
  const {items, report} = normalizeSeats({
    sample,
    items: [{
      task_id: 'DEEP-SUPERAGENT-20261231-DAILY-1',
      seat: 'claude',
      seats: [{seat: 'deep', role: 'primary_executor'}, {seat: 'claude', role: 'independent_review'}, {seat: 'gpt', role: 'independent_review'}],
      package_id: 'deep-daily-20261231',
      prompt: 'p',
      decision: 'QUEUE',
    }],
  });
  assert.deepEqual(items[0].seats, ['deep']);
  assert.equal(items[0].seat, 'deep');
  assert.equal(items[0].reviewers.length, 2);
  assert.deepEqual(items[0].reviewers.map((r) => r.seat).sort(), ['claude', 'gpt']);
  assert.equal(report.seats_moved, 2);
});

test('桌面席工作包被写成 deep-* 时按标签改名', () => {
  const {items, report} = normalizeSeats({
    sample,
    items: [{task_id: 'DOUBAO-PATROL-20261231', seats: ['deep'], package_id: 'deep-patrol-20261231', prompt: 'p', decision: 'QUEUE'}],
  });
  assert.equal(items[0].package_id, 'doubao-patrol-20261231');
  assert.equal(items[0].package_id_rewritten_from, 'deep-patrol-20261231');
  assert.equal(report.package_rewritten, 1);
});

test('对不上原卡的 item 原样放过（留给 guard 的 R4）', () => {
  const input = {task_id: 'UNKNOWN-1', seat: 'gpt', seats: ['gpt'], prompt: 'p', decision: 'QUEUE'};
  const {items, report} = normalizeSeats({sample, items: [input]});
  assert.deepEqual(items[0], input);
  assert.equal(report.unknown_card, 1);
});
