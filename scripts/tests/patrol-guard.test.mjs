import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldSkip } from '../patrol-guard.mjs';

const fs = (files) => ({ exists: p => p in files, read: p => files[p] });
const D = '2026-12-07';
const ok = JSON.stringify({ overall: 'ok' });

test('done today and channels ok => skip', () => {
  const r = shouldSkip({ day: D, ...fs({ [`memory/daily/patrol-${D}.md`]: 'x', [`memory/daily/channels-${D}.json`]: ok }) });
  assert.equal(r.skip, true);
});
test('manual dispatch never skips', () => {
  const r = shouldSkip({ day: D, event: 'workflow_dispatch', ...fs({ [`memory/daily/patrol-${D}.md`]: 'x', [`memory/daily/channels-${D}.json`]: ok }) });
  assert.equal(r.skip, false);
});
test('no patrol file => run', () => assert.equal(shouldSkip({ day: D, ...fs({}) }).skip, false));
test('patrol file but no channel report => run', () => {
  assert.equal(shouldSkip({ day: D, ...fs({ [`memory/daily/patrol-${D}.md`]: 'x' }) }).skip, false);
});
test('earlier slot failed or degraded => later slot retries', () => {
  for (const overall of ['fail', 'degraded']) {
    const r = shouldSkip({ day: D, ...fs({ [`memory/daily/patrol-${D}.md`]: 'x', [`memory/daily/channels-${D}.json`]: JSON.stringify({ overall }) }) });
    assert.equal(r.skip, false);
  }
});
test('corrupt report or bad date => run, never skip', () => {
  assert.equal(shouldSkip({ day: D, ...fs({ [`memory/daily/patrol-${D}.md`]: 'x', [`memory/daily/channels-${D}.json`]: '{oops' }) }).skip, false);
  assert.equal(shouldSkip({ day: '../x', ...fs({}) }).skip, false);
});
test("yesterday's report does not count for today", () => {
  const y = '2026-12-06';
  const r = shouldSkip({ day: D, ...fs({ [`memory/daily/patrol-${y}.md`]: 'x', [`memory/daily/channels-${y}.json`]: ok }) });
  assert.equal(r.skip, false);
});
