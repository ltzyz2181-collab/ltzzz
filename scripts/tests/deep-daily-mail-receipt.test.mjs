import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// 2026-12-06（#883）：watchdog 必须校验本次 run 的详细发信回执。
// run 47605530720 中 send 在 03:56 返回 delivered_readback_ok，
// 但 watchdog 用 `ls | tail -1` 选中了 00:34 的旧回执，打印了旧 message_id。
// 回执文件名是哈希，按文件名排序不等于按时间排序。

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/deep-superagent-daily.yml'), 'utf8');

function stepBlock(name) {
  const marker = `      - name: ${name}`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `missing workflow step: ${name}`);
  const rest = workflow.slice(start + marker.length);
  const next = rest.search(/\n {6}- name: /);
  return next === -1 ? rest : rest.slice(0, next);
}

test('发信步骤锁定本次 run 的 receipt，并导出给 watchdog', () => {
  const send = stepBlock('Send the daily report mail (dedupe + readback + fallback)');
  assert.match(send, /tee "\$RUNNER_TEMP\/daily-send\.log"/, '必须保留发信脚本 stdout');
  assert.match(send, /DAILY_SEND_RECEIPT=\$DETAILED/, '必须导出本次 receipt');
  assert.doesNotMatch(send, /send-receipts\/\$\{DATE\}-\*\.json[^\n]*tail -1/, '不得按哈希文件名挑回执');
});

test('watchdog 优先使用本次 receipt，兜底按 utc_timestamp 取最新', () => {
  const dog = stepBlock('Mail delivery watchdog');
  assert.match(dog, /DAILY_SEND_RECEIPT:-/, '必须优先读取本次 receipt');
  assert.match(dog, /utc_timestamp/, '兜底必须按时间排序');
  assert.match(dog, /daily_mail_receipt_missing/, '缺回执必须判红');
  assert.doesNotMatch(dog, /tail -1/, '不得再按文件名排序');
});

test('watchdog 校验回执日期，避免旧回执冒充本次送达', () => {
  const dog = stepBlock('Mail delivery watchdog');
  assert.match(dog, /daily_mail_receipt_date_mismatch/, '日期不一致必须判红');
});
