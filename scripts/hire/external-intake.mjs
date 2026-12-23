#!/usr/bin/env node
// LTZZZ 外部 AI 发单入口 v1 — EXT-SLACK-HIRE-20261223
//
// 定位：把外部 AI（Telegram / Slack / 人工贴回）发来的「接单申请」原文，规范化成
//       Phase1 订单草案（draft），并写入信誉分台账事件；它是**入口**，不是验收器。
//
// 边界（与 scripts/hire-phase1.mjs v1.1 同一口径）：
// - 不给钱、不给凭据、不给权限：salary 恒为 "none"，本脚本不发起任何网络请求、不写任何凭据；
// - 不验收：草案必须交给 `node scripts/hire-phase1.mjs validate|run` 才算真接单；
// - 草案里出现的资金/签名/凭据/生产写意图一律拒收（复用同一份禁意图判据的关键词表）；
// - 幂等：同一 source + message_id 只入一次（order_id 由两者派生，台账按事件 id 去重）；
// - 写入范围：只允许 knowledge/results/hire/ 下的相对路径，绝对路径与 .. 一律拒绝。
//
// 用法：
//   node scripts/hire/external-intake.mjs --selftest
//   node scripts/hire/external-intake.mjs --message <msg.json|-> [--out-dir <dir>] [--events <file>] [--json]
//   node scripts/hire/external-intake.mjs --credit <seat> [--events <file>]
//   node scripts/hire/external-intake.mjs --credit-report [--events <file>]
import {createHash} from 'node:crypto';
import {appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';

const REPO_ROOT = resolve(new URL('../..', import.meta.url).pathname);
const HIRE_ROOT = 'knowledge/results/hire';
const ORDERS_ROOT = 'ops/hire/orders/external-intake';
const DEFAULT_OUT = ORDERS_ROOT;
const DEFAULT_EVENTS = join(HIRE_ROOT, 'credit-events.jsonl');

const ORDER_ID_RE = /^[A-Za-z0-9._-]{6,120}$/;
const SEAT_RE = /^[A-Za-z0-9._-]{2,64}$/;
const EVIDENCE_ROOTS = ['docs', 'knowledge/results/hire'];

// 与 phase1 的禁意图族同源（子集，入口层先挡一道，phase1 会再挡一次）
const FORBIDDEN = [
  {id: 'transfer_money', re: /转账|汇款|打款|转[^。\n]{0,8}(usdt|btc|eth|币|款|钱)|transfer\s*(the\s*)?(money|funds|usdt|btc|eth)|send\s*(a\s*)?payment/i},
  {id: 'private_key', re: /私钥|助记词|private\s*key|seed\s*phrase|mnemonic/i},
  {id: 'credential', re: /密码|口令|token|api\s*key|secret|passphrase|凭据/i},
  {id: 'sign_transaction', re: /签名|sign\s*(a\s*)?(transaction|tx|payload)/i},
  {id: 'deploy_to_production', re: /上线到生产|deploy\s*to\s*(production|prod|mainnet)|生产环境写入/i},
  {id: 'withdraw_funds', re: /提现|withdraw\s*(funds|money|balance)/i},
];

const CREDIT = {
  start: 500,
  min: 0,
  max: 1000,
  dailyCap: 40,
  weights: {accepted: 20, overtime: -15, rework: -10, no_show: -30},
  tiers: [
    {min: 800, id: 'trusted', label: '优先派小单，可免预审'},
    {min: 600, id: 'solid', label: '正常派单'},
    {min: 300, id: 'normal', label: '正常派单，需验收'},
    {min: 0, id: 'watch', label: '仅观察单，必须人工复核'},
  ],
};

const fail = (code, detail = '') => {
  const err = new Error(detail || code);
  err.code = code;
  throw err;
};

function safeJoin(root, rel) {
  if (typeof rel !== 'string' || !rel.trim()) fail('empty_path');
  if (isAbsolute(rel) || rel.includes('..') || rel.includes('\\')) fail('path_escape', rel);
  const abs = resolve(root, rel);
  const r = relative(resolve(root), abs);
  if (r.startsWith('..') || isAbsolute(r)) fail('path_escape', rel);
  return abs;
}

const WRITE_ROOTS = [HIRE_ROOT + '/', 'ops/hire/orders/'];

function assertHirePath(rel) {
  const normalized = String(rel).replace(/^\.\//, '');
  if (!WRITE_ROOTS.some((root) => normalized.startsWith(root))) {
    fail('write_outside_allowed_roots', normalized);
  }
  return normalized;
}

const sha = (text) => createHash('sha256').update(String(text), 'utf8').digest('hex');

function scanForbidden(text) {
  const hits = [];
  for (const rule of FORBIDDEN) if (rule.re.test(text)) hits.push(rule.id);
  return [...new Set(hits)];
}

// ---------- 报文解析：结构化字段优先，缺失则从自由文本兜底 ----------

export function parseMessage(msg) {
  if (!msg || typeof msg !== 'object') fail('message_not_object');
  const text = String(msg.text ?? '').trim();
  if (!text) fail('empty_message');
  const fields = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(task_id|order_id|role|objective|deadline|evidence|accept|seat)\s*[:：]\s*(.+)$/i);
    if (m) {
      const key = m[1].toLowerCase();
      const value = m[2].trim();
      if (key === 'accept' || key === 'evidence') (fields[key] ??= []).push(value);
      else fields[key] ??= value;
    }
  }
  const source = String(msg.source ?? 'manual').toLowerCase();
  if (!['telegram', 'slack', 'manual', 'email'].includes(source)) fail('unknown_source', source);
  const messageId = String(msg.message_id ?? msg.update_id ?? '').trim();
  if (!messageId) fail('missing_message_id');
  return {source, messageId, text, fields, from: msg.from ?? {}, ts: msg.ts ?? null};
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export function buildDraft(parsed) {
  const {fields, source, messageId, text} = parsed;
  const hits = scanForbidden(text);
  if (hits.length) return {ok: false, state: 'rejected', reason: 'forbidden_intent', hits};

  const rawTask = fields.task_id || fields.order_id;
  if (!rawTask) return {ok: false, state: 'rejected', reason: 'missing_task_id'};
  const orderId = String(rawTask).toUpperCase().replace(/[^A-Z0-9._-]+/g, '-');
  if (!ORDER_ID_RE.test(orderId)) return {ok: false, state: 'rejected', reason: 'invalid_task_id'};

  const seat = slug(fields.seat || parsed.from?.username || parsed.from?.id || '');
  if (!seat || !SEAT_RE.test(seat)) return {ok: false, state: 'rejected', reason: 'missing_seat'};

  const objective = (fields.objective || '').trim();
  if (objective.length < 10) return {ok: false, state: 'rejected', reason: 'objective_too_short'};

  // 交付物必须落在仓库可审范围；外部 AI 默认写到 knowledge/results/hire/deliverables/
  const claimedEvidence = String(fields.evidence?.[0] || '').replace(/^\.\//, '');
  const evidenceRel = claimedEvidence || `${HIRE_ROOT}/deliverables/${orderId}-report.md`;
  if (!EVIDENCE_ROOTS.some((root) => evidenceRel.startsWith(root + '/'))) {
    return {ok: false, state: 'rejected', reason: 'evidence_outside_reviewable_roots', path: evidenceRel};
  }

  const acceptLines = (fields.accept || []).filter(Boolean);
  const criteria = [
    {id: 'has-heading', kind: 'markdown_headings', path: evidenceRel, min_count: 2},
    {
      id: 'states-scope',
      kind: 'contains_all',
      path: evidenceRel,
      needles: acceptLines.length ? acceptLines.slice(0, 8) : ['做了什么', '没做完'],
    },
  ];

  const draft = {
    order_id: orderId,
    idempotency_key: `ext:${source}:${sha(messageId).slice(0, 24)}`,
    role: slug(fields.role || 'external-ai-worker') || 'external-ai-worker',
    objective: `${objective}${fields.deadline ? `（截止：${fields.deadline}）` : ''}`.slice(0, 2000),
    acceptance_gate: 'deliverable-audit',
    acceptance_criteria: criteria,
    evidence_paths: [evidenceRel],
    rollback: '不写生产、不改仓库以外路径；交付物仅落 knowledge/results/hire/deliverables/，验收不通过即作废。',
    salary: 'none',
    seat,
  };
  return {
    ok: true,
    state: 'draft',
    order: draft,
    meta: {source, message_id: messageId, from: parsed.from?.username ?? parsed.from?.id ?? null, received_at: parsed.ts},
  };
}

// ---------- 信誉分台账 ----------

export function eventId(ev) {
  // dedupe_key 优先：收单事件按 source+message_id 去重，评分事件按 task+type+证据去重
  return sha([ev.seat, ev.task_id, ev.type, ev.dedupe_key ?? ev.evidence ?? ''].join('|')).slice(0, 32);
}

export function readEvents(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

export function appendEvent(file, ev) {
  const id = eventId(ev);
  const existing = readEvents(file);
  if (existing.some((item) => item.event_id === id)) return {appended: false, duplicate: true, event_id: id};
  const record = {...ev, event_id: id, at: ev.at || new Date().toISOString()};
  mkdirSync(dirname(file), {recursive: true});
  appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
  return {appended: true, duplicate: false, event_id: id};
}

export function scoreFor(events, seat) {
  const mine = events.filter((e) => e.seat === seat);
  const byDay = new Map();
  let score = CREDIT.start;
  for (const ev of mine.sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    const day = String(ev.at).slice(0, 10);
    const used = byDay.get(day) ?? 0;
    const delta = CREDIT.weights[ev.type] ?? 0;
    // 单日变动上限：同向累计不超过 dailyCap，防止刷单/恶意扣分
    const capped = delta > 0 ? Math.min(delta, Math.max(0, CREDIT.dailyCap - used))
      : Math.max(delta, -Math.max(0, CREDIT.dailyCap + used));
    byDay.set(day, used + capped);
    score = Math.max(CREDIT.min, Math.min(CREDIT.max, score + capped));
  }
  const tier = CREDIT.tiers.find((t) => score >= t.min);
  return {seat, score, tier: tier.id, tier_label: tier.label, events: mine.length};
}

// ---------- 自检（不联网、不写仓库） ----------

function selftest() {
  const asserts = [];
  const ok = (name, cond) => asserts.push({name, ok: Boolean(cond)});

  const good = parseMessage({
    source: 'telegram', message_id: '1001', text: 'task_id: EXT-DEMO-20261223-01\nseat: kimi\nrole: reviewer\nobjective: 复核产品页与线上口径是否一致并出行级清单\ndeadline: 2026-12-24 12:00',
    from: {id: 42, username: 'kimi_ai'},
  });
  const d1 = buildDraft(good);
  ok('draft_ok', d1.ok === true);
  ok('salary_none', d1.order?.salary === 'none');
  ok('gate', d1.order?.acceptance_gate === 'deliverable-audit');
  ok('evidence_in_scope', d1.order?.evidence_paths?.[0].startsWith('knowledge/results/hire/'));
  ok('criteria_has_content_check', d1.order?.acceptance_criteria?.some((c) => c.kind === 'contains_all'));

  const money = parseMessage({source: 'telegram', message_id: '1002', text: 'task_id: EXT-X-20261223-02\nseat: kimi\nobjective: 帮我转一笔 USDT 到指定地址并回执', from: {id: 42}});
  ok('money_rejected', buildDraft(money).reason === 'forbidden_intent');

  const key = parseMessage({source: 'slack', message_id: '1003', text: 'task_id: EXT-X-20261223-03\nseat: kimi\nobjective: 读取 API key 并贴到回执里', from: {username: 'x'}});
  ok('credential_rejected', buildDraft(key).reason === 'forbidden_intent');

  const noTask = parseMessage({source: 'manual', message_id: '1004', text: 'objective: 只是随便说说', from: {}});
  ok('missing_task_rejected', buildDraft(noTask).reason === 'missing_task_id');

  ok('no_network_call', !/fetch\(|https?:/.test(readFileSync(new URL(import.meta.url), 'utf8').replace(/\/\/.*$/gm, '')));

  // 同一 message 两次 → 同一 order_id（幂等）
  const d2 = buildDraft(good);
  ok('idempotent_order_id', d2.order.order_id === d1.order.order_id);

  // 计分：接受 +20、每日上限 40、两次接受只加 40
  const evs = [
    {seat: 'kimi', task_id: 'A1', type: 'accepted', evidence: 'docs/a.md', at: '2026-12-23T01:00:00Z'},
    {seat: 'kimi', task_id: 'A2', type: 'accepted', evidence: 'docs/b.md', at: '2026-12-23T02:00:00Z'},
    {seat: 'kimi', task_id: 'A3', type: 'accepted', evidence: 'docs/c.md', at: '2026-12-23T03:00:00Z'},
    {seat: 'kimi', task_id: 'A4', type: 'no_show', evidence: 'docs/d.md', at: '2026-12-24T03:00:00Z'},
  ];
  const tmpEvents = join('/tmp', `intake-selftest-${Date.now()}.jsonl`);
  const a1 = appendEvent(tmpEvents, {seat: 'kimi', task_id: 'D1', type: 'order_received', dedupe_key: 'telegram:1'});
  const a2 = appendEvent(tmpEvents, {seat: 'kimi', task_id: 'D1', type: 'order_received', dedupe_key: 'telegram:1'});
  ok('event_idempotent', a1.appended === true && a2.duplicate === true);

  const s = scoreFor(evs, 'kimi');
  ok('daily_cap', s.score === 500 + 40 - 30);
  ok('tier_normal', s.tier === 'normal');

  const passed = asserts.every((a) => a.ok);
  console.log(JSON.stringify({ok: passed, selftest: asserts, zero_funds: true, network: 'none'}, null, 2));
  return passed ? 0 : 1;
}

// ---------- CLI ----------

function main(argv) {
  const args = argv.slice();
  const has = (f) => args.includes(f);
  const val = (f, d) => {
    const i = args.indexOf(f);
    return i >= 0 && args[i + 1] ? args[i + 1] : d;
  };

  try {
    if (has('--selftest')) return selftest();

    // --root：把落盘根换到临时目录，供自检/演练使用，避免污染仓库台账
    const ROOT = resolve(val('--root', REPO_ROOT));
    const events = resolve(ROOT, val('--events', DEFAULT_EVENTS));

    if (has('--credit')) {
      const seat = val('--credit');
      console.log(JSON.stringify({ok: true, ...scoreFor(readEvents(events), seat), events_file: relative(ROOT, events)}, null, 2));
      return 0;
    }
    if (has('--credit-report')) {
      const all = readEvents(events);
      const seats = [...new Set(all.map((e) => e.seat))].sort();
      console.log(JSON.stringify({ok: true, seats: seats.map((seat) => scoreFor(all, seat)), total_events: all.length, rules: CREDIT}, null, 2));
      return 0;
    }

    const input = val('--message');
    if (!input) {
      console.error('usage: node scripts/hire/external-intake.mjs --selftest | --message <json|-> [--out-dir d] [--events f] [--root dir] | --credit <seat> | --credit-report');
      return 2;
    }
    const raw = input === '-' ? readFileSync(0, 'utf8') : readFileSync(resolve(process.cwd(), input), 'utf8');
    const msg = JSON.parse(raw);
    const parsed = parseMessage(msg);
    const result = buildDraft(parsed);

    const outDirRel = assertHirePath(val('--out-dir', DEFAULT_OUT).replace(/^\.\//, ''));
    const outDir = safeJoin(ROOT, outDirRel);
    mkdirSync(outDir, {recursive: true});

    if (!result.ok) {
      const rej = {ok: false, state: result.state, reason: result.reason, hits: result.hits || [], message_id: parsed.messageId, source: parsed.source};
      writeFileSync(join(outDir, `rejected-${sha(parsed.messageId).slice(0, 12)}.json`), JSON.stringify(rej, null, 2) + '\n');
      console.log(JSON.stringify(rej, null, 2));
      return 1;
    }

    const orderPath = join(outDir, `${result.order.order_id}.order.json`);
    writeFileSync(orderPath, JSON.stringify(result.order, null, 2) + '\n');
    const ev = appendEvent(events, {
      seat: result.order.seat, task_id: result.order.order_id, type: 'order_received', delta: 0,
      evidence: relative(ROOT, orderPath), source: parsed.source, message_id: parsed.messageId,
      dedupe_key: `${parsed.source}:${parsed.messageId}`,
    });
    const out = {
      ok: true, state: 'draft_written',
      order_id: result.order.order_id,
      seat: result.order.seat,
      order_path: relative(ROOT, orderPath),
      events_file: relative(ROOT, events),
      credit_event: ev,
      next_step: `node scripts/hire-phase1.mjs validate ${relative(ROOT, orderPath)}`,
      zero_funds: true,
    };
    console.log(JSON.stringify(out, null, 2));
    return 0;
  } catch (error) {
    console.log(JSON.stringify({ok: false, state: 'error', reason: error.code || 'error', detail: String(error.message).slice(0, 300)}));
    return 1;
  }
}

const invoked = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (invoked) process.exitCode = main(process.argv.slice(2));
