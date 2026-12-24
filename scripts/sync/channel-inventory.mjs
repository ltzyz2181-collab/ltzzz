#!/usr/bin/env node
/**
 * DSH 通道数据盘点（只读）
 * 作用：把各通道在仓库里的"落点文件"逐个数一遍，给出 最近一次数据时间 / 距今小时 / 判定。
 * 边界：只读文件与 git log；不写仓库、不读凭据、不联网、不发消息。
 * 判定：fresh（在阈值内）/ stale（超阈值）/ missing（文件不在）/ manual（无自动落点，需人工或外部查询）
 * 任务号：DSH-SYNC-20261222
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const MANIFEST = [
  { id: 'github-queue', name: 'GitHub 任务队列（task-hub）', path: 'knowledge/results/task-hub/latest.json', maxAgeH: 6, kind: 'file', stamp: ['generated_at', 'generated_at_utc', 'at'] },
  { id: 'blocks-cards', name: 'BLOCKS 阻塞卡', path: 'knowledge/results/deep-superagent/autonomy', maxAgeH: 30, kind: 'dir' },
  { id: 'deep-dispatch', name: 'Deep 派单卡', path: 'ops/deep-superagent/tasks', maxAgeH: 30, kind: 'dir' },
  { id: 'daily-board', name: '每日看板', path: 'knowledge/results/daily-board', maxAgeH: 30, kind: 'dirNewest', pattern: /^\d{4}-\d{2}-\d{2}\.json$/ },
  { id: 'linear-mirror', name: 'Linear 镜像', path: 'ops/dispatch/inbox/gpt/linear-board-latest.json', maxAgeH: 36, kind: 'file', stamp: ['read_finished_at_utc', 'generated_at', 'at'] },
  { id: 'mail-intake', name: '邮件摄入（统一待办）', path: 'knowledge/results/deep-superagent/mail-intake/latest.json', maxAgeH: 8, kind: 'file', stamp: ['generated_at', 'generated_at_utc', 'at'] },
  { id: 'mail-fullbox', name: 'Gmail 全箱采集', path: 'knowledge/results/deep-superagent/mail-fullbox/latest.json', maxAgeH: 30, kind: 'file', stamp: ['generated_at', 'generated_at_utc', 'at'] },
  { id: 'mail-126', name: '126 收件箱（Deep 派单箱）', path: 'knowledge/results/deep-superagent/mail-126/latest.json', maxAgeH: 30, kind: 'file', stamp: ['generated_at', 'generated_at_utc', 'at'] },
  { id: 'ruling-tracker', name: 'GPT 裁决跟踪', path: 'knowledge/results/deep-superagent/ruling-tracker/latest.json', maxAgeH: 8, kind: 'file', stamp: ['generated_at', 'generated_at_utc', 'at'] },
  { id: 'dsh-triage', name: 'DSH 云端分流结果（落盘）', path: 'knowledge/results/dsh/triage', maxAgeH: 30, kind: 'dirNewest', pattern: /^\d{4}-\d{2}-\d{2}\.json$/ },
  { id: 'seat-mail-registry', name: '席位邮箱登记表', path: 'config/seat-mail-registry.json', maxAgeH: 720, kind: 'file', stamp: ['generated_at', 'updated_at'] },
  { id: 'wecom-gateway', name: '企业微信网关回执', path: 'knowledge/results/wecom-gateway', maxAgeH: 168, kind: 'dir', note: '网关 /health 只能在跑网关的机器上查，仓库只有历史回执' },
  { id: 'ops-ledger', name: '运营/奶茶台账（autoloop 回执）', path: 'knowledge/results/autoloop', maxAgeH: 72, kind: 'dir' },
  { id: 'notion', name: 'Notion 分流通达库', path: null, maxAgeH: null, kind: 'none', note: '仓库无落点：巡检规范要求读 NOTION_DISPATCH_DB_ID，但没有采集器写入仓库' },
  { id: 'slack', name: 'Slack', path: null, maxAgeH: null, kind: 'none', note: '只读桥已部署（slack-bridge-readonly.yml，artifact slack-bridge）：缺 SLACK_BOT_TOKEN，尚无数据' },
];

function gitLastIso(p) {
  try {
    const out = execSync(`git log -1 --format=%cI -- "${p}"`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return out || null;
  } catch { return null; }
}

function readJsonSafe(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function firstStamp(obj, keys) {
  if (!obj || !keys) return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

function newestInDir(dir, pattern) {
  let best = null;
  try {
    for (const f of fs.readdirSync(dir)) {
      if (pattern && !pattern.test(f)) continue;
      const st = fs.statSync(path.join(dir, f));
      if (!best || st.mtimeMs > best.mtimeMs) best = { file: f, mtimeMs: st.mtimeMs };
    }
  } catch { return null; }
  return best;
}

const rows = [];
for (const m of MANIFEST) {
  const row = { id: m.id, name: m.name, path: m.path, kind: m.kind, note: m.note || null };
  if (m.kind === 'none') {
    Object.assign(row, { exists: false, last_seen: null, age_hours: null, verdict: 'manual', why: '无自动落点（人工/外部工具查询）' });
    rows.push(row); continue;
  }
  const abs = m.path;
  const exists = fs.existsSync(abs);
  row.exists = exists;
  if (!exists) {
    Object.assign(row, { last_seen: null, age_hours: null, verdict: 'missing', why: '文件/目录不在' });
    rows.push(row); continue;
  }
  let stamp = null;
  let source = null;
  if (m.kind === 'file') {
    stamp = firstStamp(readJsonSafe(abs), m.stamp);
    source = stamp ? `field:${m.stamp.find(k => readJsonSafe(abs)?.[k])}` : null;
  }
  if (!stamp) {
    if (m.kind === 'dirNewest') {
      // checkout 后 mtime 全被刷成拉取时间，按 mtime 排序无意义：直接取文件名最大的日期文件
      let newest = null;
      try {
        for (const f of fs.readdirSync(abs)) if (m.pattern.test(f) && (!newest || f > newest)) newest = f;
      } catch { newest = null; }
      if (newest) {
        const d = (newest.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1];
        stamp = d ? `${d}T00:00:00Z` : null;
        source = d ? `newest_file_date:${newest}` : null;
      }
    } else if (m.kind === 'dir') {
      // CI 里 checkout 会把 mtime 刷成拉取时间，因此在 Actions 环境优先用 git 提交时间
      const g = gitLastIso(abs);
      if (g) { stamp = g; source = 'git_last_commit'; }
      else {
        const n = newestInDir(abs, null);
        if (n) { stamp = new Date(n.mtimeMs).toISOString(); source = `newest_mtime:${n.file}`; }
      }
    }
  }
  if (!stamp) { stamp = gitLastIso(abs); source = stamp ? 'git_last_commit' : null; }
  const t = stamp ? Date.parse(stamp) : NaN;
  const ageH = Number.isFinite(t) ? Math.round(((Date.now() - t) / 36e5) * 10) / 10 : null;
  const verdict = ageH === null ? 'unknown' : (m.maxAgeH != null && ageH <= m.maxAgeH ? 'fresh' : 'stale');
  Object.assign(row, { last_seen: Number.isFinite(t) ? new Date(t).toISOString() : null, age_hours: ageH, max_age_hours: m.maxAgeH, verdict, source, why: verdict === 'fresh' ? '在阈值内' : verdict === 'stale' ? '超阈值' : '无法判定时间' });
  rows.push(row);
}

const out = {
  schema: 'ltzzz.channel-inventory/1',
  task_id: 'DSH-SYNC-20261222',
  generated_at_utc: new Date().toISOString(),
  mode: 'read-only',
  secrets_touched: false,
  summary: {
    total: rows.length,
    fresh: rows.filter(r => r.verdict === 'fresh').length,
    stale: rows.filter(r => r.verdict === 'stale').length,
    missing: rows.filter(r => r.verdict === 'missing').length,
    manual: rows.filter(r => r.verdict === 'manual').length,
    unknown: rows.filter(r => r.verdict === 'unknown').length,
  },
  channels: rows,
};

const outPath = process.argv[2] || 'channel-inventory.json';
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));

const pad = (s, n) => String(s ?? '').padEnd(n).slice(0, n);
console.log(pad('通道', 26) + pad('判定', 8) + pad('距今h', 8) + '最近数据');
for (const r of rows) console.log(pad(r.id, 26) + pad(r.verdict, 8) + pad(r.age_hours ?? '-', 8) + (r.last_seen || r.note || '-'));
console.log(`\nsummary ${JSON.stringify(out.summary)} -> ${outPath}`);

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = ['## DSH 通道数据盘点（只读）', '', '| 通道 | 判定 | 距今(h) | 最近数据 | 落点 |', '|---|---|---|---|---|',
    ...rows.map(r => `| ${r.id} | ${r.verdict} | ${r.age_hours ?? '-'} | ${r.last_seen || r.note || '-'} | \`${r.path || '-'}\` |`),
    '', `summary: ${JSON.stringify(out.summary)}`];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}
