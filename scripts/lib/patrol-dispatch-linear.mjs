// 每日巡检：派单回执 + 通道可达性 + Linear 镜像状态。
// 只读：读 dispatch-<date>.json / mail-intake latest / Issue 公开评论 / Linear 镜像文件。
// 不调模型、不发邮件、不改派单状态；输出可判定数据与阻塞清单。
export const SCHEMA = 'ltzzz.patrol.dispatch.v1';
export const STATES = Object.freeze([
  'deployed_with_evidence',
  'receipt_ack',
  'awaiting_reply',
  'overdue',
  'closed_without_receipt',
  'silent',
]);
const COMMIT_RE = /(?:\bcommit\b|\bsha\b|\u63d0\u4ea4)\s*[:=：]?\s*`?([0-9a-f]{7,40})`?/i;
const PR_RE = /(?:\bPR\s*#?|pull\/)(\d{1,6})\b/i;
export function deployEvidence(text) {
  const s = String(text ?? '');
  const commit = (COMMIT_RE.exec(s) || [])[1] || null;
  const pr = (PR_RE.exec(s) || [])[1] || null;
  return { commit, pr: pr ? Number(pr) : null, has: Boolean(commit || pr) };
}
// 我们自己发的派单/改派评论不是席位回执。
const SELF_MARKERS = Object.freeze([
  '[mail-sent]',
  '\u6539\u6d3e\uff08\u90ae\u4ef6\u2192Issue \u901a\u9053\uff09',
]);
export function isSeatReply(comment, { selfLogin = null } = {}) {
  if (!comment) return false;
  const login = String(comment.user ?? '');
  if (!login) return false;
  if (selfLogin && login === selfLogin) return false;
  const body = String(comment.body ?? '').trim();
  if (!body) return false;
  if (SELF_MARKERS.some(marker => body.includes(marker))) return false;
  return true;
}
function pastDeadline(deadline, nowMs) {
  const at = Date.parse(String(deadline ?? ''));
  return Number.isFinite(at) && Number.isFinite(nowMs) && nowMs > at;
}
export function classifyItem(item, { now, mailRefs = [], issue = null, selfLogin = null } = {}) {
  const nowMs = Date.parse(String(now ?? ''));
  const refs = Array.isArray(mailRefs) ? mailRefs : [];
  const mailAcks = refs.filter(ref => ref && ref.self_echo === false);
  const comments = Array.isArray(issue?.comments) ? issue.comments : [];
  const replies = comments.filter(c => isSeatReply(c, { selfLogin }));
  const reassigned = comments.some(c => String(c.body ?? '').includes('\u6539\u6d3e\uff08\u90ae\u4ef6\u2192Issue \u901a\u9053\uff09'));
  const evidence = replies.map(r => deployEvidence(r.body)).find(e => e.has) || null;
  const overdue = pastDeadline(item?.deadline, nowMs);
  let state;
  if (evidence) state = 'deployed_with_evidence';
  else if (replies.length > 0 || mailAcks.length > 0) state = 'receipt_ack';
  else if (issue && String(issue.state) === 'closed' && !reassigned) state = 'closed_without_receipt';
  else if (overdue) state = 'overdue';
  else if (reassigned) state = 'awaiting_reply';
  else state = 'silent';
  return {
    task_id: item?.task_id ?? null,
    seat: item?.seat ?? null,
    channel: item?.channel ?? null,
    to: item?.to ?? null,
    issue: item?.issue ?? null,
    deadline: item?.deadline ?? null,
    state,
    overdue,
    reassigned,
    mail_ack_count: mailAcks.length,
    issue_reply_count: replies.length,
    deploy_evidence: evidence,
    claim_without_commit: evidence === null && replies.some(r => /\u5df2\u90e8\u7f72|\u5df2\u5408\u5e76|deployed|merged/i.test(String(r.body ?? ''))),
  };
}
export function fallbackFor(item, { seatCapabilities = {}, issue = null } = {}) {
  const cap = seatCapabilities?.[item?.seat] || {};
  const candidates = [];
  if (item?.issue || item?.channel === 'task_hub_issue') {
    candidates.push({
      channel: 'issue',
      mechanism: true,
      consumer: cap.issue_consumer || 'unverified',
      usable: cap.issue_consumer === 'proven',
      reason: !item?.issue ? 'issue_channel_available' : (issue && String(issue.state) === 'closed' ? 'issue_closed_reopen_required' : 'issue_open'),
    });
  }
  for (const channel of ['agent_mail', 'shared_mailbox', 'own_mailbox']) {
    candidates.push({
      channel,
      mechanism: true,
      consumer: cap.mail_consumer || 'unverified',
      usable: cap.mail_consumer === 'proven' && channel === item?.channel,
      reason: cap.mail_consumer === 'proven' ? 'mail_consumer_proven' : 'no_verified_consumer',
    });
  }
  const recommended = candidates.find(c => c.usable && c.channel !== item?.channel) || null;
  return {
    tried_channel: item?.channel ?? null,
    candidates,
    recommended_channel: recommended ? recommended.channel : null,
    blocker: recommended ? null : 'no_verified_alternative_channel',
  };
}
export function buildBlockers({ items = [], linear = null } = {}) {
  const blockers = [];
  for (const item of items) {
    if (['deployed_with_evidence', 'receipt_ack'].includes(item.state)) continue;
    if (!item.fallback?.recommended_channel) {
      blockers.push({
        code: 'no_verified_alternative_channel',
        task_id: item.task_id,
        seat: item.seat,
        detail: `\u5df2\u7ecf\u8d70 ${item.channel}\uff0c\u65e0\u53ef\u9a8c\u8bc1\u7684\u5907\u7528\u6e20\u9053\uff1b\u7b49\u591a\u4e45\u4e5f\u4e0d\u4f1a\u81ea\u52a8\u6709\u56de\u590d`,
      });
    }
    if (item.state === 'overdue') {
      blockers.push({
        code: 'overdue_no_receipt',
        task_id: item.task_id,
        seat: item.seat,
        detail: `deadline=${item.deadline} \u5df2\u8fc7\uff0c\u65e0\u56de\u6267`,
      });
    }
    if (item.claim_without_commit) {
      blockers.push({
        code: 'deploy_claim_without_evidence',
        task_id: item.task_id,
        seat: item.seat,
        detail: '\u56de\u590d\u58f0\u79f0\u5df2\u90e8\u7f72/\u5df2\u5408\u5e76\uff0c\u4f46\u6ca1\u6709 commit \u6216 PR \u7f16\u53f7',
      });
    }
  }
  if (linear && linear.status !== 'ok') {
    blockers.push({ code: 'linear_mirror_unavailable', detail: linear.reason || linear.status || 'unknown' });
  } else if (linear?.stale) {
    blockers.push({ code: 'linear_mirror_stale', detail: linear.stale_reason || 'stale' });
  }
  return blockers;
}
export function summarise(items = []) {
  const counts = { dispatched: items.length };
  for (const state of STATES) counts[state] = 0;
  for (const item of items) if (counts[item.state] !== undefined) counts[item.state] += 1;
  return counts;
}