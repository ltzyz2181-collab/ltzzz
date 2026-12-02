import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  shanghaiDate, parseClaudeResult, guard, buildReceipt, SCHEMA,
} from '../desktop-agent-cloud.mjs';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'desktop-agent-cloud.mjs');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-agent-cloud-'));
}

test('shanghaiDate 用 Asia/Shanghai 而不是 UTC 切日', () => {
  assert.equal(shanghaiDate(new Date('2026-12-02T00:30:00Z')), '2026-12-02');
  assert.equal(shanghaiDate(new Date('2026-12-02T15:59:59Z')), '2026-12-02');
  assert.equal(shanghaiDate(new Date('2026-12-02T16:00:00Z')), '2026-12-03');
});

test('parseClaudeResult 区分成功、CLI 报错、空报告和不可解析', () => {
  const ok = parseClaudeResult(JSON.stringify({
    is_error: false, result: '## 一、通道与邮件\n完成', total_cost_usd: 4.2,
    num_turns: 37, terminal_reason: 'completed', session_id: 's1',
  }));
  assert.equal(ok.ok, true);
  assert.equal(ok.status, 'success');
  assert.equal(ok.total_cost_usd, 4.2);
  assert.equal(ok.num_turns, 37);
  assert.equal(ok.report_bytes, Buffer.byteLength('## 一、通道与邮件\n完成'));
  assert.match(ok.report_sha256, /^[0-9a-f]{64}$/);

  const err = parseClaudeResult(JSON.stringify({is_error: true, result: '', total_cost_usd: 0.3}));
  assert.equal(err.ok, false);
  assert.equal(err.status, 'claude_error');

  const empty = parseClaudeResult(JSON.stringify({is_error: false, result: '   '}));
  assert.equal(empty.status, 'empty_report');

  assert.equal(parseClaudeResult('not json').status, 'unparseable_result');
  assert.equal(parseClaudeResult('').status, 'no_result_file');
});

test('guard 只在当日已有 success 回执时跳过', () => {
  const cwd = tmpdir();
  assert.equal(guard({date: '2026-12-03', cwd}).skip, false);
  assert.equal(guard({date: '2026-12-03', cwd}).reason, 'no_receipt_for_date');

  const dir = path.join(cwd, 'knowledge/results/desktop-agent');
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, '2026-12-03.json'), JSON.stringify({status: 'claude_cli_failed'}));
  const retry = guard({date: '2026-12-03', cwd});
  assert.equal(retry.skip, false);
  assert.equal(retry.reason, 'previous_attempt_not_successful');

  fs.writeFileSync(path.join(dir, '2026-12-03.json'), JSON.stringify({status: 'success', run_id: '9'}));
  const done = guard({date: '2026-12-03', cwd});
  assert.equal(done.skip, true);
  assert.equal(done.reason, 'already_succeeded');
  assert.equal(done.previous_run_id, '9');

  fs.writeFileSync(path.join(dir, '2026-12-03.json'), '{broken');
  assert.equal(guard({date: '2026-12-03', cwd}).reason, 'previous_receipt_unreadable');
});

test('buildReceipt 只落指标与哈希，不落报告正文', () => {
  const claude = parseClaudeResult(JSON.stringify({
    is_error: false, result: '报告正文不应入库', total_cost_usd: 3.5, num_turns: 20,
  }));
  const receipt = buildReceipt({
    date: '2026-12-03', runId: '123', runAttempt: '1', mainSha: 'abc',
    claude, exitCode: 0, startedAt: '2026-12-03T01:45:00Z', finishedAt: '2026-12-03T02:00:00Z',
  });
  assert.equal(receipt.schema, SCHEMA);
  assert.equal(receipt.status, 'success');
  assert.equal(receipt.duration_seconds, 900);
  assert.equal(receipt.boundaries.report_body_persisted, false);
  assert.equal(receipt.boundaries.readback_126, 'not_verified_no_126_mailbox_access');
  assert.equal(receipt.executor.actual_provider, 'unknown');
  assert.ok(!JSON.stringify(receipt).includes('报告正文不应入库'));

  const deepseek = buildReceipt({
    date: '2026-12-03', claude, provider: 'deepseek', model: 'deepseek-chat',
    exitCode: 0, startedAt: '2026-12-03T01:45:00Z', finishedAt: '2026-12-03T02:00:00Z',
  });
  assert.equal(deepseek.executor.actual_provider, 'deepseek');
  assert.equal(deepseek.executor.logical_seat, 'desktop-claude');
  assert.equal(deepseek.model, 'deepseek-chat');

  const failedExit = buildReceipt({
    date: '2026-12-03', claude, exitCode: 1,
    startedAt: '2026-12-03T01:45:00Z', finishedAt: '2026-12-03T02:00:00Z',
  });
  assert.equal(failedExit.status, 'claude_cli_failed');

  const emptyReport = buildReceipt({
    date: '2026-12-03', claude: parseClaudeResult(JSON.stringify({is_error: false, result: ''})),
    exitCode: 0, startedAt: '2026-12-03T01:45:00Z', finishedAt: '2026-12-03T02:00:00Z',
  });
  assert.equal(emptyReport.status, 'empty_report');
});

test('CLI guard 读当日回执并输出 skip', () => {
  const cwd = tmpdir();
  const first = spawnSync(process.execPath, [CLI, 'guard', '--date', '2026-12-03'], {cwd, encoding: 'utf8'});
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).skip, false);

  const dir = path.join(cwd, 'knowledge/results/desktop-agent');
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, '2026-12-03.json'), JSON.stringify({status: 'success'}));
  const second = spawnSync(process.execPath, [CLI, 'guard', '--date', '2026-12-03'], {cwd, encoding: 'utf8'});
  assert.equal(second.status, 0, second.stderr);
  assert.equal(JSON.parse(second.stdout).skip, true);
});

test('CLI receipt 写文件并能被 guard 识别为 success', () => {
  const cwd = tmpdir();
  const resultFile = path.join(cwd, 'result.json');
  fs.writeFileSync(resultFile, JSON.stringify({is_error: false, result: 'ok', total_cost_usd: 2.5}));
  const out = path.join(cwd, 'knowledge/results/desktop-agent/2026-12-03.json');
  const r = spawnSync(process.execPath, [CLI, 'receipt', '--date', '2026-12-03',
    '--result', resultFile, '--exit-code', '0', '--run-id', '1',
    '--model', 'deepseek-chat', '--provider', 'deepseek',
    '--started-at', '2026-12-03T01:45:00Z', '--finished-at', '2026-12-03T02:00:00Z',
    '--out', out], {cwd, encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  const written = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(written.status, 'success');
  assert.equal(written.total_cost_usd, 2.5);
  assert.equal(written.executor.actual_provider, 'deepseek');
  assert.equal(guard({date: '2026-12-03', cwd}).skip, true);
});
