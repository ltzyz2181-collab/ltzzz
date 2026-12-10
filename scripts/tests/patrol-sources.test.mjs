import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  PATROL_SCHEMA,
  WAKE_ORDER,
  buildBlockedDispatchCard,
  collectPatrolSources,
  readCiRuns,
  readDailyBoard,
  readDeepCards,
  readDeployReceipts,
  readGitCommits,
  readLinearMirror,
  readNotion,
  readWecom,
  writeBlockedDispatchCard,
} from '../lib/patrol-sources.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'patrol-sources-'));

const write = (root, rel, body) => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), {recursive: true});
  fs.writeFileSync(abs, typeof body === 'string' ? body : JSON.stringify(body));
};

test('GitHub 提交按日期读取；git 失败记 unknown', () => {
  const exec = () => 'aaaa11112222\t2026-12-09T01:00:00+08:00\tfeat: one\nbbbb33334444\t2026-12-09T02:00:00+08:00\tfix: two\n';
  const result = readGitCommits('/tmp/not-used', {exec, since: '2026-12-09T00:00:00Z'});
  assert.equal(result.status, 'ok');
  assert.equal(result.count, 2);
  assert.equal(result.latest[0].sha, 'aaaa11112222');
  assert.equal(readGitCommits('/tmp/not-used', {exec: () => { throw Error('no git'); }}).status, 'unknown');
});

test('Linear 镜像统计 ok 席位数', () => {
  const root = tmp();
  try {
    write(root, 'knowledge/results/linear/gpt-readback.json', {seat: 'gpt', ok: true, issue_count: 9, read_at_utc: '2026-12-09T00:00:00Z'});
    write(root, 'knowledge/results/linear/xai-readback.json', {seat: 'xai', ok: false, issue_count: null});
    const result = readLinearMirror(root);
    assert.equal(result.status, 'ok');
    assert.equal(result.ok_seats, 1);
    assert.equal(result.total_seats, 2);
    assert.equal(result.fallback, true);
    assert.equal(readLinearMirror(path.join(root, 'empty')).reason, 'linear_mirror_missing');
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('Linear 权威镜像按 SPEC 校验 read_finished_at_utc 与过期', () => {
  const root = tmp();
  try {
    const now = new Date('2026-12-09T12:00:00Z');
    write(root, 'ops/dispatch/inbox/gpt/linear-board-latest.json', {
      status: 'verified_snapshot', issue_count: 9,
      read_finished_at_utc: '2026-12-09T10:00:00Z', stale_after_seconds: 86400,
    });
    let result = readLinearMirror(root, {now});
    assert.equal(result.status, 'ok');
    assert.equal(result.issue_count, 9);
    assert.equal(result.fallback, false);
    write(root, 'ops/dispatch/inbox/gpt/linear-board-latest.json', {
      status: 'verified_snapshot', issue_count: 9,
      read_finished_at_utc: '2026-12-07T10:00:00Z', stale_after_seconds: 86400,
    });
    result = readLinearMirror(root, {now});
    assert.equal(result.status, 'stale');
    assert.equal(result.reason, 'linear_mirror_stale');
    write(root, 'ops/dispatch/inbox/gpt/linear-board-latest.json', {status: 'verified_snapshot', issue_count: 9});
    result = readLinearMirror(root, {now});
    assert.equal(result.status, 'invalid');
    assert.equal(result.reason, 'linear_mirror_missing_read_time');
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('每日看板当日为 ok，旧看板标 stale', () => {
  const root = tmp();
  try {
    write(root, 'knowledge/results/daily-board/2026-12-09.json', {date: '2026-12-09', seats: {a: {}}, run_key: '1:1'});
    assert.equal(readDailyBoard(root, '2026-12-09').status, 'ok');
    const stale = readDailyBoard(root, '2026-12-10');
    assert.equal(stale.status, 'stale');
    assert.equal(stale.board_date, '2026-12-09');
    assert.equal(readDailyBoard(path.join(root, 'none'), '2026-12-09').status, 'unknown');
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('Deep 卡区分今日卡与 PATROL 卡', () => {
  const root = tmp();
  try {
    write(root, 'ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261209-DAILY-1.json', {task_id: 'x'});
    write(root, 'ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261209-PATROL-1.json', {task_id: 'y'});
    write(root, 'ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261208-DAILY-1.json', {task_id: 'z'});
    const result = readDeepCards(root, '2026-12-09');
    assert.equal(result.total, 3);
    assert.equal(result.today_count, 2);
    assert.equal(result.patrol_today, 1);
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('部署回执统计最近五条与非 deployed 状态', () => {
  const root = tmp();
  try {
    write(root, 'ops/deploy-receipts/DR-1.json', {receipt_id: 'DR-1', deployment_status: 'deployed', target: 'a'});
    write(root, 'ops/deploy-receipts/DR-2.json', {receipt_id: 'DR-2', deployment_status: 'partial', target: 'b', blockers: ['x']});
    write(root, 'knowledge/results/deploy/docket-20261209.json', {date: '2026-12-09', items: [{}, {}], already_deployed_do_not_repeat: [{}]});
    const result = readDeployReceipts(root);
    assert.equal(result.status, 'ok');
    assert.equal(result.count, 2);
    assert.equal(result.partial, 1);
    assert.equal(result.latest[0].receipt_id, 'DR-2');
    assert.equal(result.dockets.length, 1);
    assert.equal(result.dockets[0].items, 2);
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('CI 运行：无 token 记 unknown，有 token 统计失败与未完成', async () => {
  assert.equal((await readCiRuns({env: {}})).reason, 'no_github_token');
  const fetchJson = async () => ({
    ok: true,
    json: async () => ({workflow_runs: [
      {id: 1, name: 'ci', status: 'completed', conclusion: 'failure', head_sha: 'a'.repeat(40)},
      {id: 2, name: 'ci', status: 'in_progress', conclusion: null, head_sha: 'b'.repeat(40)},
    ]}),
  });
  const result = await readCiRuns({env: {GITHUB_TOKEN: 't'}, fetchJson});
  assert.equal(result.status, 'ok');
  assert.equal(result.failed, 1);
  assert.equal(result.in_progress, 1);
  assert.equal(result.latest[0].head_sha, 'a'.repeat(12));
  const bad = await readCiRuns({env: {GITHUB_TOKEN: 't'}, fetchJson: async () => ({ok: false, status: 403})});
  assert.equal(bad.reason, 'ci_runs_http_403');
});

test('Notion 缺凭据记 unknown；有凭据返回条数', async () => {
  assert.equal((await readNotion({env: {}})).reason, 'notion_credentials_missing');
  const result = await readNotion({
    env: {NOTION_TOKEN: 't', NOTION_DISPATCH_DB_ID: 'd'},
    fetchJson: async () => ({ok: true, json: async () => ({results: [{id: 1}], has_more: false})}),
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.count, 1);
});

test('企业微信探测：未配置记 unknown；健康接口返回 ok', async () => {
  assert.equal((await readWecom({env: {}})).reason, 'wecom_probe_not_configured');
  const result = await readWecom({
    env: {WECOM_PATROL_URL: 'https://example.test/health'},
    fetchJson: async () => ({ok: true, json: async () => ({ok: true, connected: true, authenticated: true, seatTokenCount: 12, uptimeSec: 10, lastError: ''})}),
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.seat_token_count, 12);
});

test('collectPatrolSources 汇总覆盖数与缺失源，不把 unknown 写成 ok', async () => {
  const root = tmp();
  try {
    write(root, 'knowledge/results/linear/gpt-readback.json', {seat: 'gpt', ok: true, issue_count: 1});
    const patrol = await collectPatrolSources({
      root, date: '2026-12-09', env: {}, fetchJson: async () => ({ok: false, status: 500}),
      exec: () => 'deadbeef0000\t2026-12-09T00:00:00Z\tchore: x\n',
    });
    assert.equal(patrol.schema, PATROL_SCHEMA);
    assert.deepEqual(patrol.wake_order, WAKE_ORDER);
    assert.equal(patrol.status, 'partial');
    assert.ok(patrol.missing.includes('notion'));
    assert.ok(patrol.missing.includes('wecom'));
    assert.ok(patrol.missing.includes('daily_board'));
    assert.equal(patrol.sources.github_commits.status, 'ok');
    assert.equal(patrol.sources.linear_mirror.status, 'ok');
    assert.match(patrol.coverage, /^\d+\/10$/);
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('阻塞建卡：无 blocked 不建；有 blocked 建 PATROL 卡且幂等', () => {
  const root = tmp();
  try {
    assert.equal(writeBlockedDispatchCard({root, date: '2026-12-09', blocked: []}).status, 'not_needed');
    const blocked = [{task_id: 'DSA-BLOCKED-01', status: 'blocked', reason: 'upstream_gateway_timeout_504'}];
    assert.equal(writeBlockedDispatchCard({root, date: '2026-12-09', blocked}).status, 'skipped_no_policy');
    fs.cpSync(path.join(REPO_ROOT, 'config'), path.join(root, 'config'), {recursive: true});
    const first = writeBlockedDispatchCard({root, date: '2026-12-09', blocked});
    assert.equal(first.status, 'created');
    assert.equal(first.path, 'ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261209-PATROL-1.json');
    const card = JSON.parse(fs.readFileSync(path.join(root, first.path), 'utf8'));
    assert.equal(card.importance, 'medium');
    assert.equal(card.seats[0].seat, 'deep');
    assert.match(card.prompt, /DSA-BLOCKED-01/);
    assert.doesNotMatch(card.prompt, /password|app_password/i);
    assert.equal(writeBlockedDispatchCard({root, date: '2026-12-09', blocked}).status, 'already_exists');
    const built = buildBlockedDispatchCard({date: '2026-12-09', blocked});
    assert.equal(built.card.task_id, 'DEEP-SUPERAGENT-20261209-PATROL-1');
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});
