#!/usr/bin/env node
// 只读检查：status=blocked_* 的派单不得原样挂着。
// 超过 24h 且没有 reassigned_to / handled_by_task_id 的，列出并判红。
// 用法：
//   node scripts/check-blocker-handoff.mjs [--date YYYY-MM-DD ...] [--file <path> ...] [--now <ISO>]
// 退出码：0 = 无超期未转派阻塞；1 = 有。
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const SCHEMA = 'ltzzz.blocker-handoff-check.v1';
export const VIOLATION = 'blocker_handoff_overdue';
export const HANDOFF_FIELDS = Object.freeze(['reassigned_to', 'reassigned_to_task_id', 'handled_by_task_id', 'handoff_task_id']);
export const MAX_AGE_HOURS = 24;

function isBlocked(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  return /^blocked_/i.test(String(item.status ?? '').trim());
}

function handoffOf(item) {
  for (const field of HANDOFF_FIELDS) {
    if (typeof item[field] === 'string' && item[field].trim()) return {field, value: item[field].trim()};
  }
  return null;
}

function walk(node, visit, trail = []) {
  if (Array.isArray(node)) {
    node.forEach((child, index) => walk(child, visit, trail.concat(String(index))));
    return;
  }
  if (!node || typeof node !== 'object') return;
  visit(node, trail);
  for (const [key, value] of Object.entries(node)) {
    if (value && typeof value === 'object') walk(value, visit, trail.concat(key));
  }
}

export function findOverdueBlockers(document, {now = new Date().toISOString(), maxAgeHours = MAX_AGE_HOURS} = {}) {
  const nowMs = Date.parse(now);
  const found = [];
  walk(document, (item, trail) => {
    if (!isBlocked(item)) return;
    if (handoffOf(item)) return;
    const raw = item.reported_at ?? item.blocked_at ?? null;
    const reportedMs = raw ? Date.parse(raw) : Number.NaN;
    const base = {
      path: trail.join('.'),
      task_id: item.task_id || item.taskId || item.id || null,
      status: item.status,
      reported_at: raw,
    };
    if (!Number.isFinite(reportedMs)) {
      found.push({...base, age_hours: null, code: 'blocker_missing_reported_at'});
      return;
    }
    const ageHours = (nowMs - reportedMs) / 3600000;
    if (ageHours > maxAgeHours) {
      found.push({...base, age_hours: Math.round(ageHours * 10) / 10, code: VIOLATION});
    }
  });
  return found;
}

function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {__invalid_json__: true}; }
}

function defaultFiles(cwd, date) {
  const dir = path.join(cwd, 'knowledge/results/deep-superagent');
  return [
    path.join(dir, 'dispatch-' + date + '.json'),
    path.join(dir, 'dispatch-receipts-' + date + '.json'),
  ];
}

export function checkBlockerHandoff({cwd = process.cwd(), dates = [], files = [], now = new Date().toISOString(), maxAgeHours = MAX_AGE_HOURS} = {}) {
  const targetFiles = files.length > 0 ? files : dates.flatMap((date) => defaultFiles(cwd, date));
  const checked = [];
  const violations = [];
  let blocked = 0;
  for (const file of targetFiles) {
    const abs = path.resolve(cwd, file);
    const document = readJson(abs);
    if (document == null) continue;
    checked.push(path.relative(cwd, abs) || file);
    if (document.__invalid_json__) {
      violations.push({file: path.relative(cwd, abs), path: '', task_id: null, code: 'invalid_json'});
      continue;
    }
    const walkCount = [];
    walk(document, (item) => { if (isBlocked(item)) walkCount.push(item); });
    blocked += walkCount.length;
    for (const item of findOverdueBlockers(document, {now, maxAgeHours})) {
      violations.push({file: path.relative(cwd, abs), ...item});
    }
  }
  const ok = violations.length === 0;
  return {
    schema: SCHEMA,
    ok,
    status: checked.length === 0 ? 'no_input' : (ok ? 'pass' : VIOLATION),
    ...(ok ? {} : {violation: VIOLATION}),
    now,
    dates,
    max_age_hours: maxAgeHours,
    checked_files: checked,
    blocked,
    violations,
  };
}

function values(argv, name) {
  const out = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === name && argv[i + 1] && !argv[i + 1].startsWith('--')) out.push(argv[i + 1]);
  }
  return out;
}

function main(argv) {
  const dates = values(argv, '--date');
  if (dates.length === 0 && values(argv, '--file').length === 0) dates.push(new Date().toISOString().slice(0, 10));
  const report = checkBlockerHandoff({
    dates,
    files: values(argv, '--file'),
    now: values(argv, '--now').at(-1) || new Date().toISOString(),
  });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
