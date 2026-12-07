// Owner 2026-11-30 裁决：xai 发信通道「限流，不停席位」。
// 用 2026-11-29 的真实事故做回归：13 分钟 33 封同一诉求、每次都改标题。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  DEFAULT_RATE_WINDOW_MINUTES,
  DEFAULT_SAME_TOPIC_LIMIT,
  DEFAULT_TOTAL_LIMIT,
  emptyLedger,
  isRateLimited,
  topicKeyOf,
} from '../lib/mail-thread.mjs';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'seat-mail.mjs');
const T0 = Date.parse('2026-11-29T13:21:52-08:00');
const at = (minutes) => new Date(T0 + minutes * 60000).toISOString();

const entry = (over = {}) => ({
  ts: at(0),
  seat: 'xai',
  to: 'ltzyz2181@gmail.com',
  subject: '[seat:xai][裁决请求] 仍缺 decision_id · #609 #645 1U沙盒',
  smtp_message_id: '<sent@126.com>',
  ...over,
});

// 真实标题：同一诉求，逐次改措辞
const VARIANTS = [
  '[seat:xai][裁决请求] 补充确认仍缺decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:send',
  '[seat:xai][裁决请求] 变体补发仍缺 decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:send',
  '[seat:xai][裁决请求] 精简催办仍缺 decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:send',
  '[seat:xai][裁决请求] 状态确认仍缺 decision_id · 非五类 standing 催办',
];

test('诉求键取主题里的 issue 号集合，与措辞无关', () => {
  assert.equal(topicKeyOf(VARIANTS[0]), '609,645');
  assert.equal(topicKeyOf(VARIANTS[1]), '609,645');
  assert.equal(topicKeyOf('[seat:xai] 补充·仍缺 decision_id · 简洁确认'), '');
  assert.equal(topicKeyOf('#708 派单 · #707 也超时'), '707,708');
});

test('默认参数就是裁决里的 60 分钟 / 3 封', () => {
  assert.equal(DEFAULT_RATE_WINDOW_MINUTES, 60);
  assert.equal(DEFAULT_SAME_TOPIC_LIMIT, 3);
});

test('同一诉求 60 分钟内发满 3 封后进冷却，并给出解冻时间', () => {
  let ledger = emptyLedger();
  const first = isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: VARIANTS[0], now: T0});
  assert.equal(first.limited, false);
  ledger = {schema: ledger.schema, entries: [entry({ts: at(0), subject: VARIANTS[0]})]};
  assert.equal(isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: VARIANTS[1], now: T0 + 60000}).limited, false);

  ledger = {schema: ledger.schema, entries: [
    entry({ts: at(0), subject: VARIANTS[0]}),
    entry({ts: at(1), subject: VARIANTS[1]}),
    entry({ts: at(2), subject: VARIANTS[2]}),
  ]};
  const blocked = isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: VARIANTS[2], now: T0 + 3 * 60000});
  assert.equal(blocked.limited, true);
  assert.equal(blocked.count, 3);
  assert.equal(blocked.topic, '609,645');
  assert.equal(blocked.reason, 'same_topic_burst');
  assert.equal(blocked.retry_after_utc, new Date(T0 + 60 * 60000).toISOString());
});

test('去掉编号也逃不掉：无编号邮件共用一个桶，3 封后同样冷却', () => {
  const noNumber = '[seat:xai][裁决请求] 补充·仍缺 decision_id · 简洁确认';
  const ledger = {schema: 'x', entries: [0, 1, 2].map((m) => entry({ts: at(m), subject: noNumber}))};
  const blocked = isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: noNumber, now: T0 + 3 * 60000});
  assert.equal(blocked.limited, true);
  assert.equal(blocked.topic, null);
});

test('有编号与无编号交替也有总配额兜底', () => {
  assert.equal(DEFAULT_TOTAL_LIMIT, 12);
  const entries = [];
  for (let m = 0; m < 6; m += 1) {
    entries.push(entry({ts: at(m), subject: '[seat:xai] 补充 · 仍缺 decision_id'}));
    entries.push(entry({ts: at(m), subject: '[seat:xai] 状态 #' + (700 + m) + ' 确认'}));
  }
  const ledger = {schema: 'x', entries};
  const blocked = isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: '[seat:xai] 第 13 封 #799', now: T0 + 7 * 60000});
  assert.equal(blocked.limited, true);
  assert.equal(blocked.total_in_window, 12);
  assert.equal(blocked.reason, 'total_burst');
});

test('冷却到期后放行', () => {
  const ledger = {schema: 'x', entries: [0, 1, 2].map((m) => entry({ts: at(m)}))};
  assert.equal(isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: VARIANTS[0], now: T0 + 59 * 60000}).limited, true);
  assert.equal(isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: VARIANTS[0], now: T0 + 61 * 60000}).limited, false);
});

test('不同 Task 的派单不互相挤占（各带不同 issue 号）', () => {
  const ledger = {schema: 'x', entries: [707, 708, 709].map((n) => entry({
    ts: at(0), seat: 'deep', subject: `[seat:deep] [LTZZZ] #${n} 派单 24h 无人领取，已改派给 deep`,
  }))};
  const next = isRateLimited(ledger, {seat: 'deep', to: 'ltzyz2181@gmail.com', subject: '[seat:deep] [LTZZZ] #710 派单 24h 无人领取，已改派给 deep', now: T0 + 60000});
  assert.equal(next.limited, false);
  assert.equal(next.topic, '710');
});

test('同一 Task 的重复催办仍会被压住', () => {
  const ledger = {schema: 'x', entries: [0, 1, 2].map((m) => entry({
    ts: at(m), seat: 'deep', subject: '[seat:deep] #707 派单 24h 无人领取，第 N 次提醒',
  }))};
  const next = isRateLimited(ledger, {seat: 'deep', to: 'ltzyz2181@gmail.com', subject: '[seat:deep] #707 派单 24h 无人领取，再说一次', now: T0 + 3 * 60000});
  assert.equal(next.limited, true);
  assert.equal(next.topic, '707');
});

test('换收件人或换席位就不共用配额', () => {
  const ledger = {schema: 'x', entries: [0, 1, 2].map((m) => entry({ts: at(m)}))};
  assert.equal(isRateLimited(ledger, {seat: 'xai', to: '306122054@qq.com', subject: VARIANTS[0], now: T0 + 60000}).limited, false);
  assert.equal(isRateLimited(ledger, {seat: 'grok', to: 'ltzyz2181@gmail.com', subject: VARIANTS[0], now: T0 + 60000}).limited, false);
});

test('没有真正发出去的条目不计入配额', () => {
  const ledger = {schema: 'x', entries: [0, 1, 2].map((m) => entry({ts: at(m), smtp_message_id: null}))};
  assert.equal(isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: VARIANTS[0], now: T0 + 60000}).limited, false);
});

test('drainQueue 已接线：限流分支只评论、不摘标签、不关卡', () => {
  const src = fs.readFileSync(SRC, 'utf8');
  assert.match(src, /isRateLimited\(ledger, \{/);
  assert.match(src, /\[mail-rate-limited\]/);
  assert.match(src, /reason=same_topic_burst/);
  const branch = src.slice(src.indexOf('if (rate.limited) {'), src.indexOf('const thread = buildThreadHeaders'));
  assert.ok(branch.length > 0, 'rate limit branch not found');
  assert.doesNotMatch(branch, /removeLabel/, '限流时不能摘掉 mail:send 标签，否则冷却后不会重试');
  assert.doesNotMatch(branch, /PATCH/, '限流时不能关闭卡片');
  assert.doesNotMatch(branch, /runSend/, '限流时不能真的发信');
});

test('窗口外的历史邮件不计入总配额（否则发得越多越永久被挡）', () => {
  const entries = [];
  for (let m = 0; m < 30; m += 1) entries.push(entry({ts: at(-24 * 60 + m), subject: '[seat:xai] 老账 #' + (900 + m)}));
  const ledger = {schema: 'x', entries};
  const next = isRateLimited(ledger, {seat: 'xai', to: 'ltzyz2181@gmail.com', subject: '[seat:xai] [LTZZZ][自查] 通道自证 #914', now: T0});
  assert.equal(next.total_in_window, 0);
  assert.equal(next.limited, false);
});
