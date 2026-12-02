#!/usr/bin/env node
// 只读检查：标为 needs_owner_decision 的条目，理由必须落在五类保留范围内。
// 工程问题、测试失败、排期冲突等不得转成 owner 裁决；应直接分流给有能力的席位。
// 用法：
//   node scripts/check-owner-escalation.mjs [--date YYYY-MM-DD ...] [--file <path> ...] [--now <ISO>]
// 退出码：0 = 无违规；1 = 有 owner_escalation_violation。
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const SCHEMA = 'ltzzz.owner-escalation-check.v1';
export const VIOLATION = 'owner_escalation_violation';

// 五类保留事项关键词。只用于判断“上抛理由是否合法”，不新增或放宽五类定义。
export const RESERVED_KEYWORDS = Object.freeze([
  '资金', '付款', '放款', '转账', '退款终态', '签名', '私钥', '助记词', '钱包', '凭据',
]);
const RESERVED_SAFE_RE = /\bsafe\b/i;

const MARKER_FIELDS = ['status', 'decision', 'disposition', 'action', 'route', 'handling', 'handled_as'];
const REASON_FIELDS = ['reason', 'detail', 'summary'];

function textOf(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(' ');
  if (value && typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return ''; }
  }
  return '';
}

export function isOwnerEscalation(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  if (item.needs_owner_decision === true) return true;
  if (typeof item.needs_owner_decision === 'string' && item.needs_owner_decision.trim()) return true;
  return MARKER_FIELDS.some((field) => String(item[field] ?? '').trim().toLowerCase() === 'needs_owner_decision');
}

export function justificationText(item) {
  return REASON_FIELDS.map((field) => textOf(item?.[field])).filter(Boolean).join(' \n ');
}

export function isReservedJustification(reasonText) {
  const text = String(reasonText ?? '');
  if (!text.trim()) return false;
  if (RESERVED_KEYWORDS.some((keyword) => text.includes(keyword))) return true;
  return RESERVED_SAFE_RE.test(text);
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

export function findOwnerEscalations(document) {
  const found = [];
  walk(document, (item, trail) => {
    if (!isOwnerEscalation(item)) return;
    const reason = justificationText(item);
    found.push({
      path: trail.join('.'),
      task_id: item.task_id || item.taskId || item.id || null,
      reason,
      reserved: isReservedJustification(reason),
    });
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

export function checkOwnerEscalation({cwd = process.cwd(), dates = [], files = [], now = new Date().toISOString()} = {}) {
  const checked = [];
  const targetFiles = [];
  if (files.length > 0) {
    targetFiles.push(...files);
  } else {
    for (const date of dates) targetFiles.push(...defaultFiles(cwd, date));
  }
  const violations = [];
  let flagged = 0;
  for (const file of targetFiles) {
    const abs = path.resolve(cwd, file);
    const document = readJson(abs);
    if (document == null) continue;
    checked.push(path.relative(cwd, abs) || file);
    if (document.__invalid_json__) {
      violations.push({file: path.relative(cwd, abs), path: '', task_id: null, reason: 'invalid_json', code: 'invalid_json'});
      continue;
    }
    for (const item of findOwnerEscalations(document)) {
      flagged += 1;
      if (!item.reserved) {
        violations.push({file: path.relative(cwd, abs), path: item.path, task_id: item.task_id, reason: item.reason, code: VIOLATION});
      }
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
    checked_files: checked,
    flagged,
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
  const report = checkOwnerEscalation({
    dates,
    files: values(argv, '--file'),
    now: values(argv, '--now').at(-1) || new Date().toISOString(),
  });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
