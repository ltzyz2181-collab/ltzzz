import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DECISION_STATUSES,
  appendDecision,
  canTransition,
  deriveDecision,
  parseRegistry,
  serializeRegistry,
  validateDecisionEntry,
  validateDecisionRef,
  validateRegistry,
} from '../lib/decision-registry.mjs';

// One injected clock for every boundary assertion (lesson L-20261101-001).
const NOW = '2026-11-29T04:00:00.000Z';
const DECISION = 'gpt-2026-11-28-authority-structure';
const TASK = 'LTZZZ-GPT-DECISION-REGISTRY-20261129';

function entry(overrides = {}) {
  return {
    seq: 1,
    decision_id: DECISION,
    task_id: TASK,
    seat: 'gpt',
    from_status: null,
    to_status: 'issued',
    at: '2026-11-29T03:21:14Z',
    evidence: ['https://github.com/ltzyz2181-collab/ltzzz/issues/720'],
    amount_usd: 0,
    paid: false,
    financial_execution: false,
    ...overrides,
  };
}
function next(prev, to_status, overrides = {}) {
  return entry({
    seq: prev.seq + 1,
    from_status: prev.to_status,
    to_status,
    at: '2026-11-29T03:30:00Z',
    ...overrides,
  });
}

test('the shipped registry is valid and every dispatch ref is fail-closed', () => {
  const text = fs.readFileSync(new URL('../../knowledge/results/decisions/registry.jsonl', import.meta.url), 'utf8');
  const parsed = parseRegistry(text);
  assert.equal(parsed.ok, true);
  // The shipped registry grows over time; pinning it to a fixed past clock made
  // every later append fail as "timestamp in future". Derive the boundary from
  // the committed data instead (still deterministic, no wall clock).
  const shippedNow = new Date(Math.max(...parsed.entries.map(e => Date.parse(e.at))) + 1000).toISOString();
  const shipped = validateRegistry(parsed.entries, {now: shippedNow});
  assert.equal(shipped.ok, true, JSON.stringify(shipped));
  const ok = validateDecisionRef({decision_id: DECISION, status: 'issued', entries: parsed.entries});
  assert.equal(ok.ok, true);
  assert.equal(ok.latest.task_id, TASK);
  assert.equal(validateDecisionRef({entries: parsed.entries}).error, 'gpt_decision_id_missing');
  assert.equal(validateDecisionRef({decision_id: DECISION, entries: parsed.entries}).error, 'gpt_decision_status_missing');
  assert.equal(validateDecisionRef({decision_id: 'gpt-unknown-000000', status: 'issued', entries: parsed.entries}).error, 'gpt_decision_unknown');
  assert.equal(validateDecisionRef({decision_id: DECISION, status: 'delivered', entries: parsed.entries}).error, 'gpt_decision_status_mismatch');
  assert.equal(validateDecisionRef({decision_id: DECISION, status: 'issued', seat: 'relay_gpt', entries: parsed.entries}).error, 'decision_seat_not_gpt');
});

test('the state machine allows only the declared forward transitions', () => {
  const allowed = [['issued', 'ack'], ['ack', 'in_progress'], ['in_progress', 'delivered'], ['delivered', 'verified'], ['delivered', 'revoked'], ['verified', 'superseded']];
  const rejected = [['issued', 'delivered'], ['issued', 'verified'], ['verified', 'in_progress'], ['superseded', 'issued'], ['revoked', 'ack'], ['ack', 'verified']];
  for (const [from, to] of allowed) assert.equal(canTransition(from, to), true, `${from}->${to}`);
  for (const [from, to] of rejected) assert.equal(canTransition(from, to), false, `${from}->${to}`);
  assert.equal(canTransition(null, 'issued'), true);
  assert.equal(canTransition(null, 'ack'), false);
});

test('an illegal status jump is rejected with the transition named', () => {
  const genesis = entry();
  assert.equal(validateDecisionEntry(genesis, {now: NOW}).ok, true);
  const bad = next(genesis, 'delivered');
  const check = validateDecisionEntry(bad, {prev: genesis, now: NOW});
  assert.equal(check.ok, false);
  assert.equal(check.error, 'decision_transition_illegal');
  assert.equal(check.from, 'issued');
  assert.equal(check.to, 'delivered');
});

test('a seq gap, chain mismatch or timestamp regression is rejected', () => {
  const genesis = entry();
  const ack = next(genesis, 'ack');
  assert.equal(validateDecisionEntry(ack, {prev: genesis, now: NOW}).ok, true);
  const gap = {...next(ack, 'in_progress'), seq: 4};
  assert.equal(validateDecisionEntry(gap, {prev: ack, now: NOW}).error, 'decision_seq_gap');
  const otherId = {...next(ack, 'in_progress'), decision_id: 'gpt-other-decision-0001'};
  assert.equal(validateDecisionEntry(otherId, {prev: ack, now: NOW}).error, 'decision_id_chain_mismatch');
  const back = {...next(ack, 'in_progress'), at: '2026-11-29T03:00:00Z'};
  assert.equal(validateDecisionEntry(back, {prev: ack, now: NOW}).error, 'decision_timestamp_regression');
  const future = {...genesis, at: '2026-11-30T00:00:00Z'};
  assert.equal(validateDecisionEntry(future, {now: NOW}).error, 'decision_timestamp_in_future');
});

test('only the GPT decision seat may issue or transition a decision', () => {
  for (const seat of ['relay_gpt', 'deep', 'claude', 'doubao']) {
    const check = validateDecisionEntry(entry({seat}), {now: NOW});
    assert.equal(check.ok, false, seat);
    assert.equal(check.error, 'decision_seat_not_gpt', seat);
  }
});

test('delivered and verified require evidence; a status word alone is rejected', () => {
  const genesis = entry();
  const ack = next(genesis, 'ack');
  const inProgress = next(ack, 'in_progress');
  const deliveredNoEvidence = next(inProgress, 'delivered', {evidence: []});
  assert.equal(validateDecisionEntry(deliveredNoEvidence, {prev: inProgress, now: NOW}).error, 'decision_evidence_required');
  const delivered = next(inProgress, 'delivered', {evidence: ['https://github.com/ltzyz2181-collab/ltzzz/pull/999']});
  assert.equal(validateDecisionEntry(delivered, {prev: inProgress, now: NOW}).ok, true);
  const verifiedNoEvidence = next(delivered, 'verified', {evidence: []});
  assert.equal(validateDecisionEntry(verifiedNoEvidence, {prev: delivered, now: NOW}).error, 'decision_evidence_required');
});

test('the registry is zero-funds only', () => {
  assert.equal(validateDecisionEntry(entry({amount_usd: 1}), {now: NOW}).error, 'decision_registry_zero_funds_only');
  assert.equal(validateDecisionEntry(entry({paid: true}), {now: NOW}).error, 'decision_registry_paid_must_be_false');
  assert.equal(validateDecisionEntry(entry({financial_execution: true}), {now: NOW}).error, 'decision_registry_financial_execution_must_be_false');
});

test('appendDecision is pure and deriveDecision returns the latest state', () => {
  const genesis = entry();
  const entries = [genesis];
  const ack = next(genesis, 'ack');
  const appended = appendDecision(entries, ack, {now: NOW});
  assert.equal(appended.ok, true);
  assert.equal(entries.length, 1, 'caller array must not mutate');
  assert.equal(appended.entries.length, 2);
  const derived = deriveDecision(appended.entries, DECISION);
  assert.equal(derived.ok, true);
  assert.equal(derived.latest.to_status, 'ack');
  assert.equal(derived.history.length, 2);
  assert.equal(validateDecisionRef({decision_id: DECISION, status: 'ack', entries: appended.entries}).ok, true);
  assert.equal(validateDecisionRef({decision_id: DECISION, status: 'issued', entries: appended.entries}).error, 'gpt_decision_status_mismatch');
});

test('JSONL round-trips and interleaved decisions validate independently', () => {
  const a1 = entry();
  const a2 = next(a1, 'ack');
  const b1 = entry({decision_id: 'gpt-other-decision-0001', seq: 1, task_id: 'LTZZZ-OTHER-20261129'});
  const text = serializeRegistry([a1, b1, a2]);
  const parsed = parseRegistry(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.entries.length, 3);
  assert.equal(validateRegistry(parsed.entries, {now: NOW}).ok, true);
  assert.equal(parseRegistry('{not json}\n').error, 'registry_jsonl_invalid');
  assert.equal(validateRegistry([a1, {...a2, seq: 5}], {now: NOW}).error, 'decision_seq_gap');
});

test('every declared status is reachable and terminal statuses stop the chain', () => {
  assert.deepEqual(DECISION_STATUSES, ['issued', 'ack', 'in_progress', 'delivered', 'verified', 'superseded', 'revoked']);
  const genesis = entry();
  const ack = next(genesis, 'ack');
  const inProgress = next(ack, 'in_progress');
  const delivered = next(inProgress, 'delivered');
  const verified = next(delivered, 'verified');
  const after = next(verified, 'ack');
  assert.equal(validateDecisionEntry(after, {prev: verified, now: NOW}).error, 'decision_transition_illegal');
});
