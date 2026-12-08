import test from 'node:test';
import assert from 'node:assert/strict';

import { authorize, extractBearer, LEGACY_SEAT, resolveSeat } from '../src/seat-auth.mjs';

const alpha = 'a'.repeat(32);
const beta = 'b'.repeat(32);
const seatTokens = { 'desktop-claude': alpha, 'desktop-gpt': beta };

test('两个席位 token 分别解析到各自席位', () => {
  assert.equal(resolveSeat(alpha, { seatTokens }), 'desktop-claude');
  assert.equal(resolveSeat(beta, { seatTokens }), 'desktop-gpt');
});

test('未知 token、空 token 返回 null', () => {
  assert.equal(resolveSeat('not-a-token', { seatTokens, legacyToken: 'legacy-token' }), null);
  assert.equal(resolveSeat('', { seatTokens, legacyToken: 'legacy-token' }), null);
});

test('旧版 notify token 映射为 legacy 席位', () => {
  assert.equal(resolveSeat('legacy-token', { seatTokens, legacyToken: 'legacy-token' }), LEGACY_SEAT);
});

test('authorize 解析 Bearer 并返回席位', () => {
  assert.equal(extractBearer('Bearer abc'), 'abc');
  assert.equal(extractBearer('Basic abc'), '');
  assert.deepEqual(authorize(`Bearer ${alpha}`, { seatTokens }), { ok: true, seat: 'desktop-claude' });
  assert.deepEqual(authorize('Bearer wrong', { seatTokens }), { ok: false, seat: null });
  assert.deepEqual(authorize(undefined, { seatTokens }), { ok: false, seat: null });
});
