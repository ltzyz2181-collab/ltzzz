// ONE-TIME owner-authorized spot sell: BTC -> USDT on the sub-account ltzzzwep3ops (2026-12-16).
//
// This is NOT a general order interface and does NOT touch the PR268 guard in
// lib/financial-exit-guard.js (that file is unchanged and still rejects every
// non-GET for the rest of the repo). The only write this module can ever send is
// one POST to /api/v5/trade/order whose body is validated field by field:
// BTC-USDT, side=sell, ordType=ioc, tdMode=cash, sz <= MAX_BTC, px >= 99.5% of the best bid.
// Everything else (other pairs, buys, transfers, withdrawals, cancels) throws before any IO.
// Credentials come from the environment (Actions Secrets) and never reach an output.
import crypto from 'node:crypto';
import {raw,decimal} from './funded-invest-runtime.mjs';
import {accountHash,mask,xaiCredentials,assertNoSecrets,ORIGIN,REQUIRED_ACCOUNT_HASH} from './okx-xai-subaccount.mjs';

export {xaiCredentials,assertNoSecrets};
export const TARGET_SUBACCOUNT='ltzzzwep3ops';
export const CONFIRM_PHRASE='SELL-BTC-ltzzzwep3ops';
export const INST='BTC-USDT';
export const MAX_BTC='0.00024416559';   // GPT limit; owner re-authorized 2026-12-16
export const MIN_PX_BPS=9950;            // limit price >= 99.5% of the best bid
const D=12;
const ROUND=/^[A-Za-z0-9_-]{3,40}$/,HASH=/^[0-9a-f]{16}$/;

// ---- pure sizing / pricing -------------------------------------------------
export function planSell({availBtc,bid,instrument,capBtc=MAX_BTC}){
 const lot=raw(instrument.lotSz,D),tick=raw(instrument.tickSz,D),min=raw(instrument.minSz,D);
 if(lot<=0n||tick<=0n)throw Error('okx_oneshot_instrument_invalid');
 const bidRaw=raw(bid,D);if(bidRaw<=0n)throw Error('okx_oneshot_bid_invalid');
 const cap=raw(capBtc,D),avail=raw(availBtc,D);
 const want=avail<cap?avail:cap;
 const qty=want/lot*lot;                                   // floor to lot size, never above the cap
 if(qty<min||qty<=0n)return {ok:false,reason:'btc_below_min_order_size',available_btc:decimal(avail,D),min_sz:instrument.minSz};
 const floor=(bidRaw*BigInt(MIN_PX_BPS)+9999n)/10000n;     // ceil(bid * 0.995)
 const px=(floor+tick-1n)/tick*tick;                        // ceil to tick: still >= 99.5% of bid
 return {ok:true,px:decimal(px,D),sz:decimal(qty,D),bid:decimal(bidRaw,D),min_px:decimal(floor,D),est_notional_usdt:decimal(px*qty/10n**BigInt(D),D)};
}
export function clientOrderId(round){return 'lzsell'+crypto.createHash('sha256').update(round+'|oneshot|'+INST).digest('hex').slice(0,24);}
export function buildOrder(plan,round){
 return {instId:INST,tdMode:'cash',side:'sell',ordType:'ioc',px:plan.px,sz:plan.sz,clOrdId:clientOrderId(round)};
}
const KEYS=['instId','tdMode','side','ordType','px','sz','clOrdId'];
export function assertOrder(o,bid,capBtc=MAX_BTC){
 if(!o||typeof o!=='object'||Object.keys(o).length!==KEYS.length||KEYS.some(k=>typeof o[k]!=='string'))throw Error('okx_oneshot_order_shape_forbidden');
 if(o.instId!==INST||o.tdMode!=='cash'||o.side!=='sell'||o.ordType!=='ioc'||!/^lzsell[0-9a-f]{24}$/.test(o.clOrdId))throw Error('okx_oneshot_order_shape_forbidden');
 const sz=raw(o.sz,D),px=raw(o.px,D);
 if(sz<=0n||sz>raw(capBtc,D)||sz>raw(MAX_BTC,D))throw Error('okx_oneshot_size_above_limit');
 if(px*10000n<raw(bid,D)*BigInt(MIN_PX_BPS))throw Error('okx_oneshot_price_below_floor');
 return o;
}

// ---- transport: fixed allowlist, one write -------------------------------------
const GETS=[
 /^\/api\/v5\/account\/config$/,
 /^\/api\/v5\/account\/balance\?ccy=BTC,USDT$/,
 /^\/api\/v5\/public\/instruments\?instType=SPOT&instId=BTC-USDT$/,
 /^\/api\/v5\/market\/ticker\?instId=BTC-USDT$/,
 /^\/api\/v5\/trade\/order\?instId=BTC-USDT&clOrdId=lzsell[0-9a-f]{24}$/,
 /^\/api\/v5\/trade\/order\?instId=BTC-USDT&ordId=\d{1,32}$/,
 /^\/api\/v5\/trade\/orders-history\?instType=SPOT&instId=BTC-USDT&limit=100$/,
 /^\/api\/v5\/trade\/orders-history-archive\?instType=SPOT&instId=BTC-USDT&limit=100$/
];
const PUBLIC=[GETS[2],GETS[3]];
export function okxOneShotClient(credentials,{fetcher=fetch,now=()=>new Date().toISOString(),bid=null,cap=MAX_BTC}={}){
 return async(method,path,body=null)=>{
  const isPublic=method==='GET'&&PUBLIC.some(re=>re.test(path));
  let payload='';
  if(method==='POST'){
   if(path!=='/api/v5/trade/order')throw Error('okx_oneshot_endpoint_not_allowed');
   if(!bid)throw Error('okx_oneshot_bid_required');
   payload=JSON.stringify(assertOrder(body,bid,cap));
  }else if(method==='GET'){
   if(!GETS.some(re=>re.test(path)))throw Error('okx_oneshot_endpoint_not_allowed');
  }else throw Error('okx_oneshot_method_not_allowed');
  const headers={'Content-Type':'application/json'};
  if(!isPublic){
   if(!credentials?.key||!credentials.secret||!credentials.pass)throw Error('okx_missing_secret_triplet');
   const ts=now();
   Object.assign(headers,{'OK-ACCESS-KEY':credentials.key,'OK-ACCESS-PASSPHRASE':credentials.pass,'OK-ACCESS-TIMESTAMP':ts,
    'OK-ACCESS-SIGN':crypto.createHmac('sha256',credentials.secret).update(ts+method+path+payload).digest('base64')});
  }
  let res;
  try{res=await fetcher(ORIGIN+path,{method,headers,body:method==='POST'?payload:undefined,redirect:'error',signal:AbortSignal.timeout(20000)});}
  catch{throw Error('okx_oneshot_transport_failed');}
  let j;try{j=await res.json();}catch{throw Error('okx_oneshot_non_json_http_'+res.status);}
  return {http:res.status,code:String(j.code??''),msg:String(j.msg||'').slice(0,160),data:Array.isArray(j.data)?j.data:[],ok:res.ok&&j.code==='0'};
 };
}

// ---- orchestration ------------------------------------------------------------
const bal=(r,ccy)=>{const row=(r.data[0]?.details||[]).find(x=>x.ccy===ccy);return {available:String(row?.availBal||'0'),total:String(row?.eq||row?.cashBal||'0')};};
const trim=s=>String(s??'0').replace(/^(\d+\.\d{12})\d+$/,'$1');
const stop=(receipt,status,extra={})=>Object.assign(receipt,{status,...extra});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// Cumulative cap across runs, read from the exchange itself (durable, not from this repo): every earlier lzsell order counts,
// and so does a sell from the round-trip workflow (lzrts); an open round-trip buy (lzrtb) also blocks, so the two writers share one cap.
export function consumedBtc(rows){
 let total=0n;
 for(const o of rows){
  const id=String(o?.clOrdId||'');
  if(!/^lz(sell|rts|rtb)/.test(id))continue;
  if(['live','partially_filled'].includes(o.state))throw Error('okx_oneshot_open_order_exists');
  if(id.startsWith('lzrtb'))continue;                     // a buy-back adds no sold BTC
  total+=raw(trim(o.accFillSz||'0'),D);
 }
 return total;
}
export async function runOneShotSell({makeClient,expectedHash,round,execute,wait=sleep,pinnedHash=REQUIRED_ACCOUNT_HASH}){
 if(!HASH.test(expectedHash||''))throw Error('okx_oneshot_expected_hash_invalid');
 if(expectedHash!==pinnedHash)throw Error('okx_oneshot_expected_hash_not_pinned_target');
 if(!ROUND.test(round||''))throw Error('okx_oneshot_round_invalid');
 const receipt={schema:'okx-xai-oneshot-sell-v1',target_subaccount:TARGET_SUBACCOUNT,instId:INST,mode:execute?'execute':'dryrun',order_round:round,
  status:'blocked',orders_submitted:0,account:null,checks:[],pre_balance:null,plan:null,order:null,post_balance:null,result:null,error_code:null};
 const add=(id,pass)=>receipt.checks.push({id,pass:Boolean(pass)});
 let client=makeClient(null);

 const config=await client('GET','/api/v5/account/config');
 if(!config.ok)return stop(receipt,'okx_config_rejected',{error_code:config.code});
 const a=config.data[0]||{};
 const perms=String(a.perm||'').split(',').map(s=>s.trim()).filter(Boolean);
 const hash=accountHash(a.uid),isSub=Boolean(a.uid)&&Boolean(a.mainUid)&&String(a.uid)!==String(a.mainUid);
 receipt.account={uid_masked:mask(a.uid),label_masked:mask(a.label),hash,expected_hash:expectedHash,is_subaccount:isSub,permissions:perms};
 add('account_hash_matches_pinned_target',hash===pinnedHash&&hash===expectedHash);add('account_is_subaccount',isSub);
 add('trade_permission_present',perms.includes('trade'));add('withdraw_permission_absent',!perms.includes('withdraw'));
 if(receipt.checks.some(c=>!c.pass))return stop(receipt,'blocked_account_or_permission');   // no balance read for a wrong account

 const b0=await client('GET','/api/v5/account/balance?ccy=BTC,USDT');
 if(!b0.ok)return stop(receipt,'okx_balance_rejected',{error_code:b0.code});
 receipt.pre_balance={btc:bal(b0,'BTC'),usdt:bal(b0,'USDT')};

 const [inst,tick]=await Promise.all([client('GET','/api/v5/public/instruments?instType=SPOT&instId=BTC-USDT'),client('GET','/api/v5/market/ticker?instId=BTC-USDT')]);
 if(!inst.ok||!tick.ok||!inst.data[0]||!tick.data[0])return stop(receipt,'okx_market_read_failed');
 const hist=[await client('GET','/api/v5/trade/orders-history?instType=SPOT&instId=BTC-USDT&limit=100'),await client('GET','/api/v5/trade/orders-history-archive?instType=SPOT&instId=BTC-USDT&limit=100')];
 if(hist.some(h=>!h.ok||h.data.length>=100))return stop(receipt,'blocked_history_lookup_indeterminate');   // fail closed
 let used;try{used=consumedBtc(hist.flatMap(h=>h.data));}catch(e){return stop(receipt,'blocked_'+String(e.message).replace(/^okx_oneshot_/,''));}
 const remaining=raw(MAX_BTC,D)-used;
 receipt.authorization={max_btc:MAX_BTC,already_sold_btc:decimal(used,D),remaining_btc:decimal(remaining>0n?remaining:0n,D)};
 if(remaining<=0n)return stop(receipt,'blocked_authorization_consumed');
 const capBtc=decimal(remaining,D);
 const plan=planSell({availBtc:trim(receipt.pre_balance.btc.available),bid:tick.data[0].bidPx,instrument:inst.data[0],capBtc});
 receipt.plan=plan;
 if(!plan.ok)return stop(receipt,'blocked_'+plan.reason);

 const order=buildOrder(plan,round);
 client=makeClient(plan.bid,capBtc);
 assertOrder(order,plan.bid,capBtc);
 const dup=await client('GET','/api/v5/trade/order?instId=BTC-USDT&clOrdId='+order.clOrdId);
 if(!dup.ok&&dup.code!=='51603')return stop(receipt,'blocked_duplicate_lookup_indeterminate',{error_code:dup.code});   // only the documented not-found code means unused
 if(dup.ok&&dup.data.length)return stop(receipt,'blocked_order_round_already_used',{order:{ordId:String(dup.data[0].ordId||'')||null,state:dup.data[0].state||null}});
 if(!execute)return stop(receipt,'dry_run_ready_not_submitted',{order:{clOrdId:order.clOrdId,px:order.px,sz:order.sz,ordType:order.ordType}});

 const placed=await client('POST','/api/v5/trade/order',order);
 const first=placed.data[0]||{};
 if(!placed.ok||String(first.sCode||'')!=='0')return stop(receipt,'order_rejected',{error_code:String(first.sCode||placed.code),order:{clOrdId:order.clOrdId,reject_msg:String(first.sMsg||placed.msg).slice(0,160)}});
 receipt.orders_submitted=1;
 const ordId=String(first.ordId||'');
 let detail=null;
 for(let i=0;i<6&&/^\d{1,32}$/.test(ordId);i++){
  const r=await client('GET','/api/v5/trade/order?instId=BTC-USDT&ordId='+ordId);
  if(r.ok&&r.data[0]){detail=r.data[0];if(['filled','canceled','mmp_canceled'].includes(detail.state))break;}
  await wait(1000);
 }
 const filled=raw(trim(detail?.accFillSz||'0'),D),avg=detail?.avgPx?raw(trim(detail.avgPx),D):0n;
 const gross=filled*avg/10n**BigInt(D);
 receipt.order={ordId,clOrdId:order.clOrdId,state:detail?.state||'unconfirmed',ordType:order.ordType,px:order.px,sz_requested:order.sz,
  sold_btc:decimal(filled,D),avg_fill_px:detail?.avgPx||null,gross_usdt:decimal(gross,D),fee:detail?.fee||null,fee_ccy:detail?.feeCcy||null};
 const b1=await client('GET','/api/v5/account/balance?ccy=BTC,USDT');
 if(b1.ok)receipt.post_balance={btc:bal(b1,'BTC'),usdt:bal(b1,'USDT')};
 receipt.result=filled>0n?(receipt.order.state==='filled'?'filled':'partially_filled_remainder_canceled'):(detail?'not_filled_ioc_canceled':'state_unconfirmed_check_exchange');
 return stop(receipt,'order_submitted_'+receipt.result);
}
