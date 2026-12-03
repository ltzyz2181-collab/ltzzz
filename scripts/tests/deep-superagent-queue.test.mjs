import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {normalizeJob,sha256,REVISION} from '../../workers/deep-superagent/index.js';
import {assertCardContract,ORIGIN,MAX_WAIT_MS,MAX_NEW_CARDS,MAX_NEW_CARDS_PER_KIND,selectQueueCards,normalizeDecision,decisionPayload,publicJob,redactKnownSecrets,DeepQueueLatchStore,trustedQueueContext,isDailyCardOnlyChange,isIssueCardOnlyChange,isSingleNewDispatchCard,validateJob,runQueueCard,runQueue,stripDispatchMetadata,taskDispatchMetadata} from '../run-deep-superagent-queue.mjs';

const SOURCE='a'.repeat(40),RUNTIME='b'.repeat(40),TOKEN='mock-only-service-identity';
test('queue preserves truncation and bounded request options without provider-attestation claims or extra fields',()=>{
 const result=publicJob({receipts:[{truncated:true,output_present:true,request_options:{max_tokens:8192,thinking_type:'disabled',arbitrary:'secret fixture'}}]});
 assert.equal(result.receipts[0].truncated,true);assert.equal(result.receipts[0].output_present,true);
 assert.deepEqual(result.receipts[0].request_options,{max_tokens:8192,thinking_type:'disabled',source:'executor_request_not_provider_attestation'});
 assert.doesNotMatch(JSON.stringify(result),/secret fixture/);
 const bad=publicJob({receipts:[{request_options:{max_tokens:{nested:'not public'},thinking_type:'unknown'}}]});assert.equal(bad.receipts[0].request_options.max_tokens,null);assert.equal(bad.receipts[0].request_options.thinking_type,null);
});
test('queue evidence preserves plan recovery, unjudged seats and unavailable review without leaking unknown fields',()=>{
 const result=publicJob({plan_source:'deterministic_fallback',plan_issues:['model_json_invalid','no_valid_tasks'],coordinator_parse:{error:'model_json_invalid',raw_preview:'prose only',tokens_used:1699,request_id:'req-1',secret:'drop me'},unjudged:[{seat:'doubao',error:'upstream_gateway_timeout_504',secret:'drop me'}],review:{status:'unavailable',error:'independent_review_unavailable',secret:'drop me'}});
 assert.equal(result.plan_source,'deterministic_fallback');assert.deepEqual(result.plan_issues,['model_json_invalid','no_valid_tasks']);
 assert.deepEqual(result.unjudged,[{seat:'doubao',error:'upstream_gateway_timeout_504'}]);
 assert.deepEqual(result.coordinator_parse,{error:'model_json_invalid',raw_preview:'prose only',tokens_used:1699,request_id:'req-1'});
 assert.equal(result.review.status,'unavailable');assert.equal(result.review.error,'independent_review_unavailable');
 assert.doesNotMatch(JSON.stringify(result),/drop me/);
});
test('GPT queue evidence preserves code-owned content findings without arbitrary model fields',()=>{
 const gate={revision:'executor-metadata-declarations-v1',source_commit:RUNTIME,passed:false,phase:'after_independent_review',findings:[{code:'unsupported_executor_metadata_declaration',field:'executed_by',line:2,seat:'qianwen',output_sha256:'c'.repeat(64),arbitrary:'drop me'}],arbitrary:'drop me'};
 const result=publicJob({content_guard_revision:gate.revision,content_gate:{...gate,checks:[gate]}});
 assert.equal(result.content_guard_revision,gate.revision);assert.equal(result.content_gate.passed,false);assert.equal(result.content_gate.findings[0].seat,'qianwen');
 assert.equal(result.content_gate.findings[0].output_sha256,'c'.repeat(64));assert.equal(result.content_gate.checks.length,1);assert.doesNotMatch(JSON.stringify(result),/drop me/);
});
const input={task_id:'DSA-QUEUE-TEST-01',package_id:'PUBLIC-OWN-01',prompt:'Use only this LTZZZ-owned fictional dataset; explain why offline tests are not production acceptance.',data_classification:'public_distributable',platform:'internal'};
const inputHash=await sha256(JSON.stringify(normalizeJob(input)));
function fixture(patch={}){
 return {...normalizeJob(input),input_sha256:inputHash,execution_id:'mock-execution-original',source_commit:RUNTIME,revision:REVISION,status:'completed_pending_external_acceptance',terminal:true,model_calls:3,receipts:[{seat:'deepseek',actual_provider:'deepseek',actual_model:'provider-model-response',request_id:'mock-upstream-id',generation_verified:true}],outputs:[{seat:'doubao',actual_provider:'volcengine_ark',text:'Mock public own result, no external acceptance.',sha256:'f'.repeat(64)}],accepted:false,platform_accepted:false,deployed:false,paid:false,tx_hash:null,financial_execution:false,external_submissions_enabled:false,...patch};
}
function latchStore(){
 const values=new Map(),events=[];
 return {values,events,async read(key){events.push('read');return values.has(key)?{head:'c'.repeat(40),state:values.get(key)}:null;},async compareAndSwap(key,previous,state){events.push('reserve');assert.equal(previous,null);if(values.has(key))return false;values.set(key,structuredClone(state));return true;}};
}
function http(data,status=200){return Response.json(data,{status});}
function fakeTime(){let time=0;return {clock:()=>time,pause:async ms=>{time+=ms;}};}
function decision(patch={}){return {task_id:input.task_id,package_id:input.package_id,decision_id:'GPT-QUEUE-DECISION-01',execution_id:'mock-execution-original',reviewed_input_sha256:inputHash,decision:'approve_internal_draft',reason:'Reviewed public own outputs and actual evidence; this approves only an internal draft.',...patch};}
const base=(extra={})=>({kind:'task',body:input,source_commit:SOURCE,token:TOKEN,store:latchStore(),...fakeTime(),deadline:20,...extra});

test('a bounded batch of new top-level cards is selected in one push; tasks precede decisions',()=>{
 const cards=selectQueueCards([{status:'A',path:'ops/deep-superagent/decisions/DECISION-001.json'},{status:'M',path:'docs/unrelated.md'},{status:'A',path:'ops/deep-superagent/tasks/TASK-001.json'},{status:'A',path:'ops/deep-superagent/tasks/TASK-002.json'},{status:'A',path:'ops/deep-superagent/tasks/TASK-003.json'}]);
 assert.deepEqual(cards.map(x=>x.kind),['task','task','task','decision']);
 assert.equal(MAX_NEW_CARDS_PER_KIND,3);
 assert.equal(MAX_NEW_CARDS,6);
 assert.throws(()=>selectQueueCards([{status:'A',path:'ops/deep-superagent/tasks/TASK-001.json'},{status:'A',path:'ops/deep-superagent/tasks/TASK-002.json'},{status:'A',path:'ops/deep-superagent/tasks/TASK-003.json'},{status:'A',path:'ops/deep-superagent/tasks/TASK-004.json'}]),/maximum_new_cards_per_kind_per_push/);
 const six=[...Array(3)].map((_,i)=>({status:'A',path:`ops/deep-superagent/tasks/TASK-00${i+1}.json`})).concat([...Array(3)].map((_,i)=>({status:'A',path:`ops/deep-superagent/decisions/DECISION-00${i+1}.json`})));
 assert.equal(selectQueueCards(six).length,6);
 for(const change of [{status:'M',path:'ops/deep-superagent/tasks/TASK-001.json'},{status:'D',path:'ops/deep-superagent/tasks/TASK-001.json'}])assert.deepEqual(selectQueueCards([change]),[]);
 for(const change of [{status:'A',path:'ops/deep-superagent/tasks/sub/TASK-001.json'},{status:'A',path:'ops/deep-superagent/decisions/../../other.json'}])assert.throws(()=>selectQueueCards([change]));
});

test('task cards cannot choose URLs, models, credentials, output budgets or an external platform',async()=>{
 for(const patch of [{url:'https://invalid.example'},{endpoint:'https://invalid.example'},{model:'gpt-anything'},{token:'do-not-accept'},{max_tokens:1},{platform:'uumit'},{data_classification:'confidential'},{task_id:'UUMIT-OLD-ORDER-001'}]){
  let calls=0;
  await assert.rejects(()=>runQueueCard(base({body:{...input,...patch},fetcher:async()=>{calls++;throw Error('must_not_fetch');}})));
  assert.equal(calls,0);
 }
});

test('new task persists an exclusive latch before the one POST, then uses GET readback',async()=>{
 const store=latchStore(),methods=[];let current=null;
 const outcome=await runQueueCard(base({store,fetcher:async(url,options)=>{
  assert.equal(new URL(url).origin,ORIGIN);
  assert.equal(options.headers.Authorization,'Bearer '+TOKEN);
  methods.push(options.method);
  if(options.method==='POST'){
   assert.equal(store.values.size,1);
   assert.deepEqual(JSON.parse(options.body),normalizeJob(input));
   current=fixture();return http(fixture({status:'queued',terminal:false,model_calls:0,receipts:[]}),202);
  }
  return current?http(current):http({error:'task_not_found'},404);
 }}));
 assert.deepEqual(methods,['GET','POST','GET']);
 assert.equal(outcome.status,'job_terminal_observed');
 assert.equal(outcome.post_attempted,true);
 assert.equal(outcome.attempt_latch,'durable_reserved_before_post');
 assert.equal(outcome.queue_card_source_commit,SOURCE);
 assert.equal(outcome.runtime_source_commit,RUNTIME);
 assert.equal(outcome.model_calls_original_task_total,3);
 assert.equal(outcome.job.platform_accepted,false);
});

test('队列校验接受一次 429 重试后的 6 次请求，但拒绝第 7 次',()=>{
 const job=fixture({model_calls:6,seat_retries:1});
 const binds={task_id:job.task_id,package_id:job.package_id,input_sha256:inputHash,execution_id:job.execution_id};
 assert.equal(validateJob(job,binds).model_calls,6);
 assert.throws(()=>validateJob({...job,model_calls:7},binds),/remote_job_binding_or_isolation_invalid/);
 assert.throws(()=>validateJob({...job,receipts:Array.from({length:7},()=>({}))},binds),/remote_job_binding_or_isolation_invalid/);
});

test('an existing job is reused without touching latches or issuing POST',async()=>{
 const store={read(){throw Error('must_not_reserve');},compareAndSwap(){throw Error('must_not_reserve');}},methods=[];
 const outcome=await runQueueCard(base({store,fetcher:async(url,o)=>{methods.push(o.method);return http(fixture());}}));
 assert.equal(outcome.reused_existing,true);
 assert.equal(outcome.post_attempted,false);
 assert.equal(outcome.status,'job_terminal_observed');
 assert.deepEqual(methods,['GET','GET']);
});

test('queue injects repo_context evidence into the prompt and records it (snake_case bridge field)',async()=>{
 const store=latchStore();
 // 真实调用链里 runQueue 只给 runQueueCard 传 repo_context（snake_case），
 // 历史代码只读 repoContext，导致 53KB 分流单从未进入模型 prompt（OPS-2/OPS-4）。
 const repoContext={text:'\n\n【仓库读取证据（由受信桥接层读取，不是模型自述）】\n===== FILE: knowledge/results/deep-superagent/backlog/summary.json =====\n{"date":"2026-11-28","rows":[]}\n===== END FILE: knowledge/results/deep-superagent/backlog/summary.json =====',files:[
  {path:'knowledge/results/deep-superagent/backlog/latest.json',status:'missing'},
  {path:'knowledge/results/deep-superagent/backlog/summary.json',status:'read',bytes:7008,sha256:'a'.repeat(64)},
 ]};
 let current=null,postedBody=null;
 const outcome=await runQueueCard(base({store,repo_context:repoContext,fetcher:async(url,o)=>{
  if(o.method==='POST'){
   postedBody=JSON.parse(o.body);
   const hash=await sha256(JSON.stringify(normalizeJob(postedBody)));
   current=fixture({input_sha256:hash});
   return http(fixture({input_sha256:hash,status:'queued',terminal:false,model_calls:0,receipts:[]}),202);
  }
  return current?http(current):http({error:'task_not_found'},404);
 }}));
 assert.deepEqual(outcome.repo_read,repoContext.files);
 assert.match(postedBody.prompt,/【仓库读取证据/);
 assert.match(postedBody.prompt,/backlog\/summary\.json/);
 assert.equal(outcome.status,'job_terminal_observed');
});
test('queue receipt records repo_read evidence without inventing bytes for missing files',async()=>{
 const store={read(){throw Error('must_not_reserve');},compareAndSwap(){throw Error('must_not_reserve');}};
 const repoContext={text:'',files:[{path:'knowledge/results/deep-superagent/backlog/latest.json',status:'missing'}]};
 const outcome=await runQueueCard(base({store,repoContext,fetcher:async()=>http(fixture())}));
 assert.deepEqual(outcome.repo_read,[{path:'knowledge/results/deep-superagent/backlog/latest.json',status:'missing'}]);
});
test('repo_read 状态传给自治层，供未读文件整文件重写防护使用（#640 R5）',async()=>{
 const repoContext={text:'',files:[{path:'scripts/dispatch-issue-card.mjs',status:'size_budget_exceeded',bytes:15074}]};
 let received=null;
 await runQueueCard(base({autonomy:{mode:'auto',code_change:true},repo_context:repoContext,fetcher:async()=>http(fixture()),execute:async(args)=>{received=args;return {status:'stub'};}}));
 assert.deepEqual(received.repoRead,repoContext.files);
 assert.equal(received.repoReadTruncated,false);
});

test('changed input for an existing original task blocks before reservation or model trigger',async()=>{
 const store=latchStore(),methods=[];
 const result=await runQueueCard(base({store,body:{...input,prompt:input.prompt+' changed'},fetcher:async(url,o)=>{methods.push(o.method);return http(fixture());}}));
 assert.equal(result.status,'blocked');assert.equal(result.error,'remote_job_binding_or_isolation_invalid');
 assert.equal(result.post_attempted,false);assert.equal(store.values.size,0);assert.deepEqual(methods,['GET']);
});

test('lost successful POST response reconciles the original execution by GET only',async()=>{
 let current=null,posts=0;const methods=[];
 const result=await runQueueCard(base({fetcher:async(url,o)=>{
  methods.push(o.method);
  if(o.method==='POST'){posts++;current=fixture();throw Error('transport_result_unknown');}
  return current?http(current):http({error:'task_not_found'},404);
 }}));
 assert.equal(posts,1);assert.deepEqual(methods,['GET','POST','GET']);
 assert.equal(result.first_post_outcome,'unknown_reconcile_get_only');
 assert.equal(result.status,'job_terminal_observed');assert.equal(result.execution_id,'mock-execution-original');
});

test('a malformed POST response also uses GET reconciliation without repeating POST',async()=>{
 let posted=false,posts=0;
 const result=await runQueueCard(base({fetcher:async(url,o)=>{
  if(o.method==='POST'){posted=true;posts++;return http({unexpected:true},202);}
  return posted?http(fixture()):http({error:'task_not_found'},404);
 }}));
 assert.equal(posts,1);assert.equal(result.status,'job_terminal_observed');assert.equal(result.first_post_outcome,'unknown_reconcile_get_only');
});

test('unknown POST plus missing job stays latched across workflow reruns; GET404 cannot replay it',async()=>{
 const store=latchStore();let posts=0;
 const fetcher=async(url,o)=>{if(o.method==='POST'){posts++;throw Error('lost');}return http({error:'task_not_found'},404);};
 const first=await runQueueCard(base({store,fetcher}));
 const rerun=await runQueueCard(base({store,fetcher}));
 assert.equal(first.status,'pending_reconcile_get_only');assert.equal(rerun.status,'pending_reconcile_get_only');
 assert.equal(posts,1);assert.equal(rerun.post_attempted,false);assert.equal(rerun.attempt_latch,'existing_no_post_replay');
});

test('a concurrent reservation loser reconciles instead of posting',async()=>{
 let reads=0,state;const store={async read(){reads++;return reads===1?null:{state};},async compareAndSwap(key,previous,next){state=next;return false;}};
 let gets=0,posts=0;
 const result=await runQueueCard(base({store,fetcher:async(url,o)=>{if(o.method==='POST'){posts++;throw Error('must_not_post');}return ++gets===1?http({error:'task_not_found'},404):http(fixture());}}));
 assert.equal(result.status,'job_terminal_observed');assert.equal(posts,0);assert.equal(result.attempt_latch,'concurrent_existing_no_post_replay');
});

test('an uncertain CAS write result prevents POST even if the branch may have been created',async()=>{
 let posts=0;const store={async read(){return null;},async compareAndSwap(){throw Error('reservation_transport_unknown');}};
 const result=await runQueueCard(base({store,fetcher:async(url,o)=>{if(o.method==='POST')posts++;return http({error:'task_not_found'},404);}}));
 assert.equal(result.status,'blocked');assert.equal(result.error,'reservation_transport_unknown');assert.equal(posts,0);
});

test('conflicting persistent payload latch cannot be repurposed for changed input',async()=>{
 let posts=0;const store={async read(){return {state:{kind:'task',payload_sha256:'0'.repeat(64)}};},async compareAndSwap(){throw Error('must_not_write');}};
 const result=await runQueueCard(base({store,fetcher:async(url,o)=>{if(o.method==='POST')posts++;return http({error:'task_not_found'},404);}}));
 assert.equal(result.status,'blocked');assert.equal(result.error,'durable_attempt_payload_conflict');assert.equal(posts,0);
});

test('bound GPT AI decision records only the five allowed API fields and preserves runtime provenance',async()=>{
 const card=decision(),payload=decisionPayload(card),store=latchStore();let current=fixture(),posts=0;
 const result=await runQueueCard(base({kind:'decision',body:card,store,fetcher:async(url,o)=>{
  if(o.method==='POST'){
   posts++;assert.equal(store.values.size,1);assert.equal(new URL(url).pathname,'/v1/jobs/'+input.task_id+'/decision');
   assert.deepEqual(JSON.parse(o.body),payload);
   current={...current,decision:{seat:'gpt',kind:'AI_manual_intervention',actual_provider:null,actual_model:null,decision_id:card.decision_id,payload}};
  }
  return http(current);
 }}));
 assert.equal(posts,1);assert.equal(result.status,'decision_recorded_verified');
 assert.equal(result.runtime_source_commit,RUNTIME);assert.equal(result.queue_card_source_commit,SOURCE);
 assert.equal(result.job.decision.actual_model,null);assert.equal(result.job.platform_accepted,false);assert.equal(result.job.paid,false);
});

test('identical existing decision is reused without a POST or a second reservation',async()=>{
 const card=decision(),payload=decisionPayload(card);let calls=0;
 const result=await runQueueCard(base({kind:'decision',body:card,store:{read(){throw Error('must_not_reserve');}},fetcher:async(url,o)=>{calls++;assert.equal(o.method,'GET');return http(fixture({decision:{decision_id:card.decision_id,payload}}));}}));
 assert.equal(result.status,'decision_existing_verified');assert.equal(result.post_attempted,false);assert.equal(calls,1);
});

test('decision cannot conflict with a final recorded decision or bind another execution/input',async()=>{
 const cases=[{card:decision({reason:'A different purported decision'}),job:fixture({decision:{payload:decisionPayload(decision())}})},{card:decision({execution_id:'wrong-execution'}),job:fixture()},{card:decision({reviewed_input_sha256:'9'.repeat(64)}),job:fixture()},{card:decision(),job:fixture({status:'running',terminal:false})}];
 for(const item of cases){
  let posts=0;const store=latchStore();
  const result=await runQueueCard(base({kind:'decision',body:item.card,store,fetcher:async(url,o)=>{if(o.method==='POST')posts++;return http(item.job);}}));
  assert.equal(result.status,'blocked');assert.equal(posts,0);assert.equal(store.values.size,0);
 }
});

test('unknown decision POST is reconciled by GET and rerun reuses the durable original decision',async()=>{
 const card=decision(),store=latchStore();let current=fixture(),posts=0;
 const fetcher=async(url,o)=>{
  if(o.method==='POST'){posts++;current={...current,decision:{payload:decisionPayload(card)}};throw Error('lost_decision_response');}
  return http(current);
 };
 const first=await runQueueCard(base({kind:'decision',body:card,store,fetcher}));
 const second=await runQueueCard(base({kind:'decision',body:card,store,fetcher}));
 assert.equal(posts,1);assert.equal(first.status,'decision_recorded_verified');assert.equal(second.status,'decision_existing_verified');
});

test('decision cards reject arbitrary options, elevated decisions, invalid IDs and private packages',()=>{
 for(const patch of [{model:'gpt-native'},{endpoint:ORIGIN},{financial_execution:true},{decision:'approve_payment'},{reviewed_input_sha256:null},{task_id:'ANS-legacy-task'},{package_id:'bad\npackage'}])assert.throws(()=>normalizeDecision(decision(patch)));
});

test('public job evidence whitelists actual receipts and redacts known identities without inventing models',()=>{
 const raw=fixture({Authorization:'Bearer '+TOKEN,outputs:[{seat:'doubao',actual_provider:'volcengine_ark',text:'Accidental known token '+TOKEN,sha256:'f'.repeat(64),secret_header:'not_retained'}],receipts:[{seat:'doubao',actual_model:null,request_id:'original-upstream',headers:{Authorization:TOKEN}}]});
 const record=redactKnownSecrets(publicJob(raw),[TOKEN]);
 assert.equal(record.Authorization,undefined);assert.equal(record.receipts[0].headers,undefined);assert.equal(record.outputs[0].secret_header,undefined);
 assert.equal(record.receipts[0].actual_model,null);assert.equal(record.receipts[0].request_id,'original-upstream');
 assert.equal(JSON.stringify(record).includes(TOKEN),false);assert.match(record.outputs[0].text,/\[REDACTED\]/);
});

test('queue execution context is trusted main push or daily-card-only dispatch; latches use a separate branch namespace',()=>{
 const env={GITHUB_REPOSITORY:'ltzyz2181-collab/ltzzz',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'push',GITHUB_SHA:SOURCE,GITHUB_RUN_ID:'12345',GITHUB_RUN_ATTEMPT:'1'};
 assert.equal(trustedQueueContext(env).source_commit,SOURCE);
 // dispatch 只作为 push 被抑制时的补口：sourceCommit 必须是显式给出的 40 位提交。
 assert.equal(trustedQueueContext({...env,GITHUB_EVENT_NAME:'workflow_dispatch'},{eventName:'workflow_dispatch',sourceCommit:SOURCE}).source_commit,SOURCE);
 assert.throws(()=>trustedQueueContext({...env,GITHUB_EVENT_NAME:'workflow_dispatch'},{eventName:'workflow_dispatch',sourceCommit:'not-a-sha'}),/trusted_main_push_required/);
 for(const patch of [{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_REF:'refs/heads/untrusted'},{GITHUB_REPOSITORY:'other/repo'}])assert.throws(()=>trustedQueueContext({...env,...patch}));
 assert.equal(isDailyCardOnlyChange(['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-DAILY-2.json']),true);
 assert.equal(isDailyCardOnlyChange(['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-OPS-1.json']),true);
 assert.equal(isDailyCardOnlyChange(['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-DAILY-1.json','ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-OPS-1.json']),true);
 for(const bad of [[],['scripts/run-deep-superagent-queue.mjs'],['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-DAILY-1.json','README.md'],['ops/deep-superagent/tasks/../evil.json'],['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-DAILY-10.json'],['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-OPS-0.json'],['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261119-OPS-10.json']])assert.equal(isDailyCardOnlyChange(bad),false);
 const store=new DeepQueueLatchStore({repository:env.GITHUB_REPOSITORY,token:'mock-github-token',baseCommit:SOURCE,baseTree:'c'.repeat(40),fetcher:()=>{throw Error('no_network');}});
 assert.equal(store.names('d'.repeat(64)).ref,'heads/deep-superagent/attempts/'+'d'.repeat(64));
 assert.throws(()=>store.names('../escape'));
});

test('queue-wide timeout and maximum card count remain bounded',async()=>{
 await assert.rejects(()=>runQueue({cards:[],source_commit:SOURCE,timeoutMs:MAX_WAIT_MS+1}),/invalid_bounded/);
 await assert.rejects(()=>runQueue({cards:[{kind:'task',path:'ops/deep-superagent/tasks/TASK-001.json'},{kind:'task',path:'ops/deep-superagent/tasks/TASK-001.json'}],source_commit:SOURCE}),/duplicate_queue_card_path/);
 await assert.rejects(()=>runQueue({cards:[...Array(MAX_NEW_CARDS+1)].map((_,i)=>({kind:'task',path:`ops/deep-superagent/tasks/TASK-${String(i).padStart(3,'0')}.json`})),source_commit:SOURCE}),/invalid_bounded/);
});

test('persistent GitHub CAS transport shares the execution time limit and cannot start after expiry',async()=>{
 let calls=0;
 const store=new DeepQueueLatchStore({repository:'ltzyz2181-collab/ltzzz',token:'mock-github',baseCommit:SOURCE,baseTree:'c'.repeat(40),deadline:5,clock:()=>6,fetcher:async()=>{calls++;throw Error('must_not_fetch_after_deadline');}});
 await assert.rejects(()=>store.read('d'.repeat(64)),/queue_time_budget_exhausted/);
 assert.equal(calls,0);
});

test('push queue remains append-only while daily scheduler is separate and bounded',()=>{
 const workflow=fs.readFileSync('.github/workflows/deep-superagent-queue.yml','utf8');
 assert.doesNotMatch(workflow,/\bschedule:|\bcron:/);
 // dispatch 只作为 GITHUB_TOKEN 推送被抑制时的补口，必须带 card_commit，且消费条件同时覆盖 push。
 assert.match(workflow,/workflow_dispatch:[\s\S]*card_commit:[\s\S]*required: true/);
 assert.match(workflow,/github\.event_name == 'push' \|\| github\.event_name == 'workflow_dispatch'/);
 assert.match(workflow,/inputs\.card_commit/);
 assert.doesNotMatch(workflow,/DEEPSEEK_API_KEY|DOUBAO_API_KEY|MOONSHOT_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY/);
 assert.match(workflow,/github\.ref == 'refs\/heads\/main' && github\.repository == 'ltzyz2181-collab\/ltzzz'/);
 assert.match(workflow,/node tools\/push-receipt-commit\.mjs/);
 const daily=fs.readFileSync('.github/workflows/deep-superagent-daily.yml','utf8');
 assert.match(daily,/schedule:[\s\S]*cron: '30 0 \* \* \*'/);
 assert.match(daily,/node scripts\/run-deep-superagent-daily\.mjs/);
 assert.doesNotMatch(daily,/DEEPSEEK_API_KEY|DOUBAO_API_KEY|MOONSHOT_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY/);
});

test('a card carrying coordinator routes and a reviewer contract is rejected before any POST', () => {
  const prompt = [
    'GROUP B:',
    '- B1 backlog',
    '协调席输出：每项一行 <ref> | <route> | <理由一句>',
    '复核席输出：逐条写 agree/disagree',
  ].join('\n');
  assert.throws(() => assertCardContract({prompt}), /card_contract_split_required:coordinator_reviewer/);
});

test('a single-role route card passes the contract gate', () => {
  const prompt = [
    'WORKER COVERAGE: exactly qianwen',
    '协调席输出：每项一行 <ref> | <route> | <理由一句>',
  ].join('\n');
  assert.doesNotThrow(() => assertCardContract({prompt}));
});

test('issue bridge cards use the same single-new-card dispatch window as daily cards', () => {
  const issueCard = 'ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261121-ISSUE-471.json';
  assert.equal(isIssueCardOnlyChange([issueCard]), true);
  assert.equal(isSingleNewDispatchCard([issueCard]), true);
  assert.equal(isSingleNewDispatchCard(['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261121-ISSUE-471-R1.json']), true);
  assert.equal(isSingleNewDispatchCard(['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261121-DAILY-3.json']), true);
  for (const bad of [
    [],
    [issueCard, 'README.md'],
    [issueCard, 'ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261121-ISSUE-472.json'],
    ['scripts/run-deep-superagent-queue.mjs'],
    ['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261121-ISSUE-0471.json'],
    ['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261121-ISSUE-471-R10.json'],
    ['ops/deep-superagent/tasks/../evil.json'],
    ['ops/deep-superagent/tasks/DEEP-SUPERAGENT-20261121-ISSUE-471.json.bak'],
  ]) {
    assert.equal(isSingleNewDispatchCard(bad), false, JSON.stringify(bad));
  }
});

test('source_task_ids 是桥接元数据：不进 worker 请求体，回执保留原单号（run 46098445715）',()=>{
 const body={task_id:'DEEP-SUPERAGENT-20261128-ISSUE-640-R3',package_id:'LTZZZ-DEEP-ISSUE-640-20261128-R3',prompt:'p',data_classification:'public_distributable',platform:'internal',importance:'medium',seats:[{seat:'deep',role:'primary_executor',decision_authority:false}],source_task_ids:['LTZZZ-RELAY-SKILL-ROUTING-20261124-01']};
 const stripped=stripDispatchMetadata(body);
 assert.equal('source_task_ids' in stripped,false);
 assert.deepEqual(Object.keys(normalizeJob(stripped)).sort(),['data_classification','package_id','platform','prompt','task_id']);
 assert.deepEqual(taskDispatchMetadata(body),{importance:'medium',seats:[{seat:'deep',role:'primary_executor',decision_authority:false}],source_task_ids:['LTZZZ-RELAY-SKILL-ROUTING-20261124-01']});
 assert.throws(()=>taskDispatchMetadata({...body,source_task_ids:['bad id']}),/invalid_source_task_ids/);
});
