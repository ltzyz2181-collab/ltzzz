// run 46329367260 回归：每日卡片/分流/回执的派生产物在 main 前进后，
// 旧实现走 rebase 会整次失败（receipt_rebase_conflict_preserved_without_overwrite，
// 且 conflictedPaths 为空）。rebuildAndPush 改为在最新 origin/main 的树上替换文件。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {rebuildAndPush} from '../../tools/push-receipt-commit.mjs';

const run = (cwd, args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
const write = (root, rel, text) => {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), {recursive: true});
  fs.writeFileSync(full, text);
};

const DATED = 'knowledge/results/deep-superagent/backlog/2026-11-30.json';
const LATEST = 'knowledge/results/deep-superagent/backlog/latest.json';

function makeRepo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-rebuild-'));
  run(base, ['init', '--bare', 'remote.git']);
  run(path.join(base, 'remote.git'), ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  const work = path.join(base, 'work');
  run(base, ['clone', 'remote.git', 'work']);
  run(work, ['config', 'user.name', 'test']);
  run(work, ['config', 'user.email', 'test@example.com']);
  write(work, 'README.md', 'seed\n');
  write(work, LATEST, '{"v":0}\n');
  run(work, ['add', '-A']);
  run(work, ['commit', '-m', 'base']);
  run(work, ['push', 'origin', 'HEAD:main']);
  run(work, ['branch', '-M', 'main']);
  const peer = path.join(base, 'peer');
  run(base, ['clone', 'remote.git', 'peer']);
  run(peer, ['config', 'user.name', 'peer']);
  run(peer, ['config', 'user.email', 'peer@example.com']);
  return {base, remote: path.join(base, 'remote.git'), work, peer};
}

const readRemote = (base, remote, rel) => {
  const check = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-chk-'));
  run(check, ['clone', remote, 'c']);
  return fs.readFileSync(path.join(check, 'c', rel), 'utf8');
};

test('main 前进后仍能推派生产物，且不丢对方的并发提交', () => {
  const {base, remote, work, peer} = makeRepo();
  // 本 run：本地已提交派生产物（旧实现在这里 rebase 会冲突）
  write(work, DATED, '{"v":"ours"}\n');
  write(work, LATEST, '{"v":"ours","ptr":"2026-11-30"}\n');
  run(work, ['add', '-A']);
  run(work, ['commit', '-m', 'our derived']);

  // 对方：同一分钟改了同名聚合文件，并新增自己的记录
  write(peer, LATEST, '{"v":"peer"}\n');
  write(peer, 'knowledge/results/deep-superagent/backlog/triage-2026-11-30.json', '{"peer":true}\n');
  run(peer, ['add', '-A']);
  run(peer, ['commit', '-m', 'peer derived']);
  run(peer, ['push', 'origin', 'HEAD:main']);

  const result = rebuildAndPush({cwd: work, paths: [DATED, LATEST], message: 'our derived rebuild'});
  assert.equal(result.ok, true);
  assert.equal(result.status, 'pushed');
  // 我们的版本生效
  assert.equal(readRemote(base, remote, LATEST), '{"v":"ours","ptr":"2026-11-30"}\n');
  assert.equal(readRemote(base, remote, DATED), '{"v":"ours"}\n');
  // 对方的并发提交一个不丢
  assert.equal(readRemote(base, remote, 'knowledge/results/deep-superagent/backlog/triage-2026-11-30.json'), '{"peer":true}\n');
  // 本地工作区与本地历史都不动
  assert.equal(fs.readFileSync(path.join(work, LATEST), 'utf8'), '{"v":"ours","ptr":"2026-11-30"}\n');
  assert.equal(run(work, ['log', '-1', '--pretty=%s']), 'our derived');
});

test('内容与 main 一致时不产生空提交', () => {
  const {work} = makeRepo();
  assert.equal(rebuildAndPush({cwd: work, paths: [LATEST], message: 'noop'}).status, 'unchanged');
});

test('文件不存在时返回 no_files，不报错也不推空', () => {
  const {work} = makeRepo();
  assert.equal(rebuildAndPush({cwd: work, paths: ['nope/missing.json'], message: 'x'}).status, 'no_files');
});

test('工作区里其它未提交改动不被清掉', () => {
  const {work} = makeRepo();
  fs.writeFileSync(path.join(work, 'README.md'), 'dirty intake output\n');
  write(work, DATED, '{"v":"dirty"}\n');
  const result = rebuildAndPush({cwd: work, paths: [DATED], message: 'dirty derived'});
  assert.equal(result.status, 'pushed');
  assert.match(run(work, ['status', '--porcelain']), /M README\.md/);
  assert.equal(fs.readFileSync(path.join(work, 'README.md'), 'utf8'), 'dirty intake output\n');
});
