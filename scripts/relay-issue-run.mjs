import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// 中转席位自助通道：任何席位开一张带 relay:run 标签的 Issue，工作流在 GitHub 网络上代跑，
// 再把判词回贴到原 Issue。这样即使请求方所在网络解析不了代理主机，也能拿到中转结论。
// 本脚本只搬运，不改变权限：资金/退款终态/签名/私钥/钱包仍不由中转批准。

export const SCHEMA = 'ltzzz.relay-issue-run.v1';
export const RUN_LABEL = 'relay:run';
export const MAX_PROMPT_CHARS = 40000;

export const SEAT_MODELS = {
  relay_gpt: {model: 'gpt-6.1-sol', profile: 'adjudication'},
  relay_claude: {model: 'claude-sonnet-4-6', profile: 'code'},
};

export function seatRouteFromLabels(labels = []) {
  // 仓库既有标签用连字符（seat:relay-claude），席位 id 用下划线（relay_claude），两者都认。
  const names = labels
    .map((l) => (typeof l === 'string' ? l : l?.name))
    .filter(Boolean)
    .map((name) => String(name).replace(/-/g, '_'));
  for (const seat of Object.keys(SEAT_MODELS)) {
    if (names.includes('seat:' + seat) || names.includes(seat)) return seat;
  }
  return null;
}

export function extractPrompt(body, {maxChars = MAX_PROMPT_CHARS} = {}) {
  const text = String(body ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) return {prompt: '', truncated: false, chars: 0};
  const capped = text.slice(0, maxChars);
  return {prompt: capped, truncated: capped.length < text.length, chars: capped.length};
}

// 中转席位可在 Issue 正文写一行 `files: path/a.mjs, path/b.md`，由工作流把
// git 已追踪的仓库文件内联进 prompt。安全限制硬编码，不靠提示词。
export const FILES_LINE_RE = /^\s*files:\s*(.+?)\s*$/gim;
export const ALLOWED_PREFIXES = Object.freeze(['scripts/', 'docs/', 'config/', 'knowledge/results/', 'ops/']);
export const DENY_PATTERNS = Object.freeze([
  /(^|\/)\.env(\.|$|\/)/i,
  /(^|\/)secrets(\/|$)/i,
  /\.key$/i,
  /\.pem$/i,
  /\.p12$/i,
  /(^|\/)credentials(\/|$)/i,
  /(^|\/)wallet(\/|$)/i,
  /\.secrets-local/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)id_rsa/i,
  /token/i,
]);
export const MAX_FILE_BYTES = 20 * 1024;
export const MAX_TOTAL_BYTES = 60 * 1024;
const TRUNCATED_MARK = '\n[TRUNCATED]\n';

// 中转席位的判词默认只贴回 Issue。卡片可加一行 `mail_to: owner@example.com`
// 让判词同时进入 seat-mail 单出口队列，由 relay 每 30 分钟发出，席位本身不持 SMTP 凭据。
export const MAIL_TO_RE = /^\s*mail_to\s*[:：]\s*(\S+)\s*$/im;
export const MAIL_SUBJECT_RE = /^\s*mail_subject\s*[:：]\s*(.+?)\s*$/im;
export const OUTBOX_REL = 'knowledge/results/seat-mail/outbox';

export function parseMailDirective(body) {
  const text = String(body ?? '');
  const to = (text.match(MAIL_TO_RE)?.[1] || '').trim();
  const subject = (text.match(MAIL_SUBJECT_RE)?.[1] || '').trim();
  if (!to) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return {error: 'invalid_mail_to'};
  return {to, subject};
}

export function buildOutboxEntry({seat, issueNumber, to, subject, replyText, at = new Date().toISOString()}) {
  const stamp = at.replace(/[-:.TZ]/g, '').slice(0, 14);
  return {
    id: 'relay-' + issueNumber + '-' + stamp,
    seat,
    to,
    subject: subject || ('[LTZZZ][relay] Issue #' + issueNumber + ' 回执'),
    body: String(replyText || ''),
    dedupe_key: 'relay-issue-' + issueNumber + '-' + at.slice(0, 10),
    in_reply_to: '',
    references: '',
    queued_at_utc: at,
  };
}

export function writeOutboxEntry(entry, cwd = process.cwd()) {
  const dir = path.join(cwd, OUTBOX_REL);
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, entry.id + '.json');
  fs.writeFileSync(file, JSON.stringify(entry, null, 2) + '\n', 'utf8');
  return file;
}

export function parseFileDeclarations(body) {
  const text = String(body ?? '');
  const paths = [];
  for (const match of text.matchAll(FILES_LINE_RE)) {
    for (const part of match[1].split(',')) {
      const value = part.trim();
      if (value && !paths.includes(value)) paths.push(value);
    }
  }
  return paths;
}

function fileSkipReason(rel) {
  if (!rel) return 'empty';
  if (rel.includes('\0')) return 'invalid_path';
  if (path.posix.isAbsolute(rel) || /^[A-Za-z]:[\\/]/.test(rel) || rel.startsWith('\\')) return 'absolute_path';
  const parts = rel.replace(/\\/g, '/').split('/');
  if (parts.includes('..')) return 'path_traversal';
  // 黑名单先于白名单：.env / wallet / token 类路径即使落在允许前缀下也必须拒绝。
  if (DENY_PATTERNS.some(re => re.test(rel))) return 'blacklist';
  if (!ALLOWED_PREFIXES.some(prefix => rel.startsWith(prefix))) return 'prefix_not_allowed';
  return null;
}

function isGitTracked(root, rel) {
  const result = spawnSync('git', ['-C', root, 'ls-files', '--error-unmatch', '--', rel], {encoding: 'utf8'});
  return result.status === 0;
}

// 返回 {blocks, files_included, files_skipped, bytes}；不把内容放进 evidence。
export function loadDeclaredFiles(body, {root = process.cwd(), isTracked = null, readFile = null} = {}) {
  const tracked = isTracked || ((rel) => isGitTracked(root, rel));
  const reader = readFile || ((file) => fs.readFileSync(file));
  const included = [];
  const skipped = [];
  const blocks = [];
  let total = 0;
  for (const rel of parseFileDeclarations(body)) {
    const reason = fileSkipReason(rel);
    if (reason) {
      skipped.push({path: rel, reason});
      continue;
    }
    const abs = path.resolve(root, rel);
    if (abs !== path.resolve(root) && !abs.startsWith(path.resolve(root) + path.sep)) {
      skipped.push({path: rel, reason: 'path_traversal'});
      continue;
    }
    let stat;
    try { stat = fs.lstatSync(abs); } catch { skipped.push({path: rel, reason: 'not_found'}); continue; }
    if (stat.isSymbolicLink()) { skipped.push({path: rel, reason: 'symlink'}); continue; }
    if (!stat.isFile()) { skipped.push({path: rel, reason: 'not_a_file'}); continue; }
    if (!tracked(rel)) { skipped.push({path: rel, reason: 'untracked'}); continue; }
    let bytes;
    try { bytes = reader(abs); } catch { skipped.push({path: rel, reason: 'read_failed'}); continue; }
    let buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes), 'utf8');
    let truncated = false;
    if (buffer.length > MAX_FILE_BYTES) {
      buffer = buffer.subarray(0, MAX_FILE_BYTES);
      truncated = true;
    }
    const remaining = MAX_TOTAL_BYTES - total;
    if (remaining <= 0) {
      skipped.push({path: rel, reason: 'total_size_limit'});
      continue;
    }
    if (buffer.length > remaining) {
      buffer = buffer.subarray(0, remaining);
      truncated = true;
    }
    total += buffer.length;
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const text = buffer.toString('utf8');
    included.push({path: rel, sha256, bytes: buffer.length, truncated});
    blocks.push(
      '--- FILE: ' + rel + ' (sha256:' + sha256 + ' bytes:' + buffer.length + (truncated ? ' truncated' : '') + ') ---\n' +
      text + (truncated ? TRUNCATED_MARK : '\n') +
      '--- END FILE ---'
    );
  }
  return {blocks, files_included: included, files_skipped: skipped, bytes: total};
}

export function buildPromptFile(issue, {seat, maxChars = MAX_PROMPT_CHARS, root = process.cwd(), isTracked = null, readFile = null, loadFiles = true} = {}) {
  // mail_to/mail_subject 是给工作流的投递指令，不进入模型提示词。
  const requestBody = String(issue?.body ?? '').replace(/^\s*mail_(?:to|subject)\s*[:：].*$/gim, '');
  const {prompt, truncated, chars} = extractPrompt(requestBody, {maxChars});
  if (!prompt) return {error: 'relay_issue_body_empty'};
  const route = SEAT_MODELS[seat];
  if (!route) return {error: 'relay_issue_seat_unknown'};
  const files = loadFiles ? loadDeclaredFiles(issue?.body, {root, isTracked, readFile}) : {blocks: [], files_included: [], files_skipped: [], bytes: 0};
  const header = [
    '你是 LTZZZ 的中转 ' + (seat === 'relay_gpt' ? 'GPT 席（口径与边界裁决，非资金）' : 'Claude 席（长上下文结构性复核）') + '。',
    '本请求来自 Issue #' + issue.number + '，请求方席位由卡片声明；你只做文本判断，不改文件、不派单、不宣称已执行。',
    '边界：不得触碰资金/退款终态/签名/私钥/钱包；不得宣称已付款、已签名、已部署；不写金额。',
    truncated ? '（注意：请求正文超过 ' + maxChars + ' 字符已截断，缺失部分请明确列为证据不足。）' : '',
    '',
    '=== 请求正文 ===',
    prompt,
    files.blocks.length ? '\n=== 仓库文件上下文（只读内联；未列出即未提供） ===' : '',
    files.blocks.join('\n\n'),
    files.files_skipped.length ? '\n（以下文件未内联：' + files.files_skipped.map(item => item.path + '（' + item.reason + '）').join('；') + '）' : '',
  ].filter(Boolean).join('\n');
  return {header, route, truncated, chars, files_included: files.files_included, files_skipped: files.files_skipped, files_bytes: files.bytes};
}


// relay-seat.mjs 用 pretty JSON 打印，整段解析；退化时才取最后一行，避免把 "}" 当成结果。
export function parseRelayOutput(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* 继续退化 */ }
  const last = text.split('\n').map((line) => line.trim()).filter(Boolean).at(-1);
  if (!last) return null;
  try { return JSON.parse(last); } catch { return null; }
}

export async function fetchWithRetry(url, opts = {}, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fetch(url, opts);
    } catch (error) {
      last = error;
      await new Promise(resolve => setTimeout(resolve, 1500 * (i + 1)));
    }
  }
  throw last;
}

function githubClient(token) {
  const base = 'https://api.github.com/repos/' + process.env.GITHUB_REPOSITORY;
  const headers = {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json'};
  return {
    async getIssue(n) {
      const r = await fetchWithRetry(base + '/issues/' + n, {headers});
      if (!r.ok) throw new Error('issue_fetch_' + r.status);
      return r.json();
    },
    async comment(n, body) {
      try {
        const r = await fetchWithRetry(base + '/issues/' + n + '/comments', {method: 'POST', headers, body: JSON.stringify({body})});
        return r.status;
      } catch (error) {
        console.error('comment_post_failed: ' + error.message);
        return 0;
      }
    },
  };
}

export async function main({env = process.env, cwd = process.cwd()} = {}) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const issueNumber = Number(env.ISSUE_NUMBER || env.INPUT_ISSUE || 0);
  if (!token) return {ok: false, error: 'no_token'};
  if (!issueNumber) return {ok: false, error: 'issue_number_required'};
  const gh = githubClient(token);
  const issue = await gh.getIssue(issueNumber);
  const seat = env.REQUESTED_AGENT && SEAT_MODELS[env.REQUESTED_AGENT] ? env.REQUESTED_AGENT : seatRouteFromLabels(issue.labels);
  if (!seat) {
    await gh.comment(issueNumber, '[relay-skipped] reason=seat_label_missing 需要 seat:relay_gpt 或 seat:relay_claude 标签');
    return {ok: false, error: 'seat_label_missing'};
  }
  const built = buildPromptFile(issue, {seat, root: cwd});
  if (built.error) {
    await gh.comment(issueNumber, '[relay-skipped] reason=' + built.error);
    return {ok: false, error: built.error};
  }
  const promptFile = path.join(cwd, '.tmp-relay-issue-' + issueNumber + '.txt');
  fs.writeFileSync(promptFile, built.header + '\n', 'utf8');
  const model = env.MODEL || built.route.model;
  const profile = env.PROFILE || built.route.profile;
  const maxTokens = String(env.MAX_TOKENS || (profile === 'adjudication' ? 900 : 1500));
  const r = spawnSync(process.execPath, ['scripts/relay-seat.mjs', '--call', '--purpose', profile === 'code' ? 'code' : 'adjudication', '--profile', profile, '--model', model, '--requested-agent', seat, '--prompt-file', promptFile, '--max-tokens', maxTokens], {cwd, encoding: 'utf8', timeout: 300000, env});
  const call = parseRelayOutput(r.stdout) || parseRelayOutput(r.stderr);
  if (!call) console.error((r.stderr || r.stdout || '').slice(0, 2000));
  const lines = [
    '[relay-result] seat=' + seat + ' model=' + model + ' http=' + (call?.http ?? 'none') + ' cost_usd=' + (call?.cost_usd ?? 'none') + ' evidence=' + (call?.evidence || 'none'),
    '',
    call?.ok ? call.reply_text : ('[relay-failed] ' + (call?.http_error || call?.failure || call?.error || 'unparseable_output') + ' sent_http_request=' + (call?.sent_http_request ?? 'unknown')),
    '',
    '本结论由中转席位产出，属受限判断记录，不等同 GPT 裁决或 owner 授权；资金/退款终态/签名/私钥/钱包事项已排除。',
    '',
    '[relay-files] included=' + built.files_included.length + ' skipped=' + built.files_skipped.length + ' bytes=' + built.files_bytes,
    JSON.stringify({included: built.files_included, skipped: built.files_skipped}),
  ];
  const mail = parseMailDirective(issue?.body);
  let mailQueued = null;
  if (mail?.error) {
    lines.push('', '[relay-mail] blocked reason=' + mail.error);
  } else if (mail && call?.ok && String(call.reply_text || '').trim()) {
    const entry = buildOutboxEntry({seat, issueNumber, to: mail.to, subject: mail.subject, replyText: call.reply_text});
    const file = writeOutboxEntry(entry, cwd);
    mailQueued = {id: entry.id, to: entry.to, file: path.relative(cwd, file)};
    lines.push('', '[relay-mail] queued id=' + entry.id + ' to=' + entry.to + ' file=' + mailQueued.file);
  }
  await gh.comment(issueNumber, lines.join('\n'));
  return {
    ok: Boolean(call?.ok),
    seat,
    model,
    issueNumber,
    cost_usd: call?.cost_usd ?? null,
    evidence: call?.evidence || null,
    files_included: built.files_included,
    files_skipped: built.files_skipped,
    files_bytes: built.files_bytes,
    mail_queued: mailQueued,
  };
}

const invokedDirectly = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const argv = process.argv.slice(2);
  if (argv.includes('--print-prompt')) {
    // 试运模式：只构建并统计 prompt，不联网、不调模型、不计费。
    const valueOf = (name, fallback) => {
      const index = argv.indexOf(name);
      return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
    };
    const bodyFile = valueOf('--body-file', process.env.RELAY_ISSUE_BODY_FILE || null);
    const body = bodyFile ? fs.readFileSync(path.resolve(bodyFile), 'utf8') : (process.env.RELAY_ISSUE_BODY || '');
    const seat = valueOf('--seat', 'relay_claude');
    const issue = {number: Number(valueOf('--issue', 0)), body};
    const built = buildPromptFile(issue, {seat, root: process.cwd()});
    process.stdout.write(JSON.stringify({
      schema: SCHEMA,
      mode: 'print_prompt',
      ok: !built.error,
      error: built.error || null,
      seat,
      chars: built.header ? built.header.length : 0,
      files_included: built.files_included || [],
      files_skipped: built.files_skipped || [],
      files_bytes: built.files_bytes ?? 0,
      model_called: false,
    }) + '\n');
    if (built.error) process.exitCode = 1;
  } else {
    main().then((out) => {
      process.stdout.write(JSON.stringify({schema: SCHEMA, ...out}) + '\n');
      if (!out.ok) process.exitCode = 1;
    }).catch((error) => {
      process.stdout.write(JSON.stringify({schema: SCHEMA, ok: false, error: String(error?.message || error)}) + '\n');
      process.exitCode = 1;
    });
  }
}
