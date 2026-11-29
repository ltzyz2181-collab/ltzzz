// #711 回归：rebase 冲突只对「本次运行自己的派生产物」可恢复，其余仍 fail-closed。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pushReceiptCommit} from '../../tools/push-receipt-commit.mjs';

const run = (cwd, args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
const write = (root, rel, text) => {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), {recursive: true});
  fs.writeFileSync(full, text);
};

const ARTIFACT = 'knowledge/results/deep-superagent/backlog/latest.json';

function makeRepo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-receipt-'));
  run(base, ['init', '--bare', 'remote.git']);
  // CI 的 git 默认初始分支可能是 master；裸仓 HEAD 必须指向 main，否则 peer 克隆后没有可推送的分支。
  run(path.join(base, 'remote.git'), ['symbolic-ref', 'HEAD', 'refs/heads/main']);
  const work = path.join(base, 'work-a');
  run(base, ['clone', 'remote.git', 'work-a']);
  run(work, ['config', 'user.name', 'test']);
  run(work, ['config', 'user.email', 'test@example.com']);
  write(work, ARTIFACT, '{"v":0}\n');
  write(work, 'ops/deep-superagent/tasks/card-1.json', '{"card":0}\n');
  run(work, ['add', '-A']);
  run(work, ['commit', '-m', 'base']);
  run(work, ['push', 'origin', 'HEAD:main']);
  run(work, ['branch', '-M', 'main']);
  const peer = path.join(base, 'work-b');
  run(base, ['clone', 'remote.git', 'work-b']);
  run(peer, ['config', 'user.name', 'peer']);
  run(peer, ['config', 'user.email', 'peer@example.com']);
  return {base, remote: path.join(base, 'remote.git'), work, peer};
}

const peerPush = (peer, files, message = 'peer') => {
  for (const [rel, text] of Object.entries(files)) write(peer, rel, text);
  run(peer, ['add', '-A']);
  run(peer, ['commit', '-m', message]);
  run(peer, ['push', 'origin', 'HEAD:main']);
};

test('冲突只落在本 run 的派生产物时，采用本 run 版本并保留对方的其他提交', () => {
  const {work, peer} = makeRepo();
  write(work, ARTIFACT, '{"v":"ours"}\n');
  run(work, ['add', '-A']);
  run(work, ['commit', '-m', 'our artifact']);
  peerPush(peer, {[ARTIFACT]: '{"v":"peer"}\n', 'ops/peer-note.txt': 'keep me\n'});

  const result = pushReceiptCommit({cwd: work, recoverablePaths: [ARTIFACT]});
  assert.equal(result.ok, true);

  const peerCheck = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-check-'));
  run(peerCheck, ['clone', path.join(path.dirname(work), 'remote.git'), 'check']);
  const checked = path.join(peerCheck, 'check');
  assert.equal(fs.readFileSync(path.join(checked, ARTIFACT), 'utf8'), '{"v":"ours"}\n');
  assert.equal(fs.readFileSync(path.join(checked, 'ops/peer-note.txt'), 'utf8'), 'keep me\n');
});

test('非本次派生产物冲突仍 fail-closed，远端不被覆盖', () => {
  const {work, peer, remote} = makeRepo();
  write(work, 'scripts/task-hub.mjs', '// ours\n');
  run(work, ['add', '-A']);
  run(work, ['commit', '-m', 'our code']);
  peerPush(peer, {'scripts/task-hub.mjs': '// peer\n'});

  assert.throws(
    () => pushReceiptCommit({cwd: work, recoverablePaths: [ARTIFACT]}),
    /receipt_rebase_conflict_preserved_without_overwrite/,
  );
  assert.equal(run(work, ['status', '--porcelain']).includes('UU '), false);
  const check = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-check-'));
  run(check, ['clone', remote, 'check']);
  assert.equal(fs.readFileSync(path.join(check, 'check', 'scripts/task-hub.mjs'), 'utf8'), '// peer\n');
});

test('可恢复产物与非派生产物一起冲突时仍 fail-closed', () => {
  const {work, peer} = makeRepo();
  write(work, ARTIFACT, '{"v":"ours"}\n');
  write(work, 'scripts/task-hub.mjs', '// ours\n');
  run(work, ['add', '-A']);
  run(work, ['commit', '-m', 'ours']);
  peerPush(peer, {[ARTIFACT]: '{"v":"peer"}\n', 'scripts/task-hub.mjs': '// peer\n'});

  assert.throws(
    () => pushReceiptCommit({cwd: work, recoverablePaths: [ARTIFACT]}),
    /receipt_rebase_conflict_preserved_without_overwrite/,
  );
});
