#!/usr/bin/env node
// 站点恢复只读探测：只验证域名/TLS 可达与鉴权闸，不发起任何上游模型调用。
// 匿名 GET /v1/budget/state 与匿名 POST /v1/chat/completions 必须返回 401；
// 带 token 时再 GET 预算状态（只读）。回执只记录 HTTP 码、错误码、耗时，
// 不落 token、余额、金额或上游响应正文，也不产生任何付费调用。
//
// 用法：
//   node scripts/relay-readonly-probe.mjs              # 探测并写 knowledge/results/relay-seat/probes/
//   node scripts/relay-readonly-probe.mjs --no-write   # 只探测并打印

import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const SCHEMA = 'ltzzz.relay.readonly-probe.v1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BASE_URL = 'https://relay.ltzzz.com/v1';

async function timed(fetchImpl, url, options = {}) {
  const started = Date.now();
  try {
    const response = await fetchImpl(url, {...options, signal: AbortSignal.timeout(15000)});
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return {http: response.status, ok: Boolean(response.ok), body, duration_ms: Date.now() - started};
  } catch (error) {
    return {
      http: null,
      ok: false,
      body: null,
      error: String(error?.name || 'fetch_error').slice(0, 40),
      duration_ms: Date.now() - started,
    };
  }
}

// Worker 的错误体是 {error: {code}}；兼容旧的平铺 {code} 便于旧回执读取。
const codeOf = (result) => {
  const code = result?.body?.error?.code ?? result?.body?.code;
  return typeof code === 'string' ? code.slice(0, 80) : null;
};

export async function probeReadonly({
  baseUrl = process.env.LTZZZ_RELAY_PROXY_URL || DEFAULT_BASE_URL,
  token = process.env.RELAY_PROXY_ACCESS_TOKEN || '',
  fetchImpl = globalThis.fetch,
  now = new Date(),
} = {}) {
  const base = String(baseUrl).replace(/\/+$/, '');
  // 匿名请求只到鉴权闸；worker 在鉴权处返回 401，不会进入预算预留或上游调用。
  const anonState = await timed(fetchImpl, `${base}/budget/state`, {
    method: 'GET',
    headers: {accept: 'application/json'},
  });
  const anonChat = await timed(fetchImpl, `${base}/chat/completions`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({model: 'gpt-6.1-sol', messages: [{role: 'user', content: 'readonly probe'}]}),
  });
  const authState = token
    ? await timed(fetchImpl, `${base}/budget/state`, {
      method: 'GET',
      // worker.mjs authorized() 只认 x-ltzzz-seat-token；Bearer 会被当成匿名 401。
      headers: {accept: 'application/json', 'x-ltzzz-seat-token': token},
    })
    : {http: null, ok: false, body: null, duration_ms: null, skipped: true};

  const checks = [
    {
      name: 'anonymous_budget_state_auth_gate',
      ok: anonState.http === 401 && codeOf(anonState) === 'proxy_unauthorized',
      http: anonState.http,
      code: codeOf(anonState),
      duration_ms: anonState.duration_ms,
      note: '匿名 GET /v1/budget/state 必须是 401 proxy_unauthorized（只到鉴权闸）',
    },
    {
      name: 'anonymous_chat_auth_gate',
      ok: anonChat.http === 401 && codeOf(anonChat) === 'proxy_unauthorized',
      http: anonChat.http,
      code: codeOf(anonChat),
      duration_ms: anonChat.duration_ms,
      note: '匿名 POST /v1/chat/completions 在鉴权处被拒，未发生上游调用',
    },
  ];
  if (token) {
    checks.push({
      name: 'authenticated_budget_state_readonly',
      ok: authState.http === 200 && authState.body?.ok === true,
      http: authState.http,
      code: codeOf(authState),
      duration_ms: authState.duration_ms,
      note: '带 token GET /v1/budget/state 200，只读预算状态',
    });
  } else {
    checks.push({
      name: 'authenticated_budget_state_readonly',
      skipped: true,
      ok: null,
      http: null,
      code: null,
      duration_ms: null,
      note: '未提供 RELAY_PROXY_ACCESS_TOKEN，跳过带鉴权只读检查',
    });
  }

  const required = checks.filter((check) => !check.skipped);
  const verdict = required.every((check) => check.ok) ? 'up' : 'unreachable';
  return {
    schema: SCHEMA,
    at: now.toISOString(),
    target: base,
    checks,
    verdict,
    paid_calls: 0,
    upstream_calls: 0,
    model_calls: 0,
    secrets_included: false,
    token_used: Boolean(token),
  };
}

const toPosix = (value) => String(value).split(path.sep).join('/');

export function writeProbeReceipt(report, {root = ROOT, now = new Date(report?.at || Date.now())} = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const dir = path.join(root, 'knowledge/results/relay-seat/probes');
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, `readonly-${stamp}.json`);
  const latest = path.join(dir, 'latest.json');
  const text = `${JSON.stringify(report, null, 1)}\n`;
  fs.writeFileSync(file, text);
  fs.writeFileSync(latest, text);
  return {file: toPosix(path.relative(root, file)), latest: toPosix(path.relative(root, latest))};
}

async function main(argv = process.argv.slice(2)) {
  const get = (flag) => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : null;
  };
  const baseUrl = get('--base-url');
  const report = await probeReadonly({
    ...(baseUrl ? {baseUrl} : {}),
    now: new Date(),
  });
  if (!argv.includes('--no-write')) {
    const files = writeProbeReceipt(report);
    console.error(`[relay-readonly-probe] wrote ${files.file} and ${files.latest}`);
  }
  process.stdout.write(`${JSON.stringify(report, null, 1)}\n`);
  // 只有全部必需检查通过才 0；unreachable 必须让定时任务变红，不能静默。
  process.exitCode = report.verdict === 'up' ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main();
}
