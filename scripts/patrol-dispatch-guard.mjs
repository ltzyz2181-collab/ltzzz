#!/usr/bin/env node
// Post-patrol dispatch guard: if a fixed workflow's latest scheduled run failed,
// create a Deep dispatch card once per run. Safe to run repeatedly.
const OWNER = process.env.REPO_OWNER || 'ltzyz2181-collab';
const REPO = process.env.REPO_NAME || 'ltzzz';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const DRY = process.argv.includes('--dry-run');
const WORKFLOWS = [
  { file: 'agi-econ-subnet.yml', name: 'AGI Econ Subnet Cycle' },
  { file: 'funded-invest-dispatch.yml', name: 'Funded invest dispatch' },
  { file: 'daily-agent-tasks.yml', name: 'Daily Agent Tasks' },
  { file: 'deploy-wep3.yml', name: 'Deploy LTZZZ WEP3' },
];
if (!TOKEN) { console.error('missing GITHUB_TOKEN/GH_TOKEN'); process.exit(2); }
const api = 'https://api.github.com';
async function gh(path, init={}) {
  const r = await fetch(api + path, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + TOKEN,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ltzzz-patrol-dispatch-guard',
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) throw new Error(path + ' HTTP ' + r.status + ' ' + text.slice(0, 200));
  return json;
}
async function failedSteps(runId) {
  const j = await gh('/repos/' + OWNER + '/' + REPO + '/actions/runs/' + runId + '/jobs');
  const out = [];
  for (const job of j.jobs || []) {
    for (const s of job.steps || []) {
      if (!['success','skipped',null].includes(s.conclusion)) out.push(job.name + ' / step ' + s.number + ' ' + s.name + ' => ' + s.conclusion);
    }
  }
  return out;
}
async function findCard(runId) {
  const q = encodeURIComponent('repo:' + OWNER + '/' + REPO + ' ' + runId);
  const j = await gh('/search/issues?q=' + q + '&per_page=5');
  return (j.items || []).find(x => !x.pull_request) || null;
}
const results = [];
for (const wf of WORKFLOWS) {
  try {
    const runs = await gh('/repos/' + OWNER + '/' + REPO + '/actions/workflows/' + wf.file + '/runs?event=schedule&per_page=1');
    const run = (runs.workflow_runs || [])[0];
    if (!run || run.conclusion !== 'failure') { results.push({workflow:wf.name,run:run?.id||null,status:'no_failure'}); continue; }
    const existing = await findCard(run.id);
    if (existing) { results.push({workflow:wf.name,run:run.id,status:'existing_card',issue:existing.number}); continue; }
    const steps = await failedSteps(run.id).catch(() => []);
    const title = '[TASK][deep] PATROL-' + wf.file.replace(/\.yml$/,'').toUpperCase() + '-' + run.id + ' ' + wf.name + ' failure';
    const body = [
      '## 来源', '巡逻后自动分流守卫；固定 workflow 的最新自然 schedule run 失败。', '',
      '- Workflow: ' + wf.name,
      '- Run: ' + run.id,
      '- Event: ' + run.event,
      '- Created: ' + run.created_at,
      '- Head: ' + run.head_sha,
      '- Conclusion: failure',
      '- Run URL: ' + run.html_url,
      '', '## 失败步骤（API 元数据，未读日志）',
      ...(steps.length ? steps.map(s => '- ' + s) : ['- 未返回失败步骤，需读日志']),
      '', '## 要求',
      '1. 读同 run 的 job/step 日志定位；不要只复述失败。',
      '2. 区分代码/测试、模型、账本/结算 gate、外部依赖。',
      '3. 给最小修复或 blocked+证据；不重放付费路径，不执行资金/签名/五签。',
      '4. 附 run/job/step、错误摘要、PR/commit、验证方式。',
      '5. 截止：48h 内。', '', '关联 #995/#929。'
    ].join('\n');
    if (DRY) { results.push({workflow:wf.name,run:run.id,status:'would_create',title}); continue; }
    const issue = await gh('/repos/' + OWNER + '/' + REPO + '/issues', { method:'POST', body: JSON.stringify({ title, body, labels:['dispatch','hub:new','seat:deep'] }) });
    results.push({workflow:wf.name,run:run.id,status:'created',issue:issue.number,url:issue.html_url});
  } catch (e) {
    results.push({workflow:wf.name,status:'error',error:String(e).slice(0,250)});
  }
}
console.log(JSON.stringify({owner:OWNER,repo:REPO,dry:DRY,results},null,2));
