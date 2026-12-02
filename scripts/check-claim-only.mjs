#!/usr/bin/env node
// 只读检查：ops/dispatch/inbox 下代落库的票，声明 missing_body: true 且超过 24h 未补正文的判红。
// 千问只有对话、无仓库写权限、无独立邮箱；诉求由 Deep 代落库，缺正文必须显式标记并限时补齐。
// 用法：
//   node scripts/check-claim-only.mjs [--root <dir>] [--inbox <dir>] [--now <ISO>] [--max-age-hours <n>]
// 退出码：0 = 无超期缺正文票；1 = 有。
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const SCHEMA = 'ltzzz.claim-only-check.v1';
export const VIOLATION = 'missing_body_overdue';
export const MAX_AGE_HOURS = 24;
export const TICKET_RE = /^[A-Z0-9][A-Z0-9-]*-R[0-9]+$/i;

export function parseTicket(text) {
  const fields = {};
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*?)\s*$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (!(key in fields)) fields[key] = match[2];
  }
  return fields;
}

function truthy(value) {
  return /^(true|yes|1)$/i.test(String(value ?? '').trim());
}

function listMarkdown(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listMarkdown(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(full);
  }
  return out;
}

export function classifyTicket(fields, {now = new Date().toISOString(), maxAgeHours = MAX_AGE_HOURS} = {}) {
  const ticket = String(fields.ticket ?? '').trim();
  if (!TICKET_RE.test(ticket)) return null;
  const missingBody = truthy(fields.missing_body);
  const filled = Boolean(String(fields.body_filled_at ?? '').trim());
  const reportedRaw = String(fields.reported_at ?? '').trim();
  const reportedMs = reportedRaw ? Date.parse(reportedRaw) : Number.NaN;
  const base = {
    ticket,
    reported_at: reportedRaw || null,
    missing_body: missingBody,
    body_filled_at: String(fields.body_filled_at ?? '').trim() || null,
  };
  if (!missingBody || filled) return {...base, state: 'complete', age_hours: null};
  if (!Number.isFinite(reportedMs)) return {...base, state: 'missing_reported_at', age_hours: null};
  const ageHours = (Date.parse(now) - reportedMs) / 3600000;
  const rounded = Math.round(ageHours * 10) / 10;
  if (ageHours > maxAgeHours) return {...base, state: 'missing_body_overdue', age_hours: rounded};
  return {...base, state: 'missing_body_open', age_hours: rounded};
}

export function checkClaimOnly({root = process.cwd(), inbox = null, now = new Date().toISOString(), maxAgeHours = MAX_AGE_HOURS} = {}) {
  const inboxDir = path.resolve(root, inbox || path.join('ops/dispatch/inbox'));
  const files = listMarkdown(inboxDir);
  const tickets = [];
  const violations = [];
  for (const file of files) {
    const fields = parseTicket(fs.readFileSync(file, 'utf8'));
    const info = classifyTicket(fields, {now, maxAgeHours});
    if (!info) continue;
    const entry = {file: path.relative(root, file), ...info};
    tickets.push(entry);
    if (entry.state === 'missing_body_overdue') violations.push({...entry, code: VIOLATION});
    if (entry.state === 'missing_reported_at') violations.push({...entry, code: 'missing_reported_at'});
  }
  const ok = violations.length === 0;
  return {
    schema: SCHEMA,
    ok,
    status: ok ? (tickets.length === 0 ? 'no_tickets' : 'pass') : VIOLATION,
    ...(ok ? {} : {violation: VIOLATION}),
    now,
    max_age_hours: maxAgeHours,
    inbox: path.relative(root, inboxDir) || '.',
    tickets,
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
  const maxAgeRaw = values(argv, '--max-age-hours').at(-1);
  const report = checkClaimOnly({
    root: values(argv, '--root').at(-1) || process.cwd(),
    inbox: values(argv, '--inbox').at(-1) || null,
    now: values(argv, '--now').at(-1) || new Date().toISOString(),
    ...(maxAgeRaw ? {maxAgeHours: Number(maxAgeRaw)} : {}),
  });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
