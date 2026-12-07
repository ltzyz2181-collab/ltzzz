import test from 'node:test';
import assert from 'node:assert/strict';

import { loadConfig, publicConfig } from '../src/config.mjs';

const base = { WECOM_BOT_ID: 'aibot-x', WECOM_SECRET: 'secret-x' };

test('缺少 Bot ID / Secret 直接失败', () => {
  assert.throws(() => loadConfig({}), /WECOM_BOT_ID/);
  assert.throws(() => loadConfig({ WECOM_BOT_ID: 'a' }), /WECOM_SECRET/);
});

test('默认回环监听与 bootstrap 鉴权', () => {
  const config = loadConfig(base);
  assert.equal(config.httpHost, '127.0.0.1');
  assert.equal(config.httpPort, 8787);
  assert.equal(config.isBootstrapAuth, true);
  assert.equal(config.orchestratorConfigured, undefined);
});

test('对外监听必须配 notify token', () => {
  assert.throws(() => loadConfig({ ...base, GATEWAY_HTTP_HOST: '0.0.0.0' }), /GATEWAY_NOTIFY_TOKEN/);
  const config = loadConfig({ ...base, GATEWAY_HTTP_HOST: '0.0.0.0', GATEWAY_NOTIFY_TOKEN: 't' });
  assert.equal(config.notifyToken, 't');
});

test('allowlist 与编排配置被正确解析', () => {
  const config = loadConfig({
    ...base,
    WECOM_ALLOWED_USERIDS: 'u1, u2',
    ORCHESTRATOR_URL: 'https://example.test/orchestrate',
    ORCHESTRATOR_KEY: 'k'
  });
  assert.deepEqual(config.allowedUserids, ['u1', 'u2']);
  assert.equal(config.isBootstrapAuth, false);
  assert.equal(config.orchestratorUrl, 'https://example.test/orchestrate');
  const pub = publicConfig(config);
  assert.equal(pub.auth, 'allowlist');
  assert.equal(pub.orchestratorConfigured, true);
  assert.equal(pub.notifyTokenConfigured, false);
});
