// Dispatch receipt 闭环：把“派出去了，谁做了谁没做”变成可判定数据。
//
// 2026-12-01 owner 追问：“分流后就不管了吗？其他 AI 有没有做也不知道吗？”
// 当天 12 单派出、0 单回执；intake 里能匹配 task_id 的条目全是 Deep 自己发出的
// 派单邮件回流（self-echo），不是席位回信。所以“完成=2”只是台账好看，不是交付。
//
// 本模块只做确定性判定，不调模型、不发邮件、不读正文：
//   ack              找到引用该 task_id、且主题不是自产派单/日报的回信
//   self_echo_only   只匹配到 Deep 自己发出的派单/部署/日报邮件
//   silent           什么都没匹配到
//   overdue          已过 deadline 且没有 ack（优先于 self_echo_only / silent）
//
// self-echo 只按主题规则判定，不用 from/hash 之类的启发式，避免误伤真实回信。

export const MAIL_CHANNELS = Object.freeze(['agent_mail', 'shared_mailbox', 'own_mailbox']);
export const RECEIPT_STATES = Object.freeze(['ack', 'self_echo_only', 'silent', 'overdue']);

// 主题命中任一即视为自产邮件（Deep 发出的派单/部署/日报）。
const SELF_ECHO_PATTERNS = Object.freeze([
  /\[LTZZZ\]\[派单\]/,
  /\[seat:[^\]]+\]\s*\[LTZZZ\]\[派单\]/,
  /\[LTZZZ\]\[部署/,
  /\[LTZZZ\]日报/,
]);

export function isSelfEchoSubject(subject) {
  const value = String(subject ?? '');
  return SELF_ECHO_PATTERNS.some(re => re.test(value));
}

function taskIdsOf(entry) {
  if (Array.isArray(entry?.task_ids)) return entry.task_ids.filter(value => typeof value === 'string');
  return [];
}

function referencesTask(entry, taskId) {
  if (taskIdsOf(entry).includes(taskId)) return true;
  const subject = String(entry?.subject_short ?? '');
  // subject_short 可能被截断，只作为补充；task_ids 仍是主判据。
  return Boolean(taskId) && subject.includes(taskId);
}

function matchedRefsFor(mailItems, taskId) {
  return (Array.isArray(mailItems) ? mailItems : [])
    .filter(entry => referencesTask(entry, taskId))
    .map(entry => ({
      ref: entry?.ref ?? null,
      subject_short: entry?.subject_short ?? null,
      self_echo: isSelfEchoSubject(entry?.subject_short),
    }));
}

function isPastDeadline(deadline, now) {
  const at = Date.parse(String(deadline ?? ''));
  if (Number.isNaN(at)) return false;
  const current = Date.parse(String(now ?? ''));
  return !Number.isNaN(current) && current > at;
}

// dispatch: dispatch-<date>.json 解析后的对象
// mailItems: mail-intake latest.json 的 open_items
// 返回 {schema, date, ok, items, summary}
export function buildDispatchReceipts({ dispatch, mailItems = [], now = new Date().toISOString(), date = null } = {}) {
  const items = [];
  const summary = { dispatched: 0, ack: 0, self_echo_only: 0, silent: 0, overdue: 0 };
  const source = Array.isArray(dispatch?.items) ? dispatch.items : [];
  for (const entry of source) {
    if (!entry || !MAIL_CHANNELS.includes(entry.channel)) continue;
    summary.dispatched += 1;
    const matched = matchedRefsFor(mailItems, entry.task_id);
    const ackRefs = matched.filter(ref => ref.self_echo === false);
    let state;
    if (ackRefs.length > 0) state = 'ack';
    else if (isPastDeadline(entry.deadline, now)) state = 'overdue';
    else if (matched.length > 0) state = 'self_echo_only';
    else state = 'silent';
    summary[state] += 1;
    items.push({
      task_id: entry.task_id ?? null,
      seat: entry.seat ?? null,
      channel: entry.channel,
      message_id: entry.message_id ?? null,
      deadline: entry.deadline ?? null,
      state,
      matched_refs: matched,
    });
  }
  return {
    schema: 'ltzzz.dispatch-receipts.v1',
    date,
    generated_at: now,
    ok: summary.overdue === 0,
    items,
    summary,
  };
}
