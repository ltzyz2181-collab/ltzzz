import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

export function git(cwd, args) {
  const r = spawnSync('git', args, {cwd, encoding: 'utf8'});
  return {...r, stdout: r.stdout || '', stderr: r.stderr || ''};
}

const normalizePath = (value) => String(value || '').replace(/\\/g, '/').replace(/^\.\//, '');

// 2026-11-29（#711）：rebase 冲突原本一律 fail-closed，导致同一分钟触发的两个日跑
// 在写同一批派生产物时第二个 run 直接失败（run 46206760275）。现在允许调用方声明
// 「本次运行自己生成的派生产物」路径：只有冲突全部落在这些路径内，才用本 run 的版本
// 继续 rebase；其余任何冲突仍保持 fail-closed，绝不覆盖别的 run 的记录。
export function pushReceiptCommit({cwd = process.cwd(), attempts = 4, beforePush = () => {}, recoverablePaths = []} = {}) {
  const recoverable = new Set((Array.isArray(recoverablePaths) ? recoverablePaths : [recoverablePaths]).map(normalizePath).filter(Boolean));
  const conflictedPaths = () => git(cwd, ['diff', '--name-only', '--diff-filter=U'])
    .stdout.split('\n').map(normalizePath).filter(Boolean);

  const recoverConflict = () => {
    for (let round = 0; round < 10; round++) {
      const conflicted = conflictedPaths();
      if (!conflicted.length) {
        const cont = git(cwd, ['-c', 'core.editor=true', 'rebase', '--continue']);
        if (cont.status === 0) return true;
        // --continue 可能因后续提交再次冲突；下一轮重新检查。
        if (!conflictedPaths().length) return false;
        continue;
      }
      if (!conflicted.every((rel) => recoverable.has(rel))) return false;
      for (const rel of conflicted) {
        const take = git(cwd, ['checkout', '--theirs', '--', rel]);
        if (take.status !== 0) return false;
        if (git(cwd, ['add', '--', rel]).status !== 0) return false;
      }
    }
    return false;
  };

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (git(cwd, ['fetch', 'origin', 'main']).status !== 0) throw Error('receipt_fetch_failed');
    // 同一 run 里可能刚写完邮件采集等未提交的公开证据；git rebase 默认会因工作区
    // 不干净直接失败，被误判成并发冲突（run 46093726815）。autostash 只暂存/恢复
    // 本地未提交改动，不改变“冲突时不覆盖双方记录”的既有语义。
    if (git(cwd, ['-c', 'rebase.autoStash=true', 'rebase', 'origin/main']).status !== 0) {
      if (recoverable.size && recoverConflict()) {
        // 冲突已按本 run 的产物解决，rebase 完成，继续走推送。
      } else {
        git(cwd, ['rebase', '--abort']);
        console.error('receipt_rebase_conflict_paths=' + JSON.stringify(conflictedPaths()));
        throw Error('receipt_rebase_conflict_preserved_without_overwrite');
      }
    }
    beforePush(attempt);
    const push = git(cwd, ['push', 'origin', 'HEAD:main']);
    if (push.status === 0) return {ok: true, attempts: attempt + 1, commit: git(cwd, ['rev-parse', 'HEAD']).stdout.trim()};
    if (!/non-fast-forward|fetch first|cannot lock ref|failed to update ref/i.test(push.stderr)) throw Error('receipt_push_failed_not_a_concurrent_update');
  }
  throw Error('receipt_push_concurrent_update_retry_limit');
}


// rebase 对「本次 run 自己生成的派生产物」天然不友好：
// backlog/latest.json、summary.json 这类聚合文件每次运行都会重写；main 上同名文件
// 只要在这 1-2 分钟里被另一个 job 动过，rebase 就必然逐字节冲突。即使声明了
// recoverablePaths，git 也可能因为「无 unmerged path」直接失败（run 46329367260：
// publish-daily-cards 与回执推送两次都停在 receipt_rebase_conflict_preserved_without_overwrite，
// 当日卡片与分流都没落到 main）。
//
// rebuildAndPush 不再 rebase：直接从 origin/main 的树出发，只把本 run 的这几个文件
// 换成自己的内容，生成一个以 origin/main 为父的新提交再推送。
//   - 工作区和本地历史都不动（read-tree / hash-object 只写 object 库）；
//   - 别人的并发提交一个不丢（父提交就是最新 origin/main）；
//   - 推送天然 fast-forward；非快进时重新 fetch 再来一轮。
export function rebuildAndPush({cwd = process.cwd(), paths = [], message = 'derived', attempts = 4} = {}) {
  const snapshot = [];
  for (const rel of (Array.isArray(paths) ? paths : [paths]).map(normalizePath).filter(Boolean)) {
    try {
      if (!fs.statSync(path.join(cwd, rel)).isFile()) continue;
    } catch {
      continue;
    }
    snapshot.push({rel, content: fs.readFileSync(path.join(cwd, rel))});
  }
  if (!snapshot.length) return {status: 'no_files'};
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || 'ltzzz-bot',
    GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || 'bot@ltzzz.com',
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || 'ltzzz-bot',
    GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || 'bot@ltzzz.com',
  };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (git(cwd, ['fetch', 'origin', 'main']).status !== 0) throw Error('rebuild_fetch_failed');
    const base = git(cwd, ['rev-parse', 'FETCH_HEAD']).stdout.trim();
    if (!base) throw Error('rebuild_base_missing');
    if (git(cwd, ['read-tree', base]).status !== 0) throw Error('rebuild_read_tree_failed');
    for (const entry of snapshot) {
      const blob = spawnSync('git', ['hash-object', '-w', '--stdin'], {cwd, input: entry.content});
      if (blob.status !== 0) throw Error('rebuild_blob_failed');
      const sha = String(blob.stdout || '').trim();
      const info = git(cwd, ['update-index', '--add', '--cacheinfo', '100644,' + sha + ',' + entry.rel]);
      if (info.status !== 0) throw Error('rebuild_index_failed:' + entry.rel);
    }
    const tree = git(cwd, ['write-tree']).stdout.trim();
    if (git(cwd, ['rev-parse', base + '^{tree}']).stdout.trim() === tree) return {status: 'unchanged'};
    const commit = spawnSync('git', ['commit-tree', tree, '-p', base, '-m', message], {cwd, env, encoding: 'utf8'});
    if (commit.status !== 0) throw Error('rebuild_commit_failed');
    const sha = String(commit.stdout || '').trim();
    const push = git(cwd, ['push', 'origin', sha + ':refs/heads/main']);
    if (push.status === 0) return {ok: true, status: 'pushed', attempts: attempt, commit: sha, base};
    if (!/non-fast-forward|fetch first|cannot lock ref|failed to update ref/i.test(push.stderr)) {
      throw Error('rebuild_push_failed_not_a_concurrent_update');
    }
  }
  throw Error('rebuild_push_concurrent_update_retry_limit');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const value = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : null;
  };
  const values = (flag) => argv.reduce((acc, v, i) => (v === flag && argv[i + 1] ? acc.concat(argv[i + 1]) : acc), []);
  try {
    const recoverablePaths = values('--recover');
    const recreate = values('--recreate');
    if (recreate.length) {
      console.log(JSON.stringify(rebuildAndPush({paths: recreate, message: value('--message') || 'derived receipt'})));
      process.exit(0);
    }
    if (value('--cwd')) process.chdir(value('--cwd'));
    console.log(JSON.stringify(pushReceiptCommit({recoverablePaths})));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
