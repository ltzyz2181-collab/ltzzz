import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  canonicalSeatId, mergeItems, recordDispatchLedger,
} from '../record-dispatch-ledger.mjs';
import {check} from '../check-dispatch-coverage.mjs';
import {auditDispatch} from '../lib/dispatch-coverage.mjs';

const DATE = '2026-12-06';
const NOW = '2026-12-06T03:00:00Z';

function makeRoot({openItems = [{ref: 'r1', ruling_status: 'received'}, {ref: 'r2', has_dispatch_wording: true}]} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-ledger-'));
  fs.mkdirSync(path.join(root, 'config'), {recursive: true});
  fs.writeFileSync(path.join(root, 'config/seat-mail-registry.json'), JSON.stringify({seats: [{id: 'desktop_claude'}, {id: 'desktop_codex'}]}));
  fs.mkdirSync(path.join(root, 'knowledge/results/deep-superagent/mail-intake'), {recursive: true});
  fs.writeFileSync(path.join(root, 'knowledge/results/deep-superagent/mail-intake/latest.json'), JSON.stringify({open_items: openItems}));
  return root;
}

function issue({number = 859, seat = 'desktop-claude', createdAt = '2026-12-06T00:31:46Z', taskId = 'LTZZZ-SEAT-DAILY-20261206-DESKTOP-CLAUDE', goal = '每日开工：轮询 Task Hub 并回执。', acceptance = '在本卡评论 poll 与认领结果。'} = {}) {
  return {
    number,
    html_url: `https://github.com/ltzyz2181-collab/ltzzz/issues/${number}`,
    created_at: createdAt,
    state: 'open',
    title: `[TASK][${seat}] ${taskId} 每日开工与队列回执`,
    body: ['### Task ID', taskId, '', '### 执行席', seat, '', '### 目标', goal, '', '### 验收标准', acceptance].join('\n'),
    labels: [{name: 'dispatch'}, {name: `seat:${seat}`}],
  };
}

function dispatchResult(cards) {
  return {date: DATE, dry_run: false, cards};
}

test('Task Hub 席位名映射到注册表 id', () => {
  const seats = [{id: 'desktop_claude'}, {id: 'relay_gpt'}];
  assert.equal(canonicalSeatId('desktop-claude', seats), 'desktop_claude');
  assert.equal(canonicalSeatId('relay-gpt', seats), 'relay_gpt');
  assert.equal(canonicalSeatId('ghost', seats), null);
});

async function seed(root, {cards = [], issues = []} = {}) {
  fs.writeFileSync(path.join(root, 'dispatch-result.json'), JSON.stringify(dispatchResult(cards)));
  fs.writeFileSync(path.join(root, 'verified.json'), JSON.stringify({issues}));
}

test('真实 issue 回读 → 生成六字段齐全的 items，覆盖率闸通过', async () => {
  const root = makeRoot();
  const issues = [
    issue({number: 859, seat: 'desktop-claude', taskId: 'LTZZZ-SEAT-DAILY-20261206-DESKTOP-CLAUDE'}),
    issue({number: 860, seat: 'desktop-codex', taskId: 'LTZZZ-SEAT-DAILY-20261206-DESKTOP-CODEX'}),
  ];
  await seed(root, {cards: [
    {task_id: 'LTZZZ-SEAT-DAILY-20261206-DESKTOP-CLAUDE', seat: 'desktop-claude', status: 'created', number: 859},
    {task_id: 'LTZZZ-SEAT-DAILY-20261206-DESKTOP-CODEX', seat: 'desktop-codex', status: 'created', number: 860},
  ], issues});

  const result = await recordDispatchLedger({root, date: DATE, token: 'test', apply: true, issues: JSON.parse(fs.readFileSync(path.join(root, 'dispatch-result.json'))), verified: {issues}});
  assert.equal(result.status, 'created');
  assert.equal(result.items, 2);
  assert.equal(result.skipped.length, 0);

  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'knowledge/results/deep-superagent/dispatch-2026-12-06.json'), 'utf8'));
  assert.equal(ledger.schema, 'ltzzz.dispatch.v1');
  assert.equal(ledger.items.length, 2);
  for (const item of ledger.items) {
    for (const field of ['task_id', 'seat', 'deliverable', 'acceptance', 'deadline', 'channel']) {
      assert.ok(typeof item[field] === 'string' && item[field].trim(), field);
    }
    assert.equal(item.channel, 'task_hub_issue');
    assert.equal(item.issue_url, `https://github.com/ltzyz2181-collab/ltzzz/issues/${item.issue_number}`);
  }
  assert.deepEqual(ledger.items.map((item) => item.seat), ['desktop_claude', 'desktop_codex']);

  const gate = check({cwd: root, date: DATE});
  assert.equal(gate.ok, true, JSON.stringify(gate.problems));
  assert.equal(gate.counts.dispatch_items, 2);
});

test('生产者没跑（文件缺失）→ 仍 dispatch_required 判红', async () => {
  const root = makeRoot();
  const gate = check({cwd: root, date: DATE});
  assert.equal(gate.ok, false);
  assert.equal(gate.problems[0].code, 'dispatch_required');
});

test('生产者跑到但没有真实证据 → 只写空 items，不用豁免理由蒙混', async () => {
  const root = makeRoot();
  const result = await recordDispatchLedger({root, date: DATE, apply: true, issues: dispatchResult([]), verified: {issues: []}, token: 'test'});
  assert.equal(result.items, 0);
  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'knowledge/results/deep-superagent/dispatch-2026-12-06.json'), 'utf8'));
  assert.deepEqual(ledger.items, []);
  assert.equal(ledger.dispatch_not_required_reason, undefined);
  const gate = check({cwd: root, date: DATE});
  assert.equal(gate.ok, false);
  assert.equal(gate.problems.some((problem) => problem.code === 'dispatch_required'), true);
});

test('同日二次运行幂等：不重复追加，人工条目保留', async () => {
  const root = makeRoot();
  const manual = {
    task_id: 'DEEP-SUPERAGENT-20261206-DAILY-1',
    seat: 'deep',
    deliverable: '人工补写的既有条目',
    acceptance: '保留不删',
    deadline: '2026-12-06T23:59:59Z',
    channel: 'agent_mail',
    message_id: '<abc@126.com>',
  };
  fs.mkdirSync(path.join(root, 'knowledge/results/deep-superagent'), {recursive: true});
  fs.writeFileSync(
    path.join(root, 'knowledge/results/deep-superagent/dispatch-2026-12-06.json'),
    JSON.stringify({schema: 'ltzzz.dispatch.v1', date: DATE, dispatched_at_utc: '2026-12-06T00:00:00Z', items: [manual]}),
  );
  const issues = [issue()];
  const args = {
    root, date: DATE, token: 'test', apply: true,
    issues: dispatchResult([{task_id: 'LTZZZ-SEAT-DAILY-20261206-DESKTOP-CLAUDE', seat: 'desktop-claude', status: 'created', number: 859}]),
    verified: {issues},
  };
  const first = await recordDispatchLedger(args);
  assert.equal(first.items, 2);
  const second = await recordDispatchLedger(args);
  assert.equal(second.status, 'unchanged');
  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'knowledge/results/deep-superagent/dispatch-2026-12-06.json'), 'utf8'));
  assert.equal(ledger.items.length, 2);
  assert.equal(ledger.items[0].task_id, 'DEEP-SUPERAGENT-20261206-DAILY-1');
  assert.equal(ledger.items.filter((item) => item.task_id === 'LTZZZ-SEAT-DAILY-20261206-DESKTOP-CLAUDE').length, 1);
});

test('不是当天创建的 issue 不回填（防把旧卡当今日派单）', async () => {
  const root = makeRoot();
  const result = await recordDispatchLedger({
    root, date: DATE, token: 'test', apply: true,
    issues: dispatchResult([{task_id: 'X-OLD', seat: 'desktop-claude', status: 'already_exists', number: 700}]),
    verified: {issues: [issue({number: 700, createdAt: '2026-12-01T00:00:00Z', taskId: 'X-OLD'})]},
  });
  assert.equal(result.items, 0);
  assert.deepEqual(result.skipped, [{issue_number: 700, reason: 'issue_not_dispatched_on_date'}]);
});

test('未登记席位不写条目（不靠猜）', async () => {
  const root = makeRoot();
  const result = await recordDispatchLedger({
    root, date: DATE, token: 'test', apply: true,
    issues: dispatchResult([{task_id: 'X-GHOST', seat: 'ghost-seat', status: 'created', number: 990}]),
    verified: {issues: [issue({number: 990, seat: 'ghost-seat', taskId: 'X-GHOST'})]},
  });
  assert.equal(result.items, 0);
  assert.deepEqual(result.skipped, [{issue_number: 990, reason: 'seat_not_registered'}]);
});

test('mergeItems 按 task_id 去重且先到先得', () => {
  const merged = mergeItems({
    existing: [{task_id: 'A', deliverable: 'manual'}],
    previous: [{task_id: 'A', deliverable: 'stale'}, {task_id: 'B'}],
    incoming: [{task_id: 'A', deliverable: 'new'}, {task_id: 'C'}],
  });
  assert.deepEqual(merged.map((item) => item.task_id), ['A', 'B', 'C']);
  assert.equal(merged[0].deliverable, 'manual');
});

test('task_hub_issue 通道要求 issue 编号与 canonical URL', () => {
  const base = {
    task_id: 'T-1', seat: 'doubao', deliverable: 'x', acceptance: 'y',
    deadline: '2026-12-09T12:00:00Z', channel: 'task_hub_issue',
    issue_number: 859, issue_url: 'https://github.com/ltzyz2181-collab/ltzzz/issues/859',
  };
  const seats = [{id: 'doubao'}];
  const open = [{ref: 'r1', ruling_status: 'received'}];
  assert.deepEqual(auditDispatch({openItems: open, dispatch: {items: [base]}, seats, now: NOW}).problems, []);
  const missing = auditDispatch({openItems: open, dispatch: {items: [{...base, issue_number: undefined}]}, seats, now: NOW});
  assert.ok(missing.problems.some((problem) => problem.code === 'task_hub_issue_number_missing'));
  const mismatch = auditDispatch({openItems: open, dispatch: {items: [{...base, issue_url: 'https://example.com/859'}]}, seats, now: NOW});
  assert.ok(mismatch.problems.some((problem) => problem.code === 'task_hub_issue_url_mismatch'));
});
