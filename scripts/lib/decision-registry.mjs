// GPT Decision Registry: append-only state machine for decisions issued by the
// GPT decision seat (task #720, P1). Pure functions only: no network, no
// storage, no clock other than the injected `now`, so every boundary can be
// tested on both the allowed and rejected side.
//
// A relay seat may never issue or transition a decision. Every entry is a
// zero-funds record and carries the same paid/financial flags as the rest of
// the repo so a decision can never be mistaken for a payment.

export const REGISTRY_SCHEMA = 'ltzzz.gpt-decision-registry.v1';
export const DECISION_SEATS = ['gpt'];
export const DECISION_STATUSES = ['issued', 'ack', 'in_progress', 'delivered', 'verified', 'superseded', 'revoked'];
export const TERMINAL_STATUSES = ['verified', 'superseded', 'revoked'];
export const TRANSITIONS = Object.freeze({
  null: Object.freeze(['issued']),
  issued: Object.freeze(['ack', 'in_progress', 'revoked', 'superseded']),
  ack: Object.freeze(['in_progress', 'revoked', 'superseded']),
  in_progress: Object.freeze(['delivered', 'revoked', 'superseded']),
  delivered: Object.freeze(['verified', 'revoked', 'superseded']),
  verified: Object.freeze(['superseded']),
  superseded: Object.freeze([]),
  revoked: Object.freeze([]),
});

const ID_RE = /^[A-Za-z0-9._:-]{6,120}$/;
const TASK_RE = /^[A-Za-z0-9._:-]{3,160}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export function isDecisionStatus(value) {
  return DECISION_STATUSES.includes(value);
}

export function allowedTransitions(from) {
  return TRANSITIONS[from === null ? 'null' : from] ?? [];
}

export function canTransition(from, to) {
  return allowedTransitions(from).includes(to);
}

function stringArray(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim().length > 0);
}

// Shape of a single entry, independent of its position in a chain.
function validateEntryShape(entry, { now = new Date().toISOString() } = {}) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { ok: false, error: 'decision_entry_not_an_object' };
  if (typeof entry.decision_id !== 'string' || !ID_RE.test(entry.decision_id)) return { ok: false, error: 'decision_id_invalid' };
  if (typeof entry.task_id !== 'string' || !TASK_RE.test(entry.task_id)) return { ok: false, error: 'decision_task_id_invalid' };
  if (!DECISION_SEATS.includes(entry.seat)) return { ok: false, error: 'decision_seat_not_gpt', seat: entry.seat ?? null };
  if (!isDecisionStatus(entry.to_status)) return { ok: false, error: 'decision_status_unknown', status: entry.to_status ?? null };
  const from = entry.from_status ?? null;
  if (from !== null && !isDecisionStatus(from)) return { ok: false, error: 'decision_from_status_unknown', status: from };
  if (!Number.isInteger(entry.seq) || entry.seq < 1) return { ok: false, error: 'decision_seq_invalid' };
  if (typeof entry.at !== 'string' || !ISO_RE.test(entry.at)) return { ok: false, error: 'decision_timestamp_invalid' };
  if (typeof now === 'string' && Date.parse(entry.at) > Date.parse(now)) return { ok: false, error: 'decision_timestamp_in_future' };
  if (!stringArray(entry.evidence ?? [])) return { ok: false, error: 'decision_evidence_invalid' };
  if (entry.amount_usd !== 0) return { ok: false, error: 'decision_registry_zero_funds_only' };
  if (entry.paid !== false) return { ok: false, error: 'decision_registry_paid_must_be_false' };
  if (entry.financial_execution !== false) return { ok: false, error: 'decision_registry_financial_execution_must_be_false' };
  // A delivered or verified claim without evidence is the failure mode the
  // registry exists to stop: a status word alone is not evidence.
  if (['delivered', 'verified'].includes(entry.to_status) && (entry.evidence ?? []).length === 0) {
    return { ok: false, error: 'decision_evidence_required' };
  }
  return { ok: true };
}

// Validate one append-only entry against its predecessor (or null for genesis).
// `now` is injected so tests can pin the boundary instead of reading the wall
// clock. `seq` is per decision id and must be exactly previous+1: a gap means
// missing history.
export function validateDecisionEntry(entry, { prev = null, now = new Date().toISOString() } = {}) {
  const shape = validateEntryShape(entry, { now });
  if (!shape.ok) return shape;
  const from = entry.from_status ?? null;
  if (prev === null) {
    if (entry.seq !== 1) return { ok: false, error: 'decision_seq_gap', expected: 1 };
    if (from !== null) return { ok: false, error: 'decision_genesis_from_status_must_be_null' };
    if (!canTransition(null, entry.to_status)) return { ok: false, error: 'decision_transition_illegal', from: null, to: entry.to_status };
    return { ok: true };
  }
  const prior = validateEntryShape(prev, { now });
  if (!prior.ok) return { ok: false, error: 'decision_previous_entry_invalid', detail: prior };
  if (entry.decision_id !== prev.decision_id) return { ok: false, error: 'decision_id_chain_mismatch' };
  if (entry.task_id !== prev.task_id) return { ok: false, error: 'decision_task_id_chain_mismatch' };
  if (entry.seq !== prev.seq + 1) return { ok: false, error: 'decision_seq_gap', expected: prev.seq + 1 };
  if (from !== prev.to_status) return { ok: false, error: 'decision_from_status_mismatch', expected: prev.to_status };
  if (!canTransition(prev.to_status, entry.to_status)) return { ok: false, error: 'decision_transition_illegal', from: prev.to_status, to: entry.to_status };
  if (Date.parse(entry.at) < Date.parse(prev.at)) return { ok: false, error: 'decision_timestamp_regression' };
  return { ok: true };
}

export function parseRegistry(text) {
  const entries = [];
  for (const [index, line] of String(text ?? '').split('\n').entries()) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      return { ok: false, error: 'registry_jsonl_invalid', line: index + 1 };
    }
  }
  return { ok: true, entries };
}

export function serializeRegistry(entries) {
  return entries.map(entry => JSON.stringify(entry)).join('\n') + (entries.length ? '\n' : '');
}

// Validate every decision chain in the file. Entries of different decisions
// may interleave; within one decision id the seq order is authoritative, so a
// hand-edited middle line cannot hide behind a valid latest record.
export function validateRegistry(entries, { now = new Date().toISOString() } = {}) {
  if (!Array.isArray(entries)) return { ok: false, error: 'registry_not_an_array' };
  const chains = new Map();
  for (const entry of entries) {
    const shape = validateEntryShape(entry, { now });
    if (!shape.ok) return { ...shape, decision_id: entry?.decision_id ?? null, seq: entry?.seq ?? null };
    const chain = chains.get(entry.decision_id) ?? [];
    chain.push(entry);
    chains.set(entry.decision_id, chain);
  }
  for (const [decisionId, chain] of chains) {
    const ordered = [...chain].sort((a, b) => a.seq - b.seq);
    let prev = null;
    for (const entry of ordered) {
      const check = validateDecisionEntry(entry, { prev, now });
      if (!check.ok) return { ...check, decision_id: decisionId, seq: entry.seq };
      prev = entry;
    }
  }
  return { ok: true, count: entries.length, decisions: chains.size };
}

export function deriveDecision(entries, decisionId) {
  const chain = (Array.isArray(entries) ? entries : []).filter(entry => entry?.decision_id === decisionId);
  if (!chain.length) return { ok: false, error: 'gpt_decision_unknown', decision_id: decisionId };
  const ordered = [...chain].sort((a, b) => a.seq - b.seq);
  let prev = null;
  for (const entry of ordered) {
    const check = validateDecisionEntry(entry, { prev });
    if (!check.ok) return { ok: false, error: 'decision_chain_invalid', detail: check };
    prev = entry;
  }
  return { ok: true, decision_id: decisionId, latest: ordered[ordered.length - 1], history: ordered };
}

// Append is pure: it returns a new array and never mutates the caller's one.
export function appendDecision(entries, entry, { now = new Date().toISOString() } = {}) {
  const current = Array.isArray(entries) ? entries : [];
  const prev = current.length ? current[current.length - 1] : null;
  const check = validateDecisionEntry(entry, { prev, now });
  if (!check.ok) return { ok: false, error: check.error, detail: check };
  return { ok: true, entries: [...current, entry] };
}

// Fail-closed check for dispatch cards and execution receipts. A missing id or
// status is an error, not "unknown but acceptable".
export function validateDecisionRef({ decision_id, status, seat = 'gpt', entries = [] } = {}) {
  if (typeof decision_id !== 'string' || !decision_id.trim()) return { ok: false, error: 'gpt_decision_id_missing' };
  if (typeof status !== 'string' || !status.trim()) return { ok: false, error: 'gpt_decision_status_missing' };
  if (!DECISION_SEATS.includes(seat)) return { ok: false, error: 'decision_seat_not_gpt', seat };
  if (!isDecisionStatus(status)) return { ok: false, error: 'decision_status_unknown', status };
  const derived = deriveDecision(entries, decision_id);
  if (!derived.ok) return derived;
  if (derived.latest.to_status !== status) {
    return { ok: false, error: 'gpt_decision_status_mismatch', expected: derived.latest.to_status, provided: status };
  }
  return { ok: true, decision_id, status, latest: derived.latest };
}
