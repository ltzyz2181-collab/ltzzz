// Exercises the real Worker entry (telegram-bot-worker.js) with a stubbed
// Telegram API, so the merged ops routes are verified end to end without a token.

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../telegram-bot-worker.js';

const ENV = {
  TELEGRAM_BOT_TOKEN: 'stub-token-not-real',
  TELEGRAM_SECRET: 'hook-secret',
  TELEGRAM_ALLOWED_USER_IDS: '42'
};

let sent;
let originalFetch;

beforeEach(() => {
  sent = [];
  originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    return { ok: true, json: async () => ({ ok: true, result: true }) };
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function post(text, { fromId = 42, chatId = 42 } = {}) {
  return new Request('https://ltzzz-telegram-bot.ltzyz2181.workers.dev/webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': 'hook-secret'
    },
    body: JSON.stringify({
      update_id: 10,
      message: { message_id: 3, text, from: { id: fromId, username: 'owner' }, chat: { id: chatId } }
    })
  });
}

describe('worker health', () => {
  it('advertises webhook mode and the merged ops commands without leaking the token', async () => {
    const res = await worker.fetch(new Request('https://x/health'), ENV);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.mode, 'webhook');
    assert.equal(body.has_secret, true);
    assert.ok(body.ops_commands.includes('/status'));
    assert.equal(JSON.stringify(body).includes('stub-token-not-real'), false);
  });
});

describe('worker webhook gate', () => {
  it('rejects a wrong or missing secret with 403 and sends nothing', async () => {
    const wrong = new Request('https://x/webhook', {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 'nope' },
      body: '{}'
    });
    const res = await worker.fetch(wrong, ENV);
    assert.equal(res.status, 403);

    const missing = new Request('https://x/webhook', { method: 'POST', body: '{}' });
    assert.equal((await worker.fetch(missing, ENV)).status, 403);

    const noSecretConfigured = await worker.fetch(post('/status'), { ...ENV, TELEGRAM_SECRET: '' });
    assert.equal(noSecretConfigured.status, 403);
    assert.equal(sent.length, 0);
  });
});

describe('worker ops routes', () => {
  it('answers /status for an allowlisted user', async () => {
    const res = await worker.fetch(post('/status'), ENV);
    const body = await res.json();
    assert.equal(body.action, 'reply');
    assert.equal(body.code, 'status');
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /sendMessage$/);
    assert.match(sent[0].body.text, /telegram-gateway ok/);
  });

  it('answers /tasks, /blockers, /receipt, /patrol and /whoami', async () => {
    for (const [cmd, code] of [
      ['/tasks', 'tasks'],
      ['/blockers', 'blockers'],
      ['/receipt', 'receipt'],
      ['/patrol', 'patrol'],
      ['/whoami', 'whoami']
    ]) {
      sent = [];
      const body = await (await worker.fetch(post(cmd), ENV)).json();
      assert.equal(body.code, code, cmd);
      assert.equal(sent.length, 1, cmd);
    }
  });

  it('denies a user outside the allowlist', async () => {
    const res = await worker.fetch(post('/status', { fromId: 99, chatId: 99 }), ENV);
    const body = await res.json();
    assert.equal(body.code, 'not_allowed');
    assert.match(sent[0].body.text, /未授权/);
  });

  it('refuses five-class text without touching any five-class path', async () => {
    const res = await worker.fetch(post('请帮我签名并转账 5 ETH'), ENV);
    const body = await res.json();
    assert.equal(body.code, 'five_class_reject');
    assert.match(sent[0].body.text, /拒绝/);
    assert.equal(sent.length, 1);
  });

  it('keeps ordinary content on the legacy English replies', async () => {
    const res = await worker.fetch(post('/start'), ENV);
    const body = await res.json();
    assert.equal(body.action, 'legacy');
    assert.match(sent[0].body.text, /Welcome to LTZZZ/);
  });
});
