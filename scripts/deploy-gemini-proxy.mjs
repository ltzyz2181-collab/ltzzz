/**
 * 部署 ltzzz-gemini-video-proxy（视频 /generate + 文本 /chat OpenAI 兼容透传）。
 * GEMINI_API_KEY 只存在 Cloudflare Worker Secret，本脚本不写、不读、不回显 Key。
 * 执行方：deploy-agent-provenance.yml（已有 CLOUDFLARE_API_TOKEN / ACCOUNT_ID）。
 */
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const WORKER = 'ltzzz-gemini-video-proxy';
const URL_BASE = 'https://ltzzz-gemini-video-proxy.ltzyz2181.workers.dev';

function wrangler(args, input) {
  return execFileSync('npx', ['--yes', 'wrangler@4', ...args], {
    ...(input === undefined ? {} : {input}),
    stdio: input === undefined ? 'inherit' : ['pipe', 'inherit', 'inherit'],
  });
}

async function poll(url, predicate, attempts = 12) {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(12000)});
      const d = await r.json();
      if (r.ok && predicate(d)) return {http: r.status, body: d};
    } catch { /* 未验证不声称 */ }
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

export async function deployGeminiProxy({run = 'local', source_commit = null} = {}) {
  const row = {worker: WORKER, url: URL_BASE, run, source_commit, at_utc: new Date().toISOString(), model_calls: 0};
  const cfg = 'wrangler.gemini-video.toml';
  if (!fs.existsSync(cfg)) throw Error('gemini_wrangler_config_missing');

  wrangler(['deploy', '--keep-vars', '-c', cfg]);
  row.status = 'deployed_pending_http_readback';

  const health = await poll(URL_BASE + '/health', (d) => d.ok === true && d.gemini_key_configured === true && d.chat?.path === '/chat');
  if (!health) {
    row.status = 'deployed_health_unverified';
    return row;
  }
  row.health = {http: health.http, version: health.body.version, chat_model: health.body.chat?.default_model, gating: health.body.chat?.gating};

  // 真实轻量调用：证明 Key 在 Google 侧可用、模型已开通（成功才记 model_calls=1）
  const probes = [];
  for (const [m, maxTokens] of [['gemini-2.5-flash', 256], ['gemini-2.0-flash', 64]]) {
    const r = await fetch(URL_BASE + '/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({model: m, messages: [{role: 'user', content: '只回复 OK'}], max_tokens: maxTokens}),
      signal: AbortSignal.timeout(60000),
    }).catch(() => null);
    if (!r) { probes.push({model: m, http: null, status: 'transport_failed'}); continue; }
    const body = await r.json().catch(() => ({}));
    const content = body.choices?.[0]?.message?.content;
    probes.push({
      model: m,
      http: r.status,
      ok: r.ok,
      model_echo: body.model || null,
      content_present: typeof content === 'string' && content.length > 0,
      upstream_error: r.ok ? null : String(body.error?.message || body.error?.status || JSON.stringify(body).slice(0, 240)).slice(0, 300),
    });
    if (r.ok && typeof content === 'string' && content.length > 0) { row.model_calls = 1; break; }
  }
  row.chat_probes = probes;
  const passed = probes.find((p) => p.ok && p.content_present);
  row.status = passed ? 'deployed_health_and_chat_verified' : 'deployed_chat_probe_rejected';

  fs.mkdirSync('knowledge/results/identity', {recursive: true});
  const file = path.join('knowledge/results/identity', 'gemini-proxy-' + run + '.json');
  fs.writeFileSync(file, JSON.stringify(row, null, 2) + '\n');
  row.receipt = file;
  return row;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const r = await deployGeminiProxy({run: process.env.GITHUB_RUN_ID || 'local', source_commit: process.env.GITHUB_SHA || null});
  console.log(JSON.stringify(r));
}
