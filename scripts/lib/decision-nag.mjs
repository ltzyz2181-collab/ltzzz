// #712：裁决催办分级。只算「该不该催、催到哪一级」，不发信。
//
// 规则（按顺序生效）：
//   D+0        新项只进日报，不进任何独立邮件（silent）
//   D+1 ~ D+2  合并进当日一封待裁决汇总（digest）
//   D+3 ~ D+6  单项升级，标题带 [ESCALATE-D3]（escalate）
//   D+7 起     交 Owner，标题带 [OWNER-D7]（owner）
//   裁决即停    approved/rejected/revise 等终态立即移出全部队列
//   每日一次    同一 decision_id 当天已催过就不再出现在第二封邮件里
export const SCHEMA = 'ltzzz.decision-nag.v1';
export const DAY_MS = 86400000;
export const RESOLVED_STATUSES = new Set(['approved', 'rejected', 'revise', 'resolved', 'done', 'closed', 'cancelled', 'canceled']);
export const BUCKET_LEVELS = {digest: 1, escalate: 3, owner: 7};

const text = (value) => String(value ?? '').trim();
const dateKey = (value) => {
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : '';
};
const firstOf = (...values) => values.map(text).find(Boolean) || null;

export function decisionIdOf(entry = {}) {
  return firstOf(entry.decision_id, entry.decisionId, entry.id, entry.item);
}

// 追踪文件名要稳定可读：保留字母数字与 _-.，其余折叠为 -。
export function slugDecisionId(value) {
  return text(value)
    .normalize('NFKC')
    .replace(/[^\p{Letter}\p{Number}_.-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'unnamed-decision';
}

export function ageInDays(firstSeen, now) {
  const from = Date.parse(firstSeen);
  const to = Date.parse(now);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.floor((to - from) / DAY_MS);
}

export function levelForAge(ageDays) {
  if (ageDays >= 7) return 'owner';
  if (ageDays >= 3) return 'escalate';
  if (ageDays >= 1) return 'digest';
  return 'silent';
}

function normalize(raw, tracking, now) {
  const id = decisionIdOf(raw);
  if (!id) return null;
  const status = text(raw.status).toLowerCase();
  if (RESOLVED_STATUSES.has(status)) return {id, resolved: true};
  const track = tracking[id] || tracking[slugDecisionId(id)] || {};
  const firstSeen = firstOf(raw.first_seen, raw.first_seen_at, raw.firstSeen, track.first_seen, track.first_seen_at);
  const lastNagged = firstOf(raw.last_nagged_at, raw.last_nagged, track.last_nagged_at, track.last_nagged);
  const ageDays = firstSeen ? ageInDays(firstSeen, now) : 0;
  return {
    id,
    resolved: false,
    entry: {
      decision_id: id,
      item: firstOf(raw.item, raw.title, raw.question, raw.decision_id) || id,
      group: text(raw.group) || null,
      status: status || null,
      first_seen: firstSeen,
      last_nagged_at: lastNagged,
      age_days: ageDays,
      level: levelForAge(ageDays),
    },
  };
}

export function planNag(entries = [], now = new Date().toISOString(), {tracking = {}} = {}) {
  const nowIso = new Date(now).toISOString();
  const today = dateKey(nowIso);
  const out = {
    schema: SCHEMA, now: nowIso,
    silent: [], digest: [], escalate: [], owner: [],
    skipped: {resolved: [], already_nagged_today: []},
  };
  const merged = new Map();
  for (const raw of Array.isArray(entries) ? entries : []) {
    const item = normalize(raw || {}, tracking || {}, nowIso);
    if (!item) continue;
    if (item.resolved) {
      out.skipped.resolved.push(item.id);
      continue;
    }
    // 同一 decision_id 出现多次只保留一条，避免同项跨桶或重复计数。
    if (!merged.has(item.id)) merged.set(item.id, item.entry);
  }
  for (const entry of merged.values()) {
    const naggedToday = dateKey(entry.last_nagged_at) === today;
    if (naggedToday && entry.level !== 'silent') {
      out.silent.push({...entry, silent_reason: 'already_nagged_today'});
      continue;
    }
    if (entry.level === 'silent') {
      out.silent.push({...entry, silent_reason: 'new_entry_reported_in_daily_only'});
      continue;
    }
    out[entry.level].push(entry);
  }
  const oldestFirst = (a, b) => b.age_days - a.age_days || a.decision_id.localeCompare(b.decision_id);
  for (const bucket of ['silent', 'digest', 'escalate', 'owner']) out[bucket].sort(oldestFirst);
  out.skipped.resolved.sort();
  out.skipped.already_nagged_today = out.silent.filter((e) => e.silent_reason === 'already_nagged_today').map((e) => e.decision_id);
  return out;
}

// 从当日 daily JSON 的 sections.awaiting_decision 取条目；缺 first_seen 时以日报生成时间为 D+0。
export function entriesFromDaily(daily, {fallbackFirstSeen} = {}) {
  const section = daily?.sections?.awaiting_decision;
  const fallback = firstOf(daily?.generated_at_utc, daily?.date && `${daily.date}T00:00:00.000Z`, fallbackFirstSeen);
  const out = [];
  if (!section || typeof section !== 'object') return out;
  for (const [group, list] of Object.entries(section)) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      out.push({first_seen: fallback, ...raw, group});
    }
  }
  return out;
}
