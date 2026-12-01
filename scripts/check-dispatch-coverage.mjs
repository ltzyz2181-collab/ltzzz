#!/usr/bin/env node
// 派单覆盖率检查 CLI。
// 用法：
//   node scripts/check-dispatch-coverage.mjs [--date YYYY-MM-DD] [--dispatch <path>] [--open <path>] [--seats <path>]
// 退出码：0 = 通过；1 = 有缺口（会把每条缺口打印成 code + 定位）。
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {auditDispatch} from './lib/dispatch-coverage.mjs';

function arg(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

export function check({cwd = process.cwd(), date = new Date().toISOString().slice(0, 10), dispatchPath = null, openPath = null, seatsPath = null} = {}) {
  const openFile = openPath || path.join(cwd, 'knowledge/results/deep-superagent/mail-intake/latest.json');
  const dispatchFile = dispatchPath || path.join(cwd, 'knowledge/results/deep-superagent/dispatch-' + date + '.json');
  const seatsFile = seatsPath || path.join(cwd, 'config/seat-mail-registry.json');

  const readJson = (file) => {
    if (!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {__invalid_json__: true}; }
  };

  const intake = readJson(openFile);
  const dispatch = readJson(dispatchFile);
  const registry = readJson(seatsFile);

  const missing = [];
  if (!intake) missing.push(path.relative(cwd, openFile));
  if (!registry) missing.push(path.relative(cwd, seatsFile));
  if (!dispatch) missing.push(path.relative(cwd, dispatchFile));

  const result = auditDispatch({
    openItems: Array.isArray(intake?.open_items) ? intake.open_items : [],
    dispatch: dispatch?.__invalid_json__ ? null : dispatch,
    seats: Array.isArray(registry?.seats) ? registry.seats : [],
    now: new Date().toISOString(),
  });

  return {
    ...result,
    files: {
      open: path.relative(cwd, openFile),
      dispatch: path.relative(cwd, dispatchFile),
      seats: path.relative(cwd, seatsFile),
      missing,
    },
    date,
  };
}

function main(argv) {
  const date = arg(argv, '--date', new Date().toISOString().slice(0, 10));
  const result = check({date, dispatchPath: arg(argv, '--dispatch', null), openPath: arg(argv, '--open', null), seatsPath: arg(argv, '--seats', null)});
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
