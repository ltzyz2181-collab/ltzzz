import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {summarizeMirror, readMirror, mergeIntoReceipt, SCHEMA} from '../read-linear-mirror.mjs';

const fixture = (over = {}) => ({
  schema: SCHEMA,
  source: 'native_linear_api_read',
  snapshot_semantics: 'atomic_single_query',
  read_finished_at_utc: '2026-12-06T08:27:03.526Z',
  stale_after_seconds: 86400,
  issue_count: 4,
  response_sha256: 'abc',
  issues: [
    {id: 'LTZ-1', title: 'A', status: 'In Progress', status_type: 'started', priority: {value: 1, name: 'Urgent'}, updated_at: '2026-12-06T01:00:00Z'},
    {id: 'LTZ-2', title: 'B', status: 'Todo', status_type: 'unstarted', priority: {value: 3, name: 'Medium'}, updated_at: '2026-12-05T01:00:00Z'},
    {id: 'LTZ-3', title: 'C', status: 'Done', status_type: 'completed', priority: {value: 0, name: 'No priority'}, updated_at: '2026-12-04T01:00:00Z'},
    {id: 'LTZ-4', title: 'D', status: 'Backlog', status_type: 'backlog', priority: {value: 2, name: 'High'}, updated_at: '2026-12-06T02:00:00Z'},
  ],
  ...over,
});

const at = new Date('2026-12-06T12:27:03.526Z');

test('summarize: counts by state/priority and lists open issues by priority', () => {
  const s = summarizeMirror(fixture(), {now: at});
  assert.equal(s.status, 'ok');
  assert.equal(s.read_only, true);
  assert.equal(s.writes_performed, false);
  assert.equal(s.issue_count, 4);
  assert.equal(s.open_count, 3);
  assert.deepEqual(s.by_state, {started: 1, unstarted: 1, completed: 1, backlog: 1});
  assert.deepEqual(s.top_open.map(i => i.id), ['LTZ-1', 'LTZ-4', 'LTZ-2']);
  assert.equal(s.stale, false);
  assert.equal(s.age_hours, 4);
});

test('summarize: marks stale when older than the limit', () => {
  const s = summarizeMirror(fixture(), {now: new Date('2026-12-08T12:00:00Z')});
  assert.equal(s.stale, true);
  assert.match(s.stale_reason, /over_26h/);
});

test('summarize: missing timestamp is stale, not silently fresh', () => {
  const s = summarizeMirror(fixture({read_finished_at_utc: undefined, read_started_at_utc: undefined}), {now: at});
  assert.equal(s.age_hours, null);
  assert.equal(s.stale, true);
  assert.equal(s.stale_reason, 'exported_at_missing');
});

test('summarize: rejects wrong schema instead of guessing', () => {
  const s = summarizeMirror({schema: 'other', issues: []}, {now: at});
  assert.equal(s.status, 'invalid');
  assert.equal(s.reason, 'bad_schema');
});

test('readMirror: missing file is missing, not ok', () => {
  const s = readMirror({root: os.tmpdir(), mirrorPath: 'definitely-not-here.json'});
  assert.equal(s.status, 'missing');
  assert.equal(s.reason, 'file_not_found');
});

test('readMirror: invalid json is invalid, not ok', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linear-mirror-'));
  const file = path.join(dir, 'bad.json');
  fs.writeFileSync(file, '{not json');
  const s = readMirror({root: dir, mirrorPath: 'bad.json'});
  assert.equal(s.status, 'invalid');
  assert.equal(s.reason, 'invalid_json');
});

test('mergeIntoReceipt: keeps existing fields and adds linear_mirror', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linear-receipt-'));
  const file = path.join(dir, 'daily.json');
  fs.writeFileSync(file, JSON.stringify({schema: 'ltzzz.deep.daily.v1', status: 'daily_result_readback_complete'}));
  const summary = summarizeMirror(fixture(), {now: at});
  const merged = mergeIntoReceipt(file, summary);
  assert.equal(merged.status, 'daily_result_readback_complete');
  assert.equal(merged.linear_mirror.status, 'ok');
  const reread = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(reread.linear_mirror.open_count, 3);
});
