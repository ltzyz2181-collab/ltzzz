#!/usr/bin/env node
// DSH 当日分流（knowledge/results/dsh/triage/<date>.json）生成前校验器 + 净化器。
//
// 背景：旧工件把桌面席（desktop-codex / desktop-claude / doubao / workbuddy 等）的日课
// 误派给 deep，并把更早日期的任务混进当日分流。本脚本在落盘前强制三条硬规则，
// 不过就报错、退出非零，且不写目标文件。
//
// 规则：
//   R1 SEAT_NOT_CARD_LABEL   seat 必须等于原卡标签（标题 [TASK][<seat>]，标题没标签才退回落 hub.seat）
//   R2 DESKTOP_REASSIGN      桌面席的卡禁止改派给 deep 或其他席位，seats 只能是它自己
//   R3 STALE_DATED_TASK      旧日期任务（task_id/ref 里 20YYMMDD != 当日）不得进当日分流
//   R4 UNKNOWN_CARD          非 manual 项必须对得上任务中心真实卡（number 或 task_id）
//   R5 DUPLICATE_REF         同一张卡在一份分流里只能出现一次
//   R6 SHAPE                 字段缺失/类型不对
//
// 三种模式：
//   1) 生成前严格校验（默认）
//      node scripts/dsh-triage-guard.mjs --suggestions triage-suggestions.json \
//        --hub knowledge/results/task-hub/latest.json --date 2026-12-28 --report /tmp/dsh-triage-error.json
//   2) 净化后再严格校验（CI 落盘用）：R3/R4 的项被剔到 dropped[]，R1/R2/R5/R6 仍硬报错
//      node scripts/dsh-triage-guard.mjs --sanitize --suggestions <in> --hub <hub> --date <d> \
//        --out /tmp/triage.clean.json --report /tmp/dsh-triage-error.json
//   3) 落盘后自检（对已提交的当日文件）
//      node scripts/dsh-triage-guard.mjs --check-file knowledge/results/dsh/triage/2026-12-28.json \
//        --hub knowledge/results/task-hub/latest.json
//
// 退出码：0 通过；1 校验不过（不写目标文件）；2 用法/文件错误。

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const TRIAGE_SCHEMA = 'ltzzz.dsh.triage/1';
export const GUARD_SCHEMA = 'ltzzz.dsh.triage.guard/1';

// 桌面席：一律不许被改派成 deep / 其他席位。
const DESKTOP_SEATS = new Set([
  'desktop',
  'desktop-codex',
  'desktop-claude',
  'desktop-gpt',
  'desktop-qwen',
  'desktop-doubao',
  'desktop-workbuddy',
  'desktop-naicha',
  'desktop-gemini',
  'doubao',
  'workbuddy',
  'naicha',
  'codex',
]);
const DEEP_FAMILY = new Set(['deep', 'deeps', 'deep-superagent']);

export function normalizeSeat(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, '');
  return s || null;
}

export function cardLabelFromTitle(title) {
  if (typeof title !== 'string') return null;
  const m = title.match(/\[TASK\]\[([^\]]+)\]/i);
  return m ? normalizeSeat(m[1]) : null;
}

export function isDateLike(token) {
  return /^20\d{6}$/.test(String(token));
}

export function dateTokens(value) {
  if (typeof value !== 'string') return [];
  return [...value.matchAll(/(20\d{2})(\d{2})(\d{2})/g)].map((m) => `${m[1]}-${m[2]}-${m[3]}`);
}

// 任务中心快照 → 卡索引。原卡标签以标题 [TASK][<seat>] 为准；标题没标签才用 hub.seat。
export function indexCards(hub) {
  const byNumber = new Map();
  const byTaskId = new Map();
  const byRunId = new Map();
  for (const t of hub?.tasks ?? []) {
    const labelFromTitle = cardLabelFromTitle(t.title);
    const hubSeat = normalizeSeat(t.seat);
    const card = {
      number: t.number ?? null,
      task_id: t.task_id ?? null,
      label: labelFromTitle ?? hubSeat,
      hub_seat: hubSeat,
      title: t.title ?? '',
      state: t.state ?? null,
      label_conflict: Boolean(labelFromTitle && hubSeat && labelFromTitle !== hubSeat),
    };
    if (card.number != null) byNumber.set(String(card.number), card);
    if (card.task_id) byTaskId.set(card.task_id, card);
    // 卡片标题里常带 GitHub run id / PR 号（如 PATROL-DAILY-AGENT-TASKS-51707481679），
    // 模型爱抄这一串。按它反解，保证唯一。
    for (const m of String(card.title).matchAll(/\b(\d{8,20})\b/g)) {
      if (isDateLike(m[1])) continue; // YYYYMMDD 是日期，不当 run id 用
      byRunId.set(m[1], card);
    }
  }
  return {byNumber, byTaskId, byRunId};
}

export function resolveCard(index, item) {
  if (item?.number != null && index.byNumber.has(String(item.number))) return index.byNumber.get(String(item.number));
  if (item?.task_id && index.byTaskId.has(item.task_id)) return index.byTaskId.get(item.task_id);
  // 模型常常只给 package_id/prompt 而漏抄 number：允许从里面出现的卡号反解，
  // 但必须唯一命中，避免张冠李戴。
  const hay = [item?.package_id, item?.prompt, item?.reason].filter((s) => typeof s === 'string').join(' ');
  const hits = new Set();
  for (const m of hay.matchAll(/\b(\d{3,4})\b/g)) {
    if (index.byNumber.has(m[1])) hits.add(m[1]);
  }
  if (hits.size === 1) return index.byNumber.get([...hits][0]);
  // 再试标题里的 run id / PR 号（8-20 位），必须唯一命中
  const runHits = new Set();
  for (const m of hay.matchAll(/\b(\d{8,20})\b/g)) {
    if (isDateLike(m[1])) continue;
    if (index.byRunId.has(m[1])) runHits.add(m[1]);
  }
  if (runHits.size === 1) return index.byRunId.get([...runHits][0]);
  return null;
}

export function itemSeats(item) {
  const out = [];
  if (Array.isArray(item?.seats)) {
    for (const s of item.seats) {
      const n = normalizeSeat(typeof s === 'string' ? s : s?.seat);
      if (n) out.push(n);
    }
  }
  const loose = normalizeSeat(item?.seat);
  if (loose) out.push(loose);
  return [...new Set(out)];
}

export function itemDateRefs(item) {
  return [
    ...dateTokens(item?.task_id),
    ...dateTokens(item?.package_id),
    ...dateTokens(item?.ref),
    ...dateTokens(item?.manual_ref),
    ...dateTokens(item?.source_note),
  ];
}

// 逐项判定：返回该 item 的 violations（空数组 = 可以进当日分流）
export function checkItem({item, index, date, position}) {
  const where = `items[${position}]` + (item?.task_id ? `(${item.task_id})` : item?.number != null ? `(#${item.number})` : '');
  const violations = [];
  for (const k of ['prompt', 'decision']) {
    if (typeof item?.[k] !== 'string' || !item[k].trim()) violations.push({rule: 'R6_SHAPE', where, message: `缺少 ${k}`});
  }
  if (item?.seats != null && !Array.isArray(item.seats)) violations.push({rule: 'R6_SHAPE', where, message: 'seats 必须是数组'});

  const card = resolveCard(index, item);
  const manual = item?.manual === true;
  if (!card && !manual) {
    violations.push({rule: 'R4_UNKNOWN_CARD', where, message: '任务中心里找不到这张卡（number / task_id 都对不上），非 manual 项禁止进当日分流'});
  }
  if (!card && manual && !String(item?.source_note ?? '').trim()) {
    violations.push({rule: 'R4_UNKNOWN_CARD', where, message: 'manual 项必须写 source_note（人手更正依据）'});
  }

  const seats = itemSeats(item);
  const label = card?.label ?? null;
  if (label) {
    for (const s of seats) {
      if (s !== label) {
        violations.push({rule: 'R1_SEAT_NOT_CARD_LABEL', where, message: `seat「${s}」≠ 原卡标签「${label}」`});
      }
    }
    if (DESKTOP_SEATS.has(label) && seats.length > 0 && seats.some((s) => !DESKTOP_SEATS.has(s))) {
      violations.push({rule: 'R2_DESKTOP_REASSIGN', where, message: `桌面席卡「${label}」禁止改派给其他席位（实际：${seats.join(',')}）`});
    }
    if (DESKTOP_SEATS.has(label) && seats.some((s) => DEEP_FAMILY.has(s))) {
      violations.push({rule: 'R2_DESKTOP_REASSIGN', where, message: `桌面席卡「${label}」被改派给 deep，禁止`});
    }
    // 旧工件把桌面席日课挂成 deep-* 工作包（seats 空也一样），这也是改派，必须拦
    const pkg = normalizeSeat(item?.package_id) ?? '';
    if (DESKTOP_SEATS.has(label) && DEEP_FAMILY.has(pkg.split('-')[0])) {
      violations.push({rule: 'R2_DESKTOP_REASSIGN', where, message: `桌面席卡「${label}」的工作包被命名成「${item.package_id}」，等于改派 deep`});
    }
  }

  if (card) {
    for (const d of dateTokens(card.task_id ?? '')) {
      if (d !== date) violations.push({rule: 'R3_STALE_DATED_TASK', where, message: `卡 ${card.task_id ?? card.number} 是 ${d} 的旧任务，不进 ${date} 分流`});
    }
  }
  for (const d of itemDateRefs(item)) {
    if (d !== date) violations.push({rule: 'R3_STALE_DATED_TASK', where, message: `任务日期 ${d} ≠ 当日 ${date}`});
  }
  return {where, violations, card};
}

// 严格校验：任何 violation 都算不过
export function validateTriage({items, hub, date}) {
  if (!Array.isArray(items)) return [{rule: 'R6_SHAPE', message: 'items 不是数组'}];
  const index = indexCards(hub);
  const violations = [];
  const seen = new Map();
  items.forEach((item, i) => {
    const {violations: vs} = checkItem({item, index, date, position: i});
    violations.push(...vs);
    const key = String(item?.number ?? item?.task_id ?? item?.package_id ?? `idx:${i}`);
    if (seen.has(key)) {
      violations.push({rule: 'R5_DUPLICATE_REF', where: `items[${i}]`, message: `同一张卡重复出现：${key}`});
    } else {
      seen.set(key, i);
    }
  });
  return violations;
}

// 净化：R3/R4 的项剔到 dropped；剔完再对保留下来的项做严格校验（R1/R2/R5/R6 仍硬报错）
export function sanitizeTriage({items, hub, date}) {
  if (!Array.isArray(items)) return {kept: [], dropped: [], violations: [{rule: 'R6_SHAPE', message: 'items 不是数组'}]};
  const index = indexCards(hub);
  const kept = [];
  const dropped = [];
  const seen = new Set();
  items.forEach((item, i) => {
    const {where, violations} = checkItem({item, index, date, position: i});
    const soft = violations.filter((v) => v.rule === 'R3_STALE_DATED_TASK' || v.rule === 'R4_UNKNOWN_CARD');
    const hard = violations.filter((v) => v.rule !== 'R3_STALE_DATED_TASK' && v.rule !== 'R4_UNKNOWN_CARD');
    if (soft.length > 0) {
      dropped.push({
        ref: item?.task_id ?? item?.number ?? item?.package_id ?? where,
        at: where,
        rule: soft[0].rule,
        message: soft.map((v) => v.message).join('；'),
      });
      return;
    }
    const key = String(item?.number ?? item?.task_id ?? item?.package_id ?? `idx:${i}`);
    if (seen.has(key)) {
      hard.push({rule: 'R5_DUPLICATE_REF', where, message: `同一张卡重复出现：${key}`});
    } else {
      seen.add(key);
    }
    if (hard.length > 0) {
      dropped.push({ref: key, at: where, rule: hard[0].rule, message: hard.map((v) => v.message).join('；'), blocking: true});
      return;
    }
    kept.push(item);
  });
  const blocking = dropped.filter((d) => d.blocking);
  return {kept, dropped, violations: blocking};
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function todayCST(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--suggestions') out.suggestions = argv[++i];
    else if (a === '--hub') out.hub = argv[++i];
    else if (a === '--date') out.date = argv[++i];
    else if (a === '--report') out.report = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--check-file') out.checkFile = argv[++i];
    else if (a === '--sanitize') out.sanitize = true;
    else if (a === '--quiet') out.quiet = true;
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const date = args.date ?? todayCST();
  const hubPath = args.hub ?? 'knowledge/results/task-hub/latest.json';
  const source = args.checkFile ?? args.suggestions;
  if (!source) {
    console.error('用法：--suggestions <file> [--sanitize --out <file>] | --check-file <file>；可选 --hub <hub.json> --date YYYY-MM-DD --report <out.json>');
    process.exit(2);
  }
  let doc;
  try {
    doc = readJson(source);
  } catch (err) {
    console.error(`读不了 ${source}: ${err.message}`);
    process.exit(2);
  }
  let hub;
  try {
    hub = readJson(hubPath);
  } catch (err) {
    console.error(`读不了任务中心快照 ${hubPath}：无卡可对，拒绝落盘`);
    process.exit(1);
  }

  const items = Array.isArray(doc) ? doc : doc.items;
  let result;
  if (args.sanitize) {
    result = sanitizeTriage({items, hub, date});
  } else {
    const violations = validateTriage({items, hub, date});
    result = {kept: items, dropped: [], violations};
  }

  const detail = {
    schema: GUARD_SCHEMA,
    checked_at: new Date().toISOString(),
    date,
    mode: args.checkFile ? 'check-file' : args.sanitize ? 'sanitize' : 'validate',
    source,
    hub: {path: hubPath, generated_at: hub.generated_at ?? null, tasks: (hub.tasks ?? []).length},
    items_in: Array.isArray(items) ? items.length : 0,
    items_kept: Array.isArray(result.kept) ? result.kept.length : 0,
    dropped: result.dropped,
    ok: result.violations.length === 0,
    violations: result.violations,
  };
  if (args.report) {
    fs.mkdirSync(path.dirname(args.report), {recursive: true});
    fs.writeFileSync(args.report, `${JSON.stringify(detail, null, 2)}\n`);
  }
  if (!args.quiet) {
    console.log(`guard mode=${detail.mode} date=${date} in=${detail.items_in} kept=${detail.items_kept} dropped=${detail.dropped.length} blocking=${detail.violations.length} ok=${detail.ok}`);
    for (const d of detail.dropped.slice(0, 15)) console.log(`  - DROP ${d.rule} ${d.ref} ${d.message}`);
    for (const v of detail.violations.slice(0, 15)) console.log(`  - BLOCK ${v.rule} ${v.where ?? ''} ${v.message}`);
  }

  if (args.sanitize && args.out && detail.ok) {
    const cleaned = {
      ...(Array.isArray(doc) ? {} : doc),
      schema: TRIAGE_SCHEMA,
      items: result.kept,
      dropped: result.dropped,
      guard: {schema: GUARD_SCHEMA, date, items_in: detail.items_in, items_kept: detail.items_kept, checked_at: detail.checked_at},
    };
    fs.mkdirSync(path.dirname(args.out), {recursive: true});
    fs.writeFileSync(args.out, `${JSON.stringify(cleaned, null, 2)}\n`);
    if (!args.quiet) console.log(`sanitized -> ${args.out}`);
  }

  if (!detail.ok) {
    console.error('::error::分流校验未通过，禁止写入当日 triage 文件（见报告 violations）');
    process.exit(1);
  }
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
