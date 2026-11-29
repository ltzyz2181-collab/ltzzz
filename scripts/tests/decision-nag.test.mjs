// #712：催办分级必须只算计划、不发信；D+0/D+1/D+3/D+7 与「裁决即停」「每天最多一封」逐条覆盖。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {entriesFromDaily, levelForAge, planNag, slugDecisionId} from '../lib/decision-nag.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = '2026-11-29T12:00:00Z';
const entry = (id, firstSeen, extra = {}) => ({decision_id: id, item: `${id} 事项`, first_seen: firstSeen, ...extra});

test('D+0 静默、D+1 汇总、D+3 升级、D+7 交 Owner，且每项只进一个桶', () => {
  const plan = planNag([
    entry('new', '2026-11-29T08:00:00Z'),
    entry('day1', '2026-11-28T12:00:00Z'),
    entry('day2', '2026-11-27T00:00:00Z'),
    entry('day3', '2026-11-26T12:00:00Z'),
    entry('day6', '2026-11-23T13:00:00Z'),
    entry('day7', '2026-11-22T12:00:00Z'),
  ], NOW);
  assert.deepEqual(plan.silent.map((e) => e.decision_id), ['new']);
  assert.deepEqual(plan.digest.map((e) => e.decision_id), ['day2', 'day1']);
  assert.deepEqual(plan.escalate.map((e) => e.decision_id), ['day6', 'day3']);
  assert.deepEqual(plan.owner.map((e) => e.decision_id), ['day7']);
  const all = [...plan.silent, ...plan.digest, ...plan.escalate, ...plan.owner].map((e) => e.decision_id);
  assert.equal(new Set(all).size, all.length);
});

test('已裁决（approved/rejected/revise 等）立即出队，不再出现在任何催办桶', () => {
  const plan = planNag([
    entry('approved', '2026-11-20T00:00:00Z', {status: 'approved'}),
    entry('rejected', '2026-11-20T00:00:00Z', {status: 'rejected'}),
    entry('revise', '2026-11-20T00:00:00Z', {status: 'REVISE'}),
    entry('pending', '2026-11-20T00:00:00Z', {status: 'pending'}),
  ], NOW);
  assert.deepEqual(plan.skipped.resolved.sort(), ['approved', 'rejected', 'revise']);
  assert.deepEqual(plan.owner.map((e) => e.decision_id), ['pending']);
});

test('同一 decision_id 当天已催过则静默，第二天仍按年龄升级', () => {
  const today = planNag([entry('day3', '2026-11-26T12:00:00Z', {last_nagged_at: '2026-11-29T01:00:00Z'})], NOW);
  assert.equal(today.escalate.length, 0);
  assert.equal(today.silent[0].silent_reason, 'already_nagged_today');
  assert.deepEqual(today.skipped.already_nagged_today, ['day3']);

  const yesterday = planNag([entry('day3', '2026-11-26T12:00:00Z', {last_nagged_at: '2026-11-28T01:00:00Z'})], NOW);
  assert.deepEqual(yesterday.escalate.map((e) => e.decision_id), ['day3']);
});

test('tracking 提供 first_seen / last_nagged_at，并可按 slug 命中', () => {
  const plan = planNag([{decision_id: 'relay_paid_lane 重开 basis', item: 'relay'}], NOW, {
    tracking: {'relay_paid_lane-重开-basis': {first_seen: '2026-11-21T00:00:00Z', last_nagged_at: '2026-11-27T00:00:00Z'}},
  });
  assert.deepEqual(plan.owner.map((e) => e.decision_id), ['relay_paid_lane 重开 basis']);
  assert.equal(plan.owner[0].age_days, 8);
});

test('同一个 decision_id 重复出现只算一次，不会跨桶重复', () => {
  const plan = planNag([
    entry('dup', '2026-11-26T12:00:00Z'),
    entry('dup', '2026-11-20T12:00:00Z'),
  ], NOW);
  const count = [plan.silent, plan.digest, plan.escalate, plan.owner].flat().filter((e) => e.decision_id === 'dup').length;
  assert.equal(count, 1);
});

test('entriesFromDaily 读取 sections.awaiting_decision 的 gpt/owner 两组', () => {
  const entries = entriesFromDaily({
    generated_at_utc: NOW,
    sections: {awaiting_decision: {gpt: [{item: 'A'}], owner: [{item: 'B', first_seen: '2026-11-20T00:00:00Z'}]}},
  });
  assert.deepEqual(entries.map((e) => [e.item, e.group]), [['A', 'gpt'], ['B', 'owner']]);
});

test('slugDecisionId 保留可读字符并限制长度', () => {
  assert.equal(slugDecisionId('relay_paid_lane 重开 basis'), 'relay_paid_lane-重开-basis');
  assert.equal(slugDecisionId('   '), 'unnamed-decision');
  assert.ok(slugDecisionId('x'.repeat(300)).length <= 120);
});

test('CLI 默认 dry-run：只打印计划，不创建 tracking 目录', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-nag-'));
  const daily = path.join(dir, 'daily.json');
  fs.writeFileSync(daily, JSON.stringify({
    generated_at_utc: NOW,
    sections: {awaiting_decision: {
      gpt: [{item: 'relay_paid_lane 重开 basis'}, {item: 'D+1 旧项', first_seen: '2026-11-28T12:00:00Z'}],
    }},
  }));
  const tracking = path.join(dir, 'tracking');
  const out = execFileSync(process.execPath, ['scripts/decision-nag.mjs', '--daily', daily, '--tracking-dir', tracking, '--now', NOW, '--json'], {cwd: ROOT, encoding: 'utf8'});
  const plan = JSON.parse(out);
  assert.deepEqual(plan.silent.map((e) => e.item), ['relay_paid_lane 重开 basis']);
  assert.deepEqual(plan.digest.map((e) => e.item), ['D+1 旧项']);
  assert.equal(plan.write_tracking, false);
  assert.equal(fs.existsSync(tracking), false);
});

test('CLI --write-tracking 只记录已进入催办桶的项', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-nag-'));
  const daily = path.join(dir, 'daily.json');
  fs.writeFileSync(daily, JSON.stringify({
    generated_at_utc: NOW,
    sections: {awaiting_decision: {gpt: [{item: 'new item'}, {decision_id: 'old', item: 'old item', first_seen: '2026-11-22T12:00:00Z'}]}},
  }));
  const tracking = path.join(dir, 'tracking');
  execFileSync(process.execPath, ['scripts/decision-nag.mjs', '--daily', daily, '--tracking-dir', tracking, '--now', NOW, '--write-tracking', '--json'], {cwd: ROOT, encoding: 'utf8'});
  assert.deepEqual(fs.readdirSync(tracking), ['old.json']);
  const record = JSON.parse(fs.readFileSync(path.join(tracking, 'old.json'), 'utf8'));
  assert.equal(record.level, 'owner');
  assert.equal(record.last_nagged_at, new Date(NOW).toISOString());
});

test('levelForAge 边界：0/1/3/7', () => {
  assert.deepEqual([0, 1, 2, 3, 6, 7, 30].map(levelForAge), ['silent', 'digest', 'digest', 'escalate', 'escalate', 'owner', 'owner']);
});
