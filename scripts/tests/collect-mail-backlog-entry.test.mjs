import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

// 回归：入口守卫曾写成 `file://${process.argv[1]}`，在含中文/空格的路径下
// 与百分号编码后的 import.meta.url 不相等，脚本静默不执行并 exit 0。
// 调用方（run-mail-intake）因此把上一次的旧文件当成今天的采集结果。
const SRC = path.resolve('scripts/collect-mail-backlog.mjs');

test('中文路径下直接执行也必须真正运行并输出 JSON', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-中文-'));
  const dst = path.join(dir, 'collect-mail-backlog.mjs');
  fs.copyFileSync(SRC, dst);
  const r = spawnSync(process.execPath, [dst], {cwd: dir, encoding: 'utf8', timeout: 60000});
  assert.ok(r.stdout.trim().length > 0, `stdout 为空：入口未被执行（exit=${r.status}）`);
  const start = r.stdout.indexOf('{');
  assert.ok(start >= 0, 'stdout 不是 JSON');
  const parsed = JSON.parse(r.stdout.slice(start));
  assert.equal(typeof parsed.ok, 'boolean');
});