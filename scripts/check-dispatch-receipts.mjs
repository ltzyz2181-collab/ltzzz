#!/usr/bin/env node
// 派单回执检查 CLI（确定性，不调模型、不发邮件）。
// 用法：
//   node scripts/check-dispatch-receipts.mjs [--date YYYY-MM-DD ...] [--now <ISO>]
//        [--dispatch <path> --date YYYY-MM-DD] [--open <mail-intake path>] [--out <dir>]
// 退出码：0 = 无 overdue；1 = 有 overdue（让 CI 变红，不只写日志）。
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildDispatchReceipts} from './lib/dispatch-receipts.mjs';

function values(argv, name) {
  const out = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === name && argv[i + 1] && !argv[i + 1].startsWith('--')) out.push(argv[i + 1]);
  }
  return out;
}
function arg(argv, name, fallback) {
  const found = values(argv, name);
  return found.length > 0 ? found[found.length - 1] : fallback;
}

function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {__invalid_json__: true}; }
}

export function checkDispatchReceipts({cwd = process.cwd(), dates = [], now = new Date().toISOString(), openPath = null, outDir = null, dispatchPaths = []} = {}) {
  const openFile = openPath || path.join(cwd, 'knowledge/results/deep-superagent/mail-intake/latest.json');
  const outDirectory = outDir || path.join(cwd, 'knowledge/results/deep-superagent');
  const intake = readJson(openFile);
  const mailItems = Array.isArray(intake?.open_items) ? intake.open_items : [];
  const explicit = new Map();
  for (const spec of dispatchPaths) {
    const [date, file] = spec.includes('=') ? spec.split(/=(.*)/s, 2) : [null, spec];
    explicit.set(date || file, file);
  }
  const results = [];
  for (const date of dates) {
    const dispatchFile = explicit.get(date) || path.join(cwd, 'knowledge/results/deep-superagent/dispatch-' + date + '.json');
    const dispatch = readJson(dispatchFile);
    if (!dispatch || dispatch.__invalid_json__) {
      results.push({schema: 'ltzzz.dispatch-receipts.v1', date, status: 'skipped_no_dispatch_file', ok: true, file: path.relative(cwd, dispatchFile)});
      continue;
    }
    const result = buildDispatchReceipts({dispatch, mailItems, now, date});
    const target = path.join(outDirectory, 'dispatch-receipts-' + date + '.json');
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, JSON.stringify(result, null, 2) + '\n');
    results.push({...result, status: 'measured', file: path.relative(cwd, target)});
  }
  return {schema: 'ltzzz.dispatch-receipts-run.v1', now, ok: results.every(result => result.ok !== false), results};
}

function main(argv) {
  const dates = values(argv, '--date');
  if (dates.length === 0) dates.push(new Date().toISOString().slice(0, 10));
  const report = checkDispatchReceipts({
    dates,
    now: arg(argv, '--now', new Date().toISOString()),
    openPath: arg(argv, '--open', null),
    outDir: arg(argv, '--out', null),
    dispatchPaths: values(argv, '--dispatch'),
  });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
