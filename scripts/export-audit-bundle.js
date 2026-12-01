#!/usr/bin/env node
// 兼容入口：2026-12-01 之前 Deep 自动合并的 47 行 stub 只做 fixtures 哈希、
// source_sha 写死 "unavailable"，且在 "type":"module" 包里用了 require()，实际跑不起来。
// 现在统一转发到 scripts/agent-delivery-audit.mjs（schema + CLI + 离线 verifier）。
//
//   node scripts/export-audit-bundle.js                # 等价于 export --fixture complete
//   node scripts/export-audit-bundle.js verify --bundle <file>
//
// 不再写 output/；默认产物落 knowledge/results/agent-delivery-audit/。
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cli = path.join(here, 'agent-delivery-audit.mjs');
const args = process.argv.slice(2);

if (!args.length) {
  args.push('export', '--fixture', 'complete', '--out',
    path.join(root, 'knowledge', 'results', 'agent-delivery-audit', 'audit-bundle.json'));
}

const result = spawnSync(process.execPath, [cli, ...args], {stdio: 'inherit'});
process.exit(result.status ?? 1);
