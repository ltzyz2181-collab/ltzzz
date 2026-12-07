import test from 'node:test';
import assert from 'node:assert/strict';

// Pure predicate under test (mirrors scripts/archive-bot-receipts.mjs).
const TITLE_PATTERNS = [
  /^mail:\s*派单改派\s+#\d+$/,
  /^\[TASK\]\[desktop-(?:claude|codex)\]\s+LTZZZ-SEAT-DAILY-.*每日开工与队列回执$/,
  /^\[LTZZZ\]\[自查\]\s+通道自证\s*:/,
  /^\[每周创新讨论\]\s*\d{4}-W\d+$/,
  /^\[relay\]\[audit\]\s+DECISION-REGISTRY\s+分片\s*\d\/4$/,
];
const PROTECTED_LABELS = ['hub:new','hub:claimed','hub:delivered','hub:blocked','hub:stale','deep:task','task','priority:p1','bug','security','gpt:decide','wake:request','relay:run','idea-board','meta-report'];
const MIN_AGE_DAYS = 7;
const NOW = new Date('2026-12-08T00:00:00Z');
function isBotReceipt(issue) {
  const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
  if (labels.some((l) => PROTECTED_LABELS.includes(l))) return false;
  const ageDays = (NOW - new Date(issue.created_at)) / 86400000;
  if (ageDays < MIN_AGE_DAYS) return false;
  if (!TITLE_PATTERNS.some((re) => re.test(issue.title || ''))) return false;
  const author = issue.user?.login || '';
  const botish = author.endsWith('[bot]') || author === 'github-actions' || author === 'ltzyz2181-collab';
  return botish;
}
const old = '2026-11-01T00:00:00Z';
const fresh = '2026-12-07T00:00:00Z';

function issue(title, labels = [], created = old, author = 'ltzyz2181-collab') {
  return { title, labels, created_at: created, user: { login: author } };
}

test('archives派单改派 receipt', () => {
  assert.equal(isBotReceipt(issue('mail: 派单改派 #609')), true);
});
test('archives SEAT-DAILY receipt', () => {
  assert.equal(isBotReceipt(issue('[TASK][desktop-claude] LTZZZ-SEAT-DAILY-20261201-DESKTOP-CLAUDE 每日开工与队列回执')), true);
});
test('archives weekly discussion placeholder', () => {
  assert.equal(isBotReceipt(issue('[每周创新讨论] 2026-W50', ['wake:weekly'])), true);
});
test('never archives real P0/P1 task', () => {
  assert.equal(isBotReceipt(issue('mail: 派单改派 #609', ['priority:p1'])), false);
});
test('never archives hub state machine cards', () => {
  assert.equal(isBotReceipt(issue('[每周创新讨论] 2026-W50', ['hub:new'])), false);
});
test('never archives bug/security', () => {
  assert.equal(isBotReceipt(issue('mail: 派单改派 #1', ['bug'])), false);
  assert.equal(isBotReceipt(issue('mail: 派单改派 #1', ['security'])), false);
});
test('never archives fresh receipts within grace period', () => {
  assert.equal(isBotReceipt(issue('mail: 派单改派 #1', [], fresh)), false);
});
test('never archives non-whitelisted mail body', () => {
  assert.equal(isBotReceipt(issue('mail: [seat:deep] 中转两席已通：#610 两单已出判词')), false);
});
test('never archives relay run / gpt decide', () => {
  assert.equal(isBotReceipt(issue('[每周创新讨论] 2026-W50', ['relay:run'])), false);
  assert.equal(isBotReceipt(issue('[每周创新讨论] 2026-W50', ['gpt:decide'])), false);
});
