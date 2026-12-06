// Dispatch coverage: 每日巡检的第二道闸。
//
// 2026-12-01 事故：Deep 把 19 封未读邮件全部“登记 + 写文档”就宣布完成，
// 一封也没派给其他席位。owner 当天指出：这不是分流，是把 Deep 变成瓶颈。
// 2026-11-27 也曾写过“进化四条”，但全是“要提前规划/注意格式”的模板话，
// 没有任何可执行判据，所以第二天照旧。
//
// 本模块把“必须派单”变成可判定的数据规则，而不是一段承诺：
//   R1 有 open_items 就必须有派单项（否则 dispatch_required）
//   R2 每个派单项必须带 task_id/seat/deliverable/acceptance/deadline/channel
//   R3 seat 必须在 seat-mail-registry 里登记过（防拼错、防派给不存在的人）
//   R4 邮件通道必须有 Message-ID；队列通道必须有 ops/dispatch/queue/ 路径
//   R5 已回信的席位必须被某个派单项接手，或显式写进 not_dispatched 并给理由
//   R6 deadline 必须是合法 ISO 且晚于派单时间
//
// 纯函数：不读写文件、不联网，便于用固定时钟测正反两面。

export const REQUIRED_ITEM_FIELDS = Object.freeze(['task_id','seat','deliverable','acceptance','deadline','channel']);
const MAIL_CHANNELS = new Set(['agent_mail','shared_mailbox','own_mailbox']);
const MESSAGE_ID_RE = /^<[^<>@\s]+@[^<>\s]+>$/;
// #865：每日席位卡的真实派发通道是 Task Hub issue。它不是邮件也不是队列，
// 但同样能逐条回读核验（issue_number + canonical issue_url）。新增该通道不改变
// R1-R6 的任何既有判据：字段、席位、期限、回信接手规则全部照旧。
const TASK_HUB_ISSUE_CHANNEL = 'task_hub_issue';
const ISSUE_URL_BASE = 'https://github.com/ltzyz2181-collab/ltzzz/issues/';

// 派单闸 2026-12-01 才上线。拿它去判更早的日期属于「用新闸判旧账」：
// 那些日期本来就没有 dispatch-<date>.json，硬判会把没要求派单的历史日期误报成缺口。
// 所以生效日之前的日期只能报 not_measured，既不能说「已通过」，也不能判红。
export const GATE_EFFECTIVE_FROM = '2026-12-01';

// 返回 {measured, reason}。R1-R6 判据不在这里，只决定本次是否值得判。
//   date 合法且 >= 生效日 → {measured:true, reason:null}
//   date 合法但 < 生效日 → {measured:false, reason:'before_gate_effective_from'}
//   date 非法          → {measured:false, reason:'date_invalid'}
export function gateStatus(date) {
  const value = String(date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return {measured: false, reason: 'date_invalid'};
  const ms = Date.parse(value + 'T00:00:00Z');
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    return {measured: false, reason: 'date_invalid'};
  }
  if (value < GATE_EFFECTIVE_FROM) return {measured: false, reason: 'before_gate_effective_from'};
  return {measured: true, reason: null};
}

// “需要动手”的邮件才逼出派单：已收到裁决、带派单措辞、或带 decision_id。
// 纯营销/系统通知堆在 open_items 里不构成“必须派单”的理由，否则每天都会红。
export function isActionable(item) {
  if (!item || typeof item !== 'object') return false;
  return item.ruling_status === 'received' || item.has_dispatch_wording === true || Boolean(item.decision_id);
}

export function auditDispatch({openItems = [], dispatch = null, seats = [], now = new Date().toISOString(), date = null} = {}) {
  const problems = [];
  const items = Array.isArray(dispatch?.items) ? dispatch.items : [];
  const open = Array.isArray(openItems) ? openItems : [];
  const actionable = open.filter(isActionable);

  if (actionable.length > 0 && items.length === 0 && !String(dispatch?.dispatch_not_required_reason ?? '').trim()) {
    problems.push({
      code: 'dispatch_required',
      detail: 'mail-intake 有 ' + actionable.length + ' 条需要动手的邮件，但派单为 0；只登记不派单视为未分流',
    });
  }

  const seatIds = new Set((seats || []).map(s => s && s.id).filter(Boolean));
  const taskIds = new Set();

  // R6 的参照时刻必须是「派单时刻」，不是「回看时刻」。
  // 2026-12-05 实测：用 now 回看 12-03 的 dispatch 文件时，所有当时还在期内的 deadline
  // 都在今天看来已过期，把历史派单整片误判成 deadline_passed_at_dispatch，
  // 导致 deep-superagent-daily 的覆盖率闸每天必红。dispatch.dispatched_at_utc 才是派单时点。
  const dispatchAt = Date.parse(String(dispatch?.dispatched_at_utc ?? ''));
  // 没写 dispatched_at_utc 时只有「当天现场检查」才可以用 now 当派单时刻；
  // 回看历史日期（date 不是 now 的 UTC 日）时 now 不是派单时刻，不能拿来判逾期，
  // 只报一条 dispatched_at_missing，让生产者补字段，而不是把整日派单误判成逾期。
  const retrospective = Number.isNaN(dispatchAt) && !!date && String(date) !== String(now).slice(0, 10);
  const deadlineReference = Number.isNaN(dispatchAt) ? Date.parse(now) : dispatchAt;
  if (retrospective && items.some(it => it?.deadline)) {
    problems.push({
      code: 'dispatched_at_missing',
      detail: '回看 ' + date + ' 的派单文件缺顶层 dispatched_at_utc；无法判断是否派单即逾期，请由生产者补写真实派单时刻（不要用提交时间或推算值）',
    });
  }

  for (const item of items) {
    for (const field of REQUIRED_ITEM_FIELDS) {
      const value = item?.[field];
      if (value === undefined || value === null || typeof value !== 'string' || !value.trim()) {
        problems.push({code: 'item_field_missing', task_id: item?.task_id ?? null, field});
      }
    }
    if (item?.task_id) taskIds.add(item.task_id);
    if (item?.seat && !seatIds.has(item.seat)) {
      problems.push({code: 'unknown_seat', seat: item.seat, task_id: item.task_id ?? null});
    }
    if (MAIL_CHANNELS.has(item?.channel) && !MESSAGE_ID_RE.test(String(item?.message_id || ''))) {
      problems.push({code: 'mail_message_id_missing', task_id: item?.task_id ?? null, channel: item.channel});
    }
    if (item?.channel === 'dispatch_queue' && !String(item?.to || '').startsWith('ops/dispatch/queue/')) {
      problems.push({code: 'queue_path_missing', task_id: item?.task_id ?? null, to: item?.to ?? null});
    }
    if (item?.channel === TASK_HUB_ISSUE_CHANNEL) {
      const number = Number(item?.issue_number);
      if (!Number.isInteger(number) || number <= 0) {
        problems.push({code: 'task_hub_issue_number_missing', task_id: item?.task_id ?? null});
      } else if (String(item?.issue_url || '') !== ISSUE_URL_BASE + number) {
        problems.push({
          code: 'task_hub_issue_url_mismatch',
          task_id: item?.task_id ?? null,
          issue_number: number,
          issue_url: item?.issue_url ?? null,
        });
      }
    }
    if (item?.channel && !MAIL_CHANNELS.has(item.channel) && item.channel !== 'dispatch_queue' && item.channel !== TASK_HUB_ISSUE_CHANNEL) {
      problems.push({code: 'unknown_channel', task_id: item?.task_id ?? null, channel: item.channel});
    }
    if (item?.deadline) {
      const deadline = Date.parse(item.deadline);
      if (Number.isNaN(deadline)) problems.push({code: 'deadline_invalid', task_id: item.task_id});
      else if (!retrospective && deadlineReference > deadline) {
        problems.push({
          code: 'deadline_passed_at_dispatch',
          task_id: item.task_id,
          deadline: item.deadline,
          dispatched_at_utc: dispatch?.dispatched_at_utc ?? null,
          detail: '派单时点已晚于该任务 deadline，等于派出去就已经逾期',
        });
      }
    }
  }

  const exempt = new Set((dispatch?.not_dispatched || [])
    .map(entry => entry && entry.message_id)
    .filter(Boolean));
  const usedHandledByIds = new Set();
  for (const reply of dispatch?.seat_replies || []) {
    if (reply?.handled_by_task_id && taskIds.has(reply.handled_by_task_id)) {
      if (usedHandledByIds.has(reply.handled_by_task_id)) {
        problems.push({
          code: 'duplicate_handled_by_task_id',
          handled_by_task_id: reply.handled_by_task_id,
          seat: reply?.seat ?? null,
          message_id: reply?.message_id ?? null,
          detail: '同一 handled_by_task_id 被多封回信重复使用',
        });
      } else {
        usedHandledByIds.add(reply.handled_by_task_id);
      }
      continue;
    }
    if (reply?.message_id && exempt.has(reply.message_id)) continue;
    problems.push({
      code: 'seat_reply_unhandled',
      seat: reply?.seat ?? null,
      message_id: reply?.message_id ?? null,
      detail: '席位已回信但没有对应派单项，也没写进 not_dispatched；这就是“唤醒了不跟进”',
    });
  }

  return {
    schema: 'ltzzz.dispatch-coverage.v1',
    ok: problems.length === 0,
    problems,
    counts: {
      open_items: open.length,
      actionable_items: actionable.length,
      dispatch_items: items.length,
      seat_replies: Array.isArray(dispatch?.seat_replies) ? dispatch.seat_replies.length : 0,
    },
  };
}
