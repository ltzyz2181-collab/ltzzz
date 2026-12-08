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

test('GATEWAY_SEAT_TOKENS 解析为 seat -> token，公开配置只暴露数量', () => {
  const config = loadConfig({
    ...base,
    GATEWAY_SEAT_TOKENS: JSON.stringify({ 'desktop-claude': 'a'.repeat(32), 'desktop-gpt': 'b'.repeat(32) })
  });
  assert.equal(config.seatTokens['desktop-claude'], 'a'.repeat(32));
  assert.equal(config.seatTokens['desktop-gpt'], 'b'.repeat(32));
  assert.equal(config.hasSeatTokens, true);
  const pub = publicConfig(config);
  assert.equal(pub.seatTokensConfigured, true);
  assert.equal(pub.seatTokenCount, 2);
  const serialized = JSON.stringify(pub);
  assert.ok(!serialized.includes('a'.repeat(32)), '公开配置不得出现 token 值');
  assert.ok(!serialized.includes('b'.repeat(32)), '公开配置不得出现 token 值');
});

test('GATEWAY_SEAT_TOKENS 非法输入 fail-closed', () => {
  assert.throws(() => loadConfig({ ...base, GATEWAY_SEAT_TOKENS: '{bad' }), /JSON 对象/);
  assert.throws(() => loadConfig({ ...base, GATEWAY_SEAT_TOKENS: '[]' }), /JSON 对象/);
  assert.throws(() => loadConfig({ ...base, GATEWAY_SEAT_TOKENS: '{"x":""}' }), /token 为空/);
  assert.throws(() => loadConfig({ ...base, GATEWAY_SEAT_TOKENS: '{"x":"short"}' }), /长度不足 16/);
  assert.throws(
    () => loadConfig({ ...base, GATEWAY_SEAT_TOKENS: '{"legacy":"t1"}' }),
    /保留席位名 legacy/
  );
  const same = 'x'.repeat(16);
  assert.throws(
    () => loadConfig({ ...base, GATEWAY_SEAT_TOKENS: JSON.stringify({ a: same, b: same }) }),
    /重复 token/
  );
  assert.throws(
    () =>
      loadConfig({
        ...base,
        GATEWAY_NOTIFY_TOKEN: 'c'.repeat(32),
        GATEWAY_SEAT_TOKENS: JSON.stringify({ 'desktop-claude': 'c'.repeat(32) })
      }),
    /不能与席位 token 相同/
  );
});

test('对外监听可只配席位 token', () => {
  const config = loadConfig({
    ...base,
    GATEWAY_HTTP_HOST: '0.0.0.0',
    GATEWAY_SEAT_TOKENS: JSON.stringify({ 'desktop-claude': 'a'.repeat(32) })
  });
  assert.equal(config.httpHost, '0.0.0.0');
  assert.equal(config.hasSeatTokens, true);
});
