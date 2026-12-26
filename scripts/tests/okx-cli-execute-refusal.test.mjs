// Regression tests for the P1 finding on PR #1101 / #1156 (task CLAUDE-OKX-P1-FIX-20261225, GPT ruling OKX-20261222):
// the legacy one-time-sell CLI must refuse --mode execute, and the round-trip CLI must only execute through the committed authorization ledger.
// The CLIs run as real child processes. No test here reaches the exchange: refusals happen before any request is built.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const PIN='dc5657b650a7580e';
const FAKE={OKX_XAI_API_KEY:'fake-key-not-real',OKX_XAI_API_SECRET:'fake-secret-not-real',OKX_XAI_API_PASSPHRASE:'fake-pass-not-real'};
function cli(script,args,env={}){
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'okx-cli-'));
 const r=spawnSync(process.execPath,[path.join(ROOT,'scripts',script),...args,'--out',out],{cwd:ROOT,encoding:'utf8',timeout:20000,
  env:{PATH:process.env.PATH,HOME:os.tmpdir(),...env}});
 const files=fs.readdirSync(out);
 const receipt=files.length?JSON.parse(fs.readFileSync(path.join(out,files[0]),'utf8')):null;
 fs.rmSync(out,{recursive:true,force:true});
 return {...r,receipt,files};
}

test('legacy CLI: --mode execute is refused, with or without the confirmation phrase and credentials',()=>{
 for(const env of [{},{CONFIRM:'SELL-BTC-ltzzzwep3ops'},{CONFIRM:'SELL-BTC-ltzzzwep3ops',...FAKE}]){
  const r=cli('okx-xai-oneshot-sell.mjs',['--mode','execute','--expected-hash',PIN,'--round','SELL-20261225-01'],env);
  assert.notEqual(r.status,0);assert.match(r.stderr,/okx_oneshot_execute_disabled/);
  assert.equal(r.files.length,0);assert.equal(r.stdout.includes('orders_submitted'),false);   // no receipt: it stopped before credentials were even read
 }
});

test('legacy CLI: unknown modes are refused and the default mode is dry run',()=>{
 let r=cli('okx-xai-oneshot-sell.mjs',['--mode','live','--expected-hash',PIN,'--round','SELL-20261225-01'],FAKE);
 assert.notEqual(r.status,0);assert.match(r.stderr,/okx_oneshot_mode_invalid/);assert.equal(r.files.length,0);
 r=cli('okx-xai-oneshot-sell.mjs',['--expected-hash',PIN,'--round','SELL-20261225-01'],{});   // no credentials: nothing can reach the exchange
 assert.equal(r.status,0);assert.equal(r.receipt.status,'missing_secret_triplet');assert.equal(r.receipt.mode,'dryrun');assert.equal(r.receipt.orders_submitted,0);assert.equal(r.receipt.paid,false);
});

test('round-trip CLI: execute is refused while the committed authorization authorizes nothing',()=>{
 const auth=JSON.parse(fs.readFileSync(path.join(ROOT,'config','okx-roundtrip-authorization.json'),'utf8'));
 assert.equal(auth.authorized_round,null);assert.deepEqual(auth.consumed_rounds.filter(x=>x==null),[]);   // the file in the repo must authorize nothing
 const r=cli('okx-xai-roundtrip.mjs',['--mode','execute','--expected-hash',PIN,'--round','RT-20261225-01'],{CONFIRM:'ROUNDTRIP-BTC-ltzzzwep3ops',...FAKE});
 assert.equal(r.receipt.orders_submitted,0);assert.equal(r.receipt.paid,false);assert.match(String(r.receipt.status+' '+r.receipt.result+' '+r.receipt.error_code),/authorization/);
 assert.equal(r.receipt.account??null,null);   // stopped before any exchange read
});

test('round-trip CLI: execute without the confirmation phrase is refused before credentials are read',()=>{
 const r=cli('okx-xai-roundtrip.mjs',['--mode','execute','--expected-hash',PIN,'--round','RT-20261225-01'],FAKE);
 assert.notEqual(r.status,0);assert.match(r.stderr,/okx_roundtrip_confirmation_missing/);assert.equal(r.files.length,0);
});
