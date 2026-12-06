#!/usr/bin/env node
// 部署回执自动通知：把一张 ltzzz.deploy.receipt.v1 回执压缩成最小邮件，
// 交给 scripts/send-mail.py 的单一出口（本脚本不直连 SMTP、不读取凭据）。
// 只发 receipt ID / run ID / status / blockers；不含邮件正文、凭据、金额或客户数据。
//
// 用法：
//   node scripts/deploy-receipt-mail.mjs --receipt ops/deploy-receipts/DR-xxx.json
//   node scripts/deploy-receipt-mail.mjs --receipt ops/deploy-receipts/DR-xxx.json --send
// 不加 --send 时只生成 meta/正文和本地回执，不调用 send-mail.py。

import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const SCHEMA = 'ltzzz.deploy-receipt-mail.v1';
export const META_SCHEMA = 'ltzzz.deep-superagent.email-meta.v1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECEIPT_ID_RE = /^DR-\d{8}-[a-z0-9][a-z0-9-]{0,40}$/;
const TOKEN_RE = /[A-Za-z0-9_-]{28,}/g;
const AMOUNT_RE = /[¥$€£]\s?[0-9][0-9.,]*|[0-9][0-9.,]*\s?(?:USDT|USDC|USD|CNY|ETH|BTC|元|美元)/gi;

const plain = (value, max = 160) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// 原因码（如 model_temporarily_unavailable）是受控枚举，不能被长 token 规则误打成 <token>。
const REASON_RE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+){2,}\b/g;
// blockers/next_action 是自由文本：按凭据与金额规则打码后再进邮件。
const redact = (value, max = 240) => {
  const held = [];
  const heldText = plain(value, max * 2).replace(REASON_RE, (match) => {
    held.push(match);
    return `\u0001${held.length - 1}\u0001`;
  });
  let text = heldText.replace(TOKEN_RE, '<token>').replace(AMOUNT_RE, '<amount>');
  for (let index = 0; index < held.length; index += 1) {
    text = text.split(`\u0001${index}\u0001`).join(held[index]);
  }
  return text.slice(0, max);
};

export function receiptIdOf(receipt) {
  const id = plain(receipt?.receipt_id, 80);
  if (!RECEIPT_ID_RE.test(id)) throw new Error('invalid_receipt_id');
  return id;
}

export function summarizeDeployReceipt(receipt) {
  const receipt_id = receiptIdOf(receipt);
  const verified = Array.isArray(receipt?.verified) ? receipt.verified : [];
  const blockers = Array.isArray(receipt?.blockers)
    ? receipt.blockers.map((item) => redact(item, 200)).filter(Boolean)
    : [];
  const green = verified.length > 0 && verified.every((entry) => entry && entry.result === 'ok');
  const runId = plain(
    receipt?.task?.run_id
      ?? receipt?.run_id
      ?? receipt?.deploy_run_id
      ?? receipt?.workflow_run?.id
      ?? '',
    80,
  ) || 'unknown';
  return {receipt_id, run_id: runId, status: green ? 'GREEN' : 'BLOCKED', green, blockers};
}

export function buildDeployMail(receipt, {now = new Date()} = {}) {
  const summary = summarizeDeployReceipt(receipt);
  const subject = `[LTZZZ部署回执] ${summary.receipt_id} ${summary.status}`;
  const lines = [
    'LTZZZ 部署回执自动通知（仅元数据，不含邮件正文/凭据/金额）',
    `- receipt_id: ${summary.receipt_id}`,
    `- run_id: ${summary.run_id}`,
    `- status: ${summary.status}`,
    `- blockers: ${summary.blockers.length ? summary.blockers.join('；') : '无'}`,
    '',
  ];
  const deployedAt = plain(receipt?.deployed_at, 40);
  const date = /^\d{4}-\d{2}-\d{2}T/.test(deployedAt)
    ? deployedAt.slice(0, 10)
    : now.toISOString().slice(0, 10);
  const meta = {
    schema: META_SCHEMA,
    date,
    subject,
    body_file: null,
    generated_at_utc: now.toISOString(),
    counts: {receipts: 1, green: summary.green ? 1 : 0, blocked: summary.green ? 0 : 1},
    dedupe_key: `deploy-receipt:${summary.receipt_id}`,
    contains_mail_body: false,
    secrets_included: false,
  };
  return {subject, body: lines.join('\n'), meta, summary};
}

const toPosix = (value) => String(value).split(path.sep).join('/');

export function writeMailInputs({
  receipt,
  outDir = path.join(ROOT, 'knowledge/results/deploy-receipt-mail'),
  now = new Date(),
} = {}) {
  const built = buildDeployMail(receipt, {now});
  fs.mkdirSync(outDir, {recursive: true});
  const bodyPath = path.join(outDir, `${built.summary.receipt_id}.txt`);
  const metaPath = path.join(outDir, `${built.summary.receipt_id}.meta.json`);
  fs.writeFileSync(bodyPath, built.body);
  built.meta.body_file = toPosix(path.relative(ROOT, bodyPath));
  fs.writeFileSync(metaPath, `${JSON.stringify(built.meta, null, 1)}\n`);
  return {
    ...built,
    bodyPath,
    metaPath,
    body_rel: toPosix(path.relative(ROOT, bodyPath)),
    meta_rel: toPosix(path.relative(ROOT, metaPath)),
  };
}

export function sendMailInputs({
  metaPath,
  bodyPath,
  receiptPath,
  execImpl = execFileSync,
  python = process.env.PYTHON || 'python3',
}) {
  // send-mail.py 负责单一出口与凭据读取；这里只传文件路径，不传任何密钥。
  execImpl(python, [
    'scripts/send-mail.py',
    '--meta', metaPath,
    '--body-file', bodyPath,
    '--receipt', receiptPath,
  ], {stdio: 'inherit'});
}

export function notifyReceipt({
  receiptPath,
  outDir = path.join(ROOT, 'knowledge/results/deploy-receipt-mail'),
  send = false,
  now = new Date(),
  execImpl,
} = {}) {
  if (!receiptPath) throw new Error('missing_receipt_path');
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  const inputs = writeMailInputs({receipt, outDir, now});
  const sendReceiptPath = path.join(outDir, `${inputs.summary.receipt_id}.send.json`);
  let sendStatus = 'dry_run';
  if (send) {
    sendMailInputs({
      metaPath: inputs.metaPath,
      bodyPath: inputs.bodyPath,
      receiptPath: sendReceiptPath,
      execImpl,
    });
    sendStatus = 'submitted_to_send_mail';
  }
  const record = {
    schema: SCHEMA,
    receipt_id: inputs.summary.receipt_id,
    run_id: inputs.summary.run_id,
    status: inputs.summary.status,
    blockers: inputs.summary.blockers,
    mail_subject: inputs.subject,
    meta_path: inputs.meta_rel,
    body_path: inputs.body_rel,
    send_receipt_path: toPosix(path.relative(ROOT, sendReceiptPath)),
    send_status: sendStatus,
    at: now.toISOString(),
    secrets_included: false,
    contains_mail_body: false,
    paid_calls: 0,
  };
  const recordPath = path.join(outDir, `${inputs.summary.receipt_id}.json`);
  fs.writeFileSync(recordPath, `${JSON.stringify(record, null, 1)}\n`);
  return {...record, record_path: toPosix(path.relative(ROOT, recordPath))};
}

function main(argv = process.argv.slice(2)) {
  const get = (flag) => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : null;
  };
  const receiptPath = get('--receipt');
  if (!receiptPath) {
    console.error('用法：node scripts/deploy-receipt-mail.mjs --receipt <ops/deploy-receipts/DR-...json> [--send] [--out-dir <dir>]');
    return 1;
  }
  try {
    const result = notifyReceipt({
      receiptPath: path.resolve(receiptPath),
      outDir: path.resolve(get('--out-dir') || path.join(ROOT, 'knowledge/results/deploy-receipt-mail')),
      send: argv.includes('--send'),
    });
    // 只打印元数据，绝不打印正文或凭据。
    console.log(JSON.stringify({
      status: result.send_status,
      receipt_id: result.receipt_id,
      run_id: result.run_id,
      deploy_status: result.status,
      blockers: result.blockers.length,
      record: result.record_path,
    }));
    return 0;
  } catch (error) {
    console.error(`[deploy-receipt-mail] ${String(error?.message || error).slice(0, 240)}`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
