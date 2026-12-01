#!/usr/bin/env node
// 单一出口审计：SMTP 凭据只能出现在 relay 一处。
//
// 背景（owner 2026-11-30 部署令）：席位各自持 SMTP 授权码时可以绕过 seat-mail
// 队列直发（11-29 xai 席位十几分钟 33 封）。代码层闸已经把这些调用降级为排队，
// 这里再加一道静态审计，防止「新加一个工作流/job 又接上 MAIL_SMTP_*」把闸绕回去。
//
// 三类结果：
//   relay      —— 唯一允许持有 SMTP 凭据的工作流（seat-mail.yml）
//   legacy     —— 历史工作流仍写着 secrets.MAIL_SMTP_*，但代码闸已把发送改成排队；
//                 清理这些 YAML 需要 workflow scope（OAuth 目前没有），列为已知欠账。
//   violation  —— 既不在 relay 也不是已知欠账：新出现的直发面，直接失败。
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const RELAY_WORKFLOWS = new Set(['seat-mail.yml']);

// 日报受限出口（owner 2026-12-01 部署令）：固定发件人 + 固定收件人，必须同时带
// MAIL_EGRESS_SCOPE: daily_report 才允许持有 NET126 凭据；缺标记仍按违规处理。
export const SCOPED_DAILY_SENDERS = new Map([
  ['daily-ops-report.yml', 'MAIL_EGRESS_SCOPE: daily_report'],
  ['deep-superagent-daily.yml', 'MAIL_EGRESS_SCOPE: daily_report'],
]);

// 历史欠账：workflow YAML 里还写着 secrets.MAIL_SMTP_*，但对应发送器已经被
// scripts/lib/mail_egress.py 的闸挡住（非 relay 一律排队）。删 YAML 需要
// workflow scope，当前 OAuth 无此权限，登记为待清理而不是假装已清理。
export const LEGACY_WORKFLOW_DEBT = new Set([
  'agent-debate-cycle.yml',
  'daily-autoloop.yml',
  'daily-ops-report.yml',
  'deep-superagent-queue.yml',
]);

// 允许 import smtplib 的 Python 文件（都内置单一出口闸）。
export const SMTP_PY_ALLOWLIST = new Set([
  'scripts/autoloop-mail.py',
  'scripts/send-mail.py',
]);

// 允许手写 SMTP socket 的 JS 文件（内置单一出口闸 + 降级排队）。
export const SMTP_JS_ALLOWLIST = new Set([
  'scripts/task-hub-mail.mjs',
]);

const SECRET_RE = /(?:MAIL_SMTP|NET126)_(USER|PASSWORD|AUTH_CODE)/;
const SENDER_RE = /send-mail\.py|autoloop-mail\.py|task-hub-mail\.mjs/;
const JS_SMTP_RE = /AUTH LOGIN|nodemailer/;

function walk(dir, filter, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git', 'outbox-rejected'].includes(entry.name)) continue;
      walk(full, filter, acc);
    } else if (filter(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

export function audit(cwd = process.cwd()) {
  const rel = (file) => path.relative(cwd, file).replace(/\\/g, '/');
  const workflows = [];
  const violations = [];
  const legacy = [];
  const scoped = [];

  const workflowDir = path.join(cwd, '.github/workflows');
  for (const file of walk(workflowDir, (name) => name.endsWith('.yml') || name.endsWith('.yaml'))) {
    const text = fs.readFileSync(file, 'utf8');
    if (!SECRET_RE.test(text)) continue;
    const name = path.basename(file);
    if (RELAY_WORKFLOWS.has(name)) { workflows.push({file: 'relay', workflow: name}); continue; }
    if (SCOPED_DAILY_SENDERS.has(name)) {
      if (text.includes(SCOPED_DAILY_SENDERS.get(name))) scoped.push({workflow: name, scope: 'daily_report'});
      else violations.push({kind: 'workflow_holds_smtp_secret', file: rel(file)});
      continue;
    }
    if (LEGACY_WORKFLOW_DEBT.has(name)) { legacy.push({workflow: name, reason: 'workflow_scope_locked_code_gate_queues'}); continue; }
    // 只把同一授权码借给 IMAP 读信的工作流（没有调用任何发送器）：仍是凭据复用面，
    // 记为欠账而不是违规——它没有直发能力，但要跟着授权码轮换一起清。
    if (!SENDER_RE.test(text)) { legacy.push({workflow: name, reason: 'imap_read_reuse_only'}); continue; }
    violations.push({kind: 'workflow_holds_smtp_secret', file: rel(file)});
  }

  for (const file of walk(path.join(cwd, 'scripts'), (name) => name.endsWith('.py') || name.endsWith('.mjs') || name.endsWith('.js'))) {
    const relPath = rel(file);
    if (relPath.startsWith('scripts/tests/') || relPath.startsWith('scripts/lib/mail_egress.py')) continue;
    if (relPath === 'scripts/check-mail-egress.mjs') continue;
    const text = fs.readFileSync(file, 'utf8');
    if (relPath.endsWith('.py')) {
      if (!/^\s*import smtplib\b/m.test(text)) continue;
      if (SMTP_PY_ALLOWLIST.has(relPath)) continue;
      violations.push({kind: 'python_imports_smtplib', file: relPath});
    } else {
      if (!JS_SMTP_RE.test(text)) continue;
      if (SMTP_JS_ALLOWLIST.has(relPath)) continue;
      violations.push({kind: 'js_speaks_smtp', file: relPath});
    }
  }

  return {
    schema: 'ltzzz.mail-egress-audit.v1',
    ok: violations.length === 0,
    relay: workflows,
    scoped_daily: scoped,
    legacy_debt: legacy,
    violations,
  };
}

function main() {
  const result = audit(process.cwd());
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
