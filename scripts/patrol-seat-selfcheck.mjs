#!/usr/bin/env node
// 席位通道自查：每个未验证席位是否真的能收到派单并回执。
// 只读 Issue 评论；--ensure 时才创建缺失的自查单；--write-config 时仅在拿到证据后升级 proven。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SCHEMA = 'ltzzz.patrol.seat-selfcheck.v1';
export const DEFAULT_DEADLINE = '2026-12-09T04:30:00Z';
const TITLE_PREFIX = '[LTZZZ][\u81ea\u67e5]';

const COMMIT_RE = /(?:\bcommit\b|\bsha\b)\s*[:=：]?\s*`?([0-9a-f]{7,40})`?/i;
const PR_RE = /(?:\bPR\s*#?|pull\/)(\d{1,6})\b/i;

export function deliveryEvidence(text) {
  const s = String(text ?? '');
  const commit = (COMMIT_RE.exec(s) || [])[1] || null;
  const pr = (PR_RE.exec(s) || [])[1] || null;
  return { commit, pr: pr ? Number(pr) : null, has: Boolean(commit || pr) };
}

export function isClaim(text) {
  return /\u8ba4\u9886/.test(String(text ?? ''));
}

export function isSelfComment(text) {
  const s = String(text ?? '');
  return s.includes('[mail-sent]') || s.includes('\u6539\u6d3e\uff08\u90ae\u4ef6\u2192Issue \u901a\u9053\uff09');
}

export function classifySeat({ seat, issue = null, comments = [], now, deadline = DEFAULT_DEADLINE, preProven = false }) {
  const nowMs = Date.parse(String(now ?? ''));
  const due = Date.parse(String(deadline));
  const replies = comments.filter(c => c && !isSelfComment(c.body));
  const claims = replies.filter(c => isClaim(c.body));
  const evidence = replies.map(c => deliveryEvidence(c.body)).find(e => e.has) || null;

  let state;
  if (preProven) state = 'proven';
  else if (!issue) state = 'no_issue';
  else if (evidence && claims.length) state = 'proven';
  else if (evidence) state = 'proven';
  else if (claims.length) state = 'claimed_awaiting_delivery';
  else if (issue.state === 'closed') state = 'closed_without_claim';
  else if (Number.isFinite(due) && Number.isFinite(nowMs) && nowMs > due) state = 'timed_out';
  else state = 'issued_awaiting';

  return {
    seat,
    issue: issue?.number ?? null,
    state,
    claim_count: claims.length,
    evidence,
    deadline,
    timed_out: state === 'timed_out',
  };
}

export function buildSelfcheckReport({ seats = [], now, deadline = DEFAULT_DEADLINE, config = {} } = {}) {
  const items = [];
  for (const seat of seats) {
    const cap = config?.seats?.[seat] || {};
    const target = (cap.selfcheck || []).find(Boolean) || null;
    items.push(classifySeat({ seat, issue: target?.issue ?? null, comments: target?.comments ?? [], now, deadline, preProven: cap.issue_consumer === 'proven' }));
  }
  const counts = { seats: items.length, proven: 0, claimed_awaiting_delivery: 0, issued_awaiting: 0, timed_out: 0, no_issue: 0, closed_without_claim: 0 };
  for (const item of items) if (counts[item.state] !== undefined) counts[item.state] += 1;
  const blockers = items.filter(i => i.timed_out || i.state === 'no_issue' || i.state === 'closed_without_claim')
    .map(i => ({ code: 'seat_channel_unproven', seat: i.seat, state: i.state, issue: i.issue }));
  return { schema: SCHEMA, at_utc: new Date().toISOString(), deadline, counts, items, blockers };
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

async function gh(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'User-Agent': 'ltzzz-selfcheck', ...(options.headers || {}) },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('github_' + res.status);
  return res.json();
}

export async function runSelfcheck({ root = process.cwd(), now = new Date().toISOString(), deadline = DEFAULT_DEADLINE, token = process.env.GITHUB_TOKEN, repository = process.env.GITHUB_REPOSITORY || 'ltzyz2181-collab/ltzzz', ensure = false, writeConfig = false } = {}) {
  const capPath = path.join(root, 'config/seat-channel-capability-20261206.json');
  const config = readJson(capPath) || { seats: {} };
  const seats = Object.keys(config.seats || {});
  const base = 'https://api.github.com/repos/' + repository;

  if (ensure && token) {
    for (const seat of seats) {
      if ((config.seats[seat]?.issue_consumer === 'proven')) continue;
      const existing = config.seats[seat]?.selfcheck?.[0]?.issue?.number;
      if (Number.isSafeInteger(existing)) continue;
      const body = '\u672c\u5355\u662f\u901a\u9053\u81ea\u8bc1\uff0c\u4e0d\u662f\u65b0\u4efb\u52a1\u3002\u4e24\u6b65\u5373\u53ef\uff1a\u8ba4\u9886 + \u4ea4\u4ed8\u8bc1\u636e\uff08commit/PR\uff09\u3002\u622a\u6b62 ' + deadline + '\u3002';
      const created = await gh(base + '/issues', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: TITLE_PREFIX + ' \u901a\u9053\u81ea\u8bc1\uff1a' + seat, body, labels: [] }),
      });
      config.seats[seat] = { ...(config.seats[seat] || {}), selfcheck: [{ issue: { number: created.number, state: created.state }, comments: [] }] };
    }
  }

  // 读取每个席位最近的 issue 与评论
  for (const seat of seats) {
    const refs = config.seats[seat]?.selfcheck;
    if (!Array.isArray(refs) || !refs.length) continue;
    for (const ref of refs) {
      const number = ref?.issue?.number;
      if (!Number.isSafeInteger(number)) continue;
      try {
        const issue = await gh(base + '/issues/' + number, token);
        const comments = await gh(base + '/issues/' + number + '/comments?per_page=100', token);
        ref.issue = { number: issue.number, state: issue.state };
        ref.comments = comments.map(c => ({ user: c.user?.login ?? null, body: c.body ?? '', at: c.created_at }));
      } catch { /* 读不到就保留旧值，不伪造 */ }
    }
  }

  const report = buildSelfcheckReport({ seats, now, deadline, config });

  fs.mkdirSync(path.join(root, 'knowledge/results/patrol'), { recursive: true });
  const day = String(now).slice(0, 10);
  fs.writeFileSync(path.join(root, 'knowledge/results/patrol/selfcheck-' + day + '.json'), JSON.stringify(report, null, 2) + '\n');
  const patrolFile = path.join(root, 'knowledge/results/patrol/' + day + '.json');
  const base0 = readJson(patrolFile) || { schema: 'ltzzz.patrol.v1', date: day, items: [] };
  base0.seat_selfcheck = { path: 'knowledge/results/patrol/selfcheck-' + day + '.json', counts: report.counts, blockers: report.blockers.length };
  fs.writeFileSync(patrolFile, JSON.stringify(base0, null, 2) + '\n');

  if (writeConfig) {
    for (const item of report.items) {
      if (item.state !== 'proven') continue;
      const seat = config.seats[item.seat] = config.seats[item.seat] || {};
      seat.issue_consumer = 'proven';
      seat.evidence = 'selfcheck #' + item.issue + ' commit=' + (item.evidence?.commit || '-') + ' pr=' + (item.evidence?.pr || '-');
    }
    fs.writeFileSync(capPath, JSON.stringify(config, null, 2) + '\n');
  }
  return report;
}

function render(report) {
  const lines = ['## 席位通道自查', ''];
  for (const item of report.items) lines.push('- ' + item.seat + ': ' + item.state + (item.issue ? ' (#' + item.issue + ')' : ''));
  lines.push('', report.blockers.length ? '阻塞：' + report.blockers.map(b => b.seat + '/' + b.state).join('、') : '阻塞：无');
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2);
  const report = await runSelfcheck({ ensure: argv.includes('--ensure'), writeConfig: argv.includes('--write-config'), deadline: (argv[argv.indexOf('--deadline') + 1] || DEFAULT_DEADLINE) });
  const text = render(report);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
  if (report.blockers.length) process.exitCode = 1;
}