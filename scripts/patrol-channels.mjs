// 只读通道巡检：对配置里的健康接口做 GET，不带任何密钥，不写业务数据。
// 结果：required 通道失败 => overall=fail；仅可选通道失败 => degraded；否则 ok。
import fs from 'node:fs';
import path from 'node:path';

export function hostAllowed(url, suffixes) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && suffixes.some(s => u.hostname === s || u.hostname.endsWith('.' + s));
  } catch { return false; }
}

async function probe(ch, cfg, fetchImpl, clock) {
  const base = { name: ch.name, required: ch.required !== false };
  if (!hostAllowed(ch.url, cfg.allowed_host_suffixes || [])) {
    return { ...base, status: 'fail', reason: 'host_not_allowed' };
  }
  let last = { status: 'fail', reason: 'unknown' };
  for (let attempt = 0; attempt <= (cfg.retries ?? 1); attempt++) {
    const t0 = clock();
    try {
      const res = await fetchImpl(ch.url, { signal: AbortSignal.timeout(cfg.timeout_ms ?? 8000), redirect: 'manual' });
      const latency_ms = clock() - t0;
      if (!(res.status >= 200 && res.status < 300)) { last = { status: 'fail', http: res.status, latency_ms, reason: `http_${res.status}` }; continue; }
      if (ch.expect_ok) {
        let body; try { body = await res.json(); } catch { last = { status: 'fail', http: res.status, latency_ms, reason: 'not_json' }; continue; }
        if (!body || body.ok !== true) { last = { status: 'fail', http: res.status, latency_ms, reason: 'ok_not_true' }; continue; }
      }
      return { ...base, status: 'ok', http: res.status, latency_ms };
    } catch (e) {
      last = { status: 'fail', latency_ms: clock() - t0, reason: e && e.name === 'TimeoutError' ? 'timeout' : 'network_error' };
    }
  }
  return { ...base, ...last };
}

export async function runChannels(cfg, { fetchImpl = fetch, clock = Date.now } = {}) {
  const channels = [];
  for (const ch of cfg.channels || []) channels.push(await probe(ch, cfg, fetchImpl, clock));
  const reqFail = channels.some(c => c.required && c.status === 'fail');
  const anyFail = channels.some(c => c.status === 'fail');
  return { overall: reqFail ? 'fail' : anyFail ? 'degraded' : 'ok', channels };
}

export function toMarkdown(day, r) {
  const rows = r.channels.map(c => `| ${c.name} | ${c.required ? '必需' : '可选'} | ${c.status} | ${c.http ?? '-'} | ${c.reason ?? ''} |`);
  return [`# Channel patrol · ${day}`, '', `- overall: **${r.overall}**`, '- mode: read-only GET，无密钥，不读响应正文（只看 ok 字段）', '',
    '| 通道 | 级别 | 状态 | HTTP | 原因 |', '|---|---|---|---|---|', ...rows, ''].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = JSON.parse(fs.readFileSync(process.argv[2] || 'config/patrol-channels.json', 'utf8'));
  const day = new Date().toISOString().slice(0, 10);
  const r = await runChannels(cfg);
  fs.mkdirSync('memory/daily', { recursive: true });
  fs.writeFileSync(path.join('memory/daily', `channels-${day}.json`), JSON.stringify({ day, ...r }, null, 2) + '\n');
  fs.writeFileSync(path.join('memory/daily', `channels-${day}.md`), toMarkdown(day, r));
  console.log(toMarkdown(day, r));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `overall=${r.overall}\n`);
}
