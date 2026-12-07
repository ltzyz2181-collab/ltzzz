import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { classifyItem, fallbackFor, buildBlockers, summarise, deployEvidence, isSeatReply } from '../lib/patrol-dispatch-linear.mjs';

const NOW = '2026-12-07T00:00:00Z';
const item = { task_id: 'T-1', seat: 'qianwen', channel: 'shared_mailbox', issue: 870, deadline: '2026-12-08T12:00:00Z' };

test('deployEvidence 只认 commit / PR 编号', () => {
  assert.equal(deployEvidence('已部署').has, false);
  assert.deepEqual(deployEvidence('commit 0ce7032 pushed').commit, '0ce7032');
  assert.equal(deployEvidence('PR #867 merged').pr, 867);
});

test('isSeatReply 排除自家派单与改派评论', () => {
  assert.equal(isSeatReply({ user: 'x', body: '[mail-sent] ...' }), false);
  assert.equal(isSeatReply({ user: 'x', body: '改派（邮件→Issue 通道）请认领' }), false);
  assert.equal(isSeatReply({ user: 'seat', body: '已认领，三项可做' }), true);
});

test('有 commit 的回执判为 deployed_with_evidence', () => {
  const issue = { state: 'open', comments: [{ user: 'desktop-claude', body: 'done, commit ff72292' }] };
  const r = classifyItem(item, { now: NOW, issue });
  assert.equal(r.state, 'deployed_with_evidence');
  assert.equal(r.deploy_evidence.commit, 'ff72292');
});

test('只说已部署没给证据时标记 claim_without_commit', () => {
  const issue = { state: 'open', comments: [{ user: 'qianwen', body: '已部署完成' }] };
  const r = classifyItem(item, { now: NOW, issue });
  assert.equal(r.state, 'receipt_ack');
  assert.equal(r.claim_without_commit, true);
});

test('关闭且无回复判 closed_without_receipt', () => {
  const r = classifyItem(item, { now: NOW, issue: { state: 'closed', comments: [{ user: 'bot', body: '[mail-sent] x' }] } });
  assert.equal(r.state, 'closed_without_receipt');
});

test('过期无回执判 overdue', () => {
  const r = classifyItem({ ...item, deadline: '2026-12-06T00:00:00Z' }, { now: NOW });
  assert.equal(r.state, 'overdue');
});

test('改派后未到期判 awaiting_reply', () => {
  const issue = { state: 'open', comments: [{ user: 'owner', body: '改派（邮件→Issue 通道）请认领' }] };
  const r = classifyItem(item, { now: NOW, issue });
  assert.equal(r.state, 'awaiting_reply');
  assert.equal(r.reassigned, true);
});

test('备用通道：已证实 issue 消费者的席位推荐 issue', () => {
  const caps = { desktop_claude: { issue_consumer: 'proven', mail_consumer: 'unverified' } };
  const f = fallbackFor({ ...item, seat: 'desktop_claude' }, { seatCapabilities: caps, issue: { state: 'open' } });
  assert.equal(f.recommended_channel, 'issue');
  assert.equal(f.blocker, null);
});

test('备用通道：未验证消费者的席位给出阻塞', () => {
  const caps = { qianwen: { issue_consumer: 'unverified', mail_consumer: 'unverified' } };
  const f = fallbackFor(item, { seatCapabilities: caps, issue: { state: 'open' } });
  assert.equal(f.recommended_channel, null);
  assert.equal(f.blocker, 'no_verified_alternative_channel');
});

test('Linear 镜像缺失/过期进阻塞', () => {
  const items = [{ ...item, state: 'silent', fallback: { recommended_channel: 'issue' } }];
  assert.equal(buildBlockers({ items, linear: { status: 'missing', reason: 'file_not_found' } })[0].code, 'linear_mirror_unavailable');
  assert.equal(buildBlockers({ items, linear: { status: 'ok', stale: true, stale_reason: 'age_30h_over_26h' } })[0].code, 'linear_mirror_stale');
});

test('无备用通道进阻塞并计入 summary', () => {
  const items = [{ ...item, state: 'silent', fallback: { recommended_channel: null } }];
  const codes = buildBlockers({ items, linear: { status: 'ok', stale: false } }).map(b => b.code);
  assert.ok(codes.includes('no_verified_alternative_channel'));
  assert.equal(summarise(items).silent, 1);
});
test('task_hub_issue 超时后可用已证实的 issue 通道兜底', () => {
  const caps = { desktop_claude: { issue_consumer: 'proven', mail_consumer: 'unverified' } };
  const f = fallbackFor({ ...item, seat: 'desktop_claude', channel: 'task_hub_issue', issue: null }, { seatCapabilities: caps });
  assert.equal(f.recommended_channel, 'issue');
  assert.equal(f.candidates.find(c => c.channel === 'issue').reason, 'issue_channel_available');
});