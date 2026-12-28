import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardLabelFromTitle,
  dateTokens,
  normalizeSeat,
  sanitizeTriage,
  validateTriage,
} from '../dsh-triage-guard.mjs';

const DATE = '2026-12-28';
const hub = {
  generated_at: '2026-12-28T03:09:18.686Z',
  tasks: [
    {number: 1267, task_id: 'LTZZZ-SEAT-DAILY-20261228-DESKTOP-CODEX', seat: 'desktop-codex', state: 'new', title: '[TASK][desktop-codex] LTZZZ-SEAT-DAILY-20261228-DESKTOP-CODEX 每日开工与队列回执'},
    // 历史坑：标题写 desktop-codex，label 却被写成 seat:deep
    {number: 1260, task_id: 'LTZZZ-SEAT-DAILY-20261227-DESKTOP-CODEX', seat: 'deep', state: 'new', title: '[TASK][desktop-codex] LTZZZ-SEAT-DAILY-20261227-DESKTOP-CODEX 每日开工与队列回执'},
    {number: 1265, task_id: null, seat: 'deep', state: 'new', title: '[TASK][deep] PATROL-AGI-ECON-SUBNET-51970848605 AGI Econ Subnet Cycle failure'},
    {number: 1249, task_id: null, seat: 'deep', state: 'new', title: '[TASK][deep] PATROL-DAILY-AGENT-TASKS-51707481679 Daily Agent Tasks failure'},
    {number: 901, task_id: 'TASK-DEMO-20261228', seat: 'deep', state: 'new', title: '[TASK] 无席别标签的普通任务'},
  ],
};

const item = (overrides = {}) => ({
  prompt: '一句话任务说明',
  decision: 'QUEUE',
  seats: [],
  ...overrides,
});

const rules = (violations) => violations.map((v) => v.rule);

test('normalizeSeat / cardLabelFromTitle / dateTokens 基础解析', () => {
  assert.equal(normalizeSeat(' Desktop_Claude '), 'desktop-claude');
  assert.equal(cardLabelFromTitle('[TASK][desktop-codex] x'), 'desktop-codex');
  assert.equal(cardLabelFromTitle('[TASK] x'), null);
  assert.deepEqual(dateTokens('LTZZZ-SEAT-DAILY-20261227-DESKTOP-CODEX'), ['2026-12-27']);
});

test('桌面席日课被派给 deep：R1 + R2 双拦', () => {
  const v = validateTriage({
    hub,
    date: DATE,
    items: [item({number: 1260, seats: [{seat: 'deep', role: '主办', required: true}], package_id: 'deep-daily-kickoff-20261227'})],
  });
  assert.ok(rules(v).includes('R1_SEAT_NOT_CARD_LABEL'));
  assert.ok(rules(v).includes('R2_DESKTOP_REASSIGN'));
  assert.ok(rules(v).includes('R3_STALE_DATED_TASK'));
});

test('桌面席日课 seats 空但工作包命名成 deep-*：仍按改派拦（R2）', () => {
  const v = validateTriage({
    hub,
    date: DATE,
    items: [item({number: 1267, seats: [], package_id: 'deep-daily-kickoff-20261228'})],
  });
  assert.deepEqual(rules(v), ['R2_DESKTOP_REASSIGN']);
});

test('桌面席日课本席自办：放行', () => {
  const v = validateTriage({
    hub,
    date: DATE,
    items: [item({number: 1267, seats: [], seat: 'desktop-codex', package_id: 'desktop-codex-daily-kickoff-20261228'})],
  });
  assert.deepEqual(v, []);
});

test('旧日期任务进当日分流：R3 拦截', () => {
  const v = validateTriage({
    hub,
    date: DATE,
    items: [item({number: 1260, seats: [], seat: 'desktop-codex'})],
  });
  assert.ok(rules(v).includes('R3_STALE_DATED_TASK'));
});

test('对不上真实卡且没标 manual：R4 拦截；标了 manual 有依据则放行', () => {
  const bad = validateTriage({hub, date: DATE, items: [item({task_id: 'GHOST-20261228', package_id: 'x-20261228'})]});
  assert.deepEqual(rules(bad), ['R4_UNKNOWN_CARD']);
  const ok = validateTriage({
    hub,
    date: DATE,
    items: [item({manual: true, manual_ref: 'OKX-ORDERS0-20261228', task_id: 'OKX-ORDERS0-20261228', source_note: '奶茶更正'})],
  });
  assert.deepEqual(ok, []);
});

test('同一张卡重复出现：R5 拦截', () => {
  const one = item({number: 1265, seat: 'deep', seats: [{seat: 'deep', role: '主办', required: true}], package_id: 'deep-patrol-20261228'});
  const v = validateTriage({hub, date: DATE, items: [one, {...one}]});
  assert.deepEqual(rules(v), ['R5_DUPLICATE_REF']);
});

test('sanitize 把旧日期与查无此卡的项剔进 dropped，保留项仍严格校验', () => {
  const r = sanitizeTriage({
    hub,
    date: DATE,
    items: [
      item({number: 1267, seat: 'desktop-codex', package_id: 'desktop-codex-daily-kickoff-20261228'}),
      item({number: 1260, seat: 'deep', seats: [{seat: 'deep', role: '主办', required: true}], package_id: 'deep-daily-kickoff-20261227'}),
      item({task_id: 'GHOST-20261228', package_id: 'x-20261228'}),
    ],
  });
  assert.equal(r.kept.length, 1);
  assert.equal(r.kept[0].number, 1267);
  assert.equal(r.dropped.length, 2);
  assert.deepEqual(r.violations, []);
  assert.deepEqual(r.dropped.map((d) => d.rule).sort(), ['R3_STALE_DATED_TASK', 'R4_UNKNOWN_CARD']);
});

test('sanitize 遇到桌面席改派 deep 不吞掉，按 blocking 报错', () => {
  const r = sanitizeTriage({
    hub,
    date: DATE,
    items: [item({number: 1267, seats: [{seat: 'deep', role: '主办', required: true}], package_id: 'deep-daily-kickoff-20261228'})],
  });
  assert.equal(r.kept.length, 0);
  assert.ok(r.violations.length > 0);
  assert.ok(r.dropped.some((d) => d.blocking));
});

test('模型漏抄 number 但 package_id 里带唯一卡号：能反解到真实卡，不误判 R4', () => {
  const v = validateTriage({
    hub,
    date: DATE,
    items: [item({package_id: 'deep-patrol-daily-agent-tasks-1265-20261228', seat: 'deep', seats: [{seat: 'deep', role: '主办', required: true}]})],
  });
  assert.deepEqual(v, []);
  // 同一条里出现两个卡号算有歧义，仍按查无此卡处理
  const ambiguous = validateTriage({
    hub,
    date: DATE,
    items: [item({package_id: 'deep-patrol-1265-1267-20261228'})],
  });
  assert.deepEqual(rules(ambiguous), ['R4_UNKNOWN_CARD']);
});

test('模型抄的是标题里的 GitHub run id：也能唯一反解到原卡', () => {
  const v = validateTriage({
    hub,
    date: DATE,
    items: [item({package_id: 'deep-patrol-daily-agent-tasks-51707481679-20261228', seat: 'deep', seats: [{seat: 'deep', role: '主办', required: true}]})],
  });
  assert.deepEqual(v, []);
});
