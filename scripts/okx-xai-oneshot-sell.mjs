// CLI for the one-time BTC->USDT sell on sub-account ltzzzwep3ops. See scripts/lib/okx-xai-oneshot-sell.mjs.
// Secrets come from the environment only; the receipt is scanned for them before it is written.
import fs from 'node:fs';
import path from 'node:path';
import {xaiCredentials,assertNoSecrets,okxOneShotClient,runOneShotSell} from './lib/okx-xai-oneshot-sell.mjs';

const args={};
for(let i=2;i<process.argv.length;i++)if(process.argv[i].startsWith('--'))args[process.argv[i].slice(2)]=process.argv[++i];
const mode=args.mode||'dryrun';
if(mode==='execute')throw Error('okx_oneshot_execute_disabled');   // GPT ruling OKX-20261222: dry-run only; the order-placing entry is okx-xai-roundtrip.mjs
if(mode!=='dryrun')throw Error('okx_oneshot_mode_invalid');
const credentials=xaiCredentials();
const safeCode=e=>/^[a-z0-9_:.-]{1,80}$/i.test(String(e?.message||''))?e.message:'unclassified_error';
let receipt;
if(!credentials.key||!credentials.secret||!credentials.pass){
 receipt={schema:'okx-xai-oneshot-sell-v1',status:'missing_secret_triplet',orders_submitted:0,mode};
}else{
 try{
  receipt=await runOneShotSell({makeClient:(bid,cap)=>okxOneShotClient(credentials,{bid,cap}),expectedHash:args['expected-hash'],round:args.round,execute:false});
 }catch(error){receipt={schema:'okx-xai-oneshot-sell-v1',status:'failed_closed',error_code:safeCode(error),mode,orders_submitted:null};}
}
Object.assign(receipt,{at:new Date().toISOString(),credential_source:credentials.source,run:{id:process.env.GITHUB_RUN_ID||null,sha:process.env.GITHUB_SHA||null},paid:false,tx_hash:null});
assertNoSecrets(receipt,[credentials.key,credentials.secret,credentials.pass]);
const outDir=args.out||'knowledge/results/okx-xai';
fs.mkdirSync(outDir,{recursive:true});
const file=path.join(outDir,'oneshot-sell-'+(process.env.GITHUB_RUN_ID||'local')+'-'+mode+'.json');
fs.writeFileSync(file,JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({status:receipt.status,mode,orders_submitted:receipt.orders_submitted,result:receipt.result||null,receipt:file}));
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### OKX one-time BTC sell ('+mode+')\n- status: `'+receipt.status+'`\n- orders submitted: '+receipt.orders_submitted+'\n');
