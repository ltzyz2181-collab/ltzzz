#!/usr/bin/env node
// Card contract check: a card must not ask for two incompatible output
// contracts at once. Measured 2026-11-17: a card carrying both
// "Planner ... return ONLY JSON" and "Worker ... one line per ref" made both
// DeepSeek channels answer the planner half and emit zero ROUTE lines, which is
// exactly how the queue stalled. Split the card instead of hoping the model
// picks the right half.
// Measured again 2026-11-18: DEEP-SUPERAGENT-20261118-DAILY-1 asked one card for
// a coordinator route list AND a reviewer agree/disagree list. The coordinator
// seat returned HTTP 504, so the reviewer had nothing to review and the job ended
// blocked with zero routes. Role mixing is detected the same way.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const PLANNER_RE = /planner[^\n]{0,60}return only json|"tasks"\s*:\s*\[/i;
export const WORKER_RE = /one line per ref|^\s*ROUTE\s*\|/im;
export const COORDINATOR_RE = /协调席[^\n]{0,14}(?:输出|逐项|负责分流)|coordinator[^\n]{0,40}(?:return|emit|output)/i;
export const REVIEWER_RE = /复核席[^\n]{0,14}(?:输出|逐条|复核|给)|reviewer[^\n]{0,40}(?:return|emit|output)|agree\s*\/\s*disagree/i;
// 2026-11-19 实测（run 44452129242）：每日卡把「规划席只输出 JSON」和「worker 只输出
// ROUTE 行」写在同一层，模型服从后者，规划解析 model_json_invalid。显式的
// 【给 <seat> 的任务】块是两层契约：规划席只读外层，worker 只读块内，不算角色混写。
export const NESTED_WORKER_RE = /【给\s*(?:qianwen|deepseek|kimi|grok|doubao)\s*的任务】/;

// 2026-12-01 实测（queue-46539309792-attempt-1）：卡里多写 created_at_utc/created_by
// 会被 workers/deep-superagent/index.js 的 normalizeJob 判 unknown_job_field，整轮
// queue_blocked。importance/seats/autonomy/source_task_ids 由派单桥在入队前剥离，
// 属于合法元数据。这里只告警历史卡，不阻断。
export const CARD_ALLOWED_KEYS = Object.freeze([
  'task_id', 'package_id', 'prompt', 'data_classification', 'platform',
  'importance', 'seats', 'autonomy', 'source_task_ids'
]);

export function unknownCardFields(card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) return [];
  return Object.keys(card).filter(key => !CARD_ALLOWED_KEYS.includes(key)).sort();
}

export function analyzeCardPrompt(prompt) {
  const text = String(prompt || '');
  const hasPlanner = PLANNER_RE.test(text);
  const hasWorker = WORKER_RE.test(text);
  const hasCoordinator = COORDINATOR_RE.test(text);
  const hasReviewer = REVIEWER_RE.test(text);
  const hasNestedWorker = hasWorker && NESTED_WORKER_RE.test(text);
  const reasons = [];
  if (hasPlanner && hasWorker && !hasNestedWorker) reasons.push('planner_worker');
  if (hasCoordinator && hasReviewer) reasons.push('coordinator_reviewer');
  return {
    has_planner: hasPlanner,
    has_worker: hasWorker,
    has_nested_worker: hasNestedWorker,
    has_coordinator: hasCoordinator,
    has_reviewer: hasReviewer,
    reasons,
    mixed: reasons.length > 0,
    verdict: reasons.length ? 'split_required' : 'ok',
    refs: (text.match(/^- [0-9a-f]{16} age=/gm) || []).length + (text.match(/^- B\d{1,3}\b/gm) || []).length,
  };
}

export function checkDir(dir) {
  const rows = [];
  for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
    const file = path.join(dir, name);
    let card;
    try {
      card = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      rows.push({file: name, error: 'invalid_json'});
      continue;
    }
    rows.push({file: name, task_id: card.task_id || null, unknown_fields: unknownCardFields(card), ...analyzeCardPrompt(card.prompt)});
  }
  return rows;
}

export function main(argv = process.argv.slice(2)) {
  const strict = argv.includes('--strict');
  const strictUnknown = argv.includes('--strict-unknown');
  const dirArg = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1] : 'ops/deep-superagent/tasks';
  const rows = checkDir(dirArg);
  const mixed = rows.filter(r => r.mixed);
  const unknownRows = rows.filter(r => (r.unknown_fields || []).length);
  for (const r of rows) {
    if (r.error) { console.log(`${r.file}\tERROR\t${r.error}`); continue; }
    if (r.mixed) console.log(`${r.file}\tMIXED\t${r.reasons.join('+')} refs=${r.refs}\t${r.task_id || ''}`);
    if ((r.unknown_fields || []).length) console.log(`${r.file}\tWARN_UNKNOWN_FIELDS\t${r.unknown_fields.join(',')}\t${r.task_id || ''}`);
  }
  console.log(`cards=${rows.length}; mixed=${mixed.length}; unknown_field_cards=${unknownRows.length}`);
  if (strict && mixed.length) return 1;
  if (strictUnknown && unknownRows.length) return 1;
  return 0;
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invokedPath && invokedPath === import.meta.url) process.exitCode = main();
