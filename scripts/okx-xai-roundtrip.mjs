// CLI for the one capped BTC sell + buy-back on sub-account ltzzzwep3ops (task #1150). See scripts/lib/okx-xai-roundtrip.mjs.
// Secrets come from the environment only; the receipt is scanned for them before it is written.
import fs from 'node:fs';
import path from 'node:path';
import {xaiCredentials,assertNoSecrets,okxRoundtripClient,runRoundtrip,CONFIRM_PHRASE} from './lib/okx-xai-roundtrip.mjs';

const args={};
for(let i=2;i<process.argv.length;i++)if(process.argv[i].startsWith('--'))args[process.argv[i].slice(2)]=process.argv[++i];
const mode=args.mode||'dryrun';
if(!['dryrun','execute'].includes(mode))throw Error('okx_roundtrip_mode_invalid');
if(mode==='execute'&&process.env.CONFIRM!==CONFIRM_PHRASE)throw Error('okx_roundtrip_confirmation_missing');
const credentials=xaiCredentials();
const safeCode=e=>/^[a-z0-9_:.-]{1,80}$/i.test(String(e?.message||''))?e.message:'unclassified_error';
let receipt;
if(!credentials.key||!credentials.secret||!credentials.pass){
 receipt={schema:'okx-xai-roundtrip-v1',status:'missing_secret_triplet',orders_submitted:0,mode};
}else{
 try{
  let authorization=null;
  try{authorization=JSON.parse(fs.readFileSync('config/okx-roundtrip-authorization.json','utf8'));}catch{authorization=null;}   // missing/unreadable: execute fails closed
  receipt=await runRoundtrip({makeClient:()=>okxRoundtripClient(credentials),expectedHash:args['expected-hash'],round:args.round,execute:mode==='execute',authorization});
 }catch(error){receipt={schema:'okx-xai-roundtrip-v1',status:'failed_closed',error_code:safeCode(error),mode,orders_submitted:null};}
}
Object.assign(receipt,{at:new Date().toISOString(),credential_source:credentials.source,run:{id:process.env.GITHUB_RUN_ID||null,sha:process.env.GITHUB_SHA||null},paid:false,tx_hash:null});
assertNoSecrets(receipt,[credentials.key,credentials.secret,credentials.pass]);
const outDir=args.out||'knowledge/results/okx-xai';
fs.mkdirSync(outDir,{recursive:true});
const file=path.join(outDir,'roundtrip-'+(process.env.GITHUB_RUN_ID||'local')+'-'+mode+'.json');
fs.writeFileSync(file,JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({status:receipt.status,mode,orders_submitted:receipt.orders_submitted,result:receipt.result||null,receipt:file}));
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### OKX one-round BTC sell + buy-back ('+mode+')\n- status: `'+receipt.status+'`\n- orders submitted: '+receipt.orders_submitted+'\n');
