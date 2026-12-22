#!/usr/bin/env node
/**
 * Slack 只读桥（EXT-SLACK-BRIDGE-20261222）
 *
 * 边界（GPT 批准的范围）：
 *  1. 只读：只调 Slack conversations.history，不发消息、不改消息、不加反应、不进 channel。
 *  2. 只转带 task_id 的消息：没有可识别任务号的一律丢。
 *  3. 过滤隐私/凭据：疑似密钥口令的字段一律打码；高置信密钥整条正文丢弃。
 *  4. 交付物只出 artifact，交奶茶人工贴回，并标 EXTERNAL_AI_UNVERIFIED；绝不自动派单。
 *
 * 不读仓库 Secret，不写仓库任何路径（workflow 里 contents: read）。
 */
import crypto from 'node:crypto';

export const EXTERNAL_MARK = 'EXTERNAL_AI_UNVERIFIED';

// 任务号形态：DSH-SYNC-WRITE-20261222 / AI-HIRE-CREDIT-002 / DB-SMALL-20261222-1 / GH-WORKFLOW-AUTH-20261222
const TASK_ID_RE = /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+){1,4}\b/g;
// task_id=xxx / task_id: xxx 显式写法
const TASK_ID_KV_RE = /\btask[_-]?id\s*[=:：]\s*([A-Za-z0-9][A-Za-z0-9_-]{2,})/gi;

// 高置信密钥：命中则整条正文不进产物
const HARD_SECRET_RES = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b\d{10}:[A-Za-z0-9_-]{35}\b/, // telegram bot token
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JWT
];
// 软匹配：打码后保留上下文
const SOFT_SECRET_RES = [
  /\b(password|passwd|pwd|passphrase)\s*[=:：]\s*\S+/gi,
  /\b(token|secret|api[_-]?key|access[_-]?key|private[_-]?key)\s*[=:：]\s*\S+/gi,
  /\bBearer\s+[A-Za-z0-9._-]{8,}/gi,
  /\b[A-Fa-f0-9]{32,}\b/g, // 长 hex（私钥/哈希/一次性码）
];

function sha8(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 8);
}

/** 抽取消息里的任务号，去重、保序 */
export function extractTaskIds(text) {
  const out = [];
  const push = (t) => {
    const v = String(t).toUpperCase();
    if (!/^[A-Z0-9]/.test(v)) return;
    if (v.length < 6) return;
    if (!out.includes(v)) out.push(v);
  };
  for (const m of text.matchAll(TASK_ID_KV_RE)) push(m[1]);
  for (const m of text.matchAll(TASK_ID_RE)) {
    // 纯日期或纯版本号不算任务号
    if (/^\d{8}$/.test(m[0])) continue;
    if (!/[A-Z]/.test(m[0])) continue;
    push(m[0]);
  }
  return out;
}

export function hasHardSecret(text) {
  return HARD_SECRET_RES.some((re) => re.test(text));
}

export function redactText(text) {
  let s = String(text);
  for (const re of HARD_SECRET_RES) s = s.replace(re, '[REDACTED_SECRET]');
  for (const re of SOFT_SECRET_RES) s = s.replace(re, (m) => {
    const k = m.split(/[=:：]/)[0];
    return `${k}=[REDACTED]`;
  });
  return s;
}

/** 把一条 Slack 消息转成桥产物条目 */
export function toBridgeItem(msg, opts = {}) {
  const maxLen = opts.maxLen ?? 800;
  const raw = String(msg.text ?? slackBlocksText(msg) ?? '').trim();
  if (!raw) return { drop: 'empty' };
  const taskIds = extractTaskIds(raw);
  if (taskIds.length === 0) return { drop: 'no_task_id' };
  if (hasHardSecret(raw)) {
    return {
      item: {
        ts: msg.ts,
        thread_ts: msg.thread_ts ?? null,
        user_hash: msg.user ? sha8(msg.user) : null,
        task_ids: taskIds,
        text: null,
        text_truncated: false,
        redacted: 'dropped_contains_secret',
        external_mark: EXTERNAL_MARK,
      },
    };
  }
  const clean = redactText(raw).replace(/\s+/g, ' ').trim();
  const truncated = clean.length > maxLen;
  return {
    item: {
      ts: msg.ts,
      thread_ts: msg.thread_ts ?? null,
      user_hash: msg.user ? sha8(msg.user) : null,
      task_ids: taskIds,
      text: truncated ? clean.slice(0, maxLen) + '…' : clean,
      text_truncated: truncated,
      redacted: clean.includes('[REDACTED') ? 'field_redacted' : 'none',
      external_mark: EXTERNAL_MARK,
    },
  };
}

function slackBlocksText(msg) {
  if (!Array.isArray(msg.blocks)) return '';
  const parts = [];
  for (const b of msg.blocks) {
    if (b?.text?.text) parts.push(b.text.text);
    for (const f of b?.fields ?? []) if (f?.text) parts.push(f.text);
  }
  return parts.join(' ');
}

/** 主转换：一批消息 -> 桥产物 */
export function buildBridge(messages, meta = {}) {
  const items = [];
  const drops = { empty: 0, no_task_id: 0 };
  for (const m of messages) {
    const r = toBridgeItem(m, meta.opts ?? {});
    if (r.drop) { drops[r.drop] = (drops[r.drop] ?? 0) + 1; continue; }
    items.push(r.item);
  }
  items.sort((a, b) => Number(b.ts) - Number(a.ts));
  return {
    schema: 'ltzzz.slack.bridge/1',
    generated_at: new Date().toISOString(),
    source: { platform: 'slack', channel_id: meta.channelId ?? null, readonly: true, api: 'conversations.history' },
    window: meta.window ?? null,
    counts: {
      fetched: messages.length,
      kept: items.length,
      dropped_no_task_id: drops.no_task_id ?? 0,
      dropped_empty: drops.empty ?? 0,
      dropped_contains_secret: items.filter((i) => i.redacted === 'dropped_contains_secret').length,
    },
    rules: {
      keep: '仅保留含可识别 task_id 的消息',
      drop: '无 task_id / 空正文 丢弃；命中高置信密钥整条正文置 null',
      redact: '口令、token、长 hex、JWT、私钥动作短语打码',
      delivery: `仅 artifact 交付，奶茶人工贴回时须标 ${EXTERNAL_MARK}，禁止自动派单`,
    },
    external_mark: EXTERNAL_MARK,
    items,
  };
}

/** 自检：不碰网络、不碰 token，只验过滤与打码逻辑 */
function selftest() {
  const assert = (cond, name) => {
    if (!cond) { console.error(`FAIL ${name}`); process.exitCode = 1; } else console.log(`ok   ${name}`);
  };
  const msgs = [
    { ts: '1.1', user: 'U1', text: 'need review for DSH-SYNC-WRITE-20261222 please' },
    { ts: '1.2', user: 'U2', text: '随便聊聊，今天天气不错' },
    { ts: '1.3', user: 'U3', text: 'task_id=AI-HIRE-CREDIT-002 复核完了' },
    { ts: '1.4', user: 'U4', text: 'DB-SMALL-20261222-1 token=abcdef123456 and password: hunter2' },
    { ts: '1.5', user: 'U5', text: 'EXT-BRIDGE-20261222 check key sk-abcdefghijklmnopqrstuvwx' },
    { ts: '1.6', user: 'U6', text: '' },
    { ts: '1.7', user: 'U7', text: 'see DSH-CRON-20261222' },
    { ts: '1.8', user: 'U8', text: 'see DSH-CRON-20261222 again' },
  ];
  // 1.8 用来验重复任务号都保留但条目独立
  const b = buildBridge(msgs, { channelId: 'C_TEST' });
  const ids = b.items.map((i) => i.ts);
  assert(b.counts.fetched === 8, 'counts.fetched=8');
  assert(!ids.includes('1.2'), '无 task_id 的消息被丢弃');
  assert(!ids.includes('1.6'), '空正文被丢弃');
  assert(ids.includes('1.1') && ids.includes('1.3') && ids.includes('1.7') && ids.includes('1.8'), '带 task_id 的消息保留');
  assert(b.counts.dropped_no_task_id === 1 && b.counts.dropped_empty === 1, `丢弃计数正确（no_task=${b.counts.dropped_no_task_id} empty=${b.counts.dropped_empty}）`);

  const i11 = b.items.find((i) => i.ts === '1.1');
  assert(i11.task_ids.includes('DSH-SYNC-WRITE-20261222'), '任务号抽取 DSH-SYNC-WRITE-20261222');
  assert(i11.external_mark === EXTERNAL_MARK, '每条都带 EXTERNAL_AI_UNVERIFIED');
  assert(i11.user_hash && i11.user_hash.length === 8 && !String(i11).includes('U1"'), 'user id 哈希化，不出原始 user');

  const i13 = b.items.find((i) => i.ts === '1.3');
  assert(i13.task_ids.includes('AI-HIRE-CREDIT-002'), 'task_id= 写法可识别');

  const i14 = b.items.find((i) => i.ts === '1.4');
  assert(!i14.text.includes('abcdef123456') && !i14.text.includes('hunter2'), 'token/password 打码');
  assert(i14.task_ids.includes('DB-SMALL-20261222-1'), 'DB-SMALL 任务号保留');

  const i15 = b.items.find((i) => i.ts === '1.5');
  assert(i15 && i15.text === null && i15.redacted === 'dropped_contains_secret', '高置信密钥整条正文丢弃');

  assert(!JSON.stringify(b).includes('abcdefghijklmnopqrstuvwx'), '产物里不含原始密钥片段');
  assert(b.items.length === 6, `kept=6（实际 ${b.items.length}）`);
  assert(b.rules.delivery.includes(EXTERNAL_MARK), '交付规则写明人工贴回标记');

  // 负数用例：普通英文清单不应被当任务号
  assert(extractTaskIds('OK THANKS SEE YOU').length === 0, '普通大写单词不误判为任务号');
  assert(extractTaskIds('products.json 2026-12-22').length === 0, '日期不误判');

  console.log(process.exitCode ? 'SELFTEST FAILED' : 'SELFTEST PASSED');
}

async function slackGet(path, token) {
  const res = await fetch(`https://slack.com/api/${path}`, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  const body = await res.json();
  if (!body.ok) throw new Error(`slack ${path} failed: ${body.error ?? 'unknown'}`);
  return body;
}

async function live({ channel, sinceHours, maxMessages, out }) {
  const token = process.env.SLACK_BOT_TOKEN;
  const channelId = channel || process.env.SLACK_CHANNEL_ID;
  if (!token) throw new Error('MISSING_SLACK_BOT_TOKEN'); // 只报名字，不打印值
  if (!channelId) throw new Error('MISSING_SLACK_CHANNEL_ID');
  const oldest = String(Date.now() / 1000 - sinceHours * 3600);
  const body = await slackGet(
    `conversations.history?channel=${encodeURIComponent(channelId)}&limit=${maxMessages}&oldest=${oldest}`,
    token
  );
  // 只要顶层消息，不展开线程、不拉用户资料、不取文件
  const messages = (body.messages ?? []).map((m) => ({ ts: m.ts, thread_ts: m.thread_ts, user: m.user, text: m.text, blocks: m.blocks }));
  const bridge = buildBridge(messages, { channelId, window: { oldest, hours: sinceHours } });
  const fs = await import('node:fs');
  fs.writeFileSync(out, JSON.stringify(bridge, null, 2));
  console.log(`kept=${bridge.counts.kept} fetched=${bridge.counts.fetched} dropped_no_task=${bridge.counts.dropped_no_task_id}`);
}

async function main() {
  const a = process.argv.slice(2);
  const arg = (k, d) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : d;
  };
  if (a.includes('--selftest')) return selftest();
  const out = arg('out', 'slack-bridge.json');
  try {
    await live({
      channel: arg('channel'),
      sinceHours: Number(arg('since-hours', '24')),
      maxMessages: Number(arg('limit', '200')),
      out,
    });
  } catch (e) {
    const fs = await import('node:fs');
    const blocked = {
      schema: 'ltzzz.slack.bridge/1',
      generated_at: new Date().toISOString(),
      status: 'blocked',
      blocked_reason: e.message,
      hint:
        e.message === 'MISSING_SLACK_BOT_TOKEN'
          ? '仓库无 SLACK_BOT_TOKEN（只有变量名，未读值）。需 owner 在仓库 Settings→Secrets 添加后再跑；本桥不代找、不代生成任何 key。'
          : e.message === 'MISSING_SLACK_CHANNEL_ID'
            ? '缺 SLACK_CHANNEL_ID 或 --channel 参数（外部任务频道 id）。'
            : 'Slack API 调用失败，见 blocked_reason。',
      external_mark: EXTERNAL_MARK,
      items: [],
    };
    fs.writeFileSync(out, JSON.stringify(blocked, null, 2));
    console.log(`::warning::Slack 桥未取到数据：${e.message}`);
    process.exit(0); // 明确 blocked 产物，不伪装成功读取
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
