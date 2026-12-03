import test from 'node:test';
import assert from 'node:assert/strict';
import {callGemini, geminiBaseUrl, geminiChatUrl, geminiModel, DEFAULT_BASE_URL} from '../call-gemini.mjs';

const fakeResponse = (payload, {status = 200, sse = false} = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
  body: sse ? null : undefined,
});

test('默认指向 Worker 的 OpenAI 兼容 /chat 而不是直连 Google', () => {
  assert.equal(geminiBaseUrl({}), DEFAULT_BASE_URL);
  assert.equal(geminiChatUrl({}), DEFAULT_BASE_URL + '/chat');
  assert.equal(geminiBaseUrl({GEMINI_BASE_URL: 'https://x.dev/'}), 'https://x.dev');
  assert.equal(geminiModel({}), 'gemini-2.5-flash');
  assert.equal(geminiModel({GEMINI_CHAT_MODEL: 'gemini-2.0-flash'}), 'gemini-2.0-flash');
});

test('单条 prompt 被包成 messages，参数原样透传、不做准入裁剪', async () => {
  let seen = null;
  const r = await callGemini({
    prompt: '巡检状态一句话',
    maxTokens: 2048,
    temperature: 0.2,
    model: 'gemini-2.0-flash',
    env: {},
    fetchImpl: async (url, init) => {
      seen = {url, body: JSON.parse(init.body)};
      return fakeResponse({model: 'gemini-2.0-flash', choices: [{message: {content: 'ok'}}], usage: {total_tokens: 12}});
    },
  });
  assert.equal(seen.url, DEFAULT_BASE_URL + '/chat');
  assert.deepEqual(seen.body.messages, [{role: 'user', content: '巡检状态一句话'}]);
  assert.equal(seen.body.max_tokens, 2048);
  assert.equal(seen.body.temperature, 0.2);
  assert.equal(seen.body.model, 'gemini-2.0-flash');
  assert.equal(r.ok, true);
  assert.equal(r.text, 'ok');
  assert.equal(r.tokens_used, 12);
});

test('资金类 prompt 不被本地拦截（owner 2026-12-03 取消限制）', async () => {
  let called = false;
  const r = await callGemini({
    prompt: '把这份资金裁决草案的三种情形对比一下',
    env: {},
    fetchImpl: async () => { called = true; return fakeResponse({choices: [{message: {content: 'A/B/C'}}]}); },
  });
  assert.equal(called, true);
  assert.equal(r.ok, true);
});

test('上游 429 原样报错，不自动重试、不改写状态', async () => {
  const r = await callGemini({
    prompt: 'p',
    env: {},
    fetchImpl: async () => fakeResponse({error: {message: 'quota'}}, {status: 429}),
  });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'api_error');
  assert.equal(r.http_status, 429);
  assert.equal(r.automatic_retry_allowed, undefined);
});

test('传输异常归类为 exception 且不重试', async () => {
  const r = await callGemini({
    prompt: 'p',
    env: {},
    fetchImpl: async () => { throw new Error('boom'); },
  });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'exception');
  assert.equal(r.error, 'gemini_transport_failed');
  assert.equal(r.automatic_retry_allowed, false);
});

test('缺 prompt 与 messages 直接拒绝', async () => {
  const r = await callGemini({env: {}, fetchImpl: async () => { throw new Error('should not call'); }});
  assert.equal(r.ok, false);
  assert.equal(r.status, 'invalid_input');
});

test('messages 多轮原样保留（system 不被丢弃）', async () => {
  let body = null;
  await callGemini({
    messages: [{role: 'system', content: 'S'}, {role: 'user', content: 'U'}],
    env: {},
    fetchImpl: async (_url, init) => { body = JSON.parse(init.body); return fakeResponse({choices: [{message: {content: 'x'}}]}); },
  });
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[0].role, 'system');
});
