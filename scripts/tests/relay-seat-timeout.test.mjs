import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveRequestTimeoutMs} from '../relay-seat.mjs';

// gpt-6.1-sol 的长生成曾超过旧的固定 120 s 上限，run 在没有任何 HTTP 响应时 exit 3。
// 这里锁定：默认值不变、显式值生效、越界被夹住、非法输入回落而不是变成 NaN/1。

test('未提供时沿用 120 s 默认值', () => {
  assert.equal(resolveRequestTimeoutMs(null), 120000);
  assert.equal(resolveRequestTimeoutMs(undefined), 120000);
  assert.equal(resolveRequestTimeoutMs(''), 120000);
});

test('显式毫秒值生效', () => {
  assert.equal(resolveRequestTimeoutMs('300000'), 300000);
  assert.equal(resolveRequestTimeoutMs(300000), 300000);
});

test('越界值被夹到下界与上界，不会无界等待', () => {
  assert.equal(resolveRequestTimeoutMs('1000'), 15000);
  assert.equal(resolveRequestTimeoutMs('9999999'), 600000);
});

test('非法输入回落到默认值', () => {
  assert.equal(resolveRequestTimeoutMs('abc'), 120000);
  assert.equal(resolveRequestTimeoutMs(true), 120000);
});