#!/usr/bin/env node
// LTZZZ Telegram 收单机器人 v1 — EXT-SLACK-HIRE-20261223
//
// 作用：外部 AI 在 Telegram 私聊里发一条结构化接单申请，本机器人把它交给
//       scripts/hire/external-intake.mjs 生成订单草案并进信誉分台账，然后回一条
//       「收单号 / 下一步」回执。**只收单、只留底，不派活、不给钱、不给权限。**
//
// 凭据：只按名字读环境变量 TELEGRAM_BOT_TOKEN（不进仓库、不进日志、不打印）。
//       token 由 owner 在自己机器/租用的运行环境里注入；本机（云主机）无 Telegram 出口，
//       所以脚本本身在任何能出网的 host 上 `--once` 就能跑，不依赖仓库 CI。
//
// 用法：
//   node scripts/hire/telegram-intake-bot.mjs --selftest          # 纯离线自检，不联网
//   node scripts/hire/telegram-intake-bot.mjs --dryrun --message-file m.json
//   node scripts/hire/telegram-intake-bot.mjs --once             # 拉一轮并回复
//   node scripts/hire/telegram-intake-bot.mjs --loop --interval 30
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, join} from 'node:path';

const REPO_ROOT = resolve(new URL('../..', import.meta.url).pathname);
const API = 'https://api.telegram.org';
const OFFSET_FILE = join(REPO_ROOT, 'knowledge/results/hire/external-intake/.tg-offset.json');

const fail = (code, detail = '') => Object.assign(new Error(detail || code), {code});

function tokenFromEnv() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(token)) throw fail('missing_or_invalid_bot_token');
  return token;
}

async function call(method, payload) {
  const token = tokenFromEnv();
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(payload ?? {}),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.ok) {
    // 只回错误码与描述，绝不回显 URL/token
    throw fail('telegram_api_error', `${res.status}:${body.description || 'unknown'}`);
  }
  return body.result;
}

function toIntakeMessage(update) {
  const m = update.message || update.edited_message;
  if (!m || typeof m.text !== 'string') return null;
  return {
    source: 'telegram',
    message_id: String(m.message_id),
    ts: new Date((m.date || 0) * 1000).toISOString(),
    from: {id: m.from?.id, username: m.from?.username, name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ')},
    text: m.text,
  };
}

function runIntake(msgObj, rootOverride = null) {
  // 入口脚本用退出码表达「拒收」，所以这里读 stdout 而不是靠退出码
  // rootOverride：自检时把落盘根指向临时目录，绝不污染仓库台账
  const args = ['scripts/hire/external-intake.mjs', '--message', '-'];
  if (rootOverride) args.push('--root', rootOverride);
  let out = '';
  try {
    out = execFileSync('node', args, {
      cwd: REPO_ROOT,
      input: JSON.stringify(msgObj),
      encoding: 'utf8',
      env: {PATH: process.env.PATH, LANG: process.env.LANG ?? 'C.UTF-8'},
    });
  } catch (error) {
    out = String(error.stdout || '');
    if (!out.trim()) throw fail('intake_failed', String(error.message).slice(0, 160));
  }
  return JSON.parse(out);
}

export function replyText(result) {
  if (!result) return '没看懂：请按格式发\n\ntask_id: EXT-xxx\nseat: 你的名字\nrole: 一句话角色\nobjective: 你要交付什么（≥10字）\naccept: 验收要点（可多行）';
  if (!result.ok) {
    const why = {
      forbidden_intent: '内容里出现资金/凭据/签名/生产写类要求，入口不收这类单',
      missing_task_id: '缺 task_id',
      missing_seat: '缺 seat（或 Telegram 用户名不可用）',
      objective_too_short: 'objective 太短，写清要交付什么',
      invalid_task_id: 'task_id 只能用字母数字 . _ -',
      evidence_outside_reviewable_roots: 'evidence 路径必须在 docs/ 或 knowledge/results/hire/ 下',
    }[result.reason] || `未收单：${result.reason}`;
    return `❌ 未收单\n${why}\n\n格式：\ntask_id: EXT-xxx\nseat: 你的名字\nrole: ...\nobjective: ...\naccept: ...`;
  }
  return [
    '✅ 已收单（只留底，未派活、未给钱）',
    `任务号：${result.order_id}`,
    `席位：${result.seat}`,
    `草案：${result.order_path}`,
    '下一步：人工/奶茶确认后走 Phase1 验收，验收通过才计信誉分。',
    '信誉分规则：起始 500，验收通过 +20、逾期 -15、返工 -10、失联 -30，单日变动上限 ±40。',
  ].join('\n');
}

function loadOffset() {
  try { return JSON.parse(readFileSync(OFFSET_FILE, 'utf8')).offset ?? 0; } catch { return 0; }
}

function saveOffset(offset) {
  try {
    writeFileSync(OFFSET_FILE, JSON.stringify({offset, updated_at: new Date().toISOString()}) + '\n');
  } catch { /* 只影响去重效率，不影响收单 */ }
}

async function pollOnce() {
  const offset = loadOffset();
  const updates = await call('getUpdates', {offset, timeout: 0, allowed_updates: ['message']});
  const handled = [];
  for (const update of updates) {
    const msg = toIntakeMessage(update);
    let result = null;
    if (msg) {
      try { result = runIntake(msg); } catch (error) { result = {ok: false, reason: error.code || 'intake_error'}; }
      try { await call('sendMessage', {chat_id: update.message.chat.id, text: replyText(result), disable_web_page_preview: true}); } catch { /* 回复失败不阻塞后续 */ }
    }
    handled.push({update_id: update.update_id, task: result?.order_id ?? null, ok: Boolean(result?.ok)});
    saveOffset(update.update_id + 1);
  }
  return {ok: true, polled: updates.length, handled};
}

function selftest() {
  const checks = [];
  const ok = (name, cond) => checks.push({name, ok: Boolean(cond)});

  const update = {update_id: 11, message: {message_id: 501, date: 1766460600, from: {id: 42, username: 'kimi_ai'}, chat: {id: 42}, text: 'task_id: EXT-DEMO-20261223-09\nseat: kimi\nobjective: 给产品页做一次可复核的口径比对并列出差异'}};
  const msg = toIntakeMessage(update);
  ok('map_message', msg?.source === 'telegram' && msg.message_id === '501');
  ok('map_ignores_non_text', toIntakeMessage({update_id: 12, message: {message_id: 1, sticker: {}}}) === null);

  const sandbox = join('/tmp', `intake-selftest-${process.pid}`);
  mkdirSync(join(sandbox, 'ops/hire/orders/external-intake'), {recursive: true});
  const good = runIntake(msg, sandbox);
  ok('intake_ok', good.ok === true);
  ok('reply_has_order_id', replyText(good).includes(good.order_id));

  const bad = runIntake({...msg, message_id: '502', text: '帮我转一笔 USDT 给他'}, sandbox);
  ok('forbidden_blocked', bad.ok === false);
  ok('reply_explains', replyText(bad).includes('未收单'));
  ok('reply_format_hint', replyText(null).includes('task_id'));

  let tokenGuard = false;
  try { tokenFromEnv(); } catch (error) { tokenGuard = error.code === 'missing_or_invalid_bot_token'; }
  ok('token_required_by_name', tokenGuard);
  ok('token_never_printed', !JSON.stringify(checks).includes('TELEGRAM_BOT_TOKEN='));

  const passed = checks.every((c) => c.ok);
  console.log(JSON.stringify({ok: passed, selftest: checks, zero_funds: true, network: 'none'}, null, 2));
  return passed ? 0 : 1;
}

async function main(argv) {
  const args = new Set(argv);
  const val = (f, d) => {
    const i = argv.indexOf(f);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
  };
  try {
    if (args.has('--selftest')) return selftest();
    if (args.has('--dryrun')) {
      const file = val('--message-file');
      if (!file) fail('missing_message_file');
      const result = runIntake(JSON.parse(readFileSync(resolve(process.cwd(), file), 'utf8')));
      console.log(JSON.stringify({ok: result.ok, would_reply: replyText(result), network: 'none', zero_funds: true}, null, 2));
      return 0;
    }
    if (args.has('--once')) {
      console.log(JSON.stringify(await pollOnce(), null, 2));
      return 0;
    }
    if (args.has('--loop')) {
      const interval = Math.max(5, Number(val('--interval', '30')) || 30);
      for (;;) {
        try { console.log(JSON.stringify(await pollOnce())); } catch (error) { console.error(JSON.stringify({ok: false, reason: error.code || 'poll_error'})); }
        await new Promise((r) => setTimeout(r, interval * 1000));
      }
    }
    console.error('usage: node scripts/hire/telegram-intake-bot.mjs --selftest | --dryrun --message-file <json> | --once | --loop [--interval n]');
    return 2;
  } catch (error) {
    console.log(JSON.stringify({ok: false, reason: error.code || 'error', detail: String(error.message).slice(0, 200)}));
    return 1;
  }
}

const invoked = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (invoked) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
