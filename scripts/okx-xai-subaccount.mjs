// CLI for issue #1057. Phases:
//   precheck  read-only account facts (hash, sub-account status, permissions, USDT, pending orders)
//   dryrun    precheck + limit buy/sell plan for one USDT spot pair; nothing is submitted
// Credentials come from the environment only (Actions Secrets). The receipt is
// scanned for credential values before it is written; a hit aborts the run.
import fs from 'node:fs';
import path from 'node:path';
import {xaiCredentials,okxReadClient,precheckSubaccount,dryRun,assertNoSecrets,LIVE_SUBMISSION} from './lib/okx-xai-subaccount.mjs';

const args={};
for(let i=2;i<process.argv.length;i++)if(process.argv[i].startsWith('--'))args[process.argv[i].slice(2)]=process.argv[++i];
const phase=args.phase||'precheck';
if(!['precheck','dryrun'].includes(phase))throw Error('okx_xai_phase_invalid');
const outDir=args.out||'knowledge/results/okx-xai';
const credentials=xaiCredentials();
const safeCode=e=>/^[a-z0-9_:.-]{1,80}$/i.test(String(e?.message||''))?e.message:'unclassified_error';

const receipt={
 schema:'okx-xai-execution-receipt-v1',phase,at:new Date().toISOString(),
 run:{id:process.env.GITHUB_RUN_ID||null,attempt:process.env.GITHUB_RUN_ATTEMPT||null,sha:process.env.GITHUB_SHA||null,event:process.env.GITHUB_EVENT_NAME||null},
 credential_source:credentials.source,
 secrets_present:{key:Boolean(credentials.key),secret:Boolean(credentials.secret),passphrase:Boolean(credentials.pass)},
 status:'blocked',execution_outcome:'not_observed',
 orders_submitted:0,paid:false,trade_executed:false,tx_hash:null,
 live_submission:LIVE_SUBMISSION,
 precheck:null,plan:null,plan_error:null,ready_for_live_review:false,error_code:null
};

if(!credentials.key||!credentials.secret||!credentials.pass){
 receipt.status='missing_secret_triplet';
}else{
 try{
  const client=okxReadClient(credentials);
  if(phase==='precheck'){
   receipt.precheck=await precheckSubaccount(client);
   receipt.status=receipt.precheck.status;receipt.execution_outcome='precheck_only';
  }else{
   if(!args.request)throw Error('okx_xai_request_file_required');
   const result=await dryRun(client,JSON.parse(fs.readFileSync(args.request,'utf8')));
   Object.assign(receipt,{precheck:result.precheck,plan:result.plan,plan_error:result.plan_error,ready_for_live_review:result.ready_for_live_review});
   receipt.status=result.plan?(result.precheck.pass?'dry_run_ready_for_live_review':'dry_run_plan_ok_precheck_blocked'):'dry_run_plan_rejected';
   receipt.execution_outcome='dry_run_not_submitted';
  }
 }catch(error){receipt.status='okx_read_failed';receipt.error_code=safeCode(error);}
}

assertNoSecrets(receipt,[credentials.key,credentials.secret,credentials.pass]);
fs.mkdirSync(outDir,{recursive:true});
const file=path.join(outDir,'run-'+(process.env.GITHUB_RUN_ID||'local')+'-attempt-'+(process.env.GITHUB_RUN_ATTEMPT||'1')+'-'+phase+'.json');
fs.writeFileSync(file,JSON.stringify(receipt,null,2)+'\n');

const blockers=receipt.precheck?.blockers||[];
const summary={status:receipt.status,phase,orders_submitted:0,blockers,plan_error:receipt.plan_error,receipt:file};
console.log(JSON.stringify(summary));
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### OKX xAI '+phase+'\n- status: `'+receipt.status+'`\n- orders submitted: 0\n- blockers: '+(blockers.length?blockers.map(b=>'`'+b+'`').join(', '):'none')+'\n');
