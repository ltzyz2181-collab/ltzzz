import test from 'node:test';
import assert from 'node:assert/strict';
import {collapseBursts, subjectTag, issueKey, DEFAULT_BURST_OPTIONS} from '../mail/burst.mjs';

// 真实样本：2026-11-29 13:23–13:36 (America/Los_Angeles) 由 ltzyz2181@gmail.com
// 发出的 26 封 [seat:xai] 催办信（标题逐次改措辞以绕过「同标题同正文」去重）。
const XAI = [
  [0, '[seat:xai][裁决请求] 补充自动循环2026-11-30无待裁｜仍需decision_id｜#609 #645 1U沙盒 mail'],
  [32, '[seat:xai][裁决请求] 仍需decision_id｜自动循环2026-11-30无待裁确认｜#609 #645 1U沙盒 mail'],
  [62, '[seat:xai][裁决请求] 已读触发邮件仍需decision_id｜自动循环2026-11-30无待裁确认｜#609 #645 1U沙'],
  [91, '[seat:xai]裁决请求] 已确认触发邮件仍缺失decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:send'],
  [121, '[seat:xai][裁决请求] 已确认最新触发仍缺失decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:sen'],
  [150, '[seat:xai][裁决请求] 补充确认仍缺decision_id｜自动循环0待裁｜请提供#609 #645 1U沙盒 mail:send'],
  [192, '[seat:xai][裁决请求] 仍缺 decision_id 确认｜自动循环0待裁｜#609 #645 1U沙盒 mail:send'],
  [237, '[seat:xai][裁决请求] 变体补发仍缺 decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:send'],
  [273, '[seat:xai][裁决请求] 精简催办仍缺 decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:send'],
  [303, '[seat:xai][裁决请求] 变体补发仍缺 decision_id｜自动循环0待裁｜#609 #645 1U沙盒 mail:send'],
  [336, '[seat:xai][裁决请求] 补发仍缺 decision_id｜#609 #645 1U沙盒 mail:send｜请裁'],
  [383, '[seat:xai][裁决请求] 简报仍缺 decision_id 但非五类按standing催办丨#609 #645 1U沙盒 mail:'],
  [398, '[seat:xai][裁决请求] 仍缺 decision_id · 非五类 standing 催办简报'],
  [438, '[seat:xai][裁决请求] 补充确认 · #609/#645/1U沙盒/mail:send 仍缺 decision_id'],
  [464, '[seat:xai][裁决请求] 精简补充仍缺 decision_id · #609/#645/1U沙盒/mail:send'],
  [491, '[seat:xai][可部署清单候补] 非五类清晰执行步骤催办 · 仍缺 decision_id · #609/#645/1U沙盒/mail'],
  [522, '[seat:xai][裁决请求] 状态确认仍缺 decision_id · 非五类 standing 催办'],
  [536, '[seat:xai][裁决请求] 仍缺 decision_id · 非五类 standing 催办'],
  [580, '[seat:xai][裁决请求] 清晰执行步骤催办 WorkBuddy · 仍缺 decision_id · #609/#645/1U沙盒/'],
  [616, '[seat:xai][裁决请求] 补充 · 仍缺 decision_id · #609/#645/1U沙盒/mail:send · 2026'],
  [648, '[seat:xai][裁决请求] 状态确认 · 仍无 decision_id · #609/#645/1U沙盒/mail:send · 20'],
  [666, '[seat:xai][裁决请求] 补充确认 · 仍缺 decision_id · #609/#645/1U沙盒/mail:send · 20'],
  [706, '[seat:xai][裁决请求] 补充确认·仍缺 decision_id · 执行步骤已清晰 · 2026-11-29'],
  [728, '[seat:xai][裁决请求] 补充·仍缺 decision_id · 简洁确认 · 2026-11-29'],
  [766, '[seat:xai][裁决请求] 补充·仍缺 decision_id · 清晰执行步骤催办 · 2026-11-29'],
  [782, '[seat:xai][裁决请求] 补充·仍缺 decision_id · 清晰执行步骤催办 · 2026-11-29-2'],
];

const XAI_SENDER = 'f'.repeat(64);

function item(ref, at, subject, extra = {}) {
  return {ref, channel: 'qq_shared', at, subject_short: subject, from_keys: [XAI_SENDER], status: 'open', rulings: [], ...extra};
}

const XAI_START = Date.parse('2026-11-29T21:23:37Z');
const xaiItems = () => XAI.map(([offsetSeconds, subject], i) => (
  item(`xai-${i}`, new Date(XAI_START + offsetSeconds * 1000).toISOString(), subject)
));

test('标签与编号提取', () => {
  assert.equal(subjectTag('[seat:xai][裁决请求] 仍缺'), 'seat:xai');
  assert.equal(subjectTag('无标签主题'), '');
  assert.equal(issueKey('· #609/#645/1U沙盒'), '609,645');
  assert.equal(issueKey('无编号'), '');
});

test('26 封真实样本折叠成 1 条，其余 25 条留痕不删', () => {
  const items = xaiItems();
  const result = collapseBursts(items, {windowMinutes: 15, minCount: 5});
  assert.equal(result.items.length, 1);
  assert.equal(result.bursts.length, 1);
  assert.equal(result.suppressed.length, 25);
  const [only] = result.items;
  assert.equal(only.suppressed_burst, true);
  assert.equal(only.burst_count, 26);
  assert.equal(only.burst.refs.length, 26);
  assert.equal(new Set(only.burst.refs).size, 26);
  // 折叠后的代表条目取最新一封，时间不倒挂
  assert.equal(only.ref, 'xai-25');
  assert.ok(Date.parse(only.burst.first_at) < Date.parse(only.burst.last_at));
  // 每条被折叠的原始引用都能找回来
  for (const entry of result.suppressed) {
    assert.equal(entry.burst_ref, 'xai-25');
    assert.ok(items.some((m) => m.ref === entry.ref));
  }
});

test('默认 15 分钟窗：同一批 26 封不会被拆成多组', () => {
  assert.equal(DEFAULT_BURST_OPTIONS.windowMinutes, 15);
  const result = collapseBursts(xaiItems());
  assert.equal(result.bursts.length, 1);
});

test('编号组不同不折叠：#707/#708/#709 是不同派单', () => {
  const base = Date.parse('2026-11-30T01:00:00Z');
  const items = [707, 708, 709, 710, 711, 712].map((n, i) => item(
    `d${n}`, new Date(base + i * 6000).toISOString(),
    `[seat:deep] [LTZZZ] #${n} 派单 24h 无人领取，已改派给 deep`,
  ));
  const result = collapseBursts(items, {windowMinutes: 15, minCount: 5});
  assert.equal(result.items.length, 6);
  assert.equal(result.bursts.length, 0);
});

test('同一编号组的重复提醒仍然折叠', () => {
  const base = Date.parse('2026-11-30T01:00:00Z');
  const items = Array.from({length: 6}, (_, i) => item(
    `r${i}`, new Date(base + i * 30000).toISOString(),
    `[seat:deep] #707 派单 24h 无人领取，第 ${i + 1} 次提醒`,
  ));
  assert.equal(collapseBursts(items, {windowMinutes: 15, minCount: 5}).items.length, 1);
});

test('不同发件人即便标题相同也不折叠', () => {
  const base = Date.parse('2026-11-30T01:00:00Z');
  const items = Array.from({length: 6}, (_, i) => item(
    `s${i}`, new Date(base + i * 60000).toISOString(),
    '[seat:xai][裁决请求] 仍缺 decision_id',
    {from_keys: [`${i}`.repeat(64)]},
  ));
  assert.equal(collapseBursts(items, {windowMinutes: 15, minCount: 5}).items.length, 6);
});

test('带裁决或 decision_id 的条目永不被吸收', () => {
  const items = xaiItems();
  items[3] = {...items[3], ruling_status: 'decided', decision_id: 'GPT-2026-11-30-01', rulings: [{decision_id: 'GPT-2026-11-30-01'}]};
  const result = collapseBursts(items, {windowMinutes: 15, minCount: 5});
  assert.equal(result.items.length, 2);
  const kept = result.items.find((m) => m.ref === 'xai-3');
  assert.ok(kept, '带裁决的条目必须保留');
  assert.equal(kept.decision_id, 'GPT-2026-11-30-01');
  assert.ok(!result.suppressed.some((m) => m.ref === 'xai-3'));
});

test('窗口外的邮件不会被算进同一组', () => {
  const base = Date.parse('2026-11-30T01:00:00Z');
  const items = [0, 1, 2, 3, 4].map((i) => item(`w${i}`, new Date(base + i * 20 * 60000).toISOString(), '[seat:xai] 仍缺 decision_id'));
  assert.equal(collapseBursts(items, {windowMinutes: 15, minCount: 3}).items.length, 5);
});

test('不足 minCount 不折叠', () => {
  const base = Date.parse('2026-11-30T01:00:00Z');
  const items = [0, 1, 2, 3].map((i) => item(`m${i}`, new Date(base + i * 60000).toISOString(), '[seat:xai] 仍缺 decision_id'));
  assert.equal(collapseBursts(items, {windowMinutes: 15, minCount: 5}).items.length, 4);
});

test('没有时间或没有发件人的条目原样保留', () => {
  const items = [
    item('n1', null, '[seat:xai] 仍缺 decision_id'),
    {ref: 'n2', channel: 'gmail_fullbox', at: '2026-11-30T01:00:00Z', subject_short: '[seat:xai] 仍缺 decision_id', rulings: []},
  ];
  const result = collapseBursts(items, {windowMinutes: 15, minCount: 2});
  assert.equal(result.items.length, 2);
  assert.equal(result.bursts.length, 0);
});

test('输出顺序稳定，不因折叠改变其余条目次序', () => {
  const items = [
    item('a', '2026-11-30T00:00:00Z', '[x] 其他'),
    ...xaiItems(),
    item('z', '2026-11-30T05:00:00Z', '[y] 最后'),
  ];
  const result = collapseBursts(items, {windowMinutes: 15, minCount: 5});
  assert.deepEqual(result.items.map((m) => m.ref), ['a', 'xai-25', 'z']);
});
