import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { TaskStore } from '../src/task-store.mjs';
import { createGatewayHttpServer } from '../src/http.mjs';

const alpha = 'a'.repeat(32);
const beta = 'b'.repeat(32);

async function withServer(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ltzzz-http-'));
  const taskStore = new TaskStore(dir);
  await taskStore.load();
  const auditEvents = [];
  const sent = [];
  const config = {
    botId: 'bot-test',
    notifyToken: '',
    seatTokens: { 'desktop-claude': alpha, 'desktop-gpt': beta },
    hasSeatTokens: true,
    isBootstrapAuth: false,
    orchestratorUrl: '',
    maxReplyChars: 20000
  };
  const server = createGatewayHttpServer({
    config,
    runtime: {
      version: '0.1.0',
      hostname: 'host-test',
      instanceId: 'host-test-1',
      nodeEnv: 'test',
      commit: 'abcdef1',
      timezone: 'Asia/Shanghai'
    },
    audit: { info: async (event, detail) => auditEvents.push({ event, detail }) },
    taskStore,
    deduper: { size: () => 0 },
    getGatewayStatus: () => ({ connected: true, authenticated: true, lastError: '', uptimeSec: 7 }),
    sendMessage: async (chatid, message) => sent.push({ chatid, message })
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ base, auditEvents, sent, taskStore });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
}

test('/health 无需令牌且公开 200', async () => {
  await withServer(async ({ base }) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, 'ltzzz-wecom-gateway');
    assert.equal(body.seatTokenCount, 2);
  });
});

test('两个不同席位 token 都能 /notify，审计记录 seat', async () => {
  await withServer(async ({ base, auditEvents, sent }) => {
    const first = await fetch(`${base}/notify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${alpha}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatid: 'chat-1', content: 'alpha ping' })
    });
    assert.equal(first.status, 200);
    assert.equal((await first.json()).seat, 'desktop-claude');

    const second = await fetch(`${base}/notify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${beta}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatid: 'chat-2', content: 'beta ping' })
    });
    assert.equal(second.status, 200);
    assert.equal((await second.json()).seat, 'desktop-gpt');

    assert.equal(sent.length, 2);
    const seats = auditEvents.filter((e) => e.event === 'sent').map((e) => e.detail.seat);
    assert.deepEqual(seats, ['desktop-claude', 'desktop-gpt']);
  });
});

test('错误 token 被 401 拒绝且不写审计 sent', async () => {
  await withServer(async ({ base, auditEvents }) => {
    const res = await fetch(`${base}/notify`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatid: 'chat-1', content: 'nope' })
    });
    assert.equal(res.status, 401);
    assert.equal(auditEvents.filter((e) => e.event === 'sent').length, 0);
  });
});

test('/task 记录 seat，并在任务对象与审计中可回读', async () => {
  await withServer(async ({ base, auditEvents }) => {
    const res = await fetch(`${base}/task`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${beta}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '席位任务', userid: 'desktop-gpt', msgid: 'm-1' })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.seat, 'desktop-gpt');
    assert.equal(body.task.seat, 'desktop-gpt');
    const created = auditEvents.find((e) => e.event === 'task_created');
    assert.equal(created.detail.seat, 'desktop-gpt');
  });
});

test('/tasks 使用席位 token 可读且返回 seat', async () => {
  await withServer(async ({ base }) => {
    const res = await fetch(`${base}/tasks`, { headers: { Authorization: `Bearer ${alpha}` } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.seat, 'desktop-claude');
    assert.ok(Array.isArray(body.tasks));
  });
});
