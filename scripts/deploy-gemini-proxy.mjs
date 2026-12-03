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

  // 真实一次轻量调用，证明 Key 在 Google 侧可用、模型已开通（本探针会计 1 次模型调用）
  const probe = await fetch(URL_BASE + '/chat', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({model: 'gemini-2.5-flash', messages: [{role: 'user', content: '只回复 OK'}], max_tokens: 16}),
    signal: AbortSignal.timeout(60000),
  }).catch(() => null);
  if (!probe) { row.status = 'deployed_chat_probe_transport_failed'; return row; }
  const probeBody = await probe.json().catch(() => ({}));
  row.chat_probe = {http: probe.status, ok: probe.ok, model: probeBody.model || null, content_present: typeof probeBody.choices?.[0]?.message?.content === 'string'};
  row.model_calls = probe.ok && row.chat_probe.content_present ? 1 : 0;
  row.status = probe.ok && row.chat_probe.content_present ? 'deployed_health_and_chat_verified' : 'deployed_chat_probe_rejected_' + probe.status;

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
