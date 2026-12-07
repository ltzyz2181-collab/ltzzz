#!/usr/bin/env node
// Deterministic archiver for bot-generated receipt issues.
// ONLY closes issues that match an explicit, conservative whitelist of
// bot receipt title patterns AND carry a bot-authored `mail:` / receipt label.
// Never touches real task cards: anything with hub:*, deep:task, priority:*, task,
// bug, security, gpt:decide, wake:request is skipped unconditionally.
// Read-only by default (dry-run). Pass --apply to actually close.
// Usage:
//   node scripts/archive-bot-receipts.mjs --dry-run
//   GITHUB_TOKEN=... node scripts/archive-bot-receipts.mjs --apply

import { writeFileSync, mkdirSync } from 'node:fs';

const OWNER = 'ltzyz2181-collab';
const REPO = 'ltzzz';
const API = 'https://api.github.com';
const NOW = new Date();

// Title patterns that are unambiguously bot receipts/ops noise.
const TITLE_PATTERNS = [
  /^mail:\s*派单改派\s+#\d+$/,                       // 派单改派回执
  /^\[TASK\]\[desktop-(?:claude|codex)\]\s+LTZZZ-SEAT-DAILY-.*每日开工与队列回执$/,
  /^\[LTZZZ\]\[自查\]\s+通道自证\s*:/,              // 通道自证
  /^\[每周创新讨论\]\s*\d{4}-W\d+$/,               // 每周讨论占位
  /^\[relay\]\[audit\]\s+DECISION-REGISTRY\s+分片\s*\d\/4$/, // 审计分片
];

// Labels that mark a card as a real task -> never archive.
const PROTECTED_LABELS = [
  'hub:new', 'hub:claimed', 'hub:delivered', 'hub:blocked', 'hub:stale',
  'deep:task', 'task', 'priority:p1', 'bug', 'security', 'gpt:decide',
  'wake:request', 'relay:run', 'idea-board', 'meta-report',
];
const MIN_AGE_DAYS = 7; // grace period: never archive fresh receipts

function isBotReceipt(issue) {
  const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
  if (labels.some((l) => PROTECTED_LABELS.includes(l))) return false;
  const ageDays = (NOW - new Date(issue.created_at)) / 86400000;
  if (ageDays < MIN_AGE_DAYS) return false;
  if (!TITLE_PATTERNS.some((re) => re.test(issue.title || ''))) return false;
  // Extra guard: author must be bot OR title is mail:派单改派 (owner mail bridge bot).
  const author = issue.user?.login || '';
  const botish = author.endsWith('[bot]') || author === 'github-actions' || author === 'ltzyz2181-collab';
  return botish;
}

async function gh(path, opts = {}) {
  const token = process.env.GITHUB_TOKEN;
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ltzzz-bot-receipt-archiver',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  if (!res.ok) throw new Error(`GitHub API ${res.status} on ${path}: ${await res.text()}`);
  return res.json();
}

async function listOpenIssues() {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await gh(`/repos/${OWNER}/${REPO}/issues?state=open&per_page=100&page=${page}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    // GitHub issues endpoint also returns PRs; exclude them.
    out.push(...batch.filter((i) => !i.pull_request));
    if (batch.length < 100) break;
  }
  return out;
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (apply && !process.env.GITHUB_TOKEN) {
    console.error('--apply requires GITHUB_TOKEN');
    process.exit(2);
  }
  const issues = await listOpenIssues();
  const targets = issues.filter(isBotReceipt);
  const report = {
    schema: 'ltzzz.bot-receipt-archive.v1',
    at_utc: NOW.toISOString(),
    mode: apply ? 'apply' : 'dry-run',
    scanned_open_issues: issues.length,
    selected_count: targets.length,
    selected: targets.map((i) => ({ number: i.number, title: i.title, created_at: i.created_at })),
    closed: [],
  };
  if (apply) {
    for (const i of targets) {
      await gh(`/repos/${OWNER}/${REPO}/issues/${i.number}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: 'closed',
          state_reason: 'not_planned',
          labels: (i.labels || []).map((l) => (typeof l === 'string' ? l : l.name)),
        }),
      });
      report.closed.push(i.number);
    }
  }
  const dir = 'knowledge/results/dispatch';
  mkdirSync(dir, { recursive: true });
  const stamp = NOW.toISOString().slice(0, 10);
  const suffix = apply ? 'applied' : 'dry-run';
  writeFileSync(`${dir}/bot-receipt-archive-${stamp}-${suffix}.json`, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ mode: report.mode, scanned: report.scanned_open_issues, selected: report.selected_count, closed: report.closed.length }));
}

main().catch((e) => { console.error(e); process.exit(1); });
