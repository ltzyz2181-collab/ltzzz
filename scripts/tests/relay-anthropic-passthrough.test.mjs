import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { MAX_REQUEST_BYTES, fitAnthropicRequest, utf8Bytes } from '../../workers/relay-proxy/worker.mjs';

const ENV = { DEEPSEEK_ANTHROPIC_BASE: 'https://api.deepseek.com/anthropic' };

function msg(role, text, extra = {}) {
  return { role, content: [{ type: 'text', text, ...extra }] };
}

function bigConversation(turns = 24, size = 60000) {
  const pad = 'x'.repeat(size);
  const messages = [];
  for (let index = 0; index < turns; index += 1) messages.push(msg(index % 2 === 0 ? 'user' : 'assistant', pad + index));
  return { model: 'deepseek-chat', max_tokens: 512, messages };
}

test('oversized Anthropic body is cut before a plain user turn', () => {
  const body = bigConversation();
  assert.ok(utf8Bytes(JSON.stringify(body)) > MAX_REQUEST_BYTES);
  const fitted = fitAnthropicRequest(body);
  assert.equal(fitted.ok, true);
  assert.ok(fitted.trimmed > 0);
  assert.ok(fitted.bytes <= MAX_REQUEST_BYTES);
  assert.equal(fitted.body.messages[0].role, 'user');
  assert.equal(fitted.body.messages.at(-1).content[0].text, body.messages.at(-1).content[0].text);
});

test('tool_result turns are never used as a cut point', () => {
  const pad = 'y'.repeat(60000);
  const messages = [
    msg('user', pad + 0),
    { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: pad }] },
    msg('assistant', pad + 1),
    msg('user', 'short tail'),
  ];
  const fitted = fitAnthropicRequest({ model: 'deepseek-chat', max_tokens: 256, messages });
  assert.equal(fitted.ok, true);
  assert.equal(fitted.body.messages[0].role, 'user');
  assert.notEqual(fitted.body.messages[0].content?.[0]?.type, 'tool_result');
  assert.equal(fitted.body.messages.at(-1).content[0].text, 'short tail');
});

test('a single oversized turn is compacted instead of failing the run', () => {
  const body = { model: 'deepseek-chat', max_tokens: 512, messages: [msg('user', 'z'.repeat(MAX_REQUEST_BYTES + 900000))] };
  const fitted = fitAnthropicRequest(body);
  assert.equal(fitted.ok, true);
  assert.ok(fitted.compacted > 0);
  assert.ok(fitted.bytes <= MAX_REQUEST_BYTES);
  assert.ok(fitted.body.messages[0].content[0].text.startsWith('zzzz'));
});

test('tool_result-only history compacts in place and keeps the pairing', () => {
  const pad = 'q'.repeat(700000);
  const messages = [
    msg('user', pad),
    { role: 'assistant', content: [{ type: 'tool_use', id: 't9', name: 'Read', input: { file_path: 'big.log' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't9', content: pad }] },
  ];
  const fitted = fitAnthropicRequest({ model: 'deepseek-chat', max_tokens: 256, messages });
  assert.equal(fitted.ok, true);
  assert.ok(fitted.compacted > 0);
  assert.ok(fitted.bytes <= MAX_REQUEST_BYTES);
  const toolUse = fitted.body.messages.find((m) => m.content?.some?.((b) => b.type === 'tool_use' && b.id === 't9'));
  const toolResult = fitted.body.messages.find((m) => m.content?.some?.((b) => b.type === 'tool_result' && b.tool_use_id === 't9'));
  assert.ok(toolUse && toolResult);
});

test('handler forwards the caller credential and trimmed body to DeepSeek', async () => {
  const originalFetch = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ id: 'msg_1', type: 'message' }), {
      status: 200,
      headers: { 'content-type': 'application/json', 'request-id': 'req_1' },
    });
  };
  try {
    const response = await worker.fetch(
      new Request('https://relay.ltzzz.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer caller-key', 'anthropic-version': '2023-06-01' },
        body: JSON.stringify(bigConversation()),
      }),
      ENV,
    );
    assert.equal(response.status, 200);
    assert.ok(Number(response.headers.get('x-ltzzz-trimmed-messages')) > 0);
    assert.equal(response.headers.get('x-ltzzz-deep-trim'), '1');
    assert.equal(seen.url, 'https://api.deepseek.com/anthropic/v1/messages');
    assert.equal(seen.headers.get('authorization'), 'Bearer caller-key');
    assert.equal(seen.headers.get('anthropic-version'), '2023-06-01');
    assert.ok(utf8Bytes(JSON.stringify(seen.body)) <= MAX_REQUEST_BYTES);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('count_tokens is forwarded without trimming', async () => {
  const originalFetch = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ input_tokens: 3 }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const body = { model: 'deepseek-chat', messages: [msg('user', 'hi')] };
    const response = await worker.fetch(
      new Request('https://relay.ltzzz.com/v1/messages/count_tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': 'caller-key' },
        body: JSON.stringify(body),
      }),
      ENV,
    );
    assert.equal(response.status, 200);
    assert.equal(seen.url, 'https://api.deepseek.com/anthropic/v1/messages/count_tokens');
    assert.equal(seen.body.messages.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('missing credential is rejected before any upstream call', async () => {
  const response = await worker.fetch(
    new Request('https://relay.ltzzz.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'deepseek-chat', messages: [msg('user', 'hi')] }),
    }),
    ENV,
  );
  assert.equal(response.status, 401);
});
