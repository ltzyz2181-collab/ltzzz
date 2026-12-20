import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OPS_COMMANDS,
  configFromEnv,
  isOpsCommand,
  planWebhookReply,
  verifyWebhookSecret,
  webhookConflict
} from '../src/webhook.mjs';

const env = { TELEGRAM_ALLOWED_USER_IDS: '42', TELEGRAM_SECRET: 's3cret' };

const update = (text, fromId = 42, chatId = 42) => ({
  update_id: 1,
  message: { message_id: 1, text, from: { id: fromId, username: 'owner' }, chat: { id: chatId } }
});

describe('webhook secret', () => {
  it('fails closed when the secret is not configured', () => {
    assert.equal(verifyWebhookSecret('anything', ''), false);
    assert.equal(verifyWebhookSecret('anything', undefined), false);
    assert.equal(verifyWebhookSecret('', ''), false);
  });
  it('accepts the exact secret only', () => {
    assert.equal(verifyWebhookSecret('s3cret', 's3cret'), true);
    assert.equal(verifyWebhookSecret('s3creT', 's3cret'), false);
    assert.equal(verifyWebhookSecret('s3cre', 's3cret'), false);
    assert.equal(verifyWebhookSecret(undefined, 's3cret'), false);
  });
});

describe('ops command detection', () => {
  it('lists the merged Worker ops commands', () => {
    assert.deepEqual(
      [...OPS_COMMANDS].sort(),
      ['/blockers', '/dispatch', '/help', '/patrol', '/receipt', '/status', '/tasks', '/whoami']
    );
    assert.equal(isOpsCommand('/status'), true);
    assert.equal(isOpsCommand('/status@ltzzz_agi_lab_bot'), true);
    assert.equal(isOpsCommand('/start'), false);
    assert.equal(isOpsCommand('hello'), false);
  });
});

describe('single receiver', () => {
  it('blocks long-poll while a webhook URL is registered', () => {
    assert.equal(webhookConflict({ url: 'https://example.workers.dev/webhook' }), 'webhook_is_set');
    assert.equal(webhookConflict({ url: '' }), null);
    assert.equal(webhookConflict(undefined), null);
  });
});

describe('config from Worker bindings', () => {
  it('is bootstrap without allowlist and strict with it', () => {
    const a = configFromEnv({});
    assert.equal(a.isBootstrap, true);
    assert.equal(a.mode, 'webhook');
    const b = configFromEnv(env);
    assert.equal(b.isBootstrap, false);
    assert.deepEqual(b.allowedUserIds, ['42']);
  });
});

describe('webhook planning', () => {
  it('routes ops commands for an allowed user', () => {
    const r = planWebhookReply({ update: update('/status'), env });
    assert.equal(r.action, 'reply');
    assert.equal(r.code, 'status');
    assert.match(r.reply, /mode=webhook/);
  });

  it('denies non-allowlisted users outside bootstrap commands', () => {
    const r = planWebhookReply({ update: update('/status', 99, 99), env });
    assert.equal(r.action, 'reply');
    assert.equal(r.code, 'not_allowed');
    assert.match(r.reply, /未授权/);
  });

  it('denies /dispatch for non-allowlisted users', () => {
    const r = planWebhookReply({ update: update('/dispatch fix ci', 99, 99), env });
    assert.equal(r.code, 'not_allowed');
  });

  it('allows /whoami for non-allowlisted users', () => {
    const r = planWebhookReply({ update: update('/whoami', 99, 99), env });
    assert.equal(r.action, 'reply');
    assert.equal(r.code, 'whoami');
  });

  it('rejects every five-class message before routing', () => {
    for (const text of ['请转资金到钱包', '导出私钥', '执行五签 Safe', '退款终态确认', '帮我签名']) {
      const r = planWebhookReply({ update: update(text), env });
      assert.equal(r.action, 'reply', text);
      assert.equal(r.code, 'five_class_reject', text);
      assert.match(r.reply, /拒绝/);
    }
  });

  it('rejects five-class content inside /dispatch', () => {
    const r = planWebhookReply({ update: update('/dispatch 导出私钥'), env });
    assert.equal(r.code, 'five_class_reject');
  });

  it('keeps ordinary content on the legacy reply path', () => {
    const r = planWebhookReply({ update: update('/start'), env });
    assert.equal(r.action, 'legacy');
    assert.equal(r.text, '/start');
  });

  it('ignores updates without text', () => {
    const r = planWebhookReply({ update: { update_id: 2, message: { chat: { id: 1 } } }, env });
    assert.equal(r.action, 'ignore');
  });
});
