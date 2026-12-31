#!/usr/bin/env node
// DSH 分流建议的席位对齐器（跑在 dsh-triage-guard 之前）。
//
// 为什么需要：guard 的 R1 硬规则要求「item 里出现的每个 seat 都必须等于原卡标签」。
// DSH 模型常把复核席（claude / gpt）直接写进 seats 数组，于是整份建议被 R1 拦下、
// 当日 triage 文件写不出来（2026-12-29、2026-12-30 两次失败都是这个原因）。
//
// 处理口径：不放松 R1，只把生成侧对齐到 R1——
//   * seats 只保留原卡标签，且去重后只留一个；
//   * 其余席位原样搬进 reviewers 字段（保留"谁复核"的信息，不再参与 R1 判定）；
//   * 原卡标签是桌面席时，若 package_id 被写成 deep-* 前缀，按标签前缀改名（否则 R2 会拦）；
//   * 对不上原卡的 item 原样放过，交给 guard 的 R4 剔除，不做猜测。
//
// 用法：
//   node scripts/dsh-triage-normalize-seats.mjs \
//     --suggestions triage-suggestions.json --sample /tmp/sample.json \
//     --out triage-suggestions.aligned.json --report dsh-triage-align.json
// 退出码：0 完成；2 用法/文件错误。

import fs from 'node:fs';

const DESKTOP_SEATS = new Set([
  'desktop', 'desktop-codex', 'desktop-claude', 'desktop-gpt', 'desktop-qwen',
  'desktop-doubao', 'desktop-workbuddy', 'desktop-naicha', 'desktop-gemini',
  'doubao', 'workbuddy', 'naicha', 'codex',
]);
const DEEP_FAMILY = new Set(['deep', 'deeps', 'deep-superagent']);

function normSeat(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, '');
  return s || null;
}

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

export function normalizeSeats({items, sample}) {
  const byTaskId = new Map();
  const byNumber = new Map();
  for (const t of sample?.tasks ?? []) {
    const label = normSeat(t.seat_label) ?? normSeat(t.seat);
    if (t.task_id) byTaskId.set(String(t.task_id), label);
    if (t.number != null) byNumber.set(String(t.number), label);
  }
  const report = {items_in: Array.isArray(items) ? items.length : 0, aligned: 0, seats_moved: 0, package_rewritten: 0, unknown_card: 0};
  const out = (Array.isArray(items) ? items : []).map((item) => {
    if (!item || typeof item !== 'object') return item;
    const label = (item.task_id && byTaskId.get(String(item.task_id)))
      || (item.number != null && byNumber.get(String(item.number)))
      || null;
    if (!label) {
      report.unknown_card += 1;
      return item;
    }
    const next = {...item};
    const rawSeats = Array.isArray(item.seats) ? item.seats : [];
    const keep = [];
    const moved = Array.isArray(next.reviewers) ? [...next.reviewers] : [];
    for (const s of rawSeats) {
      const seat = normSeat(typeof s === 'string' ? s : s?.seat);
      if (!seat) continue;
      if (seat === label) {
        if (!keep.includes(label)) keep.push(label);
        continue;
      }
      moved.push({...((typeof s === 'object' && s) || {seat}), seat, moved_from: 'seats'});
      report.seats_moved += 1;
    }
    // 原卡标签必须出现在 seats 里（桌面席也允许只写自己），不允许残留别的席位
    if (!keep.includes(label)) keep.push(label);
    next.seats = keep;
    next.seat = label;
    if (moved.length > 0) next.reviewers = moved;
    if (DESKTOP_SEATS.has(label) && typeof next.package_id === 'string') {
      const prefix = normSeat(next.package_id.split('-')[0]);
      if (DEEP_FAMILY.has(prefix)) {
        next.package_id = `${label}-${next.package_id.slice(String(prefix).length + 1)}`;
        next.package_id_rewritten_from = item.package_id;
        report.package_rewritten += 1;
      }
    }
    report.aligned += 1;
    return next;
  });
  report.items_out = out.length;
  return {items: out, report};
}

function main() {
  const suggestionsPath = arg('suggestions');
  const samplePath = arg('sample');
  const outPath = arg('out');
  const reportPath = arg('report');
  if (!suggestionsPath || !samplePath || !outPath) {
    console.error('用法: node scripts/dsh-triage-normalize-seats.mjs --suggestions <in.json> --sample <sample.json> --out <out.json> [--report <report.json>]');
    process.exit(2);
  }
  let doc;
  let sample;
  try {
    doc = JSON.parse(fs.readFileSync(suggestionsPath, 'utf8'));
    sample = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  } catch (e) {
    console.error(`读取输入失败: ${e.message}`);
    process.exit(2);
  }
  const {items, report} = normalizeSeats({items: doc.items ?? [], sample});
  const outDoc = {...doc, items};
  fs.writeFileSync(outPath, JSON.stringify(outDoc, null, 2));
  if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`aligned=${report.aligned}/${report.items_in} seats_moved=${report.seats_moved} package_rewritten=${report.package_rewritten} unknown_card=${report.unknown_card}`);
}

if (process.argv[1] && process.argv[1].endsWith('dsh-triage-normalize-seats.mjs')) main();
