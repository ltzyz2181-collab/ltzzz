#!/usr/bin/env node
// #712：打印「待裁决催办」计划。默认 dry-run：只读 daily JSON 与 tracking，不发邮件、不写 state。
// 需要持久化本轮催办时间时才加 --write-tracking（仍不发信）。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {entriesFromDaily, planNag, slugDecisionId} from './lib/decision-nag.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const value = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : null;
};
const has = (flag) => argv.includes(flag);

const now = value('--now') ? new Date(value('--now')).toISOString() : new Date().toISOString();
const date = now.slice(0, 10);
const dailyPath = path.resolve(root, value('--daily') || path.join('knowledge/results/deep-superagent', `daily-${date}.json`));
const trackingDir = path.resolve(root, value('--tracking-dir') || 'knowledge/results/deep-superagent/decision-tracking');

if (!fs.existsSync(dailyPath)) {
  console.error(`decision_nag_daily_missing:${dailyPath}`);
  process.exit(2);
}

const daily = JSON.parse(fs.readFileSync(dailyPath, 'utf8'));
const tracking = {};
if (fs.existsSync(trackingDir)) {
  for (const name of fs.readdirSync(trackingDir).filter((f) => f.endsWith('.json'))) {
    try {
      const record = JSON.parse(fs.readFileSync(path.join(trackingDir, name), 'utf8'));
      const id = record.decision_id || name.replace(/\.json$/, '');
      tracking[id] = record;
      tracking[name.replace(/\.json$/, '')] = record;
    } catch {
      // 单个 tracking 文件损坏不阻断计划；下次写入会覆盖同一 decision_id。
    }
  }
}

const plan = planNag(entriesFromDaily(daily), now, {tracking});

if (has('--write-tracking')) {
  fs.mkdirSync(trackingDir, {recursive: true});
  for (const bucket of ['digest', 'escalate', 'owner']) {
    for (const entry of plan[bucket]) {
      const record = {
        schema: 'ltzzz.decision-nag.tracking.v1',
        decision_id: entry.decision_id,
        item: entry.item,
        first_seen: entry.first_seen,
        last_nagged_at: now,
        level: bucket,
      };
      fs.writeFileSync(path.join(trackingDir, `${slugDecisionId(entry.decision_id)}.json`), JSON.stringify(record, null, 2) + '\n');
    }
  }
}

if (has('--json')) {
  console.log(JSON.stringify({...plan, daily: path.relative(root, dailyPath), tracking_dir: path.relative(root, trackingDir), write_tracking: has('--write-tracking')}, null, 2));
} else {
  const line = (bucket, label) => `${label} ${plan[bucket].length} 项` + (plan[bucket].length ? '：' + plan[bucket].map((e) => `${e.decision_id}(D+${e.age_days})`).join('、') : '');
  console.log(`裁决催办计划 ${plan.now}（dry-run${has('--write-tracking') ? ' + 写 tracking' : ''}）`);
  console.log(line('silent', '静默'));
  console.log(line('digest', 'D+1 汇总'));
  console.log(line('escalate', 'D+3 升级 [ESCALATE-D3]'));
  console.log(line('owner', 'D+7 交 Owner [OWNER-D7]'));
  if (plan.skipped.resolved.length) console.log(`已裁决出队 ${plan.skipped.resolved.length} 项：${plan.skipped.resolved.join('、')}`);
}
