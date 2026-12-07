import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { classifySeat, buildSelfcheckReport, isClaim, deliveryEvidence } from '../patrol-seat-selfcheck.mjs';

const NOW = '2026-12-07T05:00:00Z';
const DEADLINE = '2026-12-09T04:30:00Z';

test('认领与交付证据识别', () => {
  assert.equal(isClaim('认领 qianwen 2026-12-07T05:00Z'), true);
  assert.equal(isClaim('收到'), false);
  assert.equal(deliveryEvidence('PR #867 merged').pr, 867);
  assert.equal(deliveryEvidence('commit ff72292').commit, 'ff72292');
  assert.equal(deliveryEvidence('做完了').has, false);
});

test('未开单 / 已开单等待', () => {
  assert.equal(classifySeat({ seat: 'x', now: NOW }).state, 'no_issue');
  assert.equal(classifySeat({ seat: 'x', issue: { number: 1, state: 'open' }, comments: [], now: NOW }).state, 'issued_awaiting');
});

test('认领但未交付', () => {
  const r = classifySeat({ seat: 'x', issue: { number: 1, state: 'open' }, comments: [{ body: '认领 x 2026-12-07T05:00Z' }], now: NOW });
  assert.equal(r.state, 'claimed_awaiting_delivery');
});

test('有 commit 即 proven', () => {
  const r = classifySeat({ seat: 'x', issue: { number: 1, state: 'open' }, comments: [{ body: '认领\ncommit abc1234' }], now: NOW });
  assert.equal(r.state, 'proven');
  assert.equal(r.evidence.commit, 'abc1234');
});

test('过期未认领判 timed_out', () => {
  const r = classifySeat({ seat: 'x', issue: { number: 1, state: 'open' }, comments: [], now: '2026-12-10T00:00:00Z', deadline: DEADLINE });
  assert.equal(r.state, 'timed_out');
  assert.equal(r.timed_out, true);
});

test('关闭且无认领判 closed_without_claim', () => {
  const r = classifySeat({ seat: 'x', issue: { number: 1, state: 'closed' }, comments: [{ body: '[mail-sent] x' }], now: NOW });
  assert.equal(r.state, 'closed_without_claim');
});

test('已 proven 的席位不再被当阻塞', () => {
  const config = { seats: { a: { issue_consumer: 'proven' }, b: { issue_consumer: 'unverified', selfcheck: [{ issue: { number: 2 }, comments: [] }] } } };
  const r = buildSelfcheckReport({ seats: ['a', 'b'], now: NOW, deadline: DEADLINE, config });
  assert.equal(r.items[0].state, 'proven');
  assert.equal(r.blockers.length, 0);
});