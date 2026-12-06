import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// 2026-12-06（#883）：邮件读取与分流不得依赖模型监督步骤成功。
// run 47601570092 的 step 5 因 Kimi 504 返回 blocked，step 6-9 全部 skipped；
// run 47601083011 的 step 5 成功时，step 6 才读到 Gmail/QQ 并继续写卡派单。
// 本测试锁住「监督失败仍要读信、写卡、派单」的接线，防止回退。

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

const operational = [
  'Read the shared mailboxes before triage',
  'Build the backlog triage brief',
  'Write the DAILY and OPS cards',
  'Commit the brief and cards, then dispatch every unconsumed card',
];

test('模型监督失败时，邮件读取与分流四步仍执行', () => {
  for (const name of operational) {
    assert.match(stepBlock(name), /^\s+if: always\(\)$/m, `${name} 必须 if: always()`);
  }
});

test('模型监督步骤自身仍可判红，不被 continue-on-error 吞掉', () => {
  const block = stepBlock('Build trusted evidence readset, reserve idempotent daily attempt, and reconcile');
  assert.doesNotMatch(block, /continue-on-error:\s*true/);
  assert.doesNotMatch(block, /if:\s*always\(\)/);
});

test('台账生产者与覆盖率闸保持 always()，不因前置失败漏记', () => {
  for (const name of [
    'Record the dispatch ledger from real dispatch evidence',
    'Dispatch coverage gate (record dispatch_gap in the run summary)',
    "Fail when yesterday's dispatch coverage has gaps",
  ]) {
    assert.match(stepBlock(name), /^\s+if: always\(\)$/m, `${name} 必须 if: always()`);
  }
});
