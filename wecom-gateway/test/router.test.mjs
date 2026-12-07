import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { TaskStore } from '../src/task-store.mjs';
import { routeMessage } from '../src/router.mjs';

async function makeDeps(overrides = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ltzzz-router-'));
  const taskStore = new TaskStore(dir);
  await taskStore.load();
  const auditEvents = [];
  const deps = {
    config: {
      isBootstrapAuth: true,
      allowedUserids: [],
      orchestratorConfigured: false,
      orchestratorUrl: '',
      maxReplyChars: 20000
    },
    taskStore,
    audit: { info: async (event, detail) => auditEvents.push({ event, detail }) },
    getGatewayStatus: () => ({ connected: true, uptimeSec: 12 }),
    callOrchestrator: async () => ({ text: '编排摘要' }),
    ...overrides
  };
  return { deps, dir, auditEvents };
}

const ctx = {
  msgid: 'msg-1',
  userid: 'user-a',
  chattype: 'single',
  chatid: 'chat-1',
  text: ''
};

test('/whoami 始终允许并返回会话信息', async () => {
  const { deps, dir } = await makeDeps({ config: { ...undefined, isBootstrapAuth: false, allowedUserids: ['other'], orchestratorConfigured: false, maxReplyChars: 20000 } });
  try {
    const result = await routeMessage({ ...ctx, text: '/whoami' }, deps);
    assert.match(result.reply, /user-a/);
    assert.match(result.reply, /chat-1/);
    assert.equal(result.task, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/whoami 返回部署自检字段且不回显任何凭据', async () => {
  const { deps, dir } = await makeDeps({
    config: {
      isBootstrapAuth: false,
      allowedUserids: ['other'],
      orchestratorConfigured: true,
      orchestratorUrl: 'https://user:pass@api-orch.test/orchestrate?key=ORCHKEY',
      maxReplyChars: 20000,
      secret: 'SUPERSECRET',
      notifyToken: 'NOTIFYTOKEN123',
      orchestratorKey: 'ORCHKEY',
      botId: 'bot_abcdef123456'
    },
    runtime: {
      service: 'ltzzz-wecom-gateway',
      version: '0.1.0',
      hostname: 'host-a',
      instanceId: 'host-a-123',
      pid: 123,
      nodeEnv: 'production',
      commit: 'abcdef1234567890',
      cluster: 'gw-test',
      botId: 'bot_abcdef123456',
      startedAt: Date.now() - 5000,
      orchestratorConfigured: true,
      upstream: 'https://user:pass@api-orch.test/orchestrate?key=ORCHKEY',
      secrets: { botSecret: true, notifyToken: true, orchestratorKey: true }
    }
  });
  try {
    const result = await routeMessage({ ...ctx, text: '/whoami' }, deps);
    const reply = result.reply;
    assert.equal(result.task, null);
    // 必含字段
    assert.match(reply, /ltzzz-wecom-gateway/);
    assert.match(reply, /host-a/);
    assert.match(reply, /0\.1\.0/);
    assert.match(reply, /production/);
    assert.match(reply, /Asia\/Shanghai/);
    assert.match(reply, /chat-1/);
    assert.match(reply, /https:\/\/api-orch\.test\/orchestrate/);
    assert.match(reply, /gw-test/);
    assert.match(reply, /bot_secret 已配置/);
    assert.match(reply, /notify_token 已配置/);
    assert.match(reply, /orchestrator_key 已配置/);
    // 绝不回显凭据
    for (const secret of ['SUPERSECRET', 'NOTIFYTOKEN123', 'ORCHKEY', 'user:pass']) {
      assert.ok(!reply.includes(secret), `回复中不应出现 ${secret}`);
    }
    assert.ok(reply.length < 2000, 'whoami 回复应短于 2000 字符');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/whoami 时间按 Asia/Shanghai 输出且格式固定', async () => {
  const result = await routeMessage({ ...ctx, text: '/whoami' }, (await makeDeps()).deps);
  const stamp = result.reply.match(/时间：(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \+08:00 \(Asia\/Shanghai\)/);
  assert.ok(stamp, `未匹配到时间字段：${result.reply.split('\n').find((l) => l.startsWith('时间'))}`);
  const hour = Number(stamp[1].slice(11, 13));
  assert.ok(hour >= 0 && hour <= 23, `小时越界：${hour}`);
});

test('allowlist 外用户被拒绝', async () => {
  const { deps, dir, auditEvents } = await makeDeps({
    config: { isBootstrapAuth: false, allowedUserids: ['owner'], orchestratorConfigured: false, maxReplyChars: 20000 }
  });
  try {
    const result = await routeMessage({ ...ctx, text: '/status' }, deps);
    assert.match(result.reply, /未授权/);
    assert.ok(auditEvents.some((e) => e.event === 'auth_denied'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/task 在未配置编排时只登记并置 done', async () => {
  const { deps, dir } = await makeDeps();
  try {
    const result = await routeMessage({ ...ctx, text: '/task 检查今日日报' }, deps);
    assert.match(result.reply, /LTZ-/);
    assert.equal(result.task.state, 'done');
    assert.equal(deps.taskStore.counts().done, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/task 配置编排时调用并返回摘要', async () => {
  const { deps, dir } = await makeDeps({
    config: { isBootstrapAuth: true, allowedUserids: [], orchestratorConfigured: true, orchestratorUrl: 'https://example.test/orchestrate', maxReplyChars: 20000 },
    callOrchestrator: async () => ({ text: '四个席位已汇总' })
  });
  try {
    const result = await routeMessage({ ...ctx, text: '/task 分析一下' }, deps);
    assert.match(result.reply, /四个席位已汇总/);
    assert.equal(result.task.state, 'done');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('同一 msgid 重复任务返回已有任务', async () => {
  const { deps, dir } = await makeDeps();
  try {
    const first = await routeMessage({ ...ctx, text: '/task A' }, deps);
    const second = await routeMessage({ ...ctx, text: '/task A' }, deps);
    assert.match(second.reply, /重复消息/);
    assert.equal(second.task.id, first.task.id);
    assert.equal(deps.taskStore.counts().done, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
