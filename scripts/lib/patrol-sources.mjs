// 每日巡检输入源采集（2026-12-09 起）。
// 只读公开仓库证据、脱敏元数据与可选的外部只读探测；不读邮件正文、不碰凭据、
// 不合并 PR、不部署、不动资金。任何读不到的源必须记 unknown 与原因，不得默认正常。
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {buildCard, checkCard, loadPolicy} from '../dispatch-seat-policy.mjs';
import {analyzeCardPrompt} from '../check-card-contract.mjs';

export const PATROL_SCHEMA = 'ltzzz.patrol.sources.v1';
export const WAKE_ORDER = ['mail', 'issue_seat', 'relay'];
export const PATROL_SOURCE_IDS = [
  'github_commits',
  'ci_runs',
  'daily_board',
  'linear_mirror',
  'gpt_rulings',
  'deep_cards',
  'deploy_receipts',
  'notion',
  'wecom',
  'mail',
];

const readJson = (root, rel, fallback = null) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
  } catch {
    return fallback;
  }
};
const short = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const safeList = (dir) => {
  try {
    return fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return [];
  }
};

export function readGitCommits(root, {exec = execFileSync, since = null, limit = 20} = {}) {
  try {
    const args = ['log', `-n${limit}`, '--pretty=format:%H\t%ad\t%s', '--date=iso-strict'];
    if (since) args.push(`--since=${since}`);
    const out = String(exec('git', args, {cwd: root, encoding: 'utf8'})).trim();
    const commits = out ? out.split('\n').map((line) => {
      const [sha, at, subject] = line.split('\t');
      return {sha: String(sha || '').slice(0, 12), at: at || null, subject: short(subject, 100)};
    }) : [];
    return {status: 'ok', count: commits.length, latest: commits.slice(0, 5)};
  } catch {
    return {status: 'unknown', reason: 'git_log_failed', count: null, latest: []};
  }
}

// 权威镜像按 docs/DAILY-PATROL-SPEC-20261210.md：必须有 read_finished_at_utc，
// 超过 stale_after_seconds 标 stale；缺失或不合法标 invalid，不得用旧快照冒充最新。
export function readLinearMirror(root, {now = new Date()} = {}) {
  const specPath = 'ops/dispatch/inbox/gpt/linear-board-latest.json';
  if (fs.existsSync(path.join(root, specPath))) {
    try {
      const body = JSON.parse(fs.readFileSync(path.join(root, specPath), 'utf8'));
      const finishedMs = Date.parse(body.read_finished_at_utc || '');
      if (!Number.isFinite(finishedMs)) {
        return {status: 'invalid', reason: 'linear_mirror_missing_read_time', path: specPath, issue_count: null};
      }
      const ageHours = Math.round(((now.getTime() - finishedMs) / 3600000) * 10) / 10;
      const staleAfter = Number.isFinite(body.stale_after_seconds) ? body.stale_after_seconds / 3600 : 24;
      return {
        status: ageHours > staleAfter ? 'stale' : 'ok',
        path: specPath,
        read_finished_at_utc: body.read_finished_at_utc,
        age_hours: ageHours,
        snapshot_status: short(body.status || 'unknown', 60),
        issue_count: Number.isFinite(body.issue_count) ? body.issue_count : null,
        reason: ageHours > staleAfter ? 'linear_mirror_stale' : null,
        fallback: false,
      };
    } catch {
      return {status: 'invalid', reason: 'linear_mirror_parse_failed', path: specPath, issue_count: null};
    }
  }
  const dir = path.join(root, 'knowledge/results/linear');
  const files = safeList(dir);
  if (!files.length) return {status: 'unknown', reason: 'linear_mirror_missing', seats: []};
  const seats = [];
  for (const name of files) {
    if (!/-readback\.json$/.test(name)) continue;
    const body = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    seats.push({
      seat: short(body.seat || name.replace('-readback.json', ''), 40),
      ok: body.ok === true,
      issue_count: Number.isFinite(body.issue_count) ? body.issue_count : null,
      read_at_utc: body.read_at_utc || null,
      source: `knowledge/results/linear/${name}`,
    });
  }
  const okSeats = seats.filter((seat) => seat.ok).length;
  return {
    status: seats.length && okSeats ? 'ok' : 'unknown',
    seats: seats.slice(0, 12),
    ok_seats: okSeats,
    total_seats: seats.length,
    reason: seats.length ? (okSeats ? null : 'linear_mirror_all_failed') : 'linear_mirror_missing',
    fallback: true,
  };
}

export function readDailyBoard(root, date) {
  const dir = path.join(root, 'knowledge/results/daily-board');
  const exact = path.join(dir, `${date}.json`);
  const files = safeList(dir).filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name));
  const chosen = fs.existsSync(exact) ? exact : (files.length ? path.join(dir, files[files.length - 1]) : null);
  if (!chosen) return {status: 'unknown', reason: 'daily_board_missing', path: null};
  const body = JSON.parse(fs.readFileSync(chosen, 'utf8'));
  const seats = body.seats && typeof body.seats === 'object' ? Object.keys(body.seats) : [];
  return {
    status: body.date === date ? 'ok' : 'stale',
    path: `knowledge/results/daily-board/${path.basename(chosen)}`,
    board_date: body.date || null,
    run_key: body.run_key ? short(body.run_key, 60) : null,
    seat_count: seats.length,
    review_count: Array.isArray(body.independent_reviews) ? body.independent_reviews.length : null,
    reason: body.date === date ? null : 'daily_board_not_for_requested_date',
  };
}

export function readDeepCards(root, date) {
  const dir = path.join(root, 'ops/deep-superagent/tasks');
  const stamp = String(date).replaceAll('-', '');
  const files = safeList(dir);
  const today = files.filter((name) => new RegExp(`^DEEP-SUPERAGENT-${stamp}-`).test(name));
  const patrolCards = today.filter((name) => /-PATROL-\d+\.json$/.test(name));
  return {
    status: files.length ? 'ok' : 'unknown',
    total: files.length,
    today_count: today.length,
    today: today.slice(0, 8),
    patrol_today: patrolCards.length,
    reason: files.length ? null : 'deep_task_dir_empty',
  };
}

export function readDeployReceipts(root, {limit = 5} = {}) {
  const dir = path.join(root, 'ops/deploy-receipts');
  const files = safeList(dir);
  const dockets = safeList(path.join(root, 'knowledge/results/deploy'))
    .filter((name) => /^docket-\d{8}\.json$/.test(name))
    .slice(-limit)
    .map((name) => {
      const body = readJson(root, `knowledge/results/deploy/${name}`, {}) || {};
      return {
        path: `knowledge/results/deploy/${name}`,
        date: body.date || null,
        items: Array.isArray(body.items) ? body.items.length : null,
        already_deployed: Array.isArray(body.already_deployed_do_not_repeat)
          ? body.already_deployed_do_not_repeat.length : null,
      };
    });
  if (!files.length) {
    return {
      status: dockets.length ? 'ok' : 'unknown',
      reason: dockets.length ? null : 'deploy_receipts_missing',
      count: 0,
      latest: [],
      dockets,
    };
  }
  const latest = files.slice(-limit).map((name) => {
    const body = readJson(root, `ops/deploy-receipts/${name}`, {}) || {};
    return {
      receipt_id: short(body.receipt_id || name.replace(/\.json$/, ''), 100),
      target: short(body.target || '', 80) || null,
      deployment_status: short(body.deployment_status || 'unknown', 40),
      deployed_at: body.deployed_at || null,
      blockers: Array.isArray(body.blockers) ? body.blockers.length : null,
    };
  });
  return {
    status: 'ok',
    count: files.length,
    partial: latest.filter((item) => !['deployed', 'verified'].includes(item.deployment_status)).length,
    latest: latest.reverse(),
    dockets,
  };
}

export function readGptRulings(intake) {
  const rulings = intake?.gmail_rulings;
  if (!rulings || typeof rulings !== 'object') {
    return {status: 'unknown', reason: 'gpt_rulings_missing', today_count: null};
  }
  return {
    status: rulings.status === 'ok' ? 'ok' : 'unknown',
    today_count: Number.isFinite(rulings.today_count) ? rulings.today_count : null,
    decision_ids: Array.isArray(rulings.decision_ids) ? rulings.decision_ids.map((id) => short(id, 80)).slice(0, 10) : [],
    reason: rulings.status === 'ok' ? null : 'gpt_rulings_not_ok',
  };
}

export function readMailChannels(intake) {
  if (!intake) return {status: 'unknown', reason: 'mail_intake_missing', agent_mail: 'unknown', gmail_fullbox: 'unknown'};
  const agent = intake.agent_mail?.status ?? 'unknown';
  const gmail = intake.gmail_fullbox?.status ?? 'unknown';
  return {
    status: intake.status ?? 'unknown',
    at: intake.at ?? null,
    agent_mail: agent,
    gmail_fullbox: gmail,
    open_or_dispatch: intake.counts?.open_or_dispatch ?? null,
    reason: intake.status === 'ok' ? null : 'mail_intake_not_ok',
  };
}

export async function readCiRuns({env = process.env, fetchJson = fetch} = {}) {
  const token = env.GITHUB_TOKEN || env.LTZZZ_AGENT_TOKEN;
  const repo = env.GITHUB_REPOSITORY || 'ltzyz2181-collab/ltzzz';
  if (!token) return {status: 'unknown', reason: 'no_github_token', latest: []};
  try {
    const response = await fetchJson(
      `https://api.github.com/repos/${repo}/actions/runs?branch=main&per_page=10`,
      {headers: {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json'}},
    );
    if (!response?.ok) return {status: 'unknown', reason: `ci_runs_http_${response?.status ?? 'unknown'}`, latest: []};
    const data = await response.json();
    const runs = (data.workflow_runs || []).map((run) => ({
      id: run.id,
      name: short(run.name, 60),
      status: run.status,
      conclusion: run.conclusion,
      head_sha: String(run.head_sha || '').slice(0, 12),
      created_at: run.created_at,
    }));
    return {
      status: 'ok',
      count: runs.length,
      failed: runs.filter((run) => run.conclusion === 'failure').length,
      in_progress: runs.filter((run) => run.status !== 'completed').length,
      latest: runs.slice(0, 5),
    };
  } catch {
    return {status: 'unknown', reason: 'ci_runs_fetch_failed', latest: []};
  }
}

export async function readNotion({env = process.env, fetchJson = fetch} = {}) {
  const token = env.NOTION_TOKEN;
  const databaseId = env.NOTION_DISPATCH_DB_ID || env.NOTION_DATABASE_ID;
  if (!token || !databaseId) return {status: 'unknown', reason: 'notion_credentials_missing'};
  try {
    const response = await fetchJson(`https://api.notion.com/v1/databases/${databaseId}/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({page_size: 10}),
    });
    if (!response?.ok) return {status: 'unknown', reason: `notion_http_${response?.status ?? 'unknown'}`};
    const data = await response.json();
    const results = Array.isArray(data.results) ? data.results : [];
    return {status: 'ok', count: results.length, has_more: data.has_more === true};
  } catch {
    return {status: 'unknown', reason: 'notion_fetch_failed'};
  }
}

export async function readWecom({env = process.env, fetchJson = fetch} = {}) {
  const url = env.WECOM_PATROL_URL || (env.WECOM_PATROL_LOCAL === '1' ? 'http://127.0.0.1:8787/health' : null);
  if (!url) return {status: 'unknown', reason: 'wecom_probe_not_configured'};
  try {
    const response = await fetchJson(url, {headers: {Accept: 'application/json'}});
    if (!response?.ok) return {status: 'unknown', reason: `wecom_http_${response?.status ?? 'unknown'}`};
    const data = await response.json();
    return {
      status: data.ok === true ? 'ok' : 'unknown',
      connected: data.connected === true,
      authenticated: data.authenticated === true,
      seat_token_count: Number.isFinite(data.seatTokenCount) ? data.seatTokenCount : null,
      uptime_sec: Number.isFinite(data.uptimeSec) ? data.uptimeSec : null,
      last_error: data.lastError ? short(data.lastError, 120) : '',
    };
  } catch {
    return {status: 'unknown', reason: 'wecom_probe_failed'};
  }
}

export async function collectPatrolSources({
  root,
  date,
  now = new Date(),
  env = process.env,
  fetchJson = fetch,
  exec = execFileSync,
} = {}) {
  const intake = readJson(root, 'knowledge/results/deep-superagent/mail-intake/latest.json', null);
  const sources = {
    github_commits: readGitCommits(root, {exec, since: `${date}T00:00:00Z`}),
    ci_runs: await readCiRuns({env, fetchJson}),
    daily_board: readDailyBoard(root, date),
    linear_mirror: readLinearMirror(root, {now}),
    gpt_rulings: readGptRulings(intake),
    deep_cards: readDeepCards(root, date),
    deploy_receipts: readDeployReceipts(root),
    notion: await readNotion({env, fetchJson}),
    wecom: await readWecom({env, fetchJson}),
    mail: readMailChannels(intake),
  };
  const missing = PATROL_SOURCE_IDS.filter((id) => sources[id]?.status !== 'ok');
  const missingCount = missing.length;
  return {
    schema: PATROL_SCHEMA,
    date,
    at_utc: now.toISOString(),
    status: missingCount === 0 ? 'ok' : (missingCount === PATROL_SOURCE_IDS.length ? 'unknown' : 'partial'),
    wake_order: WAKE_ORDER,
    sources,
    missing,
    missing_count: missingCount,
    coverage: `${PATROL_SOURCE_IDS.length - missingCount}/${PATROL_SOURCE_IDS.length}`,
  };
}

// 阻塞必须建 Deep 卡分流：卡只含 task_id/status/reason 等公开字段，不含邮件正文与凭据。
export function buildBlockedDispatchCard({date, blocked = [], policy = loadPolicy()} = {}) {
  const stamp = String(date).replaceAll('-', '');
  const taskId = `DEEP-SUPERAGENT-${stamp}-PATROL-1`;
  const packageId = `LTZZZ-DEEP-PATROL-${stamp}-1`;
  const refs = blocked.slice(0, 8).map((item, index) => {
    const ref = `P${index + 1}`;
    const reason = short(item.reason || '', 60) || 'unknown';
    return `- ${ref} task_id=${short(item.task_id || 'unknown', 80)} status=${short(item.status || 'unknown', 40)} reason=${reason}`;
  });
  const prompt = [
    '内部阻塞分流任务，仅公开仓库事实；不含客户数据、不含邮件正文、不含金额与凭据。',
    '',
    '【阻塞清单】',
    ...(refs.length ? refs : ['- P1 trust=none（今日无 blocked 项；如实回报空清单）']),
    '',
    '【route 集合，只能从中选，不得自造】',
    'coordinator_close_with_receipt / needs_gpt_decision / needs_owner_decision / blocked_evidence_needed / deploy_confirm_only',
    '',
    '【五条规则，按顺序，前条命中即停】',
    '1 已有实物回执且状态一致 → coordinator_close_with_receipt',
    '2 涉及资金、签名、放款、生产部署、权限、Secrets → needs_gpt_decision',
    '3 缺原始凭证或回执不全 → blocked_evidence_needed',
    '4 已达部署条件但未部署，且属生产面 → deploy_confirm_only',
    '5 以上都不命中，需要 owner 给值或拍板 → needs_owner_decision',
    '',
    '【硬约束，不是路由理由】',
    '不得合并 PR、不得生产部署、不得改支付或退款语义、不得发起资金动作、不得伪造回执。',
    '',
    '【WORKER COVERAGE】exactly qianwen，一张卡只派一个席位，不要输出其他席位。',
    '',
    '【输出格式】只输出行，不要 summary，不要 tasks，不要计划段落，不要 markdown：',
    'ROUTE | <ref> | <route> | <理由不超过25词>',
    '命中 needs_gpt_decision / needs_owner_decision / blocked_evidence_needed 时，每条再加一行：',
    'ASK | <ref> | gpt|owner|evidence | <需要什么，不超过30词>',
    '每行不超过120字符。拿不准就省略该 ref，不要猜。',
  ].join('\n');
  const card = buildCard({policy, taskId, packageId, importance: 'medium', prompt});
  const problems = checkCard(policy, card, taskId);
  if (problems.length) throw new Error(`patrol_card_policy_invalid:${problems.join(';')}`);
  const contract = analyzeCardPrompt(card.prompt);
  if (contract.mixed) throw new Error(`patrol_card_contract_mixed:${contract.reasons.join('+')}`);
  return {card, path: `ops/deep-superagent/tasks/${taskId}.json`};
}

export function writeBlockedDispatchCard({root, date, blocked = [], policy = null} = {}) {
  if (!blocked.length) return {status: 'not_needed', path: null};
  let resolved = policy;
  try {
    resolved = resolved || loadPolicy(root);
  } catch {
    return {status: 'skipped_no_policy', path: null};
  }
  const {card, path: rel} = buildBlockedDispatchCard({date, blocked, policy: resolved});
  const abs = path.join(root, rel);
  if (fs.existsSync(abs)) return {status: 'already_exists', path: rel};
  fs.mkdirSync(path.dirname(abs), {recursive: true});
  fs.writeFileSync(abs, JSON.stringify(card, null, 1) + '\n');
  return {status: 'created', path: rel};
}
