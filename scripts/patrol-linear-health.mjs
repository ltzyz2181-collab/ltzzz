import fs from 'node:fs';
import {probeLinearChannel} from './lib/patrol-linear-health.mjs';

/**
 * 用法：
 *   node scripts/patrol-linear-health.mjs [out.json]
 *
 * 只读探测 Linear；缺 key / 401 / GraphQL 错误都写成结构化记录，
 * 进程仍返回 0，让 patrol 先把当日记录落盘，再由单独的 gate 步骤判红。
 */
const out = process.argv[2] || null;
const key = process.env.LINEAR_API_KEY;

probeLinearChannel({key})
  .then((record) => {
    const text = JSON.stringify(record, null, 2) + '\n';
    if (out) fs.writeFileSync(out, text, 'utf8');
    else process.stdout.write(text);
    console.log(JSON.stringify({
      channel: record.channel,
      ok: record.ok,
      status: record.status,
      http: record.http,
      writes_performed: record.writes_performed,
      out,
    }));
    process.exit(0);
  })
  .catch((e) => {
    console.error(JSON.stringify({error: String(e?.message || e)}));
    process.exit(1);
  });
