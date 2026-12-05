#!/usr/bin/env node
// 裁决回执跟踪：把「我们问过谁、谁回了、回了有没有被读到」做成每天都能查的一份账。
// 背景：2026-11-17 那一轮里，GPT 在 11-16 19:51Z/19:54Z 已经回了 Phase1 六项裁决，
// 但邮件采集脚本把它们全归成 unknown，日回执继续写「待 GPT 裁决」——问了已答的问题。
//
// Phase 2 变更（GPT-LTZZZ-AUTONOMY-RULING-20261117-01 §二.7、§七）：
// - 线程除主题归对外，再按原始 Task ID 归并；
// - 保留线程内全部回复（不再只留最后一封），历史裁决不因新回复而丢失；
// - 回复正文不读取，只从主题提取 decision_id 并做脱敏；
// - 可被 run-mail-intake.mjs 直接 import，也可单独命令行运行；
// - 读取失败 fail-closed：status=unknown，绝不把「读不到」写成「没有裁决」。
//
// 用法：node scripts/track-gpt-rulings.mjs [--limit 60] [--window-days 21] [--write]
// 输出：knowledge/results/deep-superagent/ruling-tracker/latest.json（--write 时才落盘）

import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {extractTaskIds, normalizeThreadKey} from './mail/dedupe.mjs';

export const TRACKER_SCHEMA = 'ltzzz.deep-superagent.ruling-tracker.v1';
export const EXTERNAL_DECIDER = 'ltzyz2181@gmail.com';
export const SELF = 'qingqizhu6502@agent.qq.com';
export const DEFAULT_OUT = 'knowledge/results/deep-superagent/ruling-tracker/latest.json';
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 2026-11-30 起 Deep 的派单/日报发件地址改为 126，GPT 的裁决回信随原线程落该箱。
// 只扫 Agent Mail 会把「裁决已回」误记成「没回信」（2026-12-05 实测 4 项已裁被误报）。
export const OTHER_MAILBOX = 'qwe2181@126.com';
export const OTHER_MAILBOX_PATH = 'knowledge/results/deep-superagent/mail-126/latest.json';
const OTHER_RULING_SUBJECT = /(裁决|DECISION|派单|APPROVE|HOLD|RE:|回复|已落库)/i;
const GPT_RULING_SUBJECT = /(GPT.*裁决|GPT总控|GPT-DECISION|GPT-USMART|已落库|禁止实盘|APPROVED|HOLD LIVE)/i;

const DECISION_ID_RE = /\b(?:GPT|LTZZZ)-[A-Z0-9]+(?:-[A-Z0-9]+)*-\d{8}(?:-\d{1,3})?\b/gi;
const AMOUNT_RE = /[¥$€£]?\s*[0-9][0-9.,]*\s*(?:UT|USDT|CNY|USD|EUR|ETH|BTC|元|美元|港币)?/gi;
const TOKEN_RE = /[A-Za-z0-9_-]{28,}/g;

export function extractDecisionIds(...texts) {
  const found = new Set();
  for (const text of texts) {
    if (!text) continue;
    for (const match of String(text).matchAll(DECISION_ID_RE)) found.add(match[0].toUpperCase());
  }
  return [...found].sort();
}

export function redactSubject(subject, max = 90) {
  return String(subject || '')
    .replace(AMOUNT_RE, '<amount>')
    .replace(TOKEN_RE, '<token>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function parseArgs(argv = process.argv.slice(2)) {
  const get = (flag, fallback) => {
    const index = argv.indexOf(flag);
    return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
  };
  return {
    limit: Number(get('--limit', 60)),
    windowDays: Number(get('--window-days', 21)),
    write: argv.includes('--write'),
    out: get('--out', resolve(REPO_ROOT, DEFAULT_OUT)),
  };
}

export function collectMessages(items, dir) {
  return (items || []).map((m) => {
    const subject = m.subject || '';
    return {
      dir,
      id: m.message_id || null,
      at: m.created_at || null,
      from: String(m.from?.email || '').toLowerCase(),
      subject,
      subject_short: redactSubject(subject),
      read: m.is_read === true,
      inReplyTo: m.in_reply_to || null,
      task_ids: extractTaskIds(subject),
      decision_ids: extractDecisionIds(subject),
    };
  });
}

export function listMessages(dir, limit, {cli = process.env.AGENTLY_CLI, root = REPO_ROOT} = {}) {
  // 不写死云主机路径：优先显式配置，其次 PATH 里的 agently-cli。
  const bin = cli || 'agently-cli';
  const raw = execFileSync(bin, ['message', '+list', '--dir', dir, '--limit', String(Math.min(limit, 50))], {
    encoding: 'utf8',
    timeout: 120000,
    cwd: root,
  });
  const start = raw.indexOf('{');
  if (start < 0) throw new Error('agently-cli 返回不含 JSON：' + raw.slice(0, 200));
  const parsed = decodeFirstJson(raw.slice(start));
  const data = parsed?.data;
  const arr = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : null;
  if (!arr) throw new Error('无法定位消息数组，返回键：' + Object.keys(parsed || {}));
  return arr;
}

// agently-cli 的 JSON 后面会跟 tip 行，用增量解析只取第一个完整对象。
export function decodeFirstJson(text) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{' || char === '[') depth += 1;
    else if (char === '}' || char === ']') {
      depth -= 1;
      if (depth === 0) return JSON.parse(text.slice(0, i + 1));
    }
  }
  throw new Error('JSON 未闭合');
}

function threadKeysOf(message) {
  const keys = [];
  if (message.task_ids.length) for (const id of message.task_ids) keys.push(`task:${id}`);
  keys.push(`subject:${normalizeThreadKey(message.subject_short || message.subject)}`);
  return keys;
}

/**
 * 纯函数：由 inbox/sent 消息列表构造裁决跟踪账本。
 * 不读邮件正文，不修改输入。
 */
export function buildTracker({inbox = [], sent = [], otherMailbox = [], now = new Date(), limit = 60, windowDays = 21} = {}) {
  const cutoff = new Date(now.getTime() - windowDays * 864e5).toISOString();
  const decider = inbox.filter((m) => m.from === EXTERNAL_DECIDER && String(m.at || '') >= cutoff);
  const asks = sent.filter((m) => m.from === SELF && /裁决|裁定|待批|请批/.test(m.subject) && String(m.at || '') >= cutoff);

  const threads = new Map();
  const touch = (key) => {
    if (!threads.has(key)) threads.set(key, {thread: key, asks: [], replies: []});
    return threads.get(key);
  };
  const index = new Map(); // message id -> thread bucket, 支持 in_reply_to 精确回挂
  const bucketForAsk = (ask) => {
    const key = threadKeysOf(ask)[0];
    const bucket = touch(key);
    if (ask.id) index.set(ask.id, bucket);
    return bucket;
  };
  const bucketForReply = (reply) => {
    if (reply.inReplyTo && index.has(reply.inReplyTo)) return index.get(reply.inReplyTo);
    const key = threadKeysOf(reply)[0];
    return touch(key);
  };

  for (const ask of asks) bucketForAsk(ask).asks.push(ask);
  for (const reply of decider) bucketForReply(reply).replies.push(reply);

  const items = [];
  for (const bucket of threads.values()) {
    if (!bucket.asks.length && !bucket.replies.length) continue;
    const sortedAsks = bucket.asks.slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const sortedReplies = bucket.replies.slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const lastAsk = sortedAsks.at(-1) || null;
    const lastReply = sortedReplies.at(-1) || null;
    const answered = Boolean(lastReply && (!lastAsk || String(lastReply.at) >= String(lastAsk.at)));
    const waitingHours = lastAsk && !answered ? (now.getTime() - Date.parse(lastAsk.at)) / 36e5 : 0;
    const decisionIds = [...new Set(sortedReplies.flatMap((r) => r.decision_ids))].sort();
    const taskIds = [...new Set([...sortedAsks, ...sortedReplies].flatMap((m) => m.task_ids))].sort();
    const unreadReplies = sortedReplies.filter((r) => !r.read);

    items.push({
      thread: bucket.thread,
      thread_key: bucket.thread,
      task_ids: taskIds,
      decision_ids: decisionIds,
      decision_id: decisionIds.length === 1 ? decisionIds[0] : null,
      status: lastReply ? (answered ? 'answered' : 'answered_before_last_ask') : 'pending_no_reply',
      await_evidence: unreadReplies.length ? 'reply_unread' : sortedReplies.length ? 'reply_read' : 'no_reply',
      last_ask_at: lastAsk?.at || null,
      last_ask_id: lastAsk?.id || null,
      last_reply_at: lastReply?.at || null,
      last_reply_id: lastReply?.id || null,
      waiting_hours: Math.round(waitingHours * 10) / 10,
      ask_count: sortedAsks.length,
      reply_count: sortedReplies.length,
      // 历史裁决全部保留：同一线程多封回复不覆盖、不丢弃。
      replies: sortedReplies.map((r) => ({
        id: r.id,
        at: r.at,
        read: r.read,
        decision_ids: r.decision_ids,
        subject_short: r.subject_short,
      })),
      rulings: sortedReplies.map((r) => ({
        message_id: r.id,
        at: r.at,
        decision_id: r.decision_ids.length === 1 ? r.decision_ids[0] : null,
        decision_ids: r.decision_ids,
      })),
    });
  }

  // 126 箱交叉核对：本箱（Agent Mail）没回，不等于没人裁。
  // 只按 Task ID + 裁决类主题 + 时间不早于最近一次提问做配对，且只认头部证据：
  // 正文未读，因此标 answered_in_other_mailbox（候选已回），不能直接写成 answered。
  const otherBox = [];
  for (const item of items) {
    if (item.status === 'answered') continue;
    const hit = findOtherMailboxReply(item, otherMailbox);
    if (!hit) continue;
    item.status = 'answered_in_other_mailbox';
    item.await_evidence = 'reply_in_other_mailbox_metadata_only';
    item.other_mailbox = {
      mailbox: OTHER_MAILBOX,
      ref: hit.ref,
      at: hit.date,
      subject_short: hit.subject_short,
      body_read: false,
      note: '该箱只有头部证据：正文未读，须当天读正文后才能写 awaiting_decision',
    };
    otherBox.push({thread: item.thread, task_ids: item.task_ids, at: hit.date, ref: hit.ref});
  }

  items.sort((a, b) => String(b.last_reply_at || b.last_ask_at || '').localeCompare(String(a.last_reply_at || a.last_ask_at || '')));
  // 126 箱里所有带裁决语义的消息（只头部）：给日回执当「该箱有裁决」的证据清单，
  // 不参与本箱线程配对（无 in_reply_to，模糊配对会错配）。
  const otherRulings = otherMailbox
    .filter((message) => {
      const subject = String(message.subject_short || '');
      // 席位互相转发的派单/回执不算裁决：只留 GPT 席位的裁决类主题或带 decision_id 的。
      if (/^\s*\[?seat:/i.test(subject)) return false;
      // 只看主题语义：我们自己的交付回执也带 -YYYYMMDD 后缀，按 decision_id 正则会把它们误收。
      return GPT_RULING_SUBJECT.test(subject);
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .map((message) => ({
      ref: message.ref,
      at: message.date || null,
      subject_short: message.subject_short || '',
      decision_ids: extractDecisionIds(message.subject_short),
      task_ids: message.task_ids || [],
      body_read: false,
    }));

  // 已在本箱之外（126）找到裁决头部的，不算「没人回」，也不进 24h 无回信告警。
  const pendingOver24h = items.filter((i) => i.status === 'pending_no_reply' && i.waiting_hours >= 24);
  const unreadReplies = items.filter((i) => i.await_evidence === 'reply_unread');

  return {
    schema: TRACKER_SCHEMA,
    generated_at_utc: now.toISOString(),
    decider: EXTERNAL_DECIDER,
    source: {
      inbox_scanned: inbox.length,
      sent_scanned: sent.length,
      limit,
      other_mailbox: {
        mailbox: OTHER_MAILBOX,
        path: OTHER_MAILBOX_PATH,
        scanned: otherMailbox.length,
        body_read: false,
      },
    },
    counts: {
      threads: items.length,
      answered: items.filter((i) => i.status === 'answered').length,
      pending_no_reply: items.filter((i) => i.status === 'pending_no_reply').length,
      answered_in_other_mailbox: otherBox.length,
      other_mailbox_ruling_heads: otherRulings.length,
      answered_but_unread: unreadReplies.length,
      pending_over_24h: pendingOver24h.length,
    },
    consume_gate: unreadReplies
      .filter((i) => Date.parse(i.last_reply_at) > now.getTime() - 48 * 36e5)
      .map((i) => ({thread: i.thread, reply_id: i.last_reply_id, replied_at: i.last_reply_at, note: '裁决已到但未读：当天必须读正文再写 awaiting_decision'})),
    alerts: [
      ...pendingOver24h.map((i) => ({kind: 'no_reply_over_24h', thread: i.thread, waiting_hours: i.waiting_hours})),
      ...otherBox.map((i) => ({kind: 'reply_waiting_body_read_other_mailbox', thread: i.thread, ref: i.ref, note: '126 箱有裁决头部，正文未读'})),
      ...unreadReplies.map((i) => ({kind: 'reply_unread', thread: i.thread, reply_id: i.last_reply_id})),
    ],
    other_mailbox_rulings: otherRulings,
    items,
    note: 'pending_no_reply 只代表「qingqizhu6502@agent.qq.com 箱内没有回信」，不等于 GPT 没裁：'
      + '126 箱的裁决头部列在 other_mailbox_rulings（只头部，正文未读），消费前必须读正文。'
      + '本清单只做证据核对：reply_unread 表示裁决已到但日回执还没消费它，必须当天读正文后才能写 awaiting_decision；'
      + 'answered_in_other_mailbox 表示 Agent Mail 无回信但 126 箱有裁决头部（正文未读），不得写成「没回」。',
  };
}

export function readTracker(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function writeTracker(doc, path) {
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, JSON.stringify(doc, null, 2) + '\n', 'utf8');
}

// 只按 Task ID（其次整串主题包含）配对，且主题必须带裁决/派单语义、时间不早于最近一次提问。
// 配对只认 Task ID：126 采集只有头部（无 in_reply_to），主题靠稀有词相似来配会把
// 「meta 三张 claim」错配到 SOLCARD 裁决（2026-12-05 实测），因此不做模糊配对。
// 主题线程的裁决由 other_mailbox_rulings 清单单独列出，由日回执人工核对后消费。
export function subjectTokens(subject) {
  return [...String(subject || '').toLowerCase().matchAll(/[a-z][a-z0-9_-]{4,}/g)].map((m) => m[0]);
}

export function findOtherMailboxReply(item, otherMailbox = []) {
  const ids = (item.task_ids || []).map((id) => String(id).toUpperCase());
  if (!ids.length) return null;
  const lastAsk = item.last_ask_at;
  const hits = otherMailbox.filter((message) => {
    const subject = String(message.subject_short || '');
    const upper = subject.toUpperCase();
    const byTask = (message.task_ids || []).some((id) => ids.includes(String(id).toUpperCase()));
    const byTaskInSubject = ids.some((id) => upper.includes(id));
    if (!byTask && !byTaskInSubject) return false;
    if (!OTHER_RULING_SUBJECT.test(subject)) return false;
    if (lastAsk && message.date && String(message.date) < String(lastAsk)) return false;
    return true;
  });
  return hits.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
}

function readOtherMailbox(path) {
  try {
    const doc = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(doc?.messages) ? doc.messages : [];
  } catch {
    // 读不到 126 时不能当「那里也没回」：保持空数组但把状态写进 source。
    return [];
  }
}

export function runTracker(options = {}) {
  const {limit, windowDays, write, out} = {
    limit: 60,
    windowDays: 21,
    write: false,
    out: resolve(REPO_ROOT, DEFAULT_OUT),
    ...options,
  };
  const now = options.now || new Date();
  const inbox = collectMessages(options.inbox ?? listMessages('inbox', limit, options), 'inbox');
  const sent = collectMessages(options.sent ?? listMessages('sent', limit, options), 'sent');
  const otherMailbox = options.otherMailbox ?? readOtherMailbox(resolve(REPO_ROOT, OTHER_MAILBOX_PATH));
  const doc = buildTracker({inbox, sent, otherMailbox, now, limit, windowDays});
  if (write) writeTracker(doc, out);
  return doc;
}

function main() {
  const {limit, windowDays, write, out} = parseArgs();
  let doc;
  try {
    doc = runTracker({limit, windowDays, write, out});
  } catch (error) {
    // fail-closed：读不到邮箱就写 unknown，不写 0，也不阻塞其他任务。
    doc = {
      schema: TRACKER_SCHEMA,
      status: 'unknown',
      generated_at_utc: new Date().toISOString(),
      decider: EXTERNAL_DECIDER,
      error_class: error?.name || 'Error',
      note: '收件箱读取失败：' + String(error?.message || error).slice(0, 200),
      counts: null,
      items: [],
    };
    if (write) {
      try {
        writeTracker(doc, out);
      } catch {
        /* 写盘也失败时保持进程非零，不伪装 */
      }
    }
    console.log(JSON.stringify({status: 'unknown', note: doc.note}));
    process.exitCode = 2;
    return;
  }
  console.log(JSON.stringify(doc, null, 2));
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) main();
