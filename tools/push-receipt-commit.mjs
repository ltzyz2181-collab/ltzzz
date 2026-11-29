import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const value = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : null;
  };
  const values = (flag) => argv.reduce((acc, v, i) => (v === flag && argv[i + 1] ? acc.concat(argv[i + 1]) : acc), []);
  try {
    const recoverablePaths = values('--recover');
    if (value('--cwd')) process.chdir(value('--cwd'));
    console.log(JSON.stringify(pushReceiptCommit({recoverablePaths})));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
