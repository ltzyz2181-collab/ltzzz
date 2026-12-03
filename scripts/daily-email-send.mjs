#!/usr/bin/env node
// Daily report sender: durable same-day dedupe, receipt lifecycle, SMTP-accepted vs
// delivered separation, Message-ID readback and single-egress fallback queue.
// The decision logic lives in scripts/lib/daily-email.mjs; this file only wires the
// real transports (scripts/send-mail.py and scripts/imap-readback.py).
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {runDailyEmail, utcDate} from './lib/daily-email.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_META_DIR = 'knowledge/results/deep-superagent/daily-merge';

function parseArgs(argv) {
  const args = {date: '', metaDir: DEFAULT_META_DIR, receiptsDir: '', dryRun: false, json: false};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--date') args.date = argv[++i] || '';
    else if (token === '--meta-dir') args.metaDir = argv[++i] || DEFAULT_META_DIR;
    else if (token === '--receipts-dir') args.receiptsDir = argv[++i] || '';
    else if (token === '--dry-run') args.dryRun = true;
    else if (token === '--json') args.json = true;
    else if (token === '--help') {
      console.log('usage: daily-email-send.mjs [--date YYYY-MM-DD] [--meta-dir DIR] [--receipts-dir DIR] [--dry-run] [--json]');
      process.exit(0);
    } else {
      console.error(`unknown argument: ${token}`);
      process.exit(2);
    }
  }
  if (!args.date) args.date = utcDate();
  return args;
}

function pythonBin(env) {
  return env.AUTOLOOP_PYTHON || 'python3';
}

function parseLastJson(stdout) {
  const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  if (!line) return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

// Real SMTP send is delegated to the proven, receipt-writing send-mail.py so the
// single-egress gate and credential handling stay in one place.
export function defaultSendFn({metaPath, env}) {
  const result = spawnSync(pythonBin(env), ['scripts/send-mail.py', '--meta', metaPath], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 180000,
  });
  const payload = parseLastJson(result.stdout);
  if (!payload) {
    return {
      status: 'failed_unparseable',
      reason: String(result.stderr || 'no output from send-mail.py').slice(-200),
      exit_code: result.status,
    };
  }
  return {...payload, exit_code: result.status};
}

// Readback checks the recipient mailboxes read-only and only matches an exact
// Message-ID. Credentials are read from the workflow env by imap-readback.py and
// are never printed.
export function defaultReadbackFn(messageId, env) {
  const result = spawnSync(
    pythonBin(env),
    ['scripts/imap-readback.py', '--message-id', messageId, '--json', '--retries', '3', '--delay', '10'],
    {cwd: ROOT, env, encoding: 'utf8', timeout: 180000},
  );
  const payload = parseLastJson(result.stdout);
  if (!payload) {
    return {found: false, reason: `readback_unparseable_exit_${result.status}`, searched: []};
  }
  return payload;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const sendFn = args.dryRun
    ? () => ({status: 'dry_run', reason: 'no SMTP connection attempted'})
    : defaultSendFn;
  const result = runDailyEmail({
    date: args.date,
    metaDir: args.metaDir,
    receiptsDir: args.receiptsDir || path.join(args.metaDir, 'send-receipts'),
    env: process.env,
    cwd: ROOT,
    sendFn,
    readbackFn: args.dryRun ? () => ({found: false, reason: 'dry_run_no_readback'}) : defaultReadbackFn,
    dryRun: args.dryRun,
  });
  if (args.json && result.receipt) console.log(JSON.stringify(result.receipt, null, 1));
  process.exit(result.exitCode ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
