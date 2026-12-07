#!/usr/bin/env node
// 谁停了、为什么停：把「阻塞」拆成可核验的类别，只读产出，不改任何派单状态。
// 规则：一句 status=blocked 不算阻塞；必须有 blocker 理由 + 存在的证据，否则记成 unexplained_stop（要证据或改派）。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SCHEMA = 'ltzzz.task-stop-audit.v1';
export const STOP_CLASSES = Object.freeze([
  'closed',
  'blocked_with_evidence',
  'unexplained_stop',
  'never_claimed',
  'stalled_after_claim',
  'in_flight',
]);

const CLOSED_PHASES = new Set([
  'deployed_with_evidence',
  'independent_draft_review_completed',
  'engineering_delivery_verified_not_deployed',
  'controller_review_record_present',
]);
const STOPPED = /blocked|failed|unknown/i;

// 纯函数：便于单测。exists(p) 可注入，默认读磁盘。
export function classifyStop(task, { boardSeat = null, now = Date.now(), staleHours = 24, exists = null } = {}) {
  const phase = String(task?.phase || '');
  const status = String(boardSeat?.status || '');
  const reason = String(boardSeat?.blocker || boardSeat?.blocker_reason || task?.blocker || task?.blocker_reason || '').trim();
  const evidence = [
    ...(Array.isArray(task?.evidence) ? task.evidence : []),
    boardSeat?.blocker_evidence,
  ].filter((x) => typeof x === 'string' && x.trim());
  const due = Date.parse(task?.due_at || '');
  const hoursLate = Number.isFinite(due) ? Math.round((now - due) / 36e5) : null;
  const hasFile = (p) => (typeof exists === 'function' ? exists(p) : false);

  if (CLOSED_PHASES.has(phase)) {
    return { stop_class: 'closed', reason: '', hours_late: hoursLate, evidence, action: 'none' };
  }
  if (STOPPED.test(phase) || STOPPED.test(status)) {
    const usable = evidence.filter((p) => /^https?:\/\//.test(p) || hasFile(p));
    if (reason && usable.length) {
      return { stop_class: 'blocked_with_evidence', reason, hours_late: hoursLate, evidence: usable, action: '按 reason 复核；外部依赖解除后自动重试' };
    }
    return {
      stop_class: 'unexplained_stop',
      reason: reason || status || phase,
      hours_late: hoursLate,
      evidence,
      action: '没有可核验的阻塞理由：补 reason + 存在的证据，否则直接改派重跑',
    };
  }
  if (phase === 'claim_missing') {
    return { stop_class: 'never_claimed', reason: '', hours_late: hoursLate, evidence, action: '派单侧问题：改派备用席位并叫醒，不计为阻塞' };
  }
  if (hoursLate !== null && hoursLate >= staleHours) {
    return { stop_class: 'stalled_after_claim', reason: '', hours_late: hoursLate, evidence, action: '已认领却超期无产出：叫醒原席位，24h 无回应改派' };
  }
  return { stop_class: 'in_flight', reason: '', hours_late: hoursLate, evidence, action: '未超期，继续观察' };
}

export function summariseStops(items = []) {
  const counts = Object.fromEntries(STOP_CLASSES.map((c) => [c, 0]));
  for (const item of items) counts[item.stop_class] = (counts[item.stop_class] || 0) + 1;
  const byClass = (c) => items.filter((i) => i.stop_class === c);
  return {
    counts,
    unexplained: byClass('unexplained_stop').map((i) => ({ id: i.id, seat: i.seat, reason: i.reason, hours_late: i.hours_late })),
    never_claimed: byClass('never_claimed').map((i) => ({ id: i.id, seat: i.seat, hours_late: i.hours_late })),
    stalled: byClass('stalled_after_claim').map((i) => ({ id: i.id, seat: i.seat, phase: i.phase, hours_late: i.hours_late })),
  };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export function auditFrom(root = process.cwd(), { now = Date.now(), staleHours = 24, date = '' } = {}) {
  const sourceFile = date
    ? 'knowledge/results/dispatch/oversight/' + date + '.json'
    : 'knowledge/results/dispatch/oversight/latest.json';
  const oversight = readJson(path.join(root, sourceFile));
  if (!oversight || !Array.isArray(oversight.tasks)) {
    return { schema: SCHEMA, generated_at_utc: new Date(now).toISOString(), audit_date: date || null, source: sourceFile, status: 'blocked_no_oversight_input', items: [] };
  }
  const boards = new Map();
  const exists = (p) => fs.existsSync(path.join(root, p));
  const items = oversight.tasks.map((task) => {
    const date = String(task.date || '').slice(0, 10);
    if (!boards.has(date)) boards.set(date, readJson(path.join(root, 'knowledge/results/daily-board', date + '.json')));
    const board = boards.get(date);
    const seatId = String(task.assigned_to || '');
    const boardSeat = board && board.seats ? (board.seats[seatId] || board.seats[seatId.replace(/-/g, '_')] || null) : null;
    const verdict = classifyStop(task, { boardSeat, now, staleHours, exists });
    return { id: task.id, seat: seatId, date, phase: task.phase, due_at: task.due_at || null, ...verdict };
  });
  return {
    schema: SCHEMA,
    generated_at_utc: new Date(now).toISOString(),
    stale_hours: staleHours,
    audit_date: date || null,
    source: sourceFile,
    status: 'ok',
    summary: summariseStops(items),
    items,
  };
}

// 从未认领 = 派单侧漏投，不是阻塞。按席位通道补一次叫醒；同一任务只叫一次。
export const WAKE_MAX = 5;
export const WAKE_MAX_LATE_HOURS = 36;

export function pickWakeTargets(items = [], { seatAddress = () => null, alreadyWoken = new Set() } = {}) {
  const candidates = items
    .filter((i) => i.stop_class === 'never_claimed' && Number.isFinite(i.hours_late) && i.hours_late > 0 && i.hours_late <= WAKE_MAX_LATE_HOURS)
    .filter((i) => !alreadyWoken.has(i.id))
    .sort((a, b) => (a.hours_late || 0) - (b.hours_late || 0)); // 最近的逾期优先，陈旧欠单只统计不轰炸
  const newestPerSeat = new Map();
  for (const item of candidates) {
    // 同一席位只叫最新那张，历史欠单不重复轰炸。
    if (!newestPerSeat.has(item.seat)) newestPerSeat.set(item.seat, item);
  }
  return [...newestPerSeat.values()].slice(0, WAKE_MAX).map((item) => {
    const address = seatAddress(item.seat);
    return { ...item, address: address || null, wake: address ? 'queued_card' : 'no_channel' };
  });
}

export function buildWakeCard(item, { seat = 'deep', issueRef = '' } = {}) {
  const body = [
    'seat: ' + seat,
    'to: ' + item.address,
    'subject: [seat:' + item.seat + '] [LTZZZ][叫醒] ' + item.id + ' 超期未认领',
    'dedupe_key: wake-' + item.id,
    '',
    '---',
    '本信由 Deep 自动叫醒（每日巡检）。',
    '',
    '任务 ' + item.id + ' 已超期 ' + item.hours_late + ' 小时仍未认领。这不是阻塞，是没人接。',
    '',
    '请二选一，并在对应 Issue 下留痕：',
    '1. 认领：评论「认领 ' + item.seat + ' <UTC 时间>」，给交付时间；',
    '2. 不接：评论「不接 ' + item.seat + ' <原因>」，由巡检改派备用席位。',
    '',
    '边界：本单不授权资金、退款、签名、钱包操作。',
  ].join('\n');
  return { title: 'mail: [LTZZZ][叫醒] ' + item.id + ' 超期未认领 → ' + item.seat, body, labels: ['mail:send'] };
}

const REPOSITORY = process.env.GITHUB_REPOSITORY || 'ltzyz2181-collab/ltzzz';

async function github(pathname, { token, method = 'GET', body = null } = {}) {
  const res = await fetch('https://api.github.com/repos/' + REPOSITORY + pathname, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'User-Agent': 'ltzzz-stop-audit',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error('github_' + res.status + '_' + pathname);
  return res.status === 204 ? null : res.json();
}

export async function wakeNeverClaimed(result, { cwd = process.cwd(), token = process.env.GITHUB_TOKEN } = {}) {
  const registry = readJson(path.join(cwd, 'config/seat-mail-registry.json'));
  const seatAddress = (seat) => {
    const key = String(seat).replace(/_/g, '-');
    const entry = (registry?.seats || []).find((x) => String(x.id).replace(/_/g, '-') === key);
    return entry?.address || null;
  };
  const open = token ? await github('/issues?state=open&labels=mail%3Asend&per_page=100', { token }) : [];
  const openTitles = (Array.isArray(open) ? open : []).map((i) => String(i.title || ''));
  const alreadyWoken = new Set();
  for (const item of result.items || []) {
    if (openTitles.some((t) => t.includes(item.id))) alreadyWoken.add(item.id);
  }
  const targets = pickWakeTargets(result.items || [], { seatAddress, alreadyWoken });
  const wake = { planned: [], created: [], skipped: [] };
  for (const target of targets) {
    if (!target.address) { wake.planned.push({ id: target.id, seat: target.seat, wake: 'no_channel' }); wake.skipped.push({ id: target.id, seat: target.seat, reason: 'no_channel' }); continue; }
    if (!token) { wake.planned.push({ id: target.id, seat: target.seat, wake: 'dry_run' }); continue; }
    const card = buildWakeCard(target);
    const created = await github('/issues', { token, method: 'POST', body: card });
    wake.planned.push({ id: target.id, seat: target.seat, wake: 'created' });
    wake.created.push({ id: target.id, seat: target.seat, number: created.number });
  }
  return wake;
}

export async function main(argv = process.argv.slice(2), { cwd = process.cwd() } = {}) {
  const flag = (name) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : ''; };
  const auditDate = flag('date');
  const asOf = flag('asof') || (auditDate ? auditDate + 'T23:59:59Z' : '');
  const now = asOf ? Date.parse(asOf) : Date.now();
  const result = auditFrom(cwd, { now, date: auditDate });
  if (result.status === 'ok' && argv.includes('--wake')) {
    result.wake = await wakeNeverClaimed(result, { cwd }).catch((e) => ({ error: String(e?.message || e) }));
  }
  if (argv.includes('--write') && result.status === 'ok') {
    const day = auditDate || new Date().toISOString().slice(0, 10);
    const out = path.join(cwd, 'knowledge/results/patrol', 'stop-audit-' + day + '.json');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', 'utf8');
    result.path = out;
  }
  const s = result.summary || { counts: {} };
  const counts = s.counts || {};
  console.log(
    'task stop audit: ' +
      STOP_CLASSES.map((c) => c + '=' + (counts[c] || 0)).join(' ') +
      ' | 有证据的阻塞 ' + (counts.blocked_with_evidence || 0) +
      '，无证据的"阻塞" ' + (counts.unexplained_stop || 0) +
      '，从未认领 ' + (counts.never_claimed || 0) +
      '，认领后停住 ' + (counts.stalled_after_claim || 0)
  );
  for (const u of s.unexplained || []) console.log('  [无证据] ' + u.id + ' [' + u.seat + '] reason=' + (u.reason || 'none') + ' late=' + u.hours_late + 'h');
  for (const n of s.never_claimed || []) console.log('  [未认领] ' + n.id + ' [' + n.seat + '] late=' + n.hours_late + 'h');
  for (const d of s.stalled || []) console.log('  [停住] ' + d.id + ' [' + d.seat + '] phase=' + d.phase + ' late=' + d.hours_late + 'h');
  if (result.wake) console.log('wake: ' + JSON.stringify(result.wake));
  return result.status === 'ok' ? 0 : 2;
}

const invoked = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invoked === import.meta.url) {
  main().then((code) => { process.exitCode = code; }).catch((e) => { console.error(JSON.stringify({ error: String(e?.message || e) })); process.exitCode = 1; });
}
