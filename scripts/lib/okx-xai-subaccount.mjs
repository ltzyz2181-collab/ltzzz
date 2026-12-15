// OKX xAI sub-account executor interface (issue #1057): read-only precheck plus a
// limit buy/sell planner that only ever DRY-RUNS.
//
// Safety model
//  - Transport is GET-only. assertReadOnlyExchange (PR268) rejects every non-GET
//    method before any HMAC or IO, so no order can be submitted from here.
//  - Only an explicit allowlist of read paths can be requested.
//  - Orders are validated and sized, never sent. Live submission is out of scope
//    until the owner changes the PR268 guard on purpose.
//  - Secrets are read from the environment only and are never written to output.
import crypto from 'node:crypto';
import {assertReadOnlyExchange} from '../../lib/financial-exit-guard.js';
import {raw,decimal} from './funded-invest-runtime.mjs';

export const ORIGIN='https://www.okx.com';
// Hash required by GPT in #1057: first 16 hex of sha256(OKX uid).
export const REQUIRED_ACCOUNT_HASH='dc5657b650a7580e';
export const LIVE_SUBMISSION='disabled_by_pr268_exchange_write_guard';
export const LIMITS=Object.freeze({
 max_budget_usdt:'5',max_buy_orders:1,max_sell_orders:1,
 fee_reserve_bps:100,        // budget headroom for fees; also trims the sell size (spot buy fees are paid in base coin)
 buy_above_ask_bps:50,       // a buy may not be priced more than 0.5% above the best ask
 sell_below_bid_bps:50,      // a sell may not be priced more than 0.5% below the best bid
 far_side_bps:500,           // fat-finger guard on the passive side
 max_taker_fee_raw:5000000000n // 0.5% at 1e12 scale
});
const D=12,S=10n**12n,SYMBOL=/^[A-Z0-9]{2,10}-USDT$/,SYM='[A-Z0-9]{2,10}-USDT';

export function xaiCredentials(env=process.env){
 const dedicated={key:env.OKX_XAI_API_KEY,secret:env.OKX_XAI_API_SECRET,pass:env.OKX_XAI_API_PASSPHRASE};
 if(dedicated.key&&dedicated.secret&&dedicated.pass)return {...dedicated,source:'OKX_XAI_*'};
 return {key:env.OKX_API_KEY,secret:env.OKX_API_SECRET||env.OKX_SECRET_KEY,pass:env.OKX_API_PASSPHRASE||env.OKX_PASSPHRASE,source:'OKX_API_*'};
}

const PRIVATE_READS=[
 /^\/api\/v5\/account\/config$/,
 /^\/api\/v5\/account\/balance\?ccy=USDT$/,
 /^\/api\/v5\/trade\/orders-pending\?instType=SPOT$/,
 new RegExp('^/api/v5/account/trade-fee\\?instType=SPOT&instId='+SYM+'$')
];
const PUBLIC_READS=[
 new RegExp('^/api/v5/public/instruments\\?instType=SPOT&instId='+SYM+'$'),
 new RegExp('^/api/v5/market/ticker\\?instId='+SYM+'$'),
 new RegExp('^/api/v5/public/price-limit\\?instId='+SYM+'$')
];

export function okxReadClient(credentials,{fetcher=fetch,now=()=>new Date().toISOString()}={}){
 return async(method,path,{publicRead=false}={})=>{
  assertReadOnlyExchange(method);
  if(!(publicRead?PUBLIC_READS:PRIVATE_READS).some(re=>re.test(path)))throw Error('okx_xai_endpoint_not_allowed');
  const headers={'Content-Type':'application/json'};
  if(!publicRead){
   if(!credentials?.key||!credentials.secret||!credentials.pass)throw Error('okx_missing_secret_triplet');
   const timestamp=now();
   Object.assign(headers,{
    'OK-ACCESS-KEY':credentials.key,'OK-ACCESS-PASSPHRASE':credentials.pass,'OK-ACCESS-TIMESTAMP':timestamp,
    'OK-ACCESS-SIGN':crypto.createHmac('sha256',credentials.secret).update(timestamp+method+path).digest('base64')
   });
  }
  let response;
  try{response=await fetcher(ORIGIN+path,{method,headers,redirect:'error',signal:AbortSignal.timeout(20000)});}
  catch{throw Error('okx_read_transport_failed');}
  let result;
  try{result=await response.json();}catch{throw Error('okx_non_json_http_'+response.status);}
  return {http:response.status,code:String(result.code??''),msg:String(result.msg||'').slice(0,160),data:Array.isArray(result.data)?result.data:[],ok:response.ok&&result.code==='0'};
 };
}

export function accountHash(uid){return crypto.createHash('sha256').update(String(uid||'unknown')).digest('hex').slice(0,16);}
export function mask(value){const s=String(value??'');if(!s)return null;return s.length<=6?'*'.repeat(s.length):s.slice(0,3)+'…'+s.slice(-3);}
// OKX can return more than 12 decimals; truncate rather than fail on harmless precision.
const trim12=s=>String(s??'').replace(/^(\d+\.\d{12})\d+$/,'$1');
const dec=s=>raw(trim12(s||'0'),D);

// ---------------------------------------------------------------- precheck
export async function precheckSubaccount(client,{expectedHash=REQUIRED_ACCOUNT_HASH}={}){
 const out={schema:'okx-xai-precheck-v1',orders_submitted:0,pass:false,status:'precheck_blocked',account:null,permissions:null,balance:null,pending_orders:null,checks:[],blockers:[]};
 const checks=out.checks,add=(id,pass,blocking=true)=>checks.push({id,pass:Boolean(pass),blocking});
 const done=status=>{out.blockers=checks.filter(c=>c.blocking&&!c.pass).map(c=>c.id);out.pass=out.blockers.length===0;out.status=status||(out.pass?'precheck_pass':'precheck_blocked');return out;};

 const config=await client('GET','/api/v5/account/config');
 add('config_readable',config.ok);
 if(!config.ok)return {...done('okx_config_rejected'),http:config.http,code:config.code,okx_msg:config.msg};
 const acct=config.data[0]||{};
 const perms=String(acct.perm||'').split(',').map(s=>s.trim()).filter(Boolean);
 const hash=accountHash(acct.uid);
 const isSub=Boolean(acct.uid)&&Boolean(acct.mainUid)&&String(acct.uid)!==String(acct.mainUid);
 out.account={uid_masked:mask(acct.uid),main_uid_masked:mask(acct.mainUid),label_masked:mask(acct.label),hash,expected_hash:expectedHash,hash_matches:hash===expectedHash,account_type:acct.type??null,is_subaccount:isSub};
 out.permissions={reported:perms,trade:perms.includes('trade'),withdraw:perms.includes('withdraw')};
 add('account_hash_matches_required',hash===expectedHash);
 add('account_is_subaccount',isSub);
 add('trade_permission_present',perms.includes('trade'));
 add('withdraw_permission_absent',!perms.includes('withdraw'));
 // Wrong or non-sub account: stop before any balance/order read so its data never reaches the receipt artifact.
 if(hash!==expectedHash||!isSub)return done();

 const balance=await client('GET','/api/v5/account/balance?ccy=USDT');
 add('balance_readable',balance.ok);
 if(!balance.ok)return {...done('okx_balance_rejected'),http:balance.http,code:balance.code,okx_msg:balance.msg};
 const row=(balance.data[0]?.details||[]).find(x=>x.ccy==='USDT');
 let avail;
 try{avail=dec(row?.availBal);}catch{add('balance_parseable',false);return done('okx_balance_unparseable');}
 const eq=(()=>{try{return dec(row?.eq);}catch{return 0n;}})();
 out.balance={usdt_available:decimal(avail,D),usdt_equity:decimal(eq,D),covers_max_budget:avail>=raw(LIMITS.max_budget_usdt,D)};
 add('usdt_available_positive',avail>0n);
 add('usdt_covers_max_budget',avail>=raw(LIMITS.max_budget_usdt,D),false); // informational: the plan can use less

 const pending=await client('GET','/api/v5/trade/orders-pending?instType=SPOT');
 add('pending_orders_readable',pending.ok);
 if(!pending.ok)return {...done('okx_pending_rejected'),http:pending.http,code:pending.code,okx_msg:pending.msg};
 out.pending_orders={count:pending.data.length,orders:pending.data.slice(0,20).map(o=>({instId:o.instId,side:o.side,ordType:o.ordType,px:o.px,sz:o.sz,state:o.state}))};
 add('no_pending_spot_orders',pending.data.length===0);
 return done();
}

// ---------------------------------------------------------------- planner
const OWN=(o,keys,name)=>{if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!keys.includes(k)))throw Error('okx_request_'+name+'_keys_invalid');};

export function parseRequest(input){
 OWN(input,['order_round','instId','budget_usdt','buy','sell'],'top');
 if(!/^[A-Za-z0-9_-]{3,40}$/.test(input.order_round||''))throw Error('okx_request_order_round_invalid');
 if(!SYMBOL.test(input.instId||''))throw Error('okx_request_instrument_forbidden');
 OWN(input.buy,['px'],'buy');
 if(input.sell!=null)OWN(input.sell,['px'],'sell');
 const budget=raw(input.budget_usdt,D);
 if(budget<=0n||budget>raw(LIMITS.max_budget_usdt,D))throw Error('okx_request_budget_out_of_bounds');
 return {order_round:input.order_round,instId:input.instId,budget_usdt:input.budget_usdt,buy:{px:input.buy.px},sell:input.sell?{px:input.sell.px}:null};
}

const ORDER_KEYS=['instId','tdMode','side','ordType','px','sz','clOrdId'];
export function assertOrderShape(o){
 if(!o||typeof o!=='object'||Object.keys(o).length!==ORDER_KEYS.length||ORDER_KEYS.some(k=>typeof o[k]!=='string'))throw Error('okx_order_shape_forbidden');
 if(!SYMBOL.test(o.instId)||o.tdMode!=='cash'||o.ordType!=='limit'||!['buy','sell'].includes(o.side)||!/^lz[0-9a-f]{28}$/.test(o.clOrdId))throw Error('okx_order_shape_forbidden');
 raw(o.px,D);raw(o.sz,D);
 return o;
}
export function xaiClientOrderId(round,role){return 'lz'+crypto.createHash('sha256').update(round+'|xai|'+role).digest('hex').slice(0,28);}

export function assertPlanBounds(plan){
 const buys=plan.orders.filter(o=>o.role==='buy'),sells=plan.orders.filter(o=>o.role==='sell');
 if(buys.length!==LIMITS.max_buy_orders||sells.length>LIMITS.max_sell_orders||plan.orders.length!==buys.length+sells.length)throw Error('okx_plan_order_count_forbidden');
 for(const o of plan.orders){assertOrderShape(o.request);if(o.request.instId!==plan.instId)throw Error('okx_plan_mixed_instruments');}
 if(raw(buys[0].notional_usdt,D)>raw(LIMITS.max_budget_usdt,D)||raw(buys[0].notional_usdt,D)>raw(plan.budget_usdt,D))throw Error('okx_plan_exceeds_budget');
 return plan;
}

export function buildLimitPlan(input,{instrument,ticker,priceLimit,fee}){
 const req=parseRequest(input),id=req.instId;
 if(instrument?.instId!==id||instrument.instType!=='SPOT'||instrument.state!=='live'||instrument.quoteCcy!=='USDT'||ticker?.instId!==id)throw Error('okx_instrument_not_live_spot_usdt');
 const tick=raw(trim12(instrument.tickSz),D),lot=raw(trim12(instrument.lotSz),D),min=raw(trim12(instrument.minSz),D),bid=raw(trim12(ticker.bidPx),D),ask=raw(trim12(ticker.askPx),D);
 if(tick<=0n||lot<=0n||min<=0n||bid<=0n||ask<=0n||bid>ask)throw Error('okx_market_invalid');
 const taker=fee?.taker;
 if(typeof taker!=='string'||!/^[-+]?0(?:\.\d{1,12})?$/.test(taker)||raw(taker.replace(/^[-+]/,''),D)>LIMITS.max_taker_fee_raw)throw Error('okx_fee_exceeds_bound_or_unverified');

 const budget=raw(req.budget_usdt,D);
 const bpx=raw(req.buy.px,D);
 if(bpx<=0n||bpx%tick!==0n)throw Error('okx_buy_px_not_on_tick');
 if(bpx>ask*BigInt(10000+LIMITS.buy_above_ask_bps)/10000n||bpx<bid*BigInt(10000-LIMITS.far_side_bps)/10000n)throw Error('okx_buy_px_outside_band');
 if(priceLimit?.enabled===true&&priceLimit.buyLmt&&bpx>dec(priceLimit.buyLmt))throw Error('okx_buy_px_above_exchange_limit');
 const usable=budget*BigInt(10000-LIMITS.fee_reserve_bps)/10000n;
 const qty=(usable*S/bpx)/lot*lot;
 if(qty<min)throw Error('okx_buy_below_min_size');
 const cost=qty*bpx/S;
 if(cost>budget)throw Error('okx_buy_cost_exceeds_budget');

 const orders=[{role:'buy',sequence:'first',notional_usdt:decimal(cost,D),request:{instId:id,tdMode:'cash',side:'buy',ordType:'limit',px:decimal(bpx,D),sz:decimal(qty,D),clOrdId:xaiClientOrderId(req.order_round,'buy')}}];
 if(req.sell){
  const spx=raw(req.sell.px,D);
  if(spx<=0n||spx%tick!==0n)throw Error('okx_sell_px_not_on_tick');
  if(spx<bid*BigInt(10000-LIMITS.sell_below_bid_bps)/10000n||spx>ask*BigInt(10000+LIMITS.far_side_bps)/10000n)throw Error('okx_sell_px_outside_band');
  if(priceLimit?.enabled===true&&priceLimit.sellLmt&&spx<dec(priceLimit.sellLmt))throw Error('okx_sell_px_below_exchange_limit');
  const sellQty=(qty*BigInt(10000-LIMITS.fee_reserve_bps)/10000n)/lot*lot;
  if(sellQty<min)throw Error('okx_sell_below_min_size');
  orders.push({role:'sell',sequence:'after_buy_filled',sz_is_maximum:true,notional_usdt:decimal(sellQty*spx/S,D),request:{instId:id,tdMode:'cash',side:'sell',ordType:'limit',px:decimal(spx,D),sz:decimal(sellQty,D),clOrdId:xaiClientOrderId(req.order_round,'sell')}});
 }
 return assertPlanBounds({order_round:req.order_round,instId:id,tdMode:'cash',budget_usdt:req.budget_usdt,taker_fee_rate:taker,orders});
}

const safeCode=e=>/^[a-z0-9_:.-]{1,80}$/i.test(String(e?.message||''))?e.message:'plan_error_unclassified';

// The plan is sized from the request budget, never from the account. Readiness
// therefore also needs the REAL available USDT to cover the planned buy cost plus
// a taker-fee reserve (rounded up). An unknown balance fails closed. The sell leg
// is funded by the coin the buy acquires, so it adds nothing to the requirement.
export function assessAffordability(precheck,plan){
 const buy=plan?.orders?.find(o=>o.role==='buy');
 if(!buy)throw Error('okx_afford_no_buy_leg');
 const cost=raw(buy.notional_usdt,D);
 const feeRate=raw(String(plan.taker_fee_rate).replace(/^[-+]/,''),D);
 const reserve=(cost*feeRate+S-1n)/S;
 const required=cost+reserve;
 const known=typeof precheck?.balance?.usdt_available==='string';
 const available=known?raw(precheck.balance.usdt_available,D):0n;
 const covered=known&&available>=required;
 const planned={buy_cost_usdt:decimal(cost,D),fee_reserve_usdt:decimal(reserve,D),required_usdt:decimal(required,D),shortfall_usdt:decimal(covered?0n:required-available,D)};
 const checks=[...precheck.checks.filter(c=>c.id!=='usdt_covers_planned_spend'),{id:'usdt_covers_planned_spend',pass:covered,blocking:true}];
 const blockers=checks.filter(c=>c.blocking&&!c.pass).map(c=>c.id);
 const status=blockers.length===0?'precheck_pass':(precheck.status==='precheck_pass'?'precheck_blocked':precheck.status);
 return {covered,precheck:{...precheck,checks,blockers,pass:blockers.length===0,status,balance:known?{...precheck.balance,planned}:precheck.balance}};
}

// Read everything needed, build the plan, and report. Never submits anything.
export async function dryRun(client,request,{expectedHash=REQUIRED_ACCOUNT_HASH}={}){
 const precheck=await precheckSubaccount(client,{expectedHash});
 let plan=null,planError=null,checked=precheck;
 try{
  const req=parseRequest(request),id=req.instId,pub={publicRead:true};
  const [inst,tick,lim,fee]=await Promise.all([
   client('GET','/api/v5/public/instruments?instType=SPOT&instId='+id,pub),
   client('GET','/api/v5/market/ticker?instId='+id,pub),
   client('GET','/api/v5/public/price-limit?instId='+id,pub),
   client('GET','/api/v5/account/trade-fee?instType=SPOT&instId='+id)
  ]);
  for(const [name,r] of [['instrument',inst],['ticker',tick],['price_limit',lim],['trade_fee',fee]])if(!r.ok)throw Error('okx_'+name+'_read_failed');
  plan=buildLimitPlan(request,{instrument:inst.data[0],ticker:tick.data[0],priceLimit:lim.data[0],fee:fee.data[0]});
 }catch(error){planError=safeCode(error);}
 if(plan&&precheck.balance){
  const affordable=assessAffordability(precheck,plan);
  checked=affordable.precheck;
  if(!affordable.covered){plan=null;planError='usdt_available_below_planned_spend';}
 }
 return {precheck:checked,plan,plan_error:planError,ready_for_live_review:checked.pass&&plan!==null,live_submission:LIVE_SUBMISSION,orders_submitted:0};
}

// Fail closed if any credential value reaches an output object.
export function assertNoSecrets(value,secrets){
 const wanted=secrets.filter(Boolean).map(String);
 const text=JSON.stringify(value);
 const leaves=[];(function walk(x){if(typeof x==='string')leaves.push(x);else if(x&&typeof x==='object')Object.values(x).forEach(walk);})(value);
 for(const s of wanted)if(leaves.includes(s)||(s.length>=6&&text.includes(s)))throw Error('secret_leak_blocked');
 return value;
}
