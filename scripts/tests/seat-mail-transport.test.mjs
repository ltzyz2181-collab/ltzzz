import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveSeatTransport, TRANSPORT_ENV_MAP} from '../seat-mail.mjs';

const registry = {
  seats: [
    {id: 'deep', address: 'qwe2181@126.com', transport: 'smtp_net126'},
    {id: 'desktop_gpt', address: '306122054@qq.com', transport: 'seat_mail_relay'},
  ],
};

const net126Env = {
  NET126_SMTP_HOST: 'smtp.126.com',
  NET126_SMTP_PORT: '465',
  NET126_USER: 'qwe2181@126.com',
  NET126_AUTH_CODE: 'auth-code-value',
};

test('deep 走 126 专属出口：NET126_* 映射到 MAIL_SMTP_*', () => {
  const out = resolveSeatTransport({registry, seat: 'deep', env: net126Env});
  assert.equal(out.transport, 'smtp_net126');
  assert.equal(out.ready, true);
  assert.equal(out.overrides.MAIL_SMTP_HOST, 'smtp.126.com');
  assert.equal(out.overrides.MAIL_SMTP_PORT, '465');
  assert.equal(out.overrides.MAIL_SMTP_USER, 'qwe2181@126.com');
  assert.equal(out.overrides.MAIL_SMTP_PASSWORD, 'auth-code-value');
});

test('声明 126 出口但凭据缺失时 fail-closed，不回落共享 QQ', () => {
  const out = resolveSeatTransport({registry, seat: 'deep', env: {MAIL_SMTP_USER: 'shared@qq.com', MAIL_SMTP_PASSWORD: 'x'}});
  assert.equal(out.ready, false);
  assert.notEqual(out.overrides.MAIL_SMTP_USER, 'shared@qq.com');
});

test('seat id 的 _ 与 - 视为同一席位', () => {
  const out = resolveSeatTransport({registry, seat: 'desktop-gpt', env: {}});
  assert.equal(out.transport, 'seat_mail_relay');
  assert.equal(out.address, '306122054@qq.com');
});

test('未声明专属出口的席位不加覆盖，保持共享出口', () => {
  const out = resolveSeatTransport({registry, seat: 'desktop_gpt', env: {MAIL_SMTP_USER: 'shared@qq.com'}});
  assert.deepEqual(out.overrides, {});
  assert.equal(out.ready, true);
});

test('未登记席位保持历史行为', () => {
  const out = resolveSeatTransport({registry, seat: 'unknown-seat', env: {}});
  assert.equal(out.transport, 'default_shared');
  assert.equal(out.ready, true);
});

test('126 出口只读 NET126_*，不读 MAIL_SMTP_*', () => {
  assert.deepEqual(Object.keys(TRANSPORT_ENV_MAP.smtp_net126).sort(), ['host', 'password', 'port', 'user']);
  const out = resolveSeatTransport({registry, seat: 'deep', env: {MAIL_SMTP_HOST: 'smtp.qq.com', MAIL_SMTP_USER: 'q', MAIL_SMTP_PASSWORD: 'p'}});
  assert.equal(out.overrides.MAIL_SMTP_HOST, '');
});
