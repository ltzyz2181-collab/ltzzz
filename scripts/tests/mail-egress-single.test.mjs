import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {audit} from '../check-mail-egress.mjs';
import {drainOutbox, listOutbox, OUTBOX_RELATIVE_PATH, OUTBOX_REJECTED_PATH} from '../seat-mail.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-egress-'));
  return dir;
}

function writeOutbox(cwd, id, entry = {}) {
  const dir = path.join(cwd, OUTBOX_RELATIVE_PATH);
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, id + '.json');
  fs.writeFileSync(file, JSON.stringify({
    schema: 'ltzzz.seat-mail.outbox.v1',
    id,
    seat: 'external-reviewer-demo',
    to: 'ltzyz2181@gmail.com',
    subject: '[LTZZZ] 单一出口自测',
    body: 'single egress smoke body',
    ...entry,
  }), 'utf8');
  return file;
}

test('audit: 当前仓库只有 relay 持有可发送的 SMTP 面，零违规', () => {
  const result = audit(REPO);
  assert.equal(result.ok, true);
  assert.equal(result.violations.length, 0);
  assert.equal(result.relay.length, 1);
  assert.equal(result.relay[0].workflow, 'seat-mail.yml');
  // 日报受限出口必须被单独登记，不能混进 relay，也不能算历史欠账。
  const scoped = result.scoped_daily.map((item) => item.workflow).sort();
  assert.deepEqual(scoped, ['daily-ops-report.yml', 'deep-superagent-daily.yml']);
  // 2026-12-01 收口后：不再允许“YAML 里还挂着 MAIL_SMTP_*”的历史欠账。
  // 任何 legacy 项只能是“只读 IMAP 复用授权码”，不能是直发面。
  for (const item of result.legacy_debt) {
    assert.equal(item.reason, 'imap_read_reuse_only', JSON.stringify(item));
  }
});

test('audit: 新工作流再挂 MAIL_SMTP 凭据会立刻判违规', () => {
  const cwd = tempRepo();
  fs.mkdirSync(path.join(cwd, '.github/workflows'), {recursive: true});
  fs.writeFileSync(path.join(cwd, '.github/workflows/rogue-send.yml'), [
    'name: Rogue send',
    'jobs:',
    '  send:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: python3 scripts/send-mail.py --meta m.json',
    '        env:',
    '          MAIL_SMTP_USER: ${{ secrets.MAIL_SMTP_USER }}',
  ].join('\n'), 'utf8');
  const result = audit(cwd);
  assert.equal(result.ok, false);
  assert.equal(result.violations[0].kind, 'workflow_holds_smtp_secret');
});

test('audit: 日报工作流缺 daily_report 标记仍按违规处理', () => {
  const cwd = tempRepo();
  fs.mkdirSync(path.join(cwd, '.github/workflows'), {recursive: true});
  fs.writeFileSync(path.join(cwd, '.github/workflows/daily-ops-report.yml'), [
    'name: Daily ops merge and report mail',
    'jobs:',
    '  report:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: python3 scripts/send-mail.py --meta m.json',
    '        env:',
    '          MAIL_SMTP_USER: ${{ secrets.NET126_USER }}',
  ].join('\n'), 'utf8');
  const result = audit(cwd);
  assert.equal(result.ok, false);
  assert.equal(result.violations[0].kind, 'workflow_holds_smtp_secret');
});

test('drainOutbox: 非 apply 只列计划，不动文件', () => {
  const cwd = tempRepo();
  const file = writeOutbox(cwd, 'plan-only');
  const result = drainOutbox({cwd, apply: false, ledger: {schema: 'ltzzz.seat-mail-ledger.v1', entries: []}});
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].status, 'planned');
  assert.equal(result.results[0].seat, 'external-reviewer-demo');
  assert.ok(fs.existsSync(file));
});

test('drainOutbox: 席位被禁时文件移入 outbox-rejected，不尝试发送', () => {
  const cwd = tempRepo();
  writeOutbox(cwd, 'blocked-one', {seat: 'xai-demo'});
  fs.mkdirSync(path.join(cwd, 'config'), {recursive: true});
  fs.writeFileSync(path.join(cwd, 'config/seat-mail-registry.json'), JSON.stringify({
    schema: 'ltzzz.seat-mail-registry.v1',
    seats: [{id: 'xai-demo', address: 'xai@example.com'}],
    relay_permissions: {default: {enabled: true}, seats: {'xai-demo': {enabled: false}}},
  }), 'utf8');
  const result = drainOutbox({cwd, apply: true, ledger: {schema: 'ltzzz.seat-mail-ledger.v1', entries: []}});
  assert.equal(result.results[0].status, 'blocked');
  assert.equal(result.results[0].reason, 'seat_not_permitted');
  assert.equal(listOutbox(cwd).length, 0);
  assert.ok(fs.readdirSync(path.join(cwd, OUTBOX_REJECTED_PATH)).includes('blocked-one.json'));
});
