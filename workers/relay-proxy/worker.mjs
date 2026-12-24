// LTZZZ relay proxy: the only component that holds the station key.
// Seats authenticate with a proxy token and never see the upstream key.
//
// Budget enforcement lives here because this is the single choke point shared
// by the CLI seat (scripts/relay-seat.mjs) and the Deep Worker's direct relay
// path. A Durable Object keeps one atomic ledger for per-call, daily, project
// and balance-floor limits, so a caller cannot bypass the caps by skipping the
// CLI guard. The seat guard remains the pre-flight for CLI calls; this gateway
// is the authoritative runtime gate for every transport.

import policy from '../../config/relay-seat-policy.json' with {type: 'json'};

export const ALLOWED_MODELS = (policy.routing?.allowlist || []).map(entry => entry.model);
export const MIN_INPUT_TOKENS = policy.routing?.min_input_tokens ?? 4096;
export const MAX_INPUT_TOKENS = 1100000;
export const MAX_CALL_COST_USD = policy.cost_guard?.per_call_cost_cap_usd ?? 0.05;
export const DAILY_COST_CAP_USD = policy.cost_guard?.daily_cost_cap_usd ?? 0.5;
export const PROJECT_COST_CAP_USD = policy.cost_guard?.project_cost_cap_usd ?? 10;
export const BALANCE_FLOOR_ENABLED = policy.balance_guard?.floor_enabled !== false;
export const BALANCE_FLOOR_USD = BALANCE_FLOOR_ENABLED ? (policy.balance_guard?.floor_usd ?? 3) : 0;
export const RESERVATION_TTL_MS = 10 * 60 * 1000;
export const BUDGET_SCHEMA = 'ltzzz.relay-budget.v1';

// Two body-shape hazards have broken real seat runs upstream: a lone UTF-16
// surrogate (from a string sliced between a surrogate pair) re-encodes as an
// invalid JSON escape, and an oversized history can be cut mid-escape by the
// station. Both surface as "unexpected end of hex escape" far from the cause,
// so this gateway normalises surrogates and fits the body to a byte budget
// before anything is paid for.
export const MAX_REQUEST_BYTES = 1000000;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const utf8Encoder = new TextEncoder();

export function utf8Bytes(text) {
  return utf8Encoder.encode(String(text ?? '')).length;
}

export function sanitizeRequestValue(value) {
  if (typeof value === 'string') return value.replace(LONE_SURROGATE, '\uFFFD');
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) value[index] = sanitizeRequestValue(value[index]);
    return value;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) value[key] = sanitizeRequestValue(value[key]);
    return value;
  }
  return value;
}

// Drops the oldest turns while keeping the leading system messages and every
// message from the last user turn onwards, so a long chat degrades instead of
// being truncated by the station in the middle of a JSON escape.
export function fitRequestToBudget(body, maxBytes = MAX_REQUEST_BYTES) {
  const bytes = utf8Bytes(JSON.stringify(body));
  if (bytes <= maxBytes) return { ok: true, body, trimmed: 0, bytes };
  const messages = body?.messages;
  if (!Array.isArray(messages) || !messages.length) return { ok: false, bytes };
  const sizes = messages.map((message) => utf8Bytes(JSON.stringify(message)) + 1);
  let head = 0;
  while (head < messages.length && messages[head]?.role === 'system') head += 1;
  const headBytes = sizes.slice(0, head).reduce((sum, value) => sum + value, 0);
  const suffixSums = new Array(messages.length + 1).fill(0);
  for (let index = messages.length - 1; index >= 0; index -= 1) suffixSums[index] = suffixSums[index + 1] + sizes[index];
  const overhead = 64; // model, max_tokens and JSON envelope
  for (let cut = messages.length - 1; cut >= head; cut -= 1) {
    if (messages[cut]?.role !== 'user') continue;
    if (headBytes + suffixSums[cut] + overhead > maxBytes) continue;
    const candidate = { ...body, messages: [...messages.slice(0, head), ...messages.slice(cut)] };
    const candidateBytes = utf8Bytes(JSON.stringify(candidate));
    if (candidateBytes > maxBytes) continue;
    return { ok: true, body: candidate, trimmed: cut - head, bytes: candidateBytes };
  }
  return { ok: false, bytes };
}

// Anthropic-shaped bodies (desktop Claude Code pointed at DeepSeek's
// /anthropic endpoint) carry tool_use/tool_result pairs across turns, so a cut
// is only legal before a plain user turn. Dropping a tool_result while keeping
// the tool_use that produced it makes the upstream reject the whole request.
function anthropicToolResultTurn(message) {
  if (!message || message.role !== 'user' || !Array.isArray(message.content)) return false;
  return message.content.some((block) => block && typeof block === 'object' && block.type === 'tool_result');
}

// Halving a long string keeps the JSON valid and the tool_use/tool_result
// pairing intact, so an oversized single turn degrades instead of being cut
// mid-escape upstream. Text is kept from the head because that is where the
// command output and the user prompt start.
function halveString(value) {
  if (typeof value !== 'string' || value.length < 128) return null;
  return value.slice(0, Math.max(64, Math.floor(value.length / 2))) + '\n…[trimmed by relay]';
}

function shrinkMessage(message) {
  const before = utf8Bytes(JSON.stringify(message));
  const content = message?.content;
  if (typeof content === 'string') {
    const next = halveString(content);
    if (next) message.content = next;
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      if (typeof block.text === 'string') block.text = halveString(block.text) ?? block.text;
      if (block.type === 'tool_result') {
        if (typeof block.content === 'string') block.content = halveString(block.content) ?? block.content;
        else if (Array.isArray(block.content)) {
          for (const inner of block.content) {
            if (inner && typeof inner.text === 'string') inner.text = halveString(inner.text) ?? inner.text;
          }
        }
      }
      if (block.type === 'tool_use' && block.input && typeof block.input === 'object') {
        for (const key of Object.keys(block.input)) {
          if (typeof block.input[key] === 'string') block.input[key] = halveString(block.input[key]) ?? block.input[key];
        }
      }
      if (typeof block.thinking === 'string') block.thinking = halveString(block.thinking) ?? block.thinking;
    }
  }
  return before - utf8Bytes(JSON.stringify(message));
}

// Last resort when no legal cut exists: compress the largest messages in
// place (oldest first, the live prompt last) until the body fits.
function shrinkToBudget(body, maxBytes) {
  const messages = body?.messages;
  let compacted = 0;
  let bytes = utf8Bytes(JSON.stringify(body));
  if (!Array.isArray(messages)) return { ok: bytes <= maxBytes, body, trimmed: 0, compacted, bytes };
  for (const limit of [messages.length - 1, messages.length]) {
    if (bytes <= maxBytes) break;
    let progressed = true;
    while (bytes > maxBytes && progressed) {
      progressed = false;
      let target = -1;
      let targetBytes = 0;
      for (let index = 0; index < limit; index += 1) {
        const size = utf8Bytes(JSON.stringify(messages[index]));
        if (size > targetBytes) {
          targetBytes = size;
          target = index;
        }
      }
      if (target < 0) break;
      if (shrinkMessage(messages[target]) <= 0) break;
      compacted += 1;
      progressed = true;
      bytes = utf8Bytes(JSON.stringify(body));
    }
  }
  bytes = utf8Bytes(JSON.stringify(body));
  return { ok: bytes <= maxBytes, body, trimmed: 0, compacted, bytes };
}

export function fitAnthropicRequest(body, maxBytes = MAX_REQUEST_BYTES) {
  const bytes = utf8Bytes(JSON.stringify(body));
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length < 2) {
    if (bytes <= maxBytes) return { ok: true, body, trimmed: 0, compacted: 0, bytes };
    return shrinkToBudget(body, maxBytes);
  }
  if (bytes <= maxBytes) return { ok: true, body, trimmed: 0, compacted: 0, bytes };
  for (let cut = 1; cut < messages.length; cut += 1) {
    if (messages[cut]?.role !== 'user' || anthropicToolResultTurn(messages[cut])) continue;
    const candidate = { ...body, messages: messages.slice(cut) };
    const candidateBytes = utf8Bytes(JSON.stringify(candidate));
    if (candidateBytes <= maxBytes) return { ok: true, body: candidate, trimmed: cut, compacted: 0, bytes: candidateBytes };
  }
  return shrinkToBudget(body, maxBytes);
}

const ANTHROPIC_ROUTES = ['/v1/messages', '/v1/messages/count_tokens'];
const ANTHROPIC_FORWARD_HEADERS = [
  'authorization',
  'x-api-key',
  'anthropic-version',
  'anthropic-beta',
  'anthropic-dangerous-direct-browser-access',
  'accept',
];
const ANTHROPIC_RETURN_HEADERS = ['content-type', 'anthropic-version', 'request-id', 'x-request-id', 'retry-after'];

// Deep (desktop Claude Code -> DeepSeek /anthropic) keeps the caller's own
// credential: this gateway stores no DeepSeek key, it only guarantees the body
// that reaches DeepSeek is complete JSON within the byte budget.
async function handleAnthropic(request, env, route) {
  if (!request.headers.get('authorization') && !request.headers.get('x-api-key')) {
    return json(401, 'deep_credential_missing');
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, 'proxy_body_invalid');
  }
  body = sanitizeRequestValue(body);
  let fitted = { ok: true, body, trimmed: 0, bytes: utf8Bytes(JSON.stringify(body)) };
  if (route === '/v1/messages') {
    fitted = fitAnthropicRequest(body);
    if (!fitted.ok) {
      return json(413, 'proxy_request_bytes_exceeded', { request_bytes: fitted.bytes });
    }
  }
  const base = String(env.DEEPSEEK_ANTHROPIC_BASE || 'https://api.deepseek.com/anthropic').replace(/\/$/, '');
  const headers = new Headers();
  for (const name of ANTHROPIC_FORWARD_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('content-type', 'application/json');
  if (!headers.has('anthropic-version')) headers.set('anthropic-version', '2023-06-01');
  let upstream;
  try {
    upstream = await fetch(base + route, {
      method: 'POST',
      headers,
      body: JSON.stringify(fitted.body),
      signal: AbortSignal.timeout(300000),
    });
  } catch (error) {
    return json(504, 'deep_upstream_unreachable', { detail: String(error?.name || 'Error') });
  }
  const outHeaders = new Headers();
  for (const name of ANTHROPIC_RETURN_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) outHeaders.set(name, value);
  }
  if (!outHeaders.has('content-type')) outHeaders.set('content-type', 'application/json');
  outHeaders.set('x-ltzzz-deep-trim', '1');
  outHeaders.set('x-ltzzz-compacted-blocks', String(fitted.compacted ?? 0));
  outHeaders.set('x-ltzzz-trimmed-messages', String(fitted.trimmed));
  outHeaders.set('x-ltzzz-request-bytes', String(fitted.bytes));
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
}

export const MODEL_PRICES = Object.fromEntries(
  (policy.routing?.allowlist || []).map(entry => [entry.model, {
    input: entry.price_input_usd_per_1m,
    output: entry.price_output_usd_per_1m,
    hiddenInputTokens: entry.known_input_inflation_tokens || 0,
  }]),
);

function numberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function utcDayOf(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function round6(value) {
  return Number(Number(value).toFixed(6));
}

export function estimateTokens(text) {
  const value = String(text ?? '');
  let cjk = 0;
  let other = 0;
  for (const ch of value) {
    const code = ch.codePointAt(0);
    if ((code >= 0x3000 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xffef)) cjk += 1;
    else other += 1;
  }
  return cjk + Math.ceil(other / 4);
}

function messageText(messages) {
  return messages
    .map((message) => (typeof message?.content === 'string' ? message.content : JSON.stringify(message?.content ?? '')))
    .join('\n');
}

export function validateRequest(body, { batch = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, code: 'proxy_body_invalid' };
  }
  if (!ALLOWED_MODELS.includes(body.model)) {
    return { ok: false, status: 403, code: 'proxy_model_not_allowlisted', model: body.model ?? null };
  }
  if (body.stream === true) {
    return { ok: false, status: 400, code: 'proxy_stream_not_supported' };
  }
  if (!Array.isArray(body.messages) || !body.messages.length) {
    return { ok: false, status: 400, code: 'proxy_messages_invalid' };
  }
  const text = messageText(body.messages);
  const estimated = estimateTokens(text);
  // A batch caller declares itself explicitly; a plain short prompt is still refused.
  if (estimated < MIN_INPUT_TOKENS && batch !== true) {
    return { ok: false, status: 400, code: 'proxy_short_request_forbidden', estimated_input_tokens: estimated };
  }
  if (estimated > MAX_INPUT_TOKENS) {
    return { ok: false, status: 413, code: 'proxy_context_too_large', estimated_input_tokens: estimated };
  }
  const maxTokens = body.max_tokens === undefined ? null : Number(body.max_tokens);
  if (maxTokens !== null && (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > 32768)) {
    return { ok: false, status: 400, code: 'proxy_max_tokens_invalid' };
  }
  if (maxTokens === null) {
    return { ok: false, status: 400, code: 'proxy_max_tokens_required_for_cost_cap' };
  }
  const prices = MODEL_PRICES[body.model];
  const billedInput = estimated + (prices.hiddenInputTokens || 0);
  const worstCaseCost = round6((billedInput * prices.input + maxTokens * prices.output) / 1e6);
  if (worstCaseCost > MAX_CALL_COST_USD) {
    return {
      ok: false,
      status: 403,
      code: 'proxy_per_call_cost_cap_exceeded',
      estimated_input_tokens: estimated,
      worst_case_cost_usd: worstCaseCost,
      per_call_cost_cap_usd: MAX_CALL_COST_USD,
    };
  }
  return { ok: true, model: body.model, estimated_input_tokens: estimated, worst_case_cost_usd: worstCaseCost };
}

// Actual cost after the response: never below our own estimate for the prompt,
// and never below the station's reported completion count.
export function actualCostUsd({ model, estimatedInputTokens, promptTokens, completionTokens }) {
  const prices = MODEL_PRICES[model];
  if (!prices) return null;
  const reported = numberOrNull(promptTokens);
  const estimated = numberOrNull(estimatedInputTokens) ?? 0;
  const billedInput = Math.max(reported !== null && reported > 0 ? reported : 0, estimated + prices.hiddenInputTokens);
  const completion = numberOrNull(completionTokens);
  const billedOutput = completion !== null && completion >= 0 ? completion : 0;
  return round6((billedInput * prices.input + billedOutput * prices.output) / 1e6);
}

function constantTimeEqual(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (!left || left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

export function authorized(request, expectedToken) {
  if (!expectedToken) return false;
  const header = request.headers.get('x-ltzzz-seat-token');
  return constantTimeEqual(header, expectedToken);
}

const PASS_THROUGH_HEADERS = ['content-type', 'x-request-id', 'x-oneapi-request-id', 'request-id', 'x-upstream-request-id'];

function json(status, code, extra = {}) {
  return new Response(JSON.stringify({ error: { code, ...extra } }), {
    status,
    headers: { 'content-type': 'application/json', 'x-ltzzz-relay-proxy': '1' },
  });
}

// --- durable budget ledger -------------------------------------------------

function emptyBudgetState(env) {
  const balance = numberOrNull(env?.RELAY_CONFIRMED_BALANCE_USD);
  return {
    schema: BUDGET_SCHEMA,
    currency: 'USD',
    baseline: balance === null ? null : {
      balance_usd: balance,
      confirmed_at: typeof env.RELAY_BALANCE_CONFIRMED_AT === 'string' ? env.RELAY_BALANCE_CONFIRMED_AT : null,
      confirmed_by: typeof env.RELAY_BALANCE_CONFIRMED_BY === 'string' ? env.RELAY_BALANCE_CONFIRMED_BY : 'deployment_variable',
      source: typeof env.RELAY_BALANCE_SOURCE === 'string' ? env.RELAY_BALANCE_SOURCE : 'wrangler.relay-proxy.toml',
    },
    entries: [],
    reservations: {},
    prior_periods: [],
    closed: false,
    closed_reason: null,
    updated_at: null,
  };
}

export function budgetTotals(state, now = new Date().toISOString()) {
  const day = utcDayOf(now);
  let spent = 0;
  let priorSpent = 0;
  let daily = 0;
  let reserved = 0;
  let dailyReserved = 0;
  for (const entry of Array.isArray(state.entries) ? state.entries : []) {
    const cost = numberOrNull(entry?.cost_usd) ?? 0;
    spent += cost;
    if (day !== null && utcDayOf(entry?.at) === day) daily += cost;
  }
  for (const period of Array.isArray(state.prior_periods) ? state.prior_periods : []) {
    const cost = numberOrNull(period?.recorded_cost_usd);
    if (cost !== null && cost > 0) priorSpent += cost;
  }
  for (const reservation of Object.values(state.reservations || {})) {
    const cost = numberOrNull(reservation?.estimated_cost_usd) ?? 0;
    reserved += cost;
    if (day !== null && utcDayOf(reservation?.at) === day) dailyReserved += cost;
  }
  return {
    day,
    spent_usd: round6(spent),
    project_spent_usd: round6(priorSpent + spent),
    daily_spent_usd: round6(daily),
    reserved_usd: round6(reserved),
    daily_reserved_usd: round6(dailyReserved),
  };
}

// A reservation that never settled may still have been billed upstream. Roll it
// into the spend ledger at its worst-case estimate instead of forgetting it.
function rollExpiredReservations(state, now) {
  let changed = false;
  for (const [callId, reservation] of Object.entries(state.reservations || {})) {
    if (Date.parse(reservation?.expires_at) > Date.parse(now)) continue;
    state.entries.push({
      at: reservation.expires_at,
      call_id: callId,
      model: reservation.model,
      task_id: reservation.task_id ?? null,
      estimated_cost_usd: reservation.estimated_cost_usd,
      cost_usd: reservation.estimated_cost_usd,
      prompt_tokens: null,
      completion_tokens: null,
      upstream_http: null,
      request_id: null,
      outcome: 'reservation_expired_assumed_spent',
      settled_at: null,
    });
    delete state.reservations[callId];
    changed = true;
  }
  return changed;
}

function budgetSnapshot(state) {
  const totals = budgetTotals(state);
  const base = numberOrNull(state.baseline?.balance_usd);
  return {
    ok: true,
    schema: state.schema,
    baseline_usd: base,
    balance_usd: base === null ? null : round6(base - totals.spent_usd),
    available_usd: base === null ? null : round6(base - totals.spent_usd - totals.reserved_usd),
    daily_spent_usd: totals.daily_spent_usd,
    daily_reserved_usd: totals.daily_reserved_usd,
    project_spent_usd: totals.project_spent_usd,
    project_reserved_usd: totals.reserved_usd,
    active_reservations: Object.keys(state.reservations || {}).length,
    closed: state.closed === true,
    closed_reason: state.closed_reason ?? null,
    last_overrun: state.last_overrun ?? null,
    limits: {
      per_call_cost_cap_usd: MAX_CALL_COST_USD,
      daily_cost_cap_usd: DAILY_COST_CAP_USD,
      project_cost_cap_usd: PROJECT_COST_CAP_USD,
      balance_floor_usd: BALANCE_FLOOR_USD,
      balance_floor_enabled: BALANCE_FLOOR_ENABLED,
    },
  };
}

// After every settled response the actual cost is reconciled against all caps.
// A breach closes the seat durably, so the next reserve() is refused no matter
// which caller or transport it comes from. This is the runtime enforcement the
// 2026-11-20 relay audit found missing: pre-call estimates alone cannot catch a
// station that reports more completion tokens than max_tokens.
function enforcePostCallLimits(state, { callId = null, costUsd = null, at }) {
  const totals = budgetTotals(state, at);
  const base = numberOrNull(state.baseline?.balance_usd);
  let reason = null;
  let cap = null;
  if (costUsd !== null && costUsd > MAX_CALL_COST_USD) {
    reason = 'per_call_cap_breach_after_call';
    cap = MAX_CALL_COST_USD;
  } else if (totals.daily_spent_usd > DAILY_COST_CAP_USD) {
    reason = 'daily_cap_breach_after_call';
    cap = DAILY_COST_CAP_USD;
  } else if (totals.project_spent_usd > PROJECT_COST_CAP_USD) {
    reason = 'project_cap_breach_after_call';
    cap = PROJECT_COST_CAP_USD;
  } else if (BALANCE_FLOOR_ENABLED && base !== null && round6(base - totals.spent_usd) < BALANCE_FLOOR_USD) {
    reason = 'balance_below_floor_after_call';
    cap = BALANCE_FLOOR_USD;
  }
  if (!reason) return null;
  state.closed = true;
  state.closed_reason = reason;
  state.closed_at = at;
  state.last_overrun = {
    at,
    call_id: callId,
    reason,
    cost_usd: costUsd,
    cap_usd: cap,
    daily_spent_usd: totals.daily_spent_usd,
    project_spent_usd: totals.project_spent_usd,
  };
  return reason;
}

export class RelayBudget {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    try {
      if (path === '/reserve' && request.method === 'POST') return Response.json(await this.reserve(await request.json()));
      if (path === '/settle' && request.method === 'POST') return Response.json(await this.settle(await request.json()));
      if (path === '/confirm' && request.method === 'POST') return Response.json(await this.confirm(await request.json()));
      if (path === '/close' && request.method === 'POST') return Response.json(await this.close(await request.json()));
      if (path === '/state' && request.method === 'GET') {
        return Response.json(await this.state.storage.transaction(async tx => budgetSnapshot(await this.load(tx))));
      }
      return Response.json({ ok: false, status: 404, code: 'relay_budget_route_not_found' }, { status: 404 });
    } catch (error) {
      return Response.json({ ok: false, status: 500, code: 'relay_budget_error', detail: String(error?.message || error).slice(0, 160) }, { status: 500 });
    }
  }

  async load(tx) {
    return (await tx.get('budget')) || emptyBudgetState(this.env);
  }

  async reserve(payload) {
    const callId = typeof payload?.call_id === 'string' ? payload.call_id : '';
    const model = payload?.model;
    const estimated = numberOrNull(payload?.estimated_cost_usd);
    if (!/^[A-Za-z0-9._:-]{6,120}$/.test(callId) || !ALLOWED_MODELS.includes(model) || estimated === null || estimated < 0) {
      return { ok: false, status: 400, code: 'relay_budget_reserve_invalid' };
    }
    const at = typeof payload?.at === 'string' ? payload.at : new Date().toISOString();
    return this.state.storage.transaction(async tx => {
      const state = await this.load(tx);
      rollExpiredReservations(state, at);
      const refuse = (status, code, detail) => ({ ok: false, status, code, detail, snapshot: budgetSnapshot(state) });
      if (state.closed === true) return refuse(403, 'relay_seat_closed', state.closed_reason || 'the relay seat is closed');
      const base = numberOrNull(state.baseline?.balance_usd);
      if (BALANCE_FLOOR_ENABLED && base === null) return refuse(503, 'relay_balance_unverified', 'no confirmed balance is configured for the relay budget ledger');
      const totals = budgetTotals(state, at);
      const balance = base === null ? null : round6(base - totals.spent_usd);
      if (BALANCE_FLOOR_ENABLED && balance !== null && balance < BALANCE_FLOOR_USD) {
        state.closed = true;
        state.closed_reason = 'balance_below_floor';
        state.closed_at = at;
        state.updated_at = at;
        await tx.put('budget', state);
        return refuse(403, 'relay_balance_below_floor', 'the confirmed balance is below the owner floor');
      }
      if (estimated > MAX_CALL_COST_USD) return refuse(403, 'relay_per_call_cap_exceeded', 'worst-case cost exceeds the per-call cap');
      if (round6(totals.daily_spent_usd + totals.daily_reserved_usd + estimated) > DAILY_COST_CAP_USD) {
        return refuse(429, 'relay_daily_cap_exceeded', 'this call would exceed the daily spend cap');
      }
      if (round6(totals.project_spent_usd + totals.reserved_usd + estimated) > PROJECT_COST_CAP_USD) {
        return refuse(429, 'relay_project_cap_exceeded', 'this call would exceed the project lifetime spend cap');
      }
      const availableAfter = base === null ? null : round6(base - totals.spent_usd - totals.reserved_usd - estimated);
      if (BALANCE_FLOOR_ENABLED && availableAfter !== null && availableAfter < BALANCE_FLOOR_USD) {
        return refuse(403, 'relay_balance_below_floor', 'reserving this call would push the available balance below the floor');
      }
      if (state.reservations[callId]) return { ok: true, status: 200, duplicate: true, call_id: callId, snapshot: budgetSnapshot(state) };
      state.reservations[callId] = {
        at,
        model,
        task_id: typeof payload?.task_id === 'string' ? payload.task_id : null,
        estimated_cost_usd: estimated,
        expires_at: new Date(Date.parse(at) + RESERVATION_TTL_MS).toISOString(),
      };
      state.updated_at = at;
      await tx.put('budget', state);
      return { ok: true, status: 200, duplicate: false, call_id: callId, snapshot: budgetSnapshot(state) };
    });
  }

  async settle(payload) {
    const callId = typeof payload?.call_id === 'string' ? payload.call_id : '';
    if (!/^[A-Za-z0-9._:-]{6,120}$/.test(callId)) return { ok: false, status: 400, code: 'relay_budget_settle_invalid' };
    const at = typeof payload?.at === 'string' ? payload.at : new Date().toISOString();
    const actual = numberOrNull(payload?.actual_cost_usd);
    return this.state.storage.transaction(async tx => {
      const state = await this.load(tx);
      rollExpiredReservations(state, at);
      const existingEntry = state.entries.find(entry => entry.call_id === callId);
      if (existingEntry) {
        if (state.reservations[callId]) delete state.reservations[callId];
        if (existingEntry.outcome === 'reservation_expired_assumed_spent' && actual !== null && actual > (numberOrNull(existingEntry.cost_usd) ?? 0)) {
          existingEntry.cost_usd = actual;
        }
        existingEntry.settled_at = at;
        existingEntry.upstream_http = Number.isFinite(Number(payload?.upstream_http)) ? Number(payload.upstream_http) : existingEntry.upstream_http;
        existingEntry.request_id = typeof payload?.request_id === 'string' ? payload.request_id : existingEntry.request_id;
        enforcePostCallLimits(state, { callId, costUsd: numberOrNull(existingEntry.cost_usd), at });
        state.updated_at = at;
        await tx.put('budget', state);
        return { ok: true, status: 200, duplicate: true, call_id: callId, snapshot: budgetSnapshot(state) };
      }
      const reservation = state.reservations[callId];
      if (!reservation) return { ok: false, status: 404, code: 'relay_reservation_not_found', snapshot: budgetSnapshot(state) };
      const cost = actual === null ? reservation.estimated_cost_usd : actual;
      state.entries.push({
        at,
        call_id: callId,
        model: reservation.model,
        task_id: reservation.task_id ?? null,
        estimated_cost_usd: reservation.estimated_cost_usd,
        cost_usd: cost,
        prompt_tokens: numberOrNull(payload?.prompt_tokens),
        completion_tokens: numberOrNull(payload?.completion_tokens),
        upstream_http: Number.isFinite(Number(payload?.upstream_http)) ? Number(payload.upstream_http) : null,
        request_id: typeof payload?.request_id === 'string' ? payload.request_id : null,
        outcome: typeof payload?.outcome === 'string' ? payload.outcome.slice(0, 80) : 'completed',
        settled_at: at,
      });
      delete state.reservations[callId];
      enforcePostCallLimits(state, { callId, costUsd: cost, at });
      state.updated_at = at;
      await tx.put('budget', state);
      return { ok: true, status: 200, duplicate: false, call_id: callId, cost_usd: cost, snapshot: budgetSnapshot(state) };
    });
  }

  // Durable close: an operator or a guard can stop the seat without deleting
  // history. Idempotent, append-only (the reason and time are kept).
  async close(payload) {
    const at = typeof payload?.at === 'string' ? payload.at : new Date().toISOString();
    const reason = typeof payload?.reason === 'string' && payload.reason.trim()
      ? payload.reason.trim().slice(0, 120)
      : 'manual_close';
    const by = typeof payload?.closed_by === 'string' && payload.closed_by.trim()
      ? payload.closed_by.trim().slice(0, 120)
      : null;
    return this.state.storage.transaction(async tx => {
      const state = await this.load(tx);
      const duplicate = state.closed === true;
      if (!duplicate) {
        state.closed = true;
        state.closed_reason = reason;
        state.closed_at = at;
        state.closed_by = by;
        state.updated_at = at;
        await tx.put('budget', state);
      }
      return { ok: true, status: 200, duplicate, call_id: null, snapshot: budgetSnapshot(state) };
    });
  }

  async confirm(payload) {
    const balance = numberOrNull(payload?.balance_usd);
    const confirmedBy = typeof payload?.confirmed_by === 'string' ? payload.confirmed_by.trim() : '';
    const basis = typeof payload?.basis === 'string' ? payload.basis.trim() : '';
    if (balance === null || balance < 0 || !confirmedBy || !basis) return { ok: false, status: 400, code: 'relay_budget_confirm_invalid' };
    const at = typeof payload?.at === 'string' ? payload.at : new Date().toISOString();
    return this.state.storage.transaction(async tx => {
      const state = await this.load(tx);
      rollExpiredReservations(state, at);
      const totals = budgetTotals(state, at);
      const prior = {
        baseline_usd: numberOrNull(state.baseline?.balance_usd),
        entries: state.entries.length,
        recorded_cost_usd: totals.spent_usd,
        closed_at: at,
      };
      const hasPriorPeriod = Boolean(state.baseline) || (Array.isArray(state.entries) && state.entries.length > 0);
      state.prior_periods = [...(Array.isArray(state.prior_periods) ? state.prior_periods : []), ...(hasPriorPeriod ? [prior] : [])];
      state.baseline = { balance_usd: balance, confirmed_at: at, confirmed_by: confirmedBy, source: basis };
      state.entries = [];
      state.closed = BALANCE_FLOOR_ENABLED && balance < BALANCE_FLOOR_USD;
      state.closed_reason = state.closed ? 'balance_below_floor' : null;
      state.closed_at = state.closed ? at : null;
      state.updated_at = at;
      await tx.put('budget', state);
      return { ok: true, status: 200, snapshot: budgetSnapshot(state) };
    });
  }
}

async function budgetRequest(env, path, body) {
  if (!env?.BUDGET?.idFromName) return { ok: false, status: 503, code: 'relay_budget_binding_missing' };
  try {
    const stub = env.BUDGET.get(env.BUDGET.idFromName('relay-budget-global'));
    const response = await stub.fetch(new Request('https://relay-budget.internal' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
    return await response.json();
  } catch (error) {
    return { ok: false, status: 503, code: 'relay_budget_unavailable', detail: String(error?.message || error).slice(0, 120) };
  }
}

function budgetHeaders(result) {
  const snapshot = result?.snapshot || {};
  const headers = {
    'x-ltzzz-budget-reservation': String(result?.call_id || ''),
    'x-ltzzz-balance-after-usd': snapshot.balance_usd === null || snapshot.balance_usd === undefined ? '' : String(snapshot.balance_usd),
    'x-ltzzz-budget-daily-usd': String(snapshot.daily_spent_usd ?? ''),
    'x-ltzzz-budget-project-usd': String(snapshot.project_spent_usd ?? ''),
    'x-ltzzz-budget-settled': result?.ok === true ? '1' : '0',
  };
  if (typeof result?.cost_usd === 'number') headers['x-ltzzz-cost-usd'] = String(result.cost_usd);
  return headers;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = url.pathname.replace(/\/+$/, '');
    const budgetRoute = route.replace(/^\/v1(?=\/budget\/)/, '');
    if (ANTHROPIC_ROUTES.includes(route)) {
      if (request.method !== 'POST') return json(405, 'proxy_method_not_allowed');
      return handleAnthropic(request, env, route);
    }
    const known = ['/v1/chat/completions', '/chat/completions', '/budget/confirm', '/budget/state', '/budget/close'];
    if (!known.includes(route) && !known.includes(budgetRoute)) return json(404, 'proxy_route_not_found');
    const method = budgetRoute === '/budget/state' ? 'GET' : 'POST';
    if (request.method !== method) return json(405, 'proxy_method_not_allowed');
    if (!authorized(request, env.PROXY_ACCESS_TOKEN)) return json(401, 'proxy_unauthorized');

    if (budgetRoute === '/budget/state') return Response.json(await budgetRequest(env, '/state'));
    if (budgetRoute === '/budget/confirm') {
      let confirmBody;
      try {
        confirmBody = await request.json();
      } catch {
        return json(400, 'proxy_body_invalid');
      }
      const confirmed = await budgetRequest(env, '/confirm', confirmBody);
      return Response.json(confirmed, { status: confirmed.status && confirmed.status >= 400 ? confirmed.status : 200 });
    }
    if (budgetRoute === '/budget/close') {
      let closeBody;
      try {
        closeBody = await request.json();
      } catch {
        return json(400, 'proxy_body_invalid');
      }
      const closed = await budgetRequest(env, '/close', closeBody);
      return Response.json(closed, { status: closed.status && closed.status >= 400 ? closed.status : 200 });
    }

    const batch = request.headers.get('x-ltzzz-batch') === '1';
    const stationKey = String(env.RELAY_STATION_KEY ?? '').trim();
    if (!stationKey) return json(503, 'proxy_key_missing');
    let body;
    try {
      body = await request.json();
    } catch {
      return json(400, 'proxy_body_invalid');
    }
    body = sanitizeRequestValue(body);
    const fitted = fitRequestToBudget(body);
    if (!fitted.ok) return json(413, 'proxy_request_bytes_exceeded', { request_bytes: fitted.bytes });
    body = fitted.body;
    const verdict = validateRequest(body, { batch });
    if (!verdict.ok) {
      return json(verdict.status, verdict.code, {
        estimated_input_tokens: verdict.estimated_input_tokens ?? null,
        worst_case_cost_usd: verdict.worst_case_cost_usd ?? null,
      });
    }

    // Atomic reservation before egress: per-call, daily, project and floor caps
    // are enforced even when the caller never ran the CLI seat guard.
    const callId = crypto.randomUUID();
    const reservation = await budgetRequest(env, '/reserve', {
      call_id: callId,
      model: body.model,
      estimated_cost_usd: verdict.worst_case_cost_usd,
      at: new Date().toISOString(),
    });
    if (!reservation.ok) {
      return json(reservation.status || 402, 'proxy_budget_refused_' + reservation.code, {
        budget: reservation.snapshot || null,
        detail: reservation.detail || null,
      });
    }

    const base = String(env.STATION_BASE || 'https://api.apisrouter.com/v1').replace(/\/$/, '');
    let upstream;
    let upstreamText = null;
    try {
      upstream = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + stationKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120000),
      });
      upstreamText = await upstream.text();
    } catch (error) {
      // The request may have reached the station; charge the worst case rather
      // than assuming it was free, and never retry it here.
      const settled = await budgetRequest(env, '/settle', {
        call_id: callId,
        actual_cost_usd: verdict.worst_case_cost_usd,
        upstream_http: null,
        outcome: 'proxy_upstream_unreachable',
        at: new Date().toISOString(),
      });
      return new Response(JSON.stringify({ error: { code: 'proxy_upstream_unreachable', detail: String(error?.name || 'Error') } }), {
        status: 504,
        headers: { 'content-type': 'application/json', 'x-ltzzz-relay-proxy': '1', ...budgetHeaders({ ...settled, call_id: callId }) },
      });
    }

    let parsed = null;
    try {
      parsed = JSON.parse(upstreamText);
    } catch {
      parsed = null;
    }
    const usage = parsed?.usage || {};
    const promptTokens = numberOrNull(usage.prompt_tokens ?? usage.input_tokens);
    const completionTokens = numberOrNull(usage.completion_tokens ?? usage.output_tokens);
    const actual = actualCostUsd({
      model: body.model,
      estimatedInputTokens: verdict.estimated_input_tokens,
      promptTokens,
      completionTokens,
    });
    const settled = await budgetRequest(env, '/settle', {
      call_id: callId,
      actual_cost_usd: actual === null ? verdict.worst_case_cost_usd : actual,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      upstream_http: upstream.status,
      request_id: typeof parsed?.id === 'string' ? parsed.id : null,
      outcome: upstream.ok ? 'completed' : 'upstream_http_' + upstream.status,
      at: new Date().toISOString(),
    });

    const headers = new Headers({ 'x-ltzzz-relay-proxy': '1' });
    for (const name of PASS_THROUGH_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
    for (const [name, value] of Object.entries(budgetHeaders({ ...settled, call_id: callId }))) {
      if (value !== '') headers.set(name, value);
    }
    if (actual !== null) headers.set('x-ltzzz-cost-usd', String(actual));
    if (fitted.trimmed) headers.set('x-ltzzz-relay-trimmed-messages', String(fitted.trimmed));
    return new Response(upstreamText, { status: upstream.status, headers });
  },
};
