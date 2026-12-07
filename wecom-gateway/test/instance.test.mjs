import test from 'node:test';
import assert from 'node:assert/strict';

import { buildRuntime, healthIdentity } from '../src/instance.mjs';
import { routeMessage } from '../src/router.mjs';

function fakeConfig(extra = {}) {
  return {
    botId: 'bot_test_0001',
    secret: 'REAL_SECRET_SHOULD_NOT_LEAK',
    notifyToken: 'REAL_NOTIFY_SHOULD_NOT_LEAK',
    orchestratorKey: 'REAL_ORCH_KEY_SHOULD_NOT_LEAK',
    orchestratorUrl: 'https://orch.test/api?key=REAL_ORCH_KEY_SHOULD_NOT_LEAK',
    allowedUserids: [],
    isBootstrapAuth: true,
    maxReplyChars: 20000,
    ...extra
  };
}

const ctx = { msgid: 'm-1', userid: 'u-1', chattype: 'single', chatid: 'chat-abc', text: '/whoami' };

test('runtime 只保留布尔凭据状态，不持有密钥明文', () => {
  const runtime = buildRuntime({
    version: '0.1.0',
    config: fakeConfig(),
    env: { GATEWAY_INSTANCE_ID: 'inst-1', NODE_ENV: 'production', GATEWAY_CLUSTER: 'cluster-a', GATEWAY_GIT_COMMIT: 'deadbeefdeadbeef' },
    pid: 42,
    host: 'host-x'
  });
  const serialized = JSON.stringify(runtime);
  assert.ok(!serialized.includes('REAL_SECRET_SHOULD_NOT_LEAK'));
  assert.ok(!serialized.includes('REAL_NOTIFY_SHOULD_NOT_LEAK'));
  assert.ok(!serialized.includes('REAL_ORCH_KEY_SHOULD_NOT_LEAK'));
  assert.deepEqual(runtime.secrets, { botSecret: true, notifyToken: true, orchestratorKey: true });
});

test('/health 身份字段与 /whoami 回复一致', async () => {
  const runtime = buildRuntime({
    version: '9.8.7',
    config: fakeConfig(),
    env: { GATEWAY_INSTANCE_ID: 'inst-9', NODE_ENV: 'production', GATEWAY_CLUSTER: 'cluster-b', GATEWAY_GIT_COMMIT: 'abcdef123456' },
    pid: 7,
    host: 'host-consistency'
  });
  const deps = { config: fakeConfig(), runtime, getGatewayStatus: () => ({ connected: true, uptimeSec: 10 }) };
  const result = await routeMessage(ctx, deps);
  const ident = healthIdentity(runtime);
  assert.equal(ident.version, '9.8.7');
  assert.equal(ident.hostname, 'host-consistency');
  assert.equal(ident.instanceId, 'inst-9');
  assert.match(result.reply, /host-consistency/);
  assert.match(result.reply, /inst-9/);
  assert.match(result.reply, /9\.8\.7/);
  assert.match(result.reply, /chat-abc/);
  assert.match(result.reply, /cluster-b/);
  assert.match(result.reply, /Asia\/Shanghai/);
});
