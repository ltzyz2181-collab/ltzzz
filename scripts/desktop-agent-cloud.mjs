#!/usr/bin/env node
// 云端桌面巡检的确定性部分：日期口径、幂等守卫、回执落盘。
//
// 模型只负责巡检本身；「今天跑没跑过」「回执长什么样」由这里决定，
// 避免模型自报成功或重复付费。
//
// 用法：
//   node scripts/desktop-agent-cloud.mjs guard --date 2026-12-03
//   node scripts/desktop-agent-cloud.mjs receipt --date 2026-12-03 \
//     --result /tmp/result.json --exit-code 0 --run-id 123 --main-sha abc \
//     --model deepseek-chat --provider deepseek \
//     --started-at 2026-12-03T01:45:00Z --finished-at 2026-12-03T02:30:00Z \
//     --out knowledge/results/desktop-agent/2026-12-03.json
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const SCHEMA = 'ltzzz.desktop-agent-cloud.v1';
export const RECEIPT_DIR = 'knowledge/results/desktop-agent';

// 业务日期一律按 Asia/Shanghai 记；GitHub runner 是 UTC。
export function shanghaiDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function parseClaudeResult(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return {ok: false, status: 'no_result_file', is_error: null, total_cost_usd: null,
      num_turns: null, terminal_reason: null, session_id: null, report_sha256: null, report_bytes: 0};
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return {ok: false, status: 'unparseable_result', is_error: null, total_cost_usd: null,
      num_turns: null, terminal_reason: null, session_id: null, report_sha256: null, report_bytes: 0};
  }
  const result = typeof data?.result === 'string' ? data.result : '';
  const isError = data?.is_error === true;
  return {
    ok: !isError && result.trim().length > 0,
    status: isError ? 'claude_error' : (result.trim() ? 'success' : 'empty_report'),
    is_error: isError,
    total_cost_usd: Number.isFinite(data?.total_cost_usd) ? data.total_cost_usd : null,
    num_turns: Number.isFinite(data?.num_turns) ? data.num_turns : null,
    terminal_reason: typeof data?.terminal_reason === 'string' ? data.terminal_reason : null,
    session_id: typeof data?.session_id === 'string' ? data.session_id : null,
    report_sha256: createHash('sha256').update(result).digest('hex'),
    report_bytes: Buffer.byteLength(result, 'utf8'),
  };
}

// 当天已有 success 回执就跳过，避免 schedule 重复触发或兜底 cron 造成二次付费。
export function guard({dir = RECEIPT_DIR, date, cwd = process.cwd()}) {
  const file = path.join(cwd, dir, `${date}.json`);
  if (!fs.existsSync(file)) return {skip: false, reason: 'no_receipt_for_date', file};
  try {
    const prev = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (prev?.status === 'success') {
      return {skip: true, reason: 'already_succeeded', file, previous_run_id: prev.run_id ?? null};
    }
    return {skip: false, reason: 'previous_attempt_not_successful', file,
      previous_status: typeof prev?.status === 'string' ? prev.status : null};
  } catch {
    return {skip: false, reason: 'previous_receipt_unreadable', file};
  }
}

export function buildReceipt({date, runId, runAttempt = '1', mainSha, claude, exitCode,
  startedAt, finishedAt, model = null, provider = null, workflow = null}) {
  const exit = Number.isInteger(exitCode) ? exitCode : Number(exitCode);
  const start = Date.parse(startedAt);
  const end = Date.parse(finishedAt);
  const duration = (Number.isFinite(start) && Number.isFinite(end)) ? Math.max(0, Math.round((end - start) / 1000)) : null;
  // 回执只放指标与哈希，不放模型报告正文：仓库是公开的，报告正文只进邮件。
  return {
    schema: SCHEMA,
    kind: 'desktop_claude_cloud_daily',
    date,
    run_id: runId ?? null,
    run_attempt: String(runAttempt ?? '1'),
    workflow,
    main_sha: mainSha ?? null,
    started_at: startedAt ?? null,
    finished_at: finishedAt ?? null,
    duration_seconds: duration,
    exit_code: Number.isFinite(exit) ? exit : null,
    status: !Number.isFinite(exit) || exit === 0 ? claude.status : 'claude_cli_failed',
    claude_status: claude.status,
    is_error: claude.is_error,
    total_cost_usd: claude.total_cost_usd,
    num_turns: claude.num_turns,
    terminal_reason: claude.terminal_reason,
    session_id: claude.session_id,
    report_sha256: claude.report_sha256,
    report_bytes: claude.report_bytes,
    model,
    // actual_provider 由工作流按实际通道传入：凭据指向哪家就必须记哪家，
    // 逻辑席位名（desktop-claude）不等于模型提供方。
    executor: {logical_seat: 'desktop-claude', client: 'github-actions',
      actual_provider: provider || 'unknown'},
    boundaries: {
      report_body_persisted: false,
      contains_mail_body: false,
      contains_credentials: false,
      readback_126: 'not_verified_no_126_mailbox_access',
    },
  };
}

function argValue(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : null;
}

function main(argv) {
  const cmd = argv[0];
  if (cmd === 'guard') {
    const date = argValue(argv, '--date') || shanghaiDate();
    const dir = argValue(argv, '--dir') || RECEIPT_DIR;
    const result = guard({dir, date});
    console.log(JSON.stringify({date, ...result}));
    return 0;
  }
  if (cmd === 'receipt') {
    const date = argValue(argv, '--date') || shanghaiDate();
    const out = argValue(argv, '--out') || path.join(RECEIPT_DIR, `${date}.json`);
    const resultFile = argValue(argv, '--result');
    let raw = '';
    if (resultFile) {
      try {
        raw = fs.readFileSync(resultFile, 'utf8');
      } catch {
        raw = '';
      }
    }
    const receipt = buildReceipt({
      date,
      runId: argValue(argv, '--run-id'),
      runAttempt: argValue(argv, '--run-attempt') || '1',
      mainSha: argValue(argv, '--main-sha'),
      model: argValue(argv, '--model'),
      provider: argValue(argv, '--provider'),
      workflow: argValue(argv, '--workflow'),
      exitCode: Number(argValue(argv, '--exit-code') ?? 0),
      startedAt: argValue(argv, '--started-at'),
      finishedAt: argValue(argv, '--finished-at'),
      claude: parseClaudeResult(raw),
    });
    fs.mkdirSync(path.dirname(out), {recursive: true});
    fs.writeFileSync(out, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({out, status: receipt.status, total_cost_usd: receipt.total_cost_usd,
      num_turns: receipt.num_turns, report_bytes: receipt.report_bytes}));
    return 0;
  }
  console.error('usage: desktop-agent-cloud.mjs guard|receipt ...');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
