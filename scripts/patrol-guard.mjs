// 防重复：当天巡检已成功完成（巡检文件存在 且 通道报告 overall=ok）则跳过。
// 手动触发(workflow_dispatch)永不跳过。只读本地文件，不联网。
import fs from 'node:fs';
import path from 'node:path';

export function shouldSkip({ day, dir = 'memory/daily', event = 'schedule', exists = fs.existsSync, read = p => fs.readFileSync(p, 'utf8') }) {
  if (event === 'workflow_dispatch') return { skip: false, reason: 'manual_run' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { skip: false, reason: 'bad_day' };
  const patrol = path.join(dir, `patrol-${day}.md`);
  const ch = path.join(dir, `channels-${day}.json`);
  if (!exists(patrol)) return { skip: false, reason: 'no_patrol_file' };
  if (!exists(ch)) return { skip: false, reason: 'no_channels_report' };
  try {
    const j = JSON.parse(read(ch));
    return j && j.overall === 'ok' ? { skip: true, reason: 'done_today_ok' } : { skip: false, reason: `channels_${j && j.overall}` };
  } catch { return { skip: false, reason: 'channels_unreadable' }; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const day = new Date().toISOString().slice(0, 10);
  const r = shouldSkip({ day, event: process.env.GITHUB_EVENT_NAME || 'schedule' });
  console.log(`patrol-guard: skip=${r.skip} reason=${r.reason}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `skip=${r.skip}\n`);
}
