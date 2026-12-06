#!/usr/bin/env node
// dispatch-<date>.json 的唯一代码生产者。
//
// 背景（#865 / LTZZZ-DEEP-DAILY-DISPATCH-GAP-20261205）：
// 覆盖率闸 scripts/check-dispatch-coverage.mjs 读
// knowledge/results/deep-superagent/dispatch-<date>.json，但每日流水线从未写过它，
// 只有人手补写时才偶尔出现。闸的绿不绿取决于有没有人手动补，而不是当天是否真的派了单。
//
// 本生产者只从「真实派单证据」生成 items：
//   1. Task Hub issue 编号：每日席位卡由 scripts/dispatch-daily.mjs --apply 创建，
//      本脚本再用 GitHub API 回读该 issue 的 created_at / 标题 / 正文，确认真实存在且
//      确实是当天的派单。channel = task_hub_issue，附 issue_number + issue_url。
//   2. 已核验的 issue 快照（--verified，供离线回填/测试）：每个对象都是 GitHub API
//      原样返回的 issue；脚本仍校验 created_at 的 UTC 日期必须等于 --date。
//
// 明令禁止：编造 message_id、把「计划要派」写成「已派」、用空 items 加豁免理由蒙混。
// 如果当天没有可核验的派单证据，只写 items=[]，让覆盖率闸照常判红。
//
// 幂等：同日重复运行只增不删；已存在的 task_id 一律保留原条目（含人工补写）。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DEFAULT_LEASE_HOURS} from './lib/task-hub.mjs';
import {isActionable} from './lib/dispatch-coverage.mjs';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA = 'ltzzz.dispatch.v1';
export const LEDGER_DIR = 'knowledge/results/deep-superagent';
export const REPOSITORY = 'ltzyz2181-collab/ltzzz';
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const readJson = (file, fallback = null) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};

// 按行解析「### 标题」段，直到下一个 ### 标题或文末。
// 不用正则的 \s*$ 做结束条件：多行模式下它会在标题行末就命中，导致整段变空。
const section = (body, heading) => {
  const lines = String(body || '').split(/\r?\n/);
  let captured = null;
  for (const line of lines) {
    const hit = /^###\s*(.+?)\s*$/.exec(line);
    if (captured !== null) {
      if (hit) break;
      captured.push(line);
    } else if (hit && hit[1] === heading) {
      captured = [];
    }
  }
  return captured === null ? '' : captured.join('\n').trim();
};

const oneLine = (value, max = 400) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

const normalizeKey = (value) => String(value || '').trim().toLowerCase().replace(/[_\s]+/g, '-');

// Task Hub 用连字符席位名（desktop-claude），席位邮件注册表用下划线 id（desktop_claude）。
// 覆盖率闸按注册表 id 精确比对，所以这里必须先映射到注册表 id，否则会误报 unknown_seat。
export function canonicalSeatId(seat, seats = []) {
  const key = normalizeKey(seat);
  if (!key) return null;
  for (const entry of seats) {
    if (normalizeKey(entry?.id) === key) return entry.id;
  }
  return null;
}

export function issueTaskId(issue, fallback = null) {
  return section(issue?.body, 'Task ID') || fallback || null;
}

// 只接受 GitHub API 原样返回的 issue；字段缺失时宁可不写，也不猜。
export function toDispatchItem({issue, seat, date, seats, leaseHours = DEFAULT_LEASE_HOURS}) {
  if (!issue || !Number.isInteger(Number(issue.number)) || Number(issue.number) <= 0) return {skipped: 'issue_number_missing'};
  const createdAt = String(issue.created_at || '');
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return {skipped: 'issue_created_at_missing'};
  if (new Date(createdMs).toISOString().slice(0, 10) !== date) return {skipped: 'issue_not_dispatched_on_date'};
  const canonical = canonicalSeatId(seat || section(issue.body, '执行席'), seats);
  if (!canonical) return {skipped: 'seat_not_registered'};
  const taskId = issueTaskId(issue) || `TASK-HUB-ISSUE-${issue.number}`;
  const goal = section(issue.body, '目标');
  const acceptance = section(issue.body, '验收标准');
  return {
    item: {
      task_id: taskId,
      seat: canonical,
      deliverable: oneLine(goal) || `按 Task Hub issue #${issue.number} 的卡面目标交付`,
      acceptance: oneLine(acceptance) || `在 issue #${issue.number} 留下带证据的回执`,
      deadline: new Date(createdMs + leaseHours * 3600 * 1000).toISOString(),
      channel: 'task_hub_issue',
      issue_number: Number(issue.number),
      issue_url: String(issue.html_url || `https://github.com/${REPOSITORY}/issues/${issue.number}`),
      dispatched_at_utc: new Date(createdMs).toISOString(),
      status: 'dispatched',
      evidence: 'github_issue_readback',
    },
  };
}

// 合并顺序：已有条目（人工补写优先）→ 旧台账快照 → 本次新证据。同 task_id 只保留第一条。
export function mergeItems({existing = [], previous = [], incoming = []}) {
  const byId = new Map();
  const order = [];
  for (const item of [...existing, ...previous, ...incoming]) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.task_id || '');
    if (!key) continue;
    if (byId.has(key)) continue;
    byId.set(key, item);
    order.push(key);
  }
  return order.map((key) => byId.get(key));
}

export function buildLedger({date, existing = null, previous = null, incoming = [], actionableItems = null, producer = 'scripts/record-dispatch-ledger.mjs'}) {
  if (!DATE_RE.test(String(date || ''))) throw new Error('invalid_ledger_date');
  const base = existing && typeof existing === 'object' ? existing : {};
  const prior = previous && typeof previous === 'object' ? previous : {};
  const items = mergeItems({
    existing: Array.isArray(base.items) ? base.items : [],
    previous: Array.isArray(prior.items) ? prior.items : [],
    incoming,
  });
  const seatReplies = Array.isArray(base.seat_replies) ? base.seat_replies : (Array.isArray(prior.seat_replies) ? prior.seat_replies : []);
  const notDispatched = Array.isArray(base.not_dispatched) ? base.not_dispatched : (Array.isArray(prior.not_dispatched) ? prior.not_dispatched : []);
  const dispatchedAt = base.dispatched_at_utc
    || prior.dispatched_at_utc
    || items.map((item) => item.dispatched_at_utc).filter(Boolean).sort()[0]
    || null;
  const note = base.dispatch_scope_note
    || prior.dispatch_scope_note
    || '只登记能从 Task Hub issue 回读核验的真实派单；没有可核验证据时不写占位条目，交给覆盖率闸判红。';
  const ledger = {
    ...prior,
    ...base,
    schema: SCHEMA,
    date,
    dispatched_at_utc: dispatchedAt,
    source: base.source || prior.source || 'task_hub_issue_dispatch',
    producer,
    items,
    seat_replies: seatReplies,
    not_dispatched: notDispatched,
    dispatch_scope_note: note,
    counts: {
      // 人工/既有回执的 actionable 计数优先保留，避免用今天的 intake 改写历史台账。
      actionable_items: base.counts?.actionable_items ?? prior.counts?.actionable_items ?? actionableItems ?? null,
      dispatch_items: items.length,
      seat_replies: seatReplies.length,
    },
  };
  if (!ledger.dispatched_at_utc) delete ledger.dispatched_at_utc;
  return ledger;
}

export function countActionable(root) {
  const intake = readJson(path.join(root, 'knowledge/results/deep-superagent/mail-intake/latest.json'), null);
  if (!intake || !Array.isArray(intake.open_items)) return null;
  return intake.open_items.filter(isActionable).length;
}

export function loadSeats(root) {
  const registry = readJson(path.join(root, 'config/seat-mail-registry.json'), null);
  return Array.isArray(registry?.seats) ? registry.seats : [];
}

async function fetchIssue({number, fetcher = fetch, token, repository = REPOSITORY}) {
  const url = `https://api.github.com/repos/${repository}/issues/${number}`;
  const response = await fetcher(url, {
    headers: {
      accept: 'application/vnd.github+json',
      ...(token ? {authorization: `Bearer ${token}`} : {}),
      'user-agent': 'ltzzz-record-dispatch-ledger',
    },
  });
  if (!response.ok) throw new Error(`issue_readback_failed:${number}:${response.status}`);
  return response.json();
}

export async function recordDispatchLedger({
  root = REPO_ROOT,
  date,
  issues = null,
  verified = null,
  issueNumbers = [],
  mergeFrom = null,
  actionableItems = null,
  fetcher = fetch,
  token = process.env.GITHUB_TOKEN || process.env.LTZZZ_AGENT_TOKEN || '',
  repository = REPOSITORY,
  apply = false,
} = {}) {
  if (!DATE_RE.test(String(date || ''))) throw new Error('invalid_ledger_date');
  const seats = loadSeats(root);
  const dispatch = issues && typeof issues === 'object' ? issues : null;

  // 先把「声称被派发」的 issue 号收集起来；只认 created/already_exists 且有编号的卡。
  const candidates = [];
  for (const card of dispatch?.cards || []) {
    if (!['created', 'already_exists'].includes(card?.status)) continue;
    if (!card?.number) continue;
    candidates.push({number: Number(card.number), seat: card.seat || null});
  }
  for (const number of issueNumbers) candidates.push({number: Number(number), seat: null});

  const verifiedById = new Map();
  for (const issue of Array.isArray(verified?.issues) ? verified.issues : Array.isArray(verified) ? verified : []) {
    if (issue?.number) verifiedById.set(Number(issue.number), issue);
  }

  const readIssues = new Map();
  for (const candidate of candidates) {
    if (!Number.isInteger(candidate.number) || candidate.number <= 0) continue;
    let issue = verifiedById.get(candidate.number);
    if (!issue) {
      if (!token) throw new Error('github_token_required_for_issue_readback');
      issue = await fetchIssue({number: candidate.number, fetcher, token, repository});
    }
    readIssues.set(candidate.number, {issue, seat: candidate.seat});
  }

  const incoming = [];
  const skipped = [];
  for (const {issue, seat} of readIssues.values()) {
    const result = toDispatchItem({issue, seat, date, seats});
    if (result.item) incoming.push(result.item);
    else skipped.push({issue_number: issue?.number ?? null, reason: result.skipped});
  }

  const file = path.join(root, LEDGER_DIR, `dispatch-${date}.json`);
  const existing = readJson(file, null);
  // 工作区可能落后于 origin/main；--merge-from 传入推送前从 origin/main 取到的旧台账，
  // 保证并发/人工补写的条目不会被本 run 覆盖（只增不删）。
  const previous = mergeFrom ? readJson(mergeFrom, null) : null;
  const ledger = buildLedger({date, existing, previous, incoming, actionableItems: actionableItems ?? countActionable(root)});

  const changed = JSON.stringify(existing) !== JSON.stringify(ledger);
  if (apply && (changed || !existing)) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, JSON.stringify(ledger, null, 1) + '\n');
  }
  return {
    status: !existing ? 'created' : changed ? 'updated' : 'unchanged',
    file: path.relative(root, file).replace(/\\/g, '/'),
    items: ledger.items.length,
    incoming: incoming.length,
    skipped,
    applied: Boolean(apply && (changed || !existing)),
    ledger,
  };
}

function arg(argv, name, fallback = null) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

function args(argv, name) {
  return argv.reduce((acc, value, i) => (value === name && argv[i + 1] ? acc.concat(argv[i + 1]) : acc), []);
}

export async function main(argv = process.argv.slice(2), {root = REPO_ROOT, env = process.env} = {}) {
  const date = arg(argv, '--date', new Date().toISOString().slice(0, 10));
  const issuesFile = arg(argv, '--issues');
  const verifiedFile = arg(argv, '--verified');
  const mergeFrom = arg(argv, '--merge-from');
  const apply = argv.includes('--apply');
  const result = await recordDispatchLedger({
    root,
    date,
    issues: issuesFile ? readJson(issuesFile, null) : null,
    verified: verifiedFile ? readJson(verifiedFile, null) : null,
    issueNumbers: args(argv, '--issue-number'),
    mergeFrom,
    actionableItems: arg(argv, '--actionable-count') !== null ? Number(arg(argv, '--actionable-count')) : null,
    token: env.GITHUB_TOKEN || env.LTZZZ_AGENT_TOKEN || '',
    apply,
  });
  process.stdout.write(JSON.stringify({
    status: result.status,
    file: result.file,
    items: result.items,
    incoming: result.incoming,
    skipped: result.skipped,
    applied: result.applied,
  }, null, 1) + '\n');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    process.stderr.write(`[record-dispatch-ledger] ${String(error?.message || error).slice(0, 300)}\n`);
    process.exitCode = 2;
  });
}
