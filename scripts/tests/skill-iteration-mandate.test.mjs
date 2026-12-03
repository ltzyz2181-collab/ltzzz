import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateMandate, requiredMonths, START_MONTH} from '../check-skill-iteration-mandate.mjs';

const deployed = (month, patch = {}) => ({
  schema: 'ltzzz.skill-iteration.monthly.v1',
  month,
  status: 'deployed',
  decision_id: 'GPT-SKILL-ITERATION-' + month.replace('-', '') + '-01',
  deployment: {
    commit: 'a'.repeat(40),
    at_utc: month + '-10T10:00:00Z',
    core_sha256: 'b'.repeat(64),
    activation_path: 'knowledge/results/skill-review/' + 'c'.repeat(16) + '/activation.json',
    tests: 'node --test scripts/tests/ltzzz-skill.test.mjs'
  },
  ...patch
});

test('mandatory update starts in 2027-01 and is not due before then', () => {
  assert.equal(START_MONTH, '2027-01');
  assert.deepEqual(requiredMonths('2027-01', '2026-12'), []);
  const report = evaluateMandate({now: '2026-12-02T12:00:00Z', records: {}});
  assert.equal(report.status, 'ok');
  assert.deepEqual(report.required_months, []);
});

test('January 2027 is pending before the 15th and fails on the 15th', () => {
  const pending = evaluateMandate({now: '2027-01-14T23:59:59Z', records: {}});
  assert.equal(pending.status, 'pending');
  assert.deepEqual(pending.pending_months, ['2027-01']);
  const failed = evaluateMandate({now: '2027-01-15T00:00:00Z', records: {}});
  assert.equal(failed.status, 'failed');
  assert.deepEqual(failed.failures.map(x => x.month), ['2027-01']);
});

test('a prior month cannot roll forward without a deployed record', () => {
  const report = evaluateMandate({now: '2027-02-14T00:00:00Z', records: {}});
  assert.equal(report.status, 'failed');
  assert.deepEqual(report.failures.map(x => x.month), ['2027-01']);
  assert.deepEqual(report.pending_months, ['2027-02']);
});

test('a deployed record with binding evidence satisfies the month', () => {
  const report = evaluateMandate({now: '2027-01-20T00:00:00Z', records: {'2027-01': deployed('2027-01')}});
  assert.equal(report.status, 'ok');
  assert.deepEqual(report.deployed_months, ['2027-01']);
});

test('missing or unbound deployment evidence fails closed', () => {
  for (const [label, record] of [
    ['awaiting', deployed('2027-01', {status: 'awaiting_gpt_decision'})],
    ['no-decision', deployed('2027-01', {decision_id: ''})],
    ['bad-commit', deployed('2027-01', {deployment: {...deployed('2027-01').deployment, commit: 'abc'}})],
    ['bad-core', deployed('2027-01', {deployment: {...deployed('2027-01').deployment, core_sha256: 'not-a-hash'}})],
    ['bad-activation', deployed('2027-01', {deployment: {...deployed('2027-01').deployment, activation_path: 'docs/fake.json'}})],
    ['wrong-month', deployed('2027-02')]
  ]) {
    const report = evaluateMandate({now: '2027-01-20T00:00:00Z', records: {'2027-01': record}});
    assert.equal(report.status, 'failed', label);
  }
});

test('the current month is pending until its own deadline', () => {
  const january = {'2027-01': deployed('2027-01')};
  const early = evaluateMandate({now: '2027-02-14T23:59:59Z', records: january});
  assert.equal(early.status, 'pending');
  assert.deepEqual(early.pending_months, ['2027-02']);
  const late = evaluateMandate({now: '2027-02-15T00:00:00Z', records: january});
  assert.equal(late.status, 'failed');
  assert.deepEqual(late.failures.map(x => x.month), ['2027-02']);
});
