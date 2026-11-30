// 突发刷屏折叠（burst folding）。
//
// 背景：席位发信若在几分钟内变着标题重发同一诉求（实测 xai 席 13 分钟 26 封），
// thread_id 会碎成十几个根，三层去重只剩 message_id 命中，折叠不了。
// 结果 200 条待办上限被同一诉求占满，真正的待办被挤出去。
//
// 判据（三者必须同时成立，宁可少合不可错合）：
// 1) 同一发件人：collector 写入的 from_sha256（地址哈希，不落原始地址）；
// 2) 同一主题族：前导 [标签] 相同；无标签时退回词元相似度；
// 3) 同一编号组：#609/#645 这类 issue 号集合相同；任一方没有编号视为通配。
// 只有时间窗内条数 >= minCount 才折叠；带裁决、冲突、decision_id 的条目
// 永不吸收，也不作为种子。
//
// 只合并不删除：被折叠的条目全部保留在 bursts[].refs 与 suppressed[] 里，
// 原始产物（mail-fullbox*/latest.json）不改；这里是派生视图。

export const BURST_VERSION = 1;

export const DEFAULT_BURST_OPTIONS = {
  windowMinutes: 15,
  minCount: 5,
  minSimilarity: 0.6,
};

const TAG_RE = /^\s*\[([^\]]*)\]/;
const ISSUE_RE = /#\s?(\d{1,7})/g;
const CJK_RE = /[\u4e00-\u9fff]/;

export function subjectTag(subject) {
  const match = TAG_RE.exec(String(subject || ''));
  return match ? match[1].replace(/\s+/g, ' ').trim().toLowerCase() : '';
}

export function issueKey(subject) {
  const found = new Set();
  for (const match of String(subject || '').matchAll(ISSUE_RE)) found.add(match[1]);
  return [...found].sort().join(',');
}

export function subjectTokens(subject) {
  let text = String(subject || '').toLowerCase();
  for (let i = 0; i < 8; i += 1) {
    const before = text;
    text = text.replace(/^\s*\[[^\]]*\]\s*/, '').replace(/^\s*(re|fw|fwd|回复|答复)\s*[:：]\s*/, '');
    if (text === before) break;
  }
  const tokens = new Set();
  for (const part of text.split(/[^a-z0-9\u4e00-\u9fff]+/)) {
    if (!part) continue;
    if (CJK_RE.test(part)) {
      for (const char of part) if (CJK_RE.test(char)) tokens.add(char);
      for (const word of part.match(/[a-z0-9]+/g) || []) tokens.add(word);
    } else {
      tokens.add(part);
    }
  }
  return tokens;
}

export function subjectSimilarity(a, b) {
  const left = subjectTokens(a);
  const right = subjectTokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / (left.size + right.size - shared);
}

function isProtected(item) {
  if (item.ruling_status === 'conflict') return true;
  if (Array.isArray(item.rulings) && item.rulings.length > 0) return true;
  return Boolean(item.decision_id);
}

function senderKeyOf(item) {
  const keys = Array.isArray(item.from_keys)
    ? item.from_keys.filter(Boolean)
    : (item.from_key ? [item.from_key] : []);
  return keys.length === 1 ? keys[0] : null;
}

function timeOf(item) {
  const parsed = Date.parse(item.at || '');
  return Number.isFinite(parsed) ? parsed : null;
}

function issueCompatible(a, b) {
  if (!a || !b) return true;
  return a === b;
}

function sameFamily(seed, other, minSimilarity) {
  const tagA = subjectTag(seed.subject_short);
  const tagB = subjectTag(other.subject_short);
  if (!issueCompatible(issueKey(seed.subject_short), issueKey(other.subject_short))) return false;
  if (tagA && tagB) return tagA === tagB;
  // 没有标签（或只有一封信有）时退回相似度，避免把不同议题硬合成一组。
  return subjectSimilarity(seed.subject_short, other.subject_short) >= minSimilarity;
}

/**
 * @param {Array<object>} items 去重后的簇（含 ref/at/subject_short/from_keys/rulings）
 * @returns {{version:number,items:Array,bursts:Array,suppressed:Array,options:object}}
 */
export function collapseBursts(items, options = {}) {
  const opts = {...DEFAULT_BURST_OPTIONS, ...options};
  const windowMs = Math.max(1, Number(opts.windowMinutes) || DEFAULT_BURST_OPTIONS.windowMinutes) * 60 * 1000;
  const minCount = Math.max(2, Number(opts.minCount) || DEFAULT_BURST_OPTIONS.minCount);
  const minSimilarity = Number.isFinite(opts.minSimilarity) ? opts.minSimilarity : DEFAULT_BURST_OPTIONS.minSimilarity;

  const list = Array.isArray(items) ? items : [];
  const bySender = new Map();
  list.forEach((item, index) => {
    if (timeOf(item) === null) return;
    if (isProtected(item)) return;
    const sender = senderKeyOf(item);
    if (!sender) return;
    if (!bySender.has(sender)) bySender.set(sender, []);
    bySender.get(sender).push({item, index, at: timeOf(item)});
  });

  const burstOf = new Map(); // canonical ref -> burst metadata
  const absorbed = new Set(); // refs folded into a canonical
  const bursts = [];
  const suppressed = [];

  for (const [sender, entries] of bySender) {
    entries.sort((a, b) => a.at - b.at || a.index - b.index);
    const used = new Set();
    for (let i = 0; i < entries.length; i += 1) {
      if (used.has(entries[i].item.ref)) continue;
      const seed = entries[i];
      const group = [seed];
      for (let j = i + 1; j < entries.length; j += 1) {
        if (used.has(entries[j].item.ref)) continue;
        if (entries[j].at - seed.at > windowMs) break;
        if (!sameFamily(seed.item, entries[j].item, minSimilarity)) continue;
        group.push(entries[j]);
      }
      if (group.length < minCount) continue;
      for (const member of group) used.add(member.item.ref);

      const canonical = group[group.length - 1];
      const refs = group.map((member) => member.item.ref);
      const meta = {
        version: BURST_VERSION,
        count: group.length,
        refs,
        first_at: group[0].item.at ?? null,
        last_at: canonical.item.at ?? null,
        window_minutes: Math.round((canonical.at - group[0].at) / 60000 * 10) / 10,
      };
      burstOf.set(canonical.item.ref, meta);
      bursts.push({
        ref: canonical.item.ref,
        sender_sha256: sender,
        channel: canonical.item.channel,
        tag: subjectTag(canonical.item.subject_short) || null,
        issues: issueKey(canonical.item.subject_short) || null,
        subject_short: canonical.item.subject_short,
        ...meta,
      });
      for (const member of group) {
        if (member.item.ref === canonical.item.ref) continue;
        absorbed.add(member.item.ref);
        suppressed.push({
          ref: member.item.ref,
          channel: member.item.channel,
          at: member.item.at ?? null,
          subject_short: member.item.subject_short,
          burst_ref: canonical.item.ref,
          reason: 'burst_same_sender_same_family',
        });
      }
    }
  }

  const output = [];
  for (const item of list) {
    if (absorbed.has(item.ref)) continue;
    const meta = burstOf.get(item.ref);
    output.push(meta ? {...item, suppressed_burst: true, burst: meta, burst_count: meta.count} : item);
  }

  return {version: BURST_VERSION, items: output, bursts, suppressed, options: {window_minutes: windowMs / 60000, min_count: minCount, min_similarity: minSimilarity}};
}
