import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import Ajv from 'ajv';
import {
 REQUIRED_ACCOUNT_HASH,LIVE_SUBMISSION,LIMITS,xaiCredentials,okxReadClient,accountHash,mask,
 precheckSubaccount,parseRequest,assertOrderShape,assertPlanBounds,buildLimitPlan,assessAffordability,dryRun,assertNoSecrets,xaiClientOrderId
} from '../lib/okx-xai-subaccount.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const schema=JSON.parse(fs.readFileSync(path.join(root,'schemas/okx-xai-execution-receipt.v1.schema.json'),'utf8'));
const validate=new Ajv({allErrors:true}).compile(schema);

const UID='900100200300400500',MAIN='900100200300400000',LABEL='xai-trader-sub';
const OK=data=>({ok:true,http:200,code:'0',msg:'',data});
const FAIL=(code,http=200)=>({ok:false,http,code,msg:'rejected',data:[]});
const INSTRUMENT={instId:'ETH-USDT',instType:'SPOT',state:'live',quoteCcy:'USDT',tickSz:'0.01',lotSz:'0.00001',minSz:'0.0001'};
const TICKER={instId:'ETH-USDT',bidPx:'3000',askPx:'3000.5'};
const PRICE_LIMIT={instId:'ETH-USDT',enabled:true,buyLmt:'3150',sellLmt:'2850'};
const FEE={taker:'-0.001',maker:'-0.0008'};
const MARKET={instrument:INSTRUMENT,ticker:TICKER,priceLimit:PRICE_LIMIT,fee:FEE};
const REQUEST={order_round:'XAI-20261214-01',instId:'ETH-USDT',budget_usdt:'5',buy:{px:'2995.00'},sell:{px:'3100.00'}};

function fakeClient(o={}){
 const calls=[];
 const client=async(method,p)=>{
  calls.push(method+' '+p);
  if(method!=='GET')throw Error('unexpected_write');
  if(p==='/api/v5/account/config')return o.config??OK([{uid:UID,mainUid:MAIN,label:LABEL,perm:'read_only,trade',type:'1'}]);
  if(p.startsWith('/api/v5/account/balance'))return o.balance??OK([{details:[{ccy:'USDT',availBal:'5.2',eq:'5.2'}]}]);
  if(p.startsWith('/api/v5/trade/orders-pending'))return o.pending??OK([]);
  if(p.startsWith('/api/v5/public/instruments'))return o.instrument??OK([INSTRUMENT]);
  if(p.startsWith('/api/v5/market/ticker')){if(o.tickerThrows)throw Error(o.tickerThrows);return o.ticker??OK([TICKER]);}
  if(p.startsWith('/api/v5/public/price-limit'))return o.priceLimit??OK([PRICE_LIMIT]);
  if(p.startsWith('/api/v5/account/trade-fee'))return o.fee??OK([FEE]);
  throw Error('unexpected_path '+p);
 };
 return {client,calls};
}
const EXPECTED=accountHash(UID);

// ------------------------------------------------------------------ transport
test('writes are denied before any IO or HMAC, even on allowlisted paths',async()=>{
 let calls=0;
 const c=okxReadClient({key:'k',secret:'s',pass:'p'},{fetcher:async()=>{calls++;return Response.json({code:'0',data:[]});}});
 for(const method of ['POST','PUT','DELETE','PATCH'])
  for(const p of ['/api/v5/trade/order','/api/v5/account/config','/api/v5/asset/transfer','/api/v5/asset/withdrawal'])
   await assert.rejects(c(method,p),/legacy_financial_exit_disabled/);
 assert.equal(calls,0);
});

test('only the fixed read allowlist is reachable',async()=>{
 let calls=0;
 const c=okxReadClient({key:'k',secret:'s',pass:'p'},{fetcher:async()=>{calls++;return Response.json({code:'0',data:[]});}});
 for(const p of ['/api/v5/asset/balances','/api/v5/account/balance?ccy=BTC','/api/v5/account/config?x=1','/api/v5/trade/order?instId=ETH-USDT&clOrdId=x','/api/v5/asset/withdrawal-history','/api/v5/trade/orders-pending?instType=SWAP','/api/v5/account/trade-fee?instType=SPOT&instId=ETH-BTC','/api/v5/account/balance?ccy=USDT&extra=1','https://evil.example/api/v5/account/config'])
  await assert.rejects(c('GET',p),/okx_xai_endpoint_not_allowed/);
 await assert.rejects(c('GET','/api/v5/account/config',{publicRead:true}),/okx_xai_endpoint_not_allowed/);
 await assert.rejects(c('GET','/api/v5/market/ticker?instId=ETH-USDT'),/okx_xai_endpoint_not_allowed/);
 assert.equal(calls,0);
});

test('private reads are signed with the fixed clock; public reads carry no credentials',async()=>{
 const secret='unit-test-secret',ts='2026-12-14T00:00:00.000Z',seen=[];
 const c=okxReadClient({key:'unit-key',secret,pass:'unit-pass'},{now:()=>ts,fetcher:async(url,options)=>{seen.push({url,options});return Response.json({code:'0',data:[{x:1}]});}});
 const r=await c('GET','/api/v5/account/config');
 assert.equal(r.ok,true);assert.deepEqual(r.data,[{x:1}]);
 const h=seen[0].options.headers;
 assert.equal(seen[0].url,'https://www.okx.com/api/v5/account/config');
 assert.equal(seen[0].options.method,'GET');assert.equal(seen[0].options.body,undefined);assert.equal(seen[0].options.redirect,'error');
 assert.equal(h['OK-ACCESS-KEY'],'unit-key');assert.equal(h['OK-ACCESS-PASSPHRASE'],'unit-pass');assert.equal(h['OK-ACCESS-TIMESTAMP'],ts);
 assert.equal(h['OK-ACCESS-SIGN'],crypto.createHmac('sha256',secret).update(ts+'GET/api/v5/account/config').digest('base64'));
 await c('GET','/api/v5/market/ticker?instId=ETH-USDT',{publicRead:true});
 assert.equal(Object.keys(seen[1].options.headers).some(k=>k.startsWith('OK-ACCESS')),false);
});

test('missing credentials and transport failures stop with fixed, secret-free errors',async()=>{
 let calls=0;
 const nokey=okxReadClient({key:'',secret:'s',pass:'p'},{fetcher:async()=>{calls++;}});
 await assert.rejects(nokey('GET','/api/v5/account/config'),/okx_missing_secret_triplet/);
 assert.equal(calls,0);
 const down=okxReadClient({key:'KEY-VALUE-1',secret:'SECRET-VALUE-1',pass:'PASS-VALUE-1'},{fetcher:async()=>{throw Error('connect failed for KEY-VALUE-1');}});
 await assert.rejects(down('GET','/api/v5/account/config'),e=>e.message==='okx_read_transport_failed');
 const html=okxReadClient({key:'k',secret:'s',pass:'p'},{fetcher:async()=>new Response('<html>',{status:502})});
 await assert.rejects(html('GET','/api/v5/account/config'),/okx_non_json_http_502/);
});

test('credential selection prefers the dedicated xAI secret family and reports only its name',()=>{
 const both={OKX_XAI_API_KEY:'a',OKX_XAI_API_SECRET:'b',OKX_XAI_API_PASSPHRASE:'c',OKX_API_KEY:'x',OKX_API_SECRET:'y',OKX_API_PASSPHRASE:'z'};
 assert.deepEqual(xaiCredentials(both),{key:'a',secret:'b',pass:'c',source:'OKX_XAI_*'});
 const partial={OKX_XAI_API_KEY:'a',OKX_API_KEY:'x',OKX_SECRET_KEY:'y',OKX_PASSPHRASE:'z'};
 assert.deepEqual(xaiCredentials(partial),{key:'x',secret:'y',pass:'z',source:'OKX_API_*'});
 assert.equal(xaiCredentials({}).key,undefined);
});

test('masking and hashing helpers',()=>{
 assert.equal(mask(UID),'900…500');assert.equal(mask('ab'),'**');assert.equal(mask(''),null);assert.equal(mask(undefined),null);
 assert.equal(accountHash(UID),crypto.createHash('sha256').update(UID).digest('hex').slice(0,16));
 assert.match(REQUIRED_ACCOUNT_HASH,/^[0-9a-f]{16}$/);
});

// ------------------------------------------------------------------ precheck
test('precheck passes for a verified sub-account and prints no raw identifiers',async()=>{
 const f=fakeClient(),r=await precheckSubaccount(f.client,{expectedHash:EXPECTED});
 assert.equal(r.pass,true);assert.equal(r.status,'precheck_pass');assert.deepEqual(r.blockers,[]);
 assert.equal(r.orders_submitted,0);
 assert.deepEqual(r.account,{uid_masked:'900…500',main_uid_masked:'900…000',label_masked:'xai…sub',hash:EXPECTED,expected_hash:EXPECTED,hash_matches:true,account_type:'1',is_subaccount:true});
 assert.deepEqual(r.permissions,{reported:['read_only','trade'],trade:true,withdraw:false});
 assert.equal(r.balance.usdt_available,'5.2');assert.equal(r.balance.covers_max_budget,true);
 assert.deepEqual(r.pending_orders,{count:0,orders:[]});
 const text=JSON.stringify(r);for(const raw of [UID,MAIN,LABEL])assert.equal(text.includes(raw),false);
 assert.deepEqual(f.calls.map(x=>x.split(' ')[0]),['GET','GET','GET']);
});

test('each unsafe account condition is a named blocker',async()=>{
 const cases=[
  ['main account (uid equals mainUid)',{config:OK([{uid:UID,mainUid:UID,perm:'read_only,trade',type:'0'}])},'account_is_subaccount'],
  ['unknown main uid fails closed',{config:OK([{uid:UID,perm:'trade'}])},'account_is_subaccount'],
  ['no trade permission',{config:OK([{uid:UID,mainUid:MAIN,perm:'read_only'}])},'trade_permission_present'],
  ['withdraw permission present',{config:OK([{uid:UID,mainUid:MAIN,perm:'read_only,trade,withdraw'}])},'withdraw_permission_absent'],
  ['zero USDT',{balance:OK([{details:[{ccy:'USDT',availBal:'0',eq:'0'}]}])},'usdt_available_positive'],
  ['no USDT row at all',{balance:OK([{details:[]}])},'usdt_available_positive'],
  ['resting spot order',{pending:OK([{instId:'ETH-USDT',side:'buy',ordType:'limit',px:'2000',sz:'0.01',state:'live',ordId:'123'}])},'no_pending_spot_orders']
 ];
 for(const [name,over,blocker] of cases){
  const r=await precheckSubaccount(fakeClient(over).client,{expectedHash:EXPECTED});
  assert.equal(r.pass,false,name);assert.deepEqual(r.blockers,[blocker],name);assert.equal(r.status,'precheck_blocked',name);
 }
 const wrongHash=await precheckSubaccount(fakeClient().client);
 assert.equal(wrongHash.account.hash_matches,false);assert.deepEqual(wrongHash.blockers,['account_hash_matches_required']);
});

test('identity mismatch stops before any balance or order read',async()=>{
 for(const [name,over,opts] of [
  ['wrong hash (other account key)',{},{}],
  ['main account',{config:OK([{uid:UID,mainUid:UID,perm:'read_only,trade',type:'0'}])},{expectedHash:EXPECTED}],
  ['unknown main uid',{config:OK([{uid:UID,perm:'trade'}])},{expectedHash:EXPECTED}]
 ]){
  const f=fakeClient(over);
  const r=await precheckSubaccount(f.client,opts);
  assert.equal(r.pass,false,name);assert.equal(r.balance,null,name);assert.equal(r.pending_orders,null,name);
  assert.deepEqual(f.calls,['GET /api/v5/account/config'],name);
  assert.equal(JSON.stringify(r).includes('5.2'),false,name);
 }
});

test('pending orders are listed without order ids',async()=>{
 const r=await precheckSubaccount(fakeClient({pending:OK([{instId:'ETH-USDT',side:'buy',ordType:'limit',px:'2000',sz:'0.01',state:'live',ordId:'SECRETISH-ID'}])}).client,{expectedHash:EXPECTED});
 assert.deepEqual(r.pending_orders,{count:1,orders:[{instId:'ETH-USDT',side:'buy',ordType:'limit',px:'2000',sz:'0.01',state:'live'}]});
 assert.equal(JSON.stringify(r).includes('SECRETISH-ID'),false);
});

test('a balance below the 5 USDT budget is informational, not blocking',async()=>{
 const r=await precheckSubaccount(fakeClient({balance:OK([{details:[{ccy:'USDT',availBal:'4',eq:'4'}]}])}).client,{expectedHash:EXPECTED});
 assert.equal(r.pass,true);assert.equal(r.balance.covers_max_budget,false);
 assert.deepEqual(r.checks.find(c=>c.id==='usdt_covers_max_budget'),{id:'usdt_covers_max_budget',pass:false,blocking:false});
});

test('read rejections stop early with the exchange code and no later reads',async()=>{
 const a=fakeClient({config:FAIL('50110',401)});
 const r=await precheckSubaccount(a.client,{expectedHash:EXPECTED});
 assert.equal(r.status,'okx_config_rejected');assert.equal(r.code,'50110');assert.equal(r.http,401);assert.equal(r.pass,false);assert.equal(a.calls.length,1);
 assert.equal((await precheckSubaccount(fakeClient({balance:FAIL('50011')}).client,{expectedHash:EXPECTED})).status,'okx_balance_rejected');
 assert.equal((await precheckSubaccount(fakeClient({pending:FAIL('50011')}).client,{expectedHash:EXPECTED})).status,'okx_pending_rejected');
 const bad=await precheckSubaccount(fakeClient({balance:OK([{details:[{ccy:'USDT',availBal:'abc'}]}])}).client,{expectedHash:EXPECTED});
 assert.equal(bad.status,'okx_balance_unparseable');assert.equal(bad.pass,false);
});

test('balances with more than 12 decimals are truncated, not rejected',async()=>{
 const r=await precheckSubaccount(fakeClient({balance:OK([{details:[{ccy:'USDT',availBal:'4.999999999999999771',eq:'5'}]}])}).client,{expectedHash:EXPECTED});
 assert.equal(r.pass,true);assert.equal(r.balance.usdt_available,'4.999999999999');
});

// ------------------------------------------------------------------ planner
test('limit buy plus one limit sell is sized inside the 5 USDT budget',()=>{
 const plan=buildLimitPlan(REQUEST,MARKET);
 assert.equal(plan.orders.length,2);
 const [buy,sell]=plan.orders;
 assert.deepEqual(buy.request,{instId:'ETH-USDT',tdMode:'cash',side:'buy',ordType:'limit',px:'2995',sz:'0.00165',clOrdId:xaiClientOrderId('XAI-20261214-01','buy')});
 assert.equal(buy.notional_usdt,'4.94175');assert.equal(buy.sequence,'first');
 assert.deepEqual(sell.request,{instId:'ETH-USDT',tdMode:'cash',side:'sell',ordType:'limit',px:'3100',sz:'0.00163',clOrdId:xaiClientOrderId('XAI-20261214-01','sell')});
 assert.equal(sell.sequence,'after_buy_filled');assert.equal(sell.sz_is_maximum,true);
 assert.notEqual(buy.request.clOrdId,sell.request.clOrdId);
 assert.equal(plan.taker_fee_rate,'-0.001');
});

test('the sell leg is optional but the buy leg is mandatory',()=>{
 const noSell=buildLimitPlan({...REQUEST,sell:undefined},MARKET);assert.deepEqual(noSell.orders.map(o=>o.role),['buy']);
 assert.equal(buildLimitPlan({...REQUEST,sell:null},MARKET).orders.length,1);
 assert.throws(()=>buildLimitPlan({order_round:'XAI-1',instId:'ETH-USDT',budget_usdt:'5',sell:{px:'3100'}},MARKET),/okx_request_buy_keys_invalid/);
});

test('buy cost never exceeds the budget or 5 USDT across budgets and prices',()=>{
 for(const budget of ['0.31','0.5','1','2.5','4.99','5'])for(const px of ['2900.00','2995.01','3000.00','3015.00']){
  const plan=buildLimitPlan({...REQUEST,budget_usdt:budget,buy:{px},sell:undefined},MARKET);
  const cost=plan.orders[0].notional_usdt;
  assert.ok(Number(cost)<=Number(budget)&&Number(cost)<=5,budget+'@'+px+' cost '+cost);
 }
});

test('requests outside the fixed envelope are rejected before any market read',()=>{
 const bad=[
  [{...REQUEST,budget_usdt:'5.01'},/okx_request_budget_out_of_bounds/],
  [{...REQUEST,budget_usdt:'0'},/okx_request_budget_out_of_bounds/],
  [{...REQUEST,budget_usdt:5},/invalid_decimal/],
  [{...REQUEST,instId:'ETH-BTC'},/okx_request_instrument_forbidden/],
  [{...REQUEST,instId:'ETH-USDT-SWAP'},/okx_request_instrument_forbidden/],
  [{...REQUEST,instId:'eth-usdt'},/okx_request_instrument_forbidden/],
  [{...REQUEST,order_round:'x'},/okx_request_order_round_invalid/],
  [{...REQUEST,leverage:'3'},/okx_request_top_keys_invalid/],
  [{...REQUEST,ordType:'market'},/okx_request_top_keys_invalid/],
  [{...REQUEST,buy:{px:'2995',tgtCcy:'quote_ccy'}},/okx_request_buy_keys_invalid/],
  [{...REQUEST,sell:{px:'3100',ordType:'market'}},/okx_request_sell_keys_invalid/],
  [JSON.parse('{"__proto__":{},"order_round":"XAI-1","instId":"ETH-USDT","budget_usdt":"5","buy":{"px":"1"}}'),/okx_request_top_keys_invalid/],
  [null,/okx_request_top_keys_invalid/],
  [[],/okx_request_top_keys_invalid/]
 ];
 for(const [input,re] of bad)assert.throws(()=>parseRequest(input),re);
 assert.equal(LIMITS.max_budget_usdt,'5');
});

test('price, size, instrument and fee guards fail closed',()=>{
 const cases=[
  ['off tick buy',{...REQUEST,buy:{px:'2995.005'}},MARKET,/okx_buy_px_not_on_tick/],
  ['buy above ask+50bps',{...REQUEST,buy:{px:'3016'}},MARKET,/okx_buy_px_outside_band/],
  ['buy far below bid',{...REQUEST,buy:{px:'2849.99'}},MARKET,/okx_buy_px_outside_band/],
  ['buy above exchange limit',REQUEST,{...MARKET,priceLimit:{...PRICE_LIMIT,buyLmt:'2990'}},/okx_buy_px_above_exchange_limit/],
  ['off tick sell',{...REQUEST,sell:{px:'3100.001'}},MARKET,/okx_sell_px_not_on_tick/],
  ['sell below bid-50bps',{...REQUEST,sell:{px:'2980'}},MARKET,/okx_sell_px_outside_band/],
  ['sell far above ask',{...REQUEST,sell:{px:'3151'}},MARKET,/okx_sell_px_outside_band/],
  ['sell below exchange limit',REQUEST,{...MARKET,priceLimit:{...PRICE_LIMIT,sellLmt:'3200'}},/okx_sell_px_below_exchange_limit/],
  ['buy below min size',{...REQUEST,budget_usdt:'0.1'},MARKET,/okx_buy_below_min_size/],
  ['sell below min size after fee trim',{...REQUEST,budget_usdt:'0.31'},MARKET,/okx_sell_below_min_size/],
  ['instrument suspended',REQUEST,{...MARKET,instrument:{...INSTRUMENT,state:'suspend'}},/okx_instrument_not_live_spot_usdt/],
  ['derivative instrument type',REQUEST,{...MARKET,instrument:{...INSTRUMENT,instType:'SWAP'}},/okx_instrument_not_live_spot_usdt/],
  ['non-USDT quote',REQUEST,{...MARKET,instrument:{...INSTRUMENT,quoteCcy:'BTC'}},/okx_instrument_not_live_spot_usdt/],
  ['ticker for another pair',REQUEST,{...MARKET,ticker:{...TICKER,instId:'BTC-USDT'}},/okx_instrument_not_live_spot_usdt/],
  ['crossed book',REQUEST,{...MARKET,ticker:{...TICKER,bidPx:'3001',askPx:'3000'}},/okx_market_invalid/],
  ['fee above 0.5%',REQUEST,{...MARKET,fee:{taker:'-0.006'}},/okx_fee_exceeds_bound_or_unverified/],
  ['fee missing',REQUEST,{...MARKET,fee:undefined},/okx_fee_exceeds_bound_or_unverified/],
  ['fee garbage',REQUEST,{...MARKET,fee:{taker:'abc'}},/okx_fee_exceeds_bound_or_unverified/]
 ];
 for(const [name,req,market,re] of cases)assert.throws(()=>buildLimitPlan(req,market),re,name);
 // A disabled exchange band does not constrain the price, but the local bands still do.
 assert.doesNotThrow(()=>buildLimitPlan(REQUEST,{...MARKET,priceLimit:{...PRICE_LIMIT,enabled:false,buyLmt:'1'}}));
});

test('every order must be exactly a USDT cash limit order with the seven allowed fields',()=>{
 const ok={instId:'ETH-USDT',tdMode:'cash',side:'buy',ordType:'limit',px:'2995',sz:'0.00165',clOrdId:xaiClientOrderId('XAI-1','buy')};
 assert.equal(assertOrderShape(ok),ok);
 const bad=[
  {...ok,ordType:'market'},{...ok,ordType:'ioc'},{...ok,ordType:'post_only'},{...ok,ordType:'limit '},
  {...ok,tdMode:'cross'},{...ok,tdMode:'isolated'},{...ok,side:'long'},{...ok,instId:'ETH-BTC'},{...ok,instId:'ETH-USDT-SWAP'},
  {...ok,tgtCcy:'quote_ccy'},{...ok,reduceOnly:true},{...ok,tpTriggerPx:'1'},{...ok,ccy:'USDT'},{...ok,posSide:'long'},{...ok,lever:'5'},
  {...ok,clOrdId:'manual-1'},{...ok,clOrdId:'LZ'+'0'.repeat(28)},{...ok,sz:1},{...ok,px:undefined},null,'order'
 ];
 for(const order of bad)assert.throws(()=>assertOrderShape(order),/okx_order_shape_forbidden/);
 const noClient={...ok};delete noClient.clOrdId;
 assert.throws(()=>assertOrderShape(noClient),/okx_order_shape_forbidden/);
});

test('plan bounds allow one buy and at most one sell on one pair, and nothing else',()=>{
 const plan=buildLimitPlan(REQUEST,MARKET),[buy,sell]=plan.orders;
 assert.equal(assertPlanBounds(plan),plan);
 const clone=o=>JSON.parse(JSON.stringify(o));
 const twoBuys=clone(plan);twoBuys.orders=[buy,buy];
 const twoSells=clone(plan);twoSells.orders=[buy,sell,sell];
 const sellOnly=clone(plan);sellOnly.orders=[sell];
 const threeLegs=clone(plan);threeLegs.orders=[buy,sell,buy];
 for(const p of [twoBuys,twoSells,sellOnly,threeLegs])assert.throws(()=>assertPlanBounds(p),/okx_plan_order_count_forbidden/);
 const mixed=clone(plan);mixed.orders[1].request.instId='BTC-USDT';
 assert.throws(()=>assertPlanBounds(mixed),/okx_plan_mixed_instruments/);
 const over=clone(plan);over.orders[0].notional_usdt='5.01';
 assert.throws(()=>assertPlanBounds(over),/okx_plan_exceeds_budget/);
 const overBudget=clone(plan);overBudget.budget_usdt='4';
 assert.throws(()=>assertPlanBounds(overBudget),/okx_plan_exceeds_budget/);
});

// ------------------------------------------------------------------ dry run
test('dry run reads, plans and reports without any write',async()=>{
 const f=fakeClient(),r=await dryRun(f.client,REQUEST,{expectedHash:EXPECTED});
 assert.equal(r.precheck.pass,true);assert.equal(r.plan.orders.length,2);assert.equal(r.plan_error,null);
 assert.equal(r.ready_for_live_review,true);assert.equal(r.orders_submitted,0);assert.equal(r.live_submission,LIVE_SUBMISSION);
 assert.equal(f.calls.every(c=>c.startsWith('GET ')),true);
 assert.equal(f.calls.some(c=>/trade\/order\b|transfer|withdraw|deposit|asset\//.test(c)),false);
});

test('a blocked account never becomes ready even when the plan is valid',async()=>{
 const r=await dryRun(fakeClient({pending:OK([{instId:'ETH-USDT',side:'buy',ordType:'limit',px:'1',sz:'1',state:'live'}])}).client,REQUEST,{expectedHash:EXPECTED});
 assert.equal(r.precheck.pass,false);assert.notEqual(r.plan,null);assert.equal(r.ready_for_live_review,false);
 const wrongHash=await dryRun(fakeClient().client,REQUEST);
 assert.equal(wrongHash.ready_for_live_review,false);
});

test('plan failures are reported as codes; unexpected text is never echoed',async()=>{
 const outside=await dryRun(fakeClient().client,{...REQUEST,buy:{px:'3016'}},{expectedHash:EXPECTED});
 assert.equal(outside.plan,null);assert.equal(outside.plan_error,'okx_buy_px_outside_band');assert.equal(outside.ready_for_live_review,false);
 assert.equal((await dryRun(fakeClient().client,{...REQUEST,leverage:'3'},{expectedHash:EXPECTED})).plan_error,'okx_request_top_keys_invalid');
 assert.equal((await dryRun(fakeClient({ticker:FAIL('51001')}).client,REQUEST,{expectedHash:EXPECTED})).plan_error,'okx_ticker_read_failed');
 const leaky=await dryRun(fakeClient({tickerThrows:'boom with SECRET-VALUE inside'}).client,REQUEST,{expectedHash:EXPECTED});
 assert.equal(leaky.plan_error,'plan_error_unclassified');assert.equal(JSON.stringify(leaky).includes('SECRET-VALUE'),false);
});

// ------------------------------------------------------------------ affordability
// GPT-PR1058-MERGE-20261214-01 / Codex P2: the plan is sized from the request budget,
// so readiness must compare the account's REAL available USDT with the planned spend.
const withBalance=avail=>fakeClient({balance:OK([{details:[{ccy:'USDT',availBal:avail,eq:avail}]}])}).client;
const REQUIRED='4.94669175'; // buy 4.94175 + 0.1% taker reserve 0.00494175 for REQUEST

test('available USDT below the planned spend fails closed; the request budget is not a balance',async()=>{
 for(const avail of ['0.1','1','4.94','4.9466']){
  const r=await dryRun(withBalance(avail),REQUEST,{expectedHash:EXPECTED});
  assert.equal(r.precheck.pass,false,avail);
  assert.deepEqual(r.precheck.blockers,['usdt_covers_planned_spend'],avail);
  assert.equal(r.precheck.status,'precheck_blocked',avail);
  assert.equal(r.plan,null,avail);
  assert.equal(r.plan_error,'usdt_available_below_planned_spend',avail);
  assert.equal(r.ready_for_live_review,false,avail);
  assert.equal(r.orders_submitted,0);
 }
 const r=await dryRun(withBalance('0.1'),REQUEST,{expectedHash:EXPECTED});
 assert.equal(r.precheck.balance.usdt_available,'0.1');
 assert.deepEqual(r.precheck.balance.planned,{buy_cost_usdt:'4.94175',fee_reserve_usdt:'0.00494175',required_usdt:REQUIRED,shortfall_usdt:'4.84669175'});
 assert.deepEqual(r.precheck.checks.find(c=>c.id==='usdt_covers_planned_spend'),{id:'usdt_covers_planned_spend',pass:false,blocking:true});
 assert.equal(JSON.stringify(r).includes(UID),false);
});

test('the funding boundary is exact to 1e-12 and includes the fee reserve',async()=>{
 const exact=await dryRun(withBalance('4.946691750000'),REQUEST,{expectedHash:EXPECTED});
 assert.equal(exact.precheck.pass,true);assert.equal(exact.ready_for_live_review,true);assert.equal(exact.plan.orders.length,2);
 assert.equal(exact.precheck.balance.planned.required_usdt,REQUIRED);assert.equal(exact.precheck.balance.planned.shortfall_usdt,'0');
 const short=await dryRun(withBalance('4.946691749999'),REQUEST,{expectedHash:EXPECTED});
 assert.equal(short.ready_for_live_review,false);assert.equal(short.plan,null);assert.equal(short.precheck.balance.planned.shortfall_usdt,'0.000000000001');
 const costOnly=await dryRun(withBalance('4.94175'),REQUEST,{expectedHash:EXPECTED});
 assert.equal(costOnly.ready_for_live_review,false,'buy cost alone, without the fee reserve, is not enough');
});

test('the requirement follows the planned spend, not a fixed 5 USDT, and the sell leg adds nothing',async()=>{
 const small={...REQUEST,budget_usdt:'1',sell:undefined};
 assert.equal((await dryRun(withBalance('1'),small,{expectedHash:EXPECTED})).ready_for_live_review,true);
 assert.equal((await dryRun(withBalance('0.9'),small,{expectedHash:EXPECTED})).ready_for_live_review,false);
 const withSell=await dryRun(withBalance(REQUIRED),REQUEST,{expectedHash:EXPECTED});
 const buyOnly=await dryRun(withBalance(REQUIRED),{...REQUEST,sell:undefined},{expectedHash:EXPECTED});
 assert.equal(withSell.precheck.balance.planned.required_usdt,buyOnly.precheck.balance.planned.required_usdt);
 assert.equal(withSell.ready_for_live_review&&buyOnly.ready_for_live_review,true);
});

test('fee reserve rounds up, uses the absolute rate, and an unknown balance fails closed',()=>{
 const plan=rate=>({taker_fee_rate:rate,orders:[{role:'buy',notional_usdt:'0.000000000001'}]});
 const base={checks:[],blockers:[],pass:true,status:'precheck_pass',balance:{usdt_available:'1',usdt_equity:'1',covers_max_budget:false}};
 for(const rate of ['-0.001','0.001','+0.001']){
  const a=assessAffordability(base,plan(rate));
  assert.deepEqual(a.precheck.balance.planned,{buy_cost_usdt:'0.000000000001',fee_reserve_usdt:'0.000000000001',required_usdt:'0.000000000002',shortfall_usdt:'0'},rate);
  assert.equal(a.covered,true);
 }
 const unknown=assessAffordability({...base,balance:null},plan('-0.001'));
 assert.equal(unknown.covered,false);assert.equal(unknown.precheck.pass,false);assert.deepEqual(unknown.precheck.blockers,['usdt_covers_planned_spend']);
 assert.throws(()=>assessAffordability(base,{taker_fee_rate:'-0.001',orders:[]}),/okx_afford_no_buy_leg/);
 const earlier={...base,status:'okx_pending_rejected',checks:[{id:'pending_orders_readable',pass:false,blocking:true}],blockers:['pending_orders_readable']};
 assert.equal(assessAffordability(earlier,plan('-0.001')).precheck.status,'okx_pending_rejected');
});

test('an earlier read failure keeps its own status and never becomes ready',async()=>{
 const r=await dryRun(fakeClient({pending:FAIL('50011')}).client,REQUEST,{expectedHash:EXPECTED});
 assert.equal(r.precheck.status,'okx_pending_rejected');assert.equal(r.ready_for_live_review,false);
 assert.ok(r.precheck.blockers.includes('pending_orders_readable'));
 const noBalance=await dryRun(fakeClient({balance:FAIL('50011')}).client,REQUEST,{expectedHash:EXPECTED});
 assert.equal(noBalance.precheck.status,'okx_balance_rejected');assert.equal(noBalance.ready_for_live_review,false);assert.equal(noBalance.precheck.balance,null);
});

// ------------------------------------------------------------------ secrets
test('the receipt guard blocks credential values in any leaf or substring',()=>{
 const secrets=['KEY-VALUE-123456','SECRET-VALUE-123456','pw9'];
 assert.throws(()=>assertNoSecrets({a:{b:'KEY-VALUE-123456'}},secrets),/secret_leak_blocked/);
 assert.throws(()=>assertNoSecrets({a:['x','prefix SECRET-VALUE-123456 suffix']},secrets),/secret_leak_blocked/);
 assert.throws(()=>assertNoSecrets({a:'pw9'},secrets),/secret_leak_blocked/);
 const clean={status:'precheck_pass',note:'pw9x is fine as a substring of a short value'};
 assert.equal(assertNoSecrets(clean,secrets),clean);
 assert.equal(assertNoSecrets({a:'anything'},[undefined,'',null]).a,'anything');
});

// ------------------------------------------------------------------ receipt + CLI
const baseReceipt=()=>({
 schema:'okx-xai-execution-receipt-v1',phase:'dryrun',at:new Date().toISOString(),run:{id:null,attempt:null,sha:null,event:null},
 credential_source:'OKX_API_*',secrets_present:{key:true,secret:true,passphrase:true},status:'dry_run_ready_for_live_review',
 execution_outcome:'dry_run_not_submitted',orders_submitted:0,paid:false,trade_executed:false,tx_hash:null,live_submission:LIVE_SUBMISSION,
 precheck:null,plan:null,plan_error:null,ready_for_live_review:false,error_code:null
});

test('a real dry-run result fits the receipt schema, and live-money fields cannot be flipped',async()=>{
 const r=await dryRun(fakeClient().client,REQUEST,{expectedHash:EXPECTED});
 const receipt={...baseReceipt(),precheck:r.precheck,plan:r.plan,ready_for_live_review:r.ready_for_live_review};
 assert.equal(validate(receipt),true,JSON.stringify(validate.errors));
 const rejected=await dryRun(fakeClient().client,{...REQUEST,buy:{px:'3016'}},{expectedHash:EXPECTED});
 assert.equal(validate({...baseReceipt(),status:'dry_run_plan_rejected',precheck:rejected.precheck,plan:null,plan_error:rejected.plan_error}),true);
 const mutations=[
  r=>r.orders_submitted=1,r=>r.paid=true,r=>r.trade_executed=true,r=>r.tx_hash='0xabc',r=>r.live_submission='enabled',
  r=>r.credential_source='OKX_KEY=abc',r=>r.status='submitted',r=>r.extra='x',r=>delete r.live_submission,
  r=>r.plan.orders[0].request.ordType='market',r=>r.plan.orders[0].request.tgtCcy='quote_ccy',r=>r.plan.orders.push(r.plan.orders[0]),
  r=>r.plan.instId='BTC-USDT-SWAP',r=>r.error_code='has spaces and secrets'
 ];
 for(const mutate of mutations){
  const copy=JSON.parse(JSON.stringify(receipt));mutate(copy);
  assert.equal(validate(copy),false,mutate.toString());
 }
});

function runCli(args,env){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'okx-xai-'));
 const result=spawnSync(process.execPath,[path.join(root,'scripts/okx-xai-subaccount.mjs'),...args,'--out',tmp],{cwd:root,env:{PATH:process.env.PATH,...env},encoding:'utf8',timeout:30000});
 const file=fs.readdirSync(tmp)[0];
 return {result,tmp,file,text:file?fs.readFileSync(path.join(tmp,file),'utf8'):null};
}

test('CLI without credentials writes a schema-valid blocked receipt and makes no network call',()=>{
 const {result,text}=runCli(['--phase','precheck'],{});
 assert.equal(result.status,0,result.stderr);
 const receipt=JSON.parse(text);
 assert.equal(receipt.status,'missing_secret_triplet');assert.equal(receipt.orders_submitted,0);assert.deepEqual(receipt.secrets_present,{key:false,secret:false,passphrase:false});
 assert.equal(validate(receipt),true,JSON.stringify(validate.errors));
 assert.equal(JSON.parse(result.stdout.trim()).status,'missing_secret_triplet');
});

test('CLI keeps credential values out of the receipt, stdout and stderr',()=>{
 const env={OKX_API_KEY:'KEY-VALUE-123456',OKX_API_SECRET:'SECRET-VALUE-123456',OKX_API_PASSPHRASE:'PASS-VALUE-123456'};
 // dryrun without a request file fails before any network call, after credentials were loaded.
 const {result,text}=runCli(['--phase','dryrun'],env);
 assert.equal(result.status,0,result.stderr);
 const receipt=JSON.parse(text);
 assert.equal(receipt.status,'okx_read_failed');assert.equal(receipt.error_code,'okx_xai_request_file_required');
 assert.equal(receipt.credential_source,'OKX_API_*');assert.deepEqual(receipt.secrets_present,{key:true,secret:true,passphrase:true});
 assert.equal(validate(receipt),true,JSON.stringify(validate.errors));
 for(const v of Object.values(env))for(const out of [text,result.stdout,result.stderr])assert.equal(out.includes(v),false);
});

test('an under-funded dry run produces a schema-valid, non-ready receipt',async()=>{
 const r=await dryRun(withBalance('0.1'),REQUEST,{expectedHash:EXPECTED});
 const receipt={...baseReceipt(),status:'dry_run_plan_rejected',precheck:r.precheck,plan:null,plan_error:r.plan_error,ready_for_live_review:r.ready_for_live_review};
 assert.equal(validate(receipt),true,JSON.stringify(validate.errors));
 assert.equal(receipt.ready_for_live_review,false);assert.equal(receipt.orders_submitted,0);assert.equal(receipt.trade_executed,false);assert.equal(receipt.tx_hash,null);
});

test('CLI rejects an unknown phase',()=>{
 const {result}=runCli(['--phase','execute'],{});
 assert.notEqual(result.status,0);assert.match(result.stderr,/okx_xai_phase_invalid/);
});
