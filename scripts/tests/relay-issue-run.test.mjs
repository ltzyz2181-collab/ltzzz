import test from 'node:test';
import assert from 'node:assert/strict';
import {seatRouteFromLabels, extractPrompt, buildPromptFile, parseRelayOutput, SEAT_MODELS, fetchWithRetry, parseMailDirective, buildOutboxEntry, writeOutboxEntry} from '../relay-issue-run.mjs';

test('按标签路由到两个中转席位', () => {
  assert.equal(seatRouteFromLabels([{name: 'relay:run'}, {name: 'seat:relay_gpt'}]), 'relay_gpt');
  assert.equal(seatRouteFromLabels(['seat:relay_claude']), 'relay_claude');
  // 连字符标签是仓库既有写法，必须同样命中，否则工作流永远不会触发。
  assert.equal(seatRouteFromLabels(['seat:relay-claude']), 'relay_claude');
  assert.equal(seatRouteFromLabels(['seat:relay-gpt']), 'relay_gpt');
  assert.equal(seatRouteFromLabels(['relay:run']), null);
});

test('席位到模型/档位的映射固定', () => {
  assert.equal(SEAT_MODELS.relay_gpt.model, 'gpt-6.1-sol');
  assert.equal(SEAT_MODELS.relay_claude.model, 'claude-sonnet-4-6');
  assert.equal(SEAT_MODELS.relay_gpt.profile, 'adjudication');
});

test('正文为空时不产出提示词', () => {
  assert.equal(extractPrompt('   ').prompt, '');
  assert.equal(buildPromptFile({number: 1, body: ''}, {seat: 'relay_gpt'}).error, 'relay_issue_body_empty');
});

test('超长正文截断并标记截断', () => {
  const r = extractPrompt('a'.repeat(60), {maxChars: 20});
  assert.equal(r.prompt.length, 20);
  assert.equal(r.truncated, true);
});

test('提示词带边界声明且保留原正文', () => {
  const built = buildPromptFile({number: 610, body: '请裁决 X'}, {seat: 'relay_gpt'});
  assert.equal(built.error, undefined);
  assert.match(built.header, /Issue #610/);
  assert.match(built.header, /不得触碰资金/);
  assert.match(built.header, /请裁决 X/);
});

test('未知席位直接报错，不猜模型', () => {
  assert.equal(buildPromptFile({number: 1, body: 'x'}, {seat: 'relay_other'}).error, 'relay_issue_seat_unknown');
});

test('多行 JSON 输出整段解析，不会被 "}" 误导', () => {
  const raw = JSON.stringify({ok: true, http: 200, reply_text: 'RELAY_CHANNEL_OK'}, null, 2);
  const parsed = parseRelayOutput(raw + '\n');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.http, 200);
});

test('完全不可解析时返回 null，不伪造成功', () => {
  assert.equal(parseRelayOutput(''), null);
  assert.equal(parseRelayOutput('Segmentation fault'), null);
});

// 2026-12-01 派单 LTZZZ-RELAY-FILE-CONTEXT-20261201：
// Issue 正文 `files:` 行只内联 git 已追踪的仓库文件；安全限制硬编码，不靠提示词。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function tempRepo(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'relay-files-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>spawnSync('git',['-C',root,...args],{encoding:'utf8'});
  assert.equal(git('init','-q').status,0,'git init');
  git('config','user.email','test@example.com');git('config','user.name','Relay Test');
  const write=(rel,content)=>{const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);return rel;};
  const track=(...rels)=>{const r=git('add','--',...rels);assert.equal(r.status,0,r.stderr);};
  const commit=()=>{const r=git('commit','-qm','fixture');assert.equal(r.status,0,r.stderr);};
  return {root,write,track,commit};
}

test('F1 正常内联：git 已追踪文件按 sha256/bytes 进入 prompt 与证据', t=>{
  const repo=tempRepo(t);
  repo.write('docs/ctx.md','# 背景\n这是上下文。\n');
  repo.write('scripts/a.mjs','export const a=1;\n');
  repo.track('docs/ctx.md','scripts/a.mjs');repo.commit();
  const built=buildPromptFile({number:9,body:'files: docs/ctx.md, scripts/a.mjs\n请复核实现。'},{seat:'relay_claude',root:repo.root});
  assert.equal(built.error,undefined);
  assert.match(built.header,/=== 仓库文件上下文/);
  assert.match(built.header,/这是上下文。/);
  assert.match(built.header,/export const a=1;/);
  assert.equal(built.files_included.length,2);
  assert.equal(built.files_included[0].path,'docs/ctx.md');
  assert.match(built.files_included[0].sha256,/^[a-f0-9]{64}$/);
  assert.equal(built.files_included[0].bytes,Buffer.byteLength('# 背景\n这是上下文。\n'));
  assert.deepEqual(built.files_skipped,[]);
});

test('F2 路径穿越/绝对路径被拒，不读取仓库外文件', t=>{
  const repo=tempRepo(t);
  repo.write('docs/ok.md','ok');repo.track('docs/ok.md');repo.commit();
  fs.writeFileSync(path.join(repo.root,'..','outside-relay.md'),'SECRET');
  const built=buildPromptFile({number:10,body:'files: ../outside-relay.md, /etc/passwd, docs/../../x.md, docs/ok.md'},{seat:'relay_claude',root:repo.root});
  const reasons=Object.fromEntries(built.files_skipped.map(item=>[item.path,item.reason]));
  assert.equal(reasons['../outside-relay.md'],'path_traversal');
  assert.equal(reasons['/etc/passwd'],'absolute_path');
  assert.equal(reasons['docs/../../x.md'],'path_traversal');
  assert.equal(built.files_included.length,1);
  assert.equal(built.header.includes('SECRET'),false);
});

test('F3 黑名单命中：.env/credentials/wallet/token 一律不进 prompt', t=>{
  const repo=tempRepo(t);
  for(const rel of ['.env','config/credentials/x.json','wallet/addresses.md','docs/token-note.md','docs/key.pem'])repo.write(rel,'SECRET');
  repo.track('.env','config/credentials/x.json','wallet/addresses.md','docs/token-note.md','docs/key.pem');repo.commit();
  const built=buildPromptFile({number:11,body:'files: .env, config/credentials/x.json, wallet/addresses.md, docs/token-note.md, docs/key.pem'},{seat:'relay_claude',root:repo.root});
  assert.equal(built.files_included.length,0);
  assert.equal(built.files_skipped.length,5);
  assert.equal(built.files_skipped.every(item=>item.reason==='blacklist'),true);
  assert.equal(built.header.includes('SECRET'),false);
});

test('F4 未追踪或不存在：untracked / not_found 写进 files_skipped', t=>{
  const repo=tempRepo(t);
  repo.write('docs/tracked.md','tracked');repo.track('docs/tracked.md');repo.commit();
  repo.write('docs/untracked.md','untracked');
  const built=buildPromptFile({number:12,body:'files: docs/untracked.md, docs/missing.md, docs/tracked.md'},{seat:'relay_claude',root:repo.root});
  const reasons=Object.fromEntries(built.files_skipped.map(item=>[item.path,item.reason]));
  assert.equal(reasons['docs/untracked.md'],'untracked');
  assert.equal(reasons['docs/missing.md'],'not_found');
  assert.equal(built.files_included.length,1);
});

test('F5 超限截断：单文件 20KB、合计 60KB，超限写 [TRUNCATED]', t=>{
  const repo=tempRepo(t);
  const big=Array.from({length:4},(_,i)=>`docs/big${i}.md`).map((rel,i)=>{repo.write(rel,`${i}`.repeat(25000));return rel;});
  repo.track(...big);repo.commit();
  const built=buildPromptFile({number:13,body:'files: '+big.join(', ')},{seat:'relay_claude',root:repo.root});
  // 单文件先截到 20KB；合计到 60KB 后剩余文件不再内联，显式记 total_size_limit。
  assert.equal(built.files_included.length,3);
  assert.equal(built.files_bytes,60*1024);
  assert.equal(built.files_included[0].bytes,20*1024);
  assert.equal(built.files_included[0].truncated,true);
  assert.equal(built.files_included[2].truncated,true);
  assert.equal(built.files_skipped.some(item=>item.path==='docs/big3.md'&&item.reason==='total_size_limit'),true);
  assert.match(built.header,/\[TRUNCATED\]/);
});

test('F6 --print-prompt：只打印统计，不调模型、不写临时 prompt 文件', t=>{
  const repo=tempRepo(t);
  repo.write('docs/ctx.md','只读上下文');repo.track('docs/ctx.md');repo.commit();
  const bodyFile=path.join(repo.root,'issue-body.txt');
  fs.writeFileSync(bodyFile,'files: docs/ctx.md\n请复核。');
  const scriptPath=fileURLToPath(new URL('../relay-issue-run.mjs',import.meta.url));
  const run=spawnSync(process.execPath,[scriptPath,'--print-prompt','--seat','relay_claude','--body-file',bodyFile],{cwd:repo.root,encoding:'utf8',timeout:30000});
  assert.equal(run.status,0,run.stderr);
  const out=JSON.parse(run.stdout.trim());
  assert.equal(out.mode,'print_prompt');
  assert.equal(out.ok,true);
  assert.equal(out.model_called,false);
  assert.equal(out.files_included.length,1);
  assert.equal(out.files_included[0].path,'docs/ctx.md');
  assert.equal(fs.existsSync(path.join(repo.root,'.tmp-relay-issue-0.txt')),false);
});

test('fetchWithRetry 对瞬时网络失败重试，成功后不再抛错', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls < 3) throw new Error('fetch failed');
    return {ok: true, status: 200};
  };
  try {
    const r = await fetchWithRetry('https://api.github.com/x', {}, 3);
    assert.equal(r.status, 200);
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = original;
  }
});

// 2026-12-03：中转判词可按 mail_to 指令进入 seat-mail 单出口队列。
test('mail_to / mail_subject 解析与非法地址拒绝', () => {
  assert.deepEqual(
    parseMailDirective('任务正文\nmail_to: ltzyz2181@gmail.com\nmail_subject: 回执'),
    {to: 'ltzyz2181@gmail.com', subject: '回执'}
  );
  assert.equal(parseMailDirective('没有投递指令'), null);
  assert.equal(parseMailDirective('mail_to: not-an-email').error, 'invalid_mail_to');
});

test('outbox 条目结构固定且文件可回读', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-outbox-'));
  try {
    const entry = buildOutboxEntry({
      seat: 'relay_gpt', issueNumber: 797, to: 'ltzyz2181@gmail.com',
      subject: 'Issue #797 回执', replyText: 'RELAY_OK', at: '2026-12-03T03:00:00.000Z',
    });
    assert.equal(entry.id, 'relay-797-20261203030000');
    assert.equal(entry.dedupe_key, 'relay-issue-797-2026-12-03');
    const file = writeOutboxEntry(entry, dir);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.seat, 'relay_gpt');
    assert.equal(saved.to, 'ltzyz2181@gmail.com');
    assert.equal(saved.body, 'RELAY_OK');
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('mail_to / mail_subject 不进入模型提示词', () => {
  const built = buildPromptFile(
    {number: 797, body: '请回执\nmail_to: ltzyz2181@gmail.com\nmail_subject: 回执'},
    {seat: 'relay_gpt', loadFiles: false}
  );
  assert.equal(built.error, undefined);
  assert.doesNotMatch(built.header, /mail_to/);
  assert.doesNotMatch(built.header, /ltzyz2181@gmail.com/);
  assert.match(built.header, /请回执/);
});
