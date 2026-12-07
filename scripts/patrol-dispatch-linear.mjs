#!/usr/bin/env node
// 每日巡检：Linear 镜像 + 派单回执跟踪 + 备用通道可达性 + 阻塞清单。
// 只读：dispatch-<date>.json、mail-intake latest.json、Issue 公开评论、Linear 镜像文件。
// 不调模型、不发邮件、不改派单状态。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readMirror } from './read-linear-mirror.mjs';
import { classifyItem, fallbackFor, buildBlockers, summarise, SCHEMA } from './lib/patrol-dispatch-linear.mjs';

const REPOSITORY = process.env.GITHUB_REPOSITORY || 'ltzyz2181-collab/ltzzz';
const DISPATCH_DIR = 'knowledge/results/deep-superagent';
const PATROL_DIR = 'knowledge/results/patrol';
const MAIL_INTAKE = 'knowledge/results/deep-superagent/mail-intake/latest.json';
const SEAT_CAP = 'config/seat-channel-capability-20261206.json';

function argValue(argv, name, fallback = null) {
  const index = argv.indexOf('--' + name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function recentDispatchDates(root, today) {
  const dir = path.join(root, DISPATCH_DIR);
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names
    .map(name => /^dispatch-(\d{4}-\d{2}-\d{2})\.json$/.exec(name))
    .filter(Boolean)
    .map(match => match[1])
    .filter(date => date <= today)
    .sort()
    .slice(-3);
}

async function fetchIssue(number, token, clock) {
  if (!token || !Number.isSafeInteger(Number(number))) return null;
  const base = 'https://api.github.com/repos/' + REPOSITORY;
  const headers = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'User-Agent': 'ltzzz-patrol' };
  try {
    const issueRes = await fetch(base + '/issues/' + number, { headers, signal: AbortSignal.timeout(20000) });
    if (!issueRes.ok) return { number, state: 'unknown', comments: [], error: 'http_' + issueRes.status };
    const issue = await issueRes.json();
    const commentsRes = await fetch(base + '/issues/' + number + '/comments?per_page=100', { headers, signal: AbortSignal.timeout(20000) });
    const comments = commentsRes.ok ? await commentsRes.json() : [];
    return {
      number,
      state: issue.state,
      comments: comments.map(c => ({ user: c.user?.login ?? null, body: c.body ?? '', is_bot: Boolean(c.user?.type === 'Bot'), created_at: c.created_at }))
    };
  } catch (error) {
    return { number, state: 'unknown', comments: [], error: 'transport_' + (error?.name || 'error') };
  }
}

export async function runPatrol({ root = process.cwd(), dates = [], now = new Date().toISOString(), token = process.env.GITHUB_TOKEN, fetcher = fetch } = {}) {
  const today = String(now).slice(0, 10);
  const targetDates = dates.length ? dates : recentDispatchDates(root, today);
  const mail = readJson(path.join(root, MAIL_INTAKE));
  const mailItems = Array.isArray(mail?.open_items) ? mail.open_items : [];
  const seatCaps = readJson(path.join(root, SEAT_CAP))?.seats || {};
  const linear = readMirror({ root, now: new Date(now) });

  const reports = [];
  for (const date of targetDates) {
    const dispatch = readJson(path.join(root, DISPATCH_DIR, 'dispatch-' + date + '.json'));
    if (!dispatch) { reports.push({ date, status: 'skipped_no_dispatch_file' }); continue; }
    const items = [];
    for (const entry of dispatch.items || []) {
      const refs = mailItems
        .filter(item => Array.isArray(item?.task_ids) && item.task_ids.includes(entry.task_id))
        .map(item => ({ ref: item.ref ?? null, subject_short: item.subject_short ?? null, self_echo: /\[LTZZZ\]\[派单\]|\[LTZZZ\]\[部署|\[LTZZZ\]日报/.test(String(item.subject_short ?? '')) }));
      const issue = entry.issue ? await fetchIssue(entry.issue, token, now) : null;
      const classified = classifyItem(entry, { now, mailRefs: refs, issue, selfLogin: null });
      classified.fallback = fallbackFor(entry, { seatCapabilities: seatCaps, issue });
      classified.issue_state = issue?.state ?? null;
      items.push(classified);
    }
    const counts = summarise(items);
    const blockers = buildBlockers({ items, linear });
    const deepQueue = summarizeQueue(latestQueueReceipt(root));
    const report = { schema: SCHEMA, date, generated_at_utc: new Date().toISOString(), read_only: true, writes_performed: false, deep_queue: deepQueue, linear_mirror: { status: linear.status, open_count: linear.open_count ?? null, issue_count: linear.issue_count ?? null, age_hours: linear.age_hours ?? null, stale: Boolean(linear.stale) }, counts, items, blockers };
    reports.push(report);

    fs.mkdirSync(path.join(root, PATROL_DIR), { recursive: true });
    fs.writeFileSync(path.join(root, PATROL_DIR, 'dispatch-' + date + '.json'), JSON.stringify(report, null, 2) + '\n');
    const patrolFile = path.join(root, PATROL_DIR, date + '.json');
    const base = readJson(patrolFile) || { schema: 'ltzzz.patrol.v1', date, status: 'ok', blocking_main_pipeline: false, items: [] };
    base.dispatch_tracking = { path: PATH_HINT(date), counts, blockers: blockers.map(b => b.code) };
    base.linear_mirror = report.linear_mirror;
    base.deep_queue = deepQueue;
    fs.writeFileSync(patrolFile, JSON.stringify(base, null, 2) + '\n');
  }

  const blockers = reports.flatMap(report => (report.blockers || []).map(b => ({ date: report.date, ...b })));
  return { schema: 'ltzzz.patrol.dispatch.run.v1', at_utc: new Date().toISOString(), read_only: true, reports, blockers };
}

function latestQueueReceipt(root) {
  const dir = path.join(root, DISPATCH_DIR);
  let best = null;
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return null; }
  for (const name of names) {
    const match = /^queue-(\d+)-attempt-(\d+)\.json$/.exec(name);
    if (!match) continue;
    const key = Number(match[1]) * 10 + Number(match[2]);
    if (!best || key > best.key) best = { key, name };
  }
  return best ? readJson(path.join(dir, best.name)) : null;
}

function summarizeQueue(receipt) {
  if (!receipt) return null;
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const counts = { items: items.length, accepted: 0, deployed: 0, needs_gpt_decision: 0, failed: 0 };
  for (const entry of items) {
    const job = entry.job || {};
    if (job.accepted === true) counts.accepted += 1;
    if (job.deployed === true) counts.deployed += 1;
    if (String(job.status || '').includes('needs_gpt_decision')) counts.needs_gpt_decision += 1;
    else if (String(entry.status || '').includes('fail')) counts.failed += 1;
  }
  return { file: 'queue-' + receipt.run_id + '-attempt-' + receipt.run_attempt + '.json', run_id: receipt.run_id, status: receipt.status, at_utc: receipt.at_utc, counts };
}
function PATH_HINT(date) { return 'knowledge/results/patrol/dispatch-' + date + '.json'; }

function render(result) {
  const lines = ['## 派单回执与通道巡检', ''];
  for (const report of result.reports) {
    if (report.status) { lines.push('- ' + report.date + ': ' + report.status); continue; }
    const c = report.counts;
    if (report.deep_queue) lines.push('  Deep 队列：run ' + report.deep_queue.run_id + '，卡 ' + report.deep_queue.counts.items + '，accepted ' + report.deep_queue.counts.accepted + '，deployed ' + report.deep_queue.counts.deployed + '，待 GPT ' + report.deep_queue.counts.needs_gpt_decision);
    lines.push('- ' + report.date + ': 派出 ' + c.dispatched + '，部署有证据 ' + c.deployed_with_evidence + '，有回执 ' + c.receipt_ack + '，等待中 ' + c.awaiting_reply + '，超时 ' + c.overdue + '，关单无回执 ' + c.closed_without_receipt + '，无回音 ' + c.silent);
    for (const item of report.items) {
      const fb = item.fallback?.recommended_channel ? '→ 改走 ' + item.fallback.recommended_channel : '→ 无可用备用通道';
      lines.push('  - ' + item.seat + ' / ' + item.task_id + ' [' + item.state + ']' + fb);
    }
  }
  if (result.blockers.length) {
    lines.push('', '### 阻塞');
    for (const b of result.blockers) lines.push('- ' + b.code + (b.task_id ? ' ' + b.task_id : '') + (b.seat ? ' (' + b.seat + ')' : '') + ': ' + (b.detail || ''));
  } else {
    lines.push('', '阻塞：无');
  }
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2);
  const dates = argv.reduce((acc, value, index) => (argv[index - 1] === '--date' ? acc.concat(value) : acc), []);
  const result = await runPatrol({ dates, now: argValue(argv, 'now', new Date().toISOString()) });
  const text = render(result);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
  if (result.blockers.some(b => b.code === 'no_verified_alternative_channel')) process.exitCode = 1;
}