#!/usr/bin/env node
// 只读读取 Linear 镜像，产出可核验摘要，供每日巡检回执使用。
// 设计约束：
//   - 只读文件，不调 Linear API、不写 Linear、不改任何 issue；
//   - 缺文件/坏 JSON 一律 fail-closed：status 写成 missing/invalid，不写成 ok；
//   - 片段只保留 id/标题短串/状态/优先级，不复制正文、不复制负责人私人信息。
// 用法：
//   node scripts/read-linear-mirror.mjs
//   node scripts/read-linear-mirror.mjs --out knowledge/results/deep-superagent/linear-mirror-2026-12-06.json
//   node scripts/read-linear-mirror.mjs --merge knowledge/results/deep-superagent/daily-<id>-attempt-<n>.json
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const DEFAULT_MIRROR = 'ops/dispatch/inbox/gpt/linear-board-latest.json';
export const SCHEMA = 'ltzzz.linear-board-export.v1';
export const STALE_HOURS_DEFAULT = 26;

const short = (value, max = 80) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
};

export function summarizeMirror(mirror, {now = new Date(), staleHours = STALE_HOURS_DEFAULT} = {}) {
  const base = {schema: 'ltzzz.linear-mirror-read.v1', read_only: true, writes_performed: false, stale_hours_limit: staleHours};
  if (!mirror || typeof mirror !== 'object') return {...base, status: 'invalid', reason: 'not_object'};
  if (mirror.schema !== SCHEMA) return {...base, status: 'invalid', reason: 'bad_schema', found_schema: mirror.schema ?? null};

  const issues = Array.isArray(mirror.issues) ? mirror.issues : [];
  const at = Date.parse(String(mirror.read_finished_at_utc ?? mirror.read_started_at_utc ?? ''));
  const ageHours = Number.isNaN(at) ? null : Math.round(((now - at) / 36e5) * 10) / 10;
  const stale = ageHours === null ? true : ageHours > staleHours;

  const byState = {};
  const byPriority = {};
  for (const issue of issues) {
    const state = String(issue?.status_type || issue?.status || 'unknown');
    byState[state] = (byState[state] || 0) + 1;
    const priority = String(issue?.priority?.name || 'unknown');
    byPriority[priority] = (byPriority[priority] || 0) + 1;
  }

  const open = issues.filter(issue => !['completed', 'canceled'].includes(String(issue?.status_type || '')));
  const rank = (issue) => (typeof issue?.priority?.value === 'number' && issue.priority.value > 0 ? issue.priority.value : 99);
  const topOpen = open
    .slice()
    .sort((a, b) => rank(a) - rank(b) || String(b?.updated_at || '').localeCompare(String(a?.updated_at || '')))
    .slice(0, 10)
    .map(issue => ({
      id: issue?.id ?? null,
      title: short(issue?.title, 80),
      status: issue?.status ?? null,
      priority: issue?.priority?.name ?? null,
    }));

  return {
    ...base,
    status: 'ok',
    source: mirror.source ?? null,
    snapshot_semantics: mirror.snapshot_semantics ?? null,
    exported_at_utc: Number.isNaN(at) ? null : new Date(at).toISOString(),
    age_hours: ageHours,
    stale,
    stale_reason: stale ? (ageHours === null ? 'exported_at_missing' : `age_${ageHours}h_over_${staleHours}h`) : null,
    issue_count: Number.isFinite(mirror.issue_count) ? mirror.issue_count : issues.length,
    open_count: open.length,
    by_state: byState,
    by_priority: byPriority,
    top_open: topOpen,
    response_sha256: mirror.response_sha256 ?? null,
  };
}

export function readMirror({root = process.cwd(), mirrorPath = DEFAULT_MIRROR, now = new Date(), staleHours = STALE_HOURS_DEFAULT} = {}) {
  const abs = path.isAbsolute(mirrorPath) ? mirrorPath : path.join(root, mirrorPath);
  if (!fs.existsSync(abs)) return {schema: 'ltzzz.linear-mirror-read.v1', read_only: true, writes_performed: false, status: 'missing', mirror_path: mirrorPath, reason: 'file_not_found'};
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (error) {
    return {schema: 'ltzzz.linear-mirror-read.v1', read_only: true, writes_performed: false, status: 'invalid', mirror_path: mirrorPath, reason: 'invalid_json', detail: short(error?.message, 120)};
  }
  return {...summarizeMirror(raw, {now, staleHours}), mirror_path: mirrorPath};
}

export function mergeIntoReceipt(receiptPath, summary) {
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  receipt.linear_mirror = summary;
  fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}

function arg(argv, name, fallback = null) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

function main(argv) {
  const root = process.cwd();
  const summary = readMirror({
    root,
    mirrorPath: arg(argv, '--mirror', DEFAULT_MIRROR),
    staleHours: Number(arg(argv, '--stale-hours', STALE_HOURS_DEFAULT)),
  });
  const out = arg(argv, '--out', null);
  if (out) {
    fs.mkdirSync(path.dirname(out), {recursive: true});
    fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n');
  }
  const merge = arg(argv, '--merge', null);
  if (merge && fs.existsSync(merge)) mergeIntoReceipt(merge, summary);
  console.log(JSON.stringify(summary, null, 2));
  if (summary.status !== 'ok') {
    console.log(`::warning::linear_mirror_${summary.status}`);
    process.exitCode = 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
