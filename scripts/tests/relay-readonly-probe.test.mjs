import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {SCHEMA, probeReadonly, writeProbeReceipt} from '../relay-readonly-probe.mjs';

const reply = (status, body) => ({status, ok: status >= 200 && status < 300, json: async () => body});
const unauthorized = () => reply(401, {error: {code: 'proxy_unauthorized'}});
const SECRET = 'relay-secret-token-should-never-be-written';

function routedFetch({anonState = unauthorized(), anonChat = unauthorized(), authState} = {}) {
  const seen = [];
  const fetchImpl = async (url, options = {}) => {
    seen.push({url, method: options.method, headers: options.headers || {}});
    const seatToken = (options.headers || {})['x-ltzzz-seat-token'] || '';
    if (url.endsWith('/chat/completions')) return anonChat;
    if (seatToken) return authState ?? reply(200, {ok: true, balance_usd: 12.34, limits: {}});
    return anonState;
  };
  return {fetchImpl, seen};
}

test('匿名两个入口都 401 proxy_unauthorized、带 token 只读 200 时 verdict=up，且不产生付费调用', async () => {
  const {fetchImpl, seen} = routedFetch();
  const report = await probeReadonly({
    baseUrl: 'https://relay.ltzzz.com/v1',
    token: SECRET,
    fetchImpl,
    now: new Date('2026-12-05T10:00:00.000Z'),
  });
  assert.equal(report.schema, SCHEMA);
  assert.equal(report.verdict, 'up');
  assert.equal(report.paid_calls, 0);
  assert.equal(report.upstream_calls, 0);
  assert.equal(report.model_calls, 0);
  assert.equal(report.token_used, true);
  assert.equal(report.secrets_included, false);
  assert.equal(report.checks.length, 3);
  assert.ok(report.checks.every((check) => check.ok === true));
  assert.deepEqual(seen.map((call) => call.method), ['GET', 'POST', 'GET']);
  assert.match(seen[0].url, /\/v1\/budget\/state$/);
  assert.match(seen[1].url, /\/v1\/chat\/completions$/);
  // worker.mjs 只认 x-ltzzz-seat-token；Bearer 会被当匿名 401。
  assert.equal(seen[2].headers['x-ltzzz-seat-token'], SECRET);
  assert.equal(seen[2].headers.authorization, undefined);
  // 回执只允许状态码/错误码，不落 token 与余额。
  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, new RegExp(SECRET));
  assert.doesNotMatch(serialized, /12\.34|balance_usd/);
});

test('未提供 token 时跳过带鉴权检查，匿名闸通过仍为 up', async () => {
  const {fetchImpl, seen} = routedFetch();
  const report = await probeReadonly({baseUrl: 'https://relay.ltzzz.com/v1', token: '', fetchImpl});
  assert.equal(report.verdict, 'up');
  assert.equal(report.token_used, false);
  const authCheck = report.checks.find((check) => check.name === 'authenticated_budget_state_readonly');
  assert.equal(authCheck.skipped, true);
  assert.equal(authCheck.ok, null);
  assert.equal(seen.length, 2);
});

test('匿名入口未在鉴权处被拒（例如 200）时判 unreachable', async () => {
  const {fetchImpl} = routedFetch({anonChat: reply(200, {ok: true})});
  const report = await probeReadonly({baseUrl: 'https://relay.ltzzz.com/v1', fetchImpl});
  assert.equal(report.verdict, 'unreachable');
  assert.equal(report.paid_calls, 0);
  const chatCheck = report.checks.find((check) => check.name === 'anonymous_chat_auth_gate');
  assert.equal(chatCheck.ok, false);
  assert.equal(chatCheck.http, 200);
});

test('网络失败不抛出，记录 http=null 并判 unreachable', async () => {
  const explodingFetch = async () => {
    throw Object.assign(new Error('socket hang up'), {name: 'TypeError'});
  };
  const report = await probeReadonly({baseUrl: 'https://relay.ltzzz.com/v1', fetchImpl: explodingFetch});
  assert.equal(report.verdict, 'unreachable');
  assert.ok(report.checks.every((check) => check.http === null));
  assert.equal(report.paid_calls, 0);
});

test('writeProbeReceipt 写时间戳文件与 latest.json，内容不含 token', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-probe-'));
  const report = {
    schema: SCHEMA,
    at: '2026-12-05T10:11:12.000Z',
    verdict: 'up',
    checks: [],
    paid_calls: 0,
    token_used: false,
  };
  const files = writeProbeReceipt(report, {root, now: new Date(report.at)});
  assert.equal(files.file, 'knowledge/results/relay-seat/probes/readonly-20261205T101112Z.json');
  assert.equal(files.latest, 'knowledge/results/relay-seat/probes/latest.json');
  const written = JSON.parse(fs.readFileSync(path.join(root, files.file), 'utf8'));
  assert.equal(written.verdict, 'up');
  assert.equal(written.paid_calls, 0);
  assert.equal(fs.readFileSync(path.join(root, files.latest), 'utf8'), fs.readFileSync(path.join(root, files.file), 'utf8'));
  fs.rmSync(root, {recursive: true, force: true});
});
