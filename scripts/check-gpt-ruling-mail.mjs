// owner 2026-11-17 要求：每日巡检要主动报「今天有没有收到 GPT 裁决回信」。
// 本脚本只读 Agent Mail 收件箱并落一份状态文件，不发送、不回复、不改任何任务状态。
// 读不到邮箱时必须记 unknown，不得默认成"没收到"。
import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {redactSubject} from './track-gpt-rulings.mjs';

const run = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 不写死云主机路径：优先显式配置，其次该主机上已知的全局安装位置，最后交给 PATH。
const CLI = process.env.AGENTLY_CLI
  || (fs.existsSync('/home/user/.npm-global/bin/agently-cli') ? '/home/user/.npm-global/bin/agently-cli' : 'agently-cli');
const GPT_SENDER = 'ltzyz2181@gmail.com';
// 主题关键词。
const RULING = /(裁决|ruling|disposition|keep_blocked|return_for_revision|needs_decision|approve_in_scope|conditional_approve|已落库)/i;
// 主题前缀。GPT 总控席的派单/口径修正回信常写成「Re: [GPT总控派单] …」「Re: [LTZZZ][GPT总控派单] …」，
// 主题里不含上面的裁决词；只按关键词过滤会把这类真回信漏成「今日未见裁决回信」，
// 这正是 owner 明令禁止的「邮件没收到」错误口径（2026-11-23 实测漏 3 封）。
const REPLY_PREFIX = /^(?:(?:re|回复|答复|回覆)\s*[：:]\s*)+/i;
export function isRulingMessage(message) {
  const subject = (message?.subject || '').trim();
  return RULING.test(subject) || REPLY_PREFIX.test(subject);
}
const OUT = path.join(REPO_ROOT, 'knowledge/results/deep-superagent/gpt-ruling-mail/latest.json');
// 2026-11-30 起 GPT 的裁决回信落到 Deep 的 126 箱；只扫 Agent Mail 会误报「今日未见裁决回信」。
const NET126 = path.join(REPO_ROOT, 'knowledge/results/deep-superagent/mail-126/latest.json');
const SCHEMA = 'ltzzz.gpt-ruling-mail.v1';

function shanghaiDate(iso) {
  return new Date(iso).toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
}

async function inbox(limit = 50) {
  const {stdout} = await run(CLI, ['message', '+list', '--dir', 'inbox', '--limit', String(limit)], {timeout: 60000, maxBuffer: 8 << 20});
  const text = stdout.slice(0, stdout.lastIndexOf('}') + 1);
  const parsed = JSON.parse(text);
  const payload = parsed?.data?.data;
  if (!Array.isArray(payload)) throw new Error('agent_mail_inbox_shape_invalid');
  return payload;
}

export function summarize(messages, now = new Date()) {
  const today = now.toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
  const gpt = messages.filter(m => (m.from?.email || '').toLowerCase() === GPT_SENDER);
  const rulings = gpt.filter(isRulingMessage);
  const last = rulings.slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0] || null;
  const todayRulings = rulings.filter(m => shanghaiDate(m.created_at || '') === today);
  const matchedBy = {keyword: 0, reply_prefix: 0};
  for (const m of todayRulings) {
    if (RULING.test((m.subject || '').trim())) matchedBy.keyword += 1;
    else matchedBy.reply_prefix += 1;
  }
  const daysSince = last ? Math.round((now - new Date(last.created_at)) / 86400000) : null;
  return {
    date: today,
    received: todayRulings.length > 0,
    today_count: todayRulings.length,
    matched_by: matchedBy,
    last_received_at_utc: last?.created_at ?? null,
    last_message_id: last?.message_id ?? null,
    last_subject: last ? redactSubject(last.subject, 90) : null,
    days_since_last_ruling: daysSince,
    severity: todayRulings.length > 0 ? 'ok' : daysSince !== null && daysSince >= 1 ? 'owner_attention' : 'unknown',
    note: todayRulings.length > 0
      ? `今日收到 ${todayRulings.length} 封 GPT 裁决类回信（主题关键词 ${matchedBy.keyword} / 回复前缀 ${matchedBy.reply_prefix}）`
      : last
        ? `今日未见 GPT 裁决回信；最近一封在 ${shanghaiDate(last.created_at)}，距今 ${daysSince} 天`
        : '窗口内没有任何 GPT 裁决回信'
  };
}

// 126 采集产物只有头部：发件域是 gmail.com 的按裁决席出站地址计（其余域不算裁决）。
export function net126AsMessages(doc) {
  return (doc?.messages || [])
    .filter((message) => String(message.from_domain || '').toLowerCase() === 'gmail.com')
    .map((message) => ({
      created_at: message.date,
      subject: message.subject_short,
      message_id: message.ref,
      from: {email: GPT_SENDER},
      source: 'net126_pop3',
    }));
}

function readNet126() {
  try {
    return JSON.parse(fs.readFileSync(NET126, 'utf8'));
  } catch (error) {
    return {status: 'missing', messages: [], error: String(error.message).slice(0, 160)};
  }
}

// 两箱合并：任一箱读到今天的裁决就算收到；两箱都读不到才 unknown。
export function combine(primary, secondary) {
  const okPrimary = primary?.status === 'ok';
  const okSecondary = secondary?.status === 'ok';
  if (!okPrimary && !okSecondary) {
    return {
      status: 'unknown',
      received: 'unknown',
      severity: 'unknown',
      today_count: null,
      note: '两个箱子都读不到：' + [primary?.note, secondary?.note].filter(Boolean).join(' / '),
    };
  }
  const todayCount = (primary?.today_count || 0) + (secondary?.today_count || 0);
  const lasts = [primary?.last_received_at_utc, secondary?.last_received_at_utc].filter(Boolean).sort();
  const last = lasts.at(-1) || null;
  const daysSince = last ? Math.round((Date.now() - new Date(last)) / 86400000) : null;
  return {
    status: 'ok',
    received: todayCount > 0,
    today_count: todayCount,
    matched_by: {
      keyword: (primary?.matched_by?.keyword || 0) + (secondary?.matched_by?.keyword || 0),
      reply_prefix: (primary?.matched_by?.reply_prefix || 0) + (secondary?.matched_by?.reply_prefix || 0),
    },
    last_received_at_utc: last,
    last_message_id: last === primary?.last_received_at_utc ? primary?.last_message_id : secondary?.last_message_id,
    last_subject: last === primary?.last_received_at_utc ? primary?.last_subject : secondary?.last_subject,
    days_since_last_ruling: daysSince,
    severity: todayCount > 0 ? 'ok' : 'owner_attention',
    note: `两箱合并：Agent Mail 今日 ${primary?.today_count || 0} 封、126 箱今日 ${secondary?.today_count || 0} 封裁决类回信`
      + '（126 只读头部，正文需另读）',
  };
}

async function main() {
  const now = new Date();
  const net126Doc = readNet126();
  const net126 = net126Doc.status === 'ok'
    ? {status: 'ok', ...summarize(net126AsMessages(net126Doc), now)}
    : {status: net126Doc.status || 'missing', note: `126 采集产物不可用：${net126Doc.error || net126Doc.status}`};
  let primary;
  let record;
  try {
    primary = {status: 'ok', ...summarize(await inbox(), now)};
    record = {
      schema: SCHEMA,
      model_calls: 0,
      paid: false,
      generated_at_utc: now.toISOString(),
      source: 'agent_mail_inbox+net126_pop3',
      sources: {
        agent_mail: {status: primary.status, today_count: primary.today_count},
        net126: {status: net126.status, scanned: (net126Doc.messages || []).length, body_read: false},
      },
      ...combine(primary, net126),
    };
  } catch (error) {
    primary = {status: 'unknown', note: 'Agent Mail 收件箱读取失败：' + String(error.message).slice(0, 200)};
    record = {
      schema: SCHEMA,
      model_calls: 0,
      paid: false,
      generated_at_utc: now.toISOString(),
      source: 'agent_mail_inbox+net126_pop3',
      sources: {
        agent_mail: {status: 'unknown', error: primary.note},
        net126: {status: net126.status, scanned: (net126Doc.messages || []).length, body_read: false},
      },
      ...combine(primary, net126),
    };
  }
  const dir = path.dirname(OUT);
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(OUT, JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify({status: record.status, received: record.received, days_since_last_ruling: record.days_since_last_ruling, note: record.note}));
  if (record.status !== 'ok') process.exitCode = 2;
}

if (process.argv[1] && process.argv[1].endsWith('check-gpt-ruling-mail.mjs')) main();
