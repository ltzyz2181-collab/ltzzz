import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { TaskStore, TASK_STATES, isValidState } from '../src/task-store.mjs';
import { MessageDeduper } from '../src/dedupe.mjs';

async function withDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ltzzz-wecom-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('七态定义完整且状态校验正确', () => {
  assert.deepEqual([...TASK_STATES].sort(), [
    'blocked',
    'cancelled',
    'done',
    'failed',
    'received',
    'routed',
    'running'
  ].sort());
  assert.equal(isValidState('done'), true);
  assert.equal(isValidState('unknown'), false);
});

test('创建任务、重复 msgid 幂等、状态流转与重放', async () => {
  await withDir(async (dir) => {
    const store = new TaskStore(dir);
    await store.load();

    const first = await store.create({
      msgid: 'msg-1',
      userid: 'user-a',
      chattype: 'single',
      chatid: 'chat-1',
      text: '检查日报'
    });
    assert.equal(first.duplicate, false);
    assert.match(first.task.id, /^LTZ-\d{8}-0001$/);
    assert.equal(first.task.state, 'received');

    const second = await store.create({
      msgid: 'msg-1',
      userid: 'user-a',
      chattype: 'single',
      chatid: 'chat-1',
      text: '检查日报'
    });
    assert.equal(second.duplicate, true);
    assert.equal(second.task.id, first.task.id);

    await store.transition(first.task.id, 'routed', 'to orchestrator');
    await store.transition(first.task.id, 'done', 'ok');
    assert.equal(store.get(first.task.id).state, 'done');

    const reloaded = new TaskStore(dir);
    await reloaded.load();
    assert.equal(reloaded.get(first.task.id).state, 'done');
    assert.equal(reloaded.getByMsgid('msg-1').id, first.task.id);
    assert.equal(reloaded.counts().done, 1);
  });
});

test('非法状态被拒绝', async () => {
  await withDir(async (dir) => {
    const store = new TaskStore(dir);
    const { task } = await store.create({
      msgid: 'msg-2',
      userid: 'u',
      chattype: 'single',
      text: 'x'
    });
    await assert.rejects(() => store.transition(task.id, 'not-a-state'), /非法任务状态/);
  });
});

test('消息幂等器跨重启保持去重', async () => {
  await withDir(async (dir) => {
    const d1 = new MessageDeduper(dir);
    assert.equal((await d1.checkAndMark('m-1')).duplicate, false);
    assert.equal((await d1.checkAndMark('m-1')).duplicate, true);

    const d2 = new MessageDeduper(dir);
    assert.equal((await d2.checkAndMark('m-1')).duplicate, true);
    assert.equal((await d2.checkAndMark('m-2')).duplicate, false);
  });
});
