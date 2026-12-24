// ONE capped round trip on sub-account ltzzzwep3ops (GPT ruling GPT-OKX-ROUNDTRIP-20261218-01, task #1150):
// exactly one BTC-USDT spot IOC sell, then, only if the sell filled, at most one IOC buy-back funded by the net sell proceeds.
//
// NOT a general order interface. lib/financial-exit-guard.js (PR268) is untouched. The only write this module can send is
// POST /api/v5/trade/order, at most once per side, and every body is validated field by field before it is signed.
// Credentials come from the environment (Actions Secrets) and never reach an output.
//
// State machine (the receipt carries the visited states in `trace`):
//   PRECHECK -> SELL_PLANNED -> SELL_SUBMITTED -> SELL_SETTLED -> BUY_PLANNED -> BUY_SUBMITTED -> BUY_SETTLED -> DONE
//   any guard failure ends in STOPPED:<reason>; there is no retry, no replacement order and no second round.
import crypto from 'node:crypto';
import {raw,decimal} from './funded-invest-runtime.mjs';
import {accountHash,mask,xaiCredentials,assertNoSecrets,ORIGIN,REQUIRED_ACCOUNT_HASH} from './okx-xai-subaccount.mjs';

export {xaiCredentials,assertNoSecrets};
export const TARGET_SUBACCOUNT='ltzzzwep3ops';
export const CONFIRM_PHRASE='ROUNDTRIP-BTC-ltzzzwep3ops';
export const INST='BTC-USDT';
export const MAX_SELL_BTC='0.00024416559';
export const MAX_NOTIONAL_USDT='5.00';
export const SELL_PX_BPS=9950;      // sell limit >= 99.5% of best bid
export const BUY_PX_BPS=10050;      // buy limit  <= 100.5% of best ask
export const GROSS_TOLERANCE_USDT='5.50';   // GPT ruling 2026-12-20: target ~5 USDT, tolerance band up to 5.50 USDT gross (before fees); not a hard 5.00 cap
export const PRICE_DEVIATION_BPS=200;     // the best bid may move at most 2% between planning and submit
export const MAX_AUTH_WINDOW_MS=2*60*60*1000;   // OKX keeps canceled unfilled orders only ~2h: an authorization window never outlives that history
export const QUOTE_FEE_RESERVE_BPS=100; // a USDT-denominated buy fee is charged on top of the order amount: keep 1% of the budget for it
const D=12,ROUND=/^[A-Za-z0-9_-]{3,40}$/,HASH=/^[0-9a-f]{16}$/;
const SELL_ID=/^lzrts[0-9a-f]{24}$/,BUY_ID=/^lzrtb[0-9a-f]{24}$/;
const KEYS=['instId','tdMode','side','ordType','px','sz','clOrdId'];
const E12=10n**BigInt(D);
const trim=s=>String(s??'0').replace(/^(\d+\.\d{12})\d+$/,'$1');

// ---- pure sizing ----------------------------------------------------------------
const inst=i=>({lot:raw(i.lotSz,D),tick:raw(i.tickSz,D),min:raw(i.minSz,D)});
export function planSell({availBtc,bid,instrument,capBtc=MAX_SELL_BTC,maxNotional=MAX_NOTIONAL_USDT}){
 const {lot,tick,min}=inst(instrument);if(lot<=0n||tick<=0n)throw Error('okx_roundtrip_instrument_invalid');
 const bidRaw=raw(bid,D);if(bidRaw<=0n)throw Error('okx_roundtrip_bid_invalid');
 const floor=(bidRaw*BigInt(SELL_PX_BPS)+9999n)/10000n,px=(floor+tick-1n)/tick*tick;     // ceil(bid*0.995) to the tick
 const byAvail=raw(availBtc,D),byCap=raw(capBtc,D),byNotional=raw(maxNotional,D)*E12/(bidRaw>px?bidRaw:px);   // target size: ~5 USDT at the best bid
 const want=[byAvail,byCap,byNotional].reduce((a,b)=>a<b?a:b);
 const qty=want/lot*lot;
 if(qty<min||qty<=0n)return {ok:false,reason:'btc_below_min_order_size',min_sz:instrument.minSz};
 return {ok:true,px:decimal(px,D),sz:decimal(qty,D),bid:decimal(bidRaw,D),notional_usdt:decimal(px*qty/E12,D),max_fill_notional_usdt:decimal(bidRaw*qty/E12,D)};
}
export function planBuy({soldBtc,netUsdt,availUsdt,ask,instrument,maxNotional=GROSS_TOLERANCE_USDT}){
 const {lot,tick,min}=inst(instrument);if(lot<=0n||tick<=0n)throw Error('okx_roundtrip_instrument_invalid');
 const askRaw=raw(ask,D);if(askRaw<=0n)throw Error('okx_roundtrip_ask_invalid');
 const ceil=(askRaw*BigInt(BUY_PX_BPS))/10000n,px=ceil/tick*tick;                          // floor to tick: never above 100.5% of ask
 if(px<=0n)return {ok:false,reason:'buy_price_invalid'};
 const cap=[raw(maxNotional,D),raw(netUsdt,D),raw(availUsdt,D)].reduce((a,b)=>a<b?a:b),budget=cap*10000n/BigInt(10000+QUOTE_FEE_RESERVE_BPS);   // order notional + possible quote fee stays within the cap
 if(budget<=0n)return {ok:false,reason:'no_net_proceeds_to_spend'};
 const sold=raw(soldBtc,D),byBudget=budget*E12/px;
 const qty=(sold<byBudget?sold:byBudget)/lot*lot;                                           // never more BTC than was sold
 if(qty<min||qty<=0n)return {ok:false,reason:'buyback_below_min_order_size',min_sz:instrument.minSz};
 return {ok:true,px:decimal(px,D),sz:decimal(qty,D),ask:decimal(askRaw,D),budget_usdt:decimal(budget,D),notional_usdt:decimal(px*qty/E12,D)};
}
export const clientOrderId=(side,round)=>(side==='sell'?'lzrts':'lzrtb')+crypto.createHash('sha256').update(round+'|roundtrip|'+side+'|'+INST).digest('hex').slice(0,24);
export function buildOrder(side,plan,round){
 return {instId:INST,tdMode:'cash',side,ordType:'ioc',px:plan.px,sz:plan.sz,clOrdId:clientOrderId(side,round)};
}
// ctx.sell={bid,capBtc}; ctx.buy={ask,maxBtc,budget}. Every field must match exactly; anything else throws before IO.
export function assertOrder(o,ctx){
 if(!o||typeof o!=='object'||Object.keys(o).length!==KEYS.length||KEYS.some(k=>typeof o[k]!=='string'))throw Error('okx_roundtrip_order_shape_forbidden');
 if(o.instId!==INST||o.tdMode!=='cash'||o.ordType!=='ioc'||!['sell','buy'].includes(o.side))throw Error('okx_roundtrip_order_shape_forbidden');
 const sz=raw(o.sz,D),px=raw(o.px,D);if(sz<=0n||px<=0n)throw Error('okx_roundtrip_order_shape_forbidden');
 const notional=px*sz/E12,cap=raw(GROSS_TOLERANCE_USDT,D);
 if(o.side==='sell'){
  if(!SELL_ID.test(o.clOrdId)||!ctx?.sell)throw Error('okx_roundtrip_order_shape_forbidden');
  if(sz>raw(ctx.sell.capBtc,D)||sz>raw(MAX_SELL_BTC,D)||notional>cap||raw(ctx.sell.bid,D)*sz/E12>cap)throw Error('okx_roundtrip_size_above_limit');   // also bounded at the best bid plus headroom, the highest price an IOC sell is expected to fill at
  if(px*10000n<raw(ctx.sell.bid,D)*BigInt(SELL_PX_BPS))throw Error('okx_roundtrip_price_below_floor');
 }else{
  if(!BUY_ID.test(o.clOrdId)||!ctx?.buy)throw Error('okx_roundtrip_order_shape_forbidden');
  if(sz>raw(ctx.buy.maxBtc,D)||notional>raw(ctx.buy.budget,D)||notional>cap)throw Error('okx_roundtrip_buyback_above_limit');
  if(px*10000n>raw(ctx.buy.ask,D)*BigInt(BUY_PX_BPS))throw Error('okx_roundtrip_price_above_ceiling');
 }
 return o;
}

// ---- transport: fixed allowlist, at most one POST per side, buy only after the sell is settled --------------
const GETS=[
 /^\/api\/v5\/account\/config$/,
 /^\/api\/v5\/account\/balance\?ccy=BTC,USDT$/,
 /^\/api\/v5\/public\/instruments\?instType=SPOT&instId=BTC-USDT$/,
 /^\/api\/v5\/market\/ticker\?instId=BTC-USDT$/,
 /^\/api\/v5\/trade\/order\?instId=BTC-USDT&clOrdId=lzrt[sb][0-9a-f]{24}$/,
 /^\/api\/v5\/trade\/order\?instId=BTC-USDT&ordId=\d{1,32}$/,
 /^\/api\/v5\/trade\/orders-pending\?instType=SPOT$/,
 /^\/api\/v5\/trade\/orders-history\?instType=SPOT&instId=BTC-USDT&limit=100$/,
 /^\/api\/v5\/trade\/orders-history-archive\?instType=SPOT&instId=BTC-USDT&limit=100$/
];
const PUBLIC=[GETS[2],GETS[3]];
export function okxRoundtripClient(credentials,{fetcher=fetch,now=()=>new Date().toISOString()}={}){
 const ctx={sell:null,buy:null},sent={sell:0,buy:0};
 const call=async(method,path,body=null)=>{
  const isPublic=method==='GET'&&PUBLIC.some(re=>re.test(path));
  let payload='';
  if(method==='POST'){
   if(path!=='/api/v5/trade/order')throw Error('okx_roundtrip_endpoint_not_allowed');
   const side=body?.side;if(side!=='sell'&&side!=='buy')throw Error('okx_roundtrip_order_shape_forbidden');
   if(sent[side]>=1)throw Error('okx_roundtrip_second_order_forbidden');                  // one sell, one buy, no retry
   payload=JSON.stringify(assertOrder(body,ctx));sent[side]++;
  }else if(method==='GET'){
   if(!GETS.some(re=>re.test(path)))throw Error('okx_roundtrip_endpoint_not_allowed');
  }else throw Error('okx_roundtrip_method_not_allowed');
  const headers={'Content-Type':'application/json'};
  if(!isPublic){
   if(!credentials?.key||!credentials.secret||!credentials.pass)throw Error('okx_missing_secret_triplet');
   const ts=now();
   Object.assign(headers,{'OK-ACCESS-KEY':credentials.key,'OK-ACCESS-PASSPHRASE':credentials.pass,'OK-ACCESS-TIMESTAMP':ts,
    'OK-ACCESS-SIGN':crypto.createHmac('sha256',credentials.secret).update(ts+method+path+payload).digest('base64')});
  }
  let res;
  try{res=await fetcher(ORIGIN+path,{method,headers,body:method==='POST'?payload:undefined,redirect:'error',signal:AbortSignal.timeout(20000)});}
  catch{throw Error('okx_roundtrip_transport_failed');}
  let j;try{j=await res.json();}catch{throw Error('okx_roundtrip_non_json_http_'+res.status);}
  return {http:res.status,code:String(j.code??''),msg:String(j.msg||'').slice(0,160),data:Array.isArray(j.data)?j.data:[],ok:res.ok&&j.code==='0'};
 };
 call.arm=(side,c)=>{ctx[side]=c;};          // the orchestrator arms each side only after its own checks
 call.sent=()=>({...sent});
 return call;
}

// ---- orchestration -----------------------------------------------------------------
const bal=(r,ccy)=>{const row=(r.data[0]?.details||[]).find(x=>x.ccy===ccy);return {available:String(row?.availBal||'0'),total:String(row?.eq||row?.cashBal||'0')};};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FINAL=['filled','canceled','mmp_canceled'];
const ownId=id=>/^lz(sell|rts|rtb)/.test(String(id||''));
export function consumed(rows){
 let sold=0n,bought=0n,any=false;
 for(const o of rows){
  if(!ownId(o?.clOrdId))continue;
  if(['live','partially_filled'].includes(o.state))throw Error('okx_roundtrip_open_order_exists');
  any=true;const q=raw(trim(o.accFillSz||'0'),D);
  if(String(o.clOrdId).startsWith('lzrtb'))bought+=q;else sold+=q;
 }
 return {sold,bought,any};
}
async function settle(client,ordId,wait){
 let detail=null;
 for(let i=0;i<6&&/^\d{1,32}$/.test(ordId);i++){
  let r=null;
  try{r=await client('GET','/api/v5/trade/order?instId=BTC-USDT&ordId='+ordId);}catch{r=null;}   // a failed read never drops the order ids already held
  if(r&&r.ok&&r.data[0]){detail=r.data[0];if(FINAL.includes(detail.state))break;}
  await wait(1000);
 }
 return detail;
}
const fillInfo=d=>{
 const q=raw(trim(d?.accFillSz||'0'),D),avg=d?.avgPx?raw(trim(d.avgPx),D):0n,gross=q*avg/E12;
 const fee=d?.fee&&d.feeCcy?raw(trim(String(d.fee).replace('-','')),D):0n;
 return {qty:q,avg,gross,fee,feeCcy:d?.feeCcy||null,state:d?.state||'unconfirmed'};
};

// A POST that threw after leaving this process (timeout, reset, non-JSON) is ambiguous. Never retry it: look the order up by its
// deterministic client order id and either continue from what the exchange shows or stop with an actionable reconciliation handle.
async function submit(client,order){
 try{return {res:await client('POST','/api/v5/trade/order',order)};}
 catch(e){
  if(!/^okx_roundtrip_(transport_failed|non_json_http_)/.test(String(e.message)))throw e;      // guard errors throw before any IO
  const look=await client('GET','/api/v5/trade/order?instId=BTC-USDT&clOrdId='+order.clOrdId).catch(()=>null);
  const row=look&&look.ok?look.data[0]:null;
  return row?{res:{ok:true,data:[{ordId:String(row.ordId||''),sCode:'0'}],code:'0',msg:''},reconciled:true}
   :{ambiguous:look&&look.code==='51603'?'not_found':'unreconciled'};
 }
}
// Execute needs a dated, round-specific authorization committed to the repo (config/okx-roundtrip-authorization.json).
// The window is at most 2 hours, so the exchange's own order history (>=2h for canceled orders, 3 months for filled) covers all of it;
// after expiry the authorization is dead whatever the history shows. Fail closed on anything missing or malformed.
export function assertAuthorization(auth,round,now){
 if(!auth||auth.schema!=='okx-roundtrip-authorization-v1')throw Error('okx_roundtrip_authorization_missing');
 if(auth.authorized_round!==round)throw Error('okx_roundtrip_round_not_authorized');
 if(!Array.isArray(auth.consumed_rounds))throw Error('okx_roundtrip_authorization_ledger_missing');   // durable record of earlier rounds, kept in the reviewed file
 if(auth.consumed_rounds.includes(round))throw Error('okx_roundtrip_round_already_consumed');
 const from=Date.parse(auth.authorized_at),to=Date.parse(auth.expires_at);
 if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>MAX_AUTH_WINDOW_MS)throw Error('okx_roundtrip_authorization_window_invalid');
 const t=now.getTime();if(!(t>=from&&t<=to))throw Error('okx_roundtrip_authorization_not_in_window');
 return {round,authorized_at:auth.authorized_at,expires_at:auth.expires_at};
}
export async function runRoundtrip({makeClient,expectedHash,round,execute,wait=sleep,pinnedHash=REQUIRED_ACCOUNT_HASH,authorization=null,clock=()=>new Date()}){
 if(!HASH.test(expectedHash||''))throw Error('okx_roundtrip_expected_hash_invalid');
 if(expectedHash!==pinnedHash)throw Error('okx_roundtrip_expected_hash_not_pinned_target');
 if(!ROUND.test(round||''))throw Error('okx_roundtrip_round_invalid');
 const R={schema:'okx-xai-roundtrip-v1',target_subaccount:TARGET_SUBACCOUNT,instId:INST,mode:execute?'execute':'dryrun',order_round:round,
  status:'stopped',state:'PRECHECK',trace:['PRECHECK'],orders_submitted:0,account:null,checks:[],pre_balance:null,sell_plan:null,sell:null,buy_plan:null,buy:null,post_balance:null,net_btc_change:null,result:null,error_code:null};
 const go=s=>{R.state=s;R.trace.push(s);};
 const stopAt=(reason,extra={})=>{go('STOPPED:'+reason);return Object.assign(R,{status:'stopped:'+reason,...extra});};
 const add=(id,pass)=>R.checks.push({id,pass:Boolean(pass)});
 if(execute){try{R.authorization=assertAuthorization(authorization,round,clock());}catch(e){return stopAt('authorization_'+String(e.message).replace(/^okx_roundtrip_(authorization_)?/,''));}}   // before any exchange I/O
 const client=makeClient();

 // PRECHECK: identity, permissions, no open spot orders, no earlier round
 const config=await client('GET','/api/v5/account/config');
 if(!config.ok)return stopAt('okx_config_rejected',{error_code:config.code});
 const a=config.data[0]||{},perms=String(a.perm||'').split(',').map(s=>s.trim()).filter(Boolean);
 const hash=accountHash(a.uid),isSub=Boolean(a.uid)&&Boolean(a.mainUid)&&String(a.uid)!==String(a.mainUid);
 R.account={uid_masked:mask(a.uid),label_masked:mask(a.label),hash,expected_hash:expectedHash,is_subaccount:isSub,permissions:perms};
 add('account_hash_matches_pinned_target',hash===pinnedHash&&hash===expectedHash);add('account_is_subaccount',isSub);
 add('trade_permission_present',perms.includes('trade'));add('withdraw_permission_absent',!perms.includes('withdraw'));
 if(R.checks.some(c=>!c.pass))return stopAt('account_or_permission');          // no balance read for a wrong account
 const pending=await client('GET','/api/v5/trade/orders-pending?instType=SPOT');
 if(!pending.ok)return stopAt('open_orders_lookup_indeterminate',{error_code:pending.code});
 add('no_open_spot_orders',pending.data.length===0);if(pending.data.length)return stopAt('open_spot_orders_exist');
 const b0=await client('GET','/api/v5/account/balance?ccy=BTC,USDT');
 if(!b0.ok)return stopAt('okx_balance_rejected',{error_code:b0.code});
 R.pre_balance={btc:bal(b0,'BTC'),usdt:bal(b0,'USDT')};
 const [ins,tk]=await Promise.all([client('GET','/api/v5/public/instruments?instType=SPOT&instId=BTC-USDT'),client('GET','/api/v5/market/ticker?instId=BTC-USDT')]);
 if(!ins.ok||!tk.ok||!ins.data[0]||!tk.data[0])return stopAt('okx_market_read_failed');
 const hist=[await client('GET','/api/v5/trade/orders-history?instType=SPOT&instId=BTC-USDT&limit=100'),await client('GET','/api/v5/trade/orders-history-archive?instType=SPOT&instId=BTC-USDT&limit=100')];
 if(hist.some(h=>!h.ok||h.data.length>=100))return stopAt('history_lookup_indeterminate');   // fail closed
 let used;try{used=consumed(hist.flatMap(h=>h.data));}catch(e){return stopAt(String(e.message).replace(/^okx_roundtrip_/,''));}
 add('no_earlier_roundtrip_or_sell_orders',!used.any);
 if(used.any)return stopAt('authorization_consumed');                              // one round only, ever

 // SELL_PLANNED
 const sp=planSell({availBtc:trim(R.pre_balance.btc.available),bid:tk.data[0].bidPx,instrument:ins.data[0]});
 R.sell_plan=sp;if(!sp.ok)return stopAt(sp.reason);
 go('SELL_PLANNED');
 const sellOrder=buildOrder('sell',sp,round);
 client.arm('sell',{bid:sp.bid,capBtc:MAX_SELL_BTC});assertOrder(sellOrder,{sell:{bid:sp.bid,capBtc:MAX_SELL_BTC}});
 for(const id of [sellOrder.clOrdId,clientOrderId('buy',round)]){
  const dup=await client('GET','/api/v5/trade/order?instId=BTC-USDT&clOrdId='+id);
  if(!dup.ok&&dup.code!=='51603')return stopAt('duplicate_lookup_indeterminate',{error_code:dup.code});   // only "not found" means unused
  if(dup.ok&&dup.data.length)return stopAt('order_round_already_used');
 }
 if(!execute){R.status='dry_run_ready_not_submitted';R.result='dry_run';R.sell_plan=sp;return R;}
 // the bid captured at the start is stale after the history and duplicate lookups: re-read it and re-run the guards just before submitting
 const tkNow=await client('GET','/api/v5/market/ticker?instId=BTC-USDT');
 if(!tkNow.ok||!tkNow.data[0])return stopAt('pre_submit_market_read_failed');
 const freshBid=decimal(raw(tkNow.data[0].bidPx,D),D);
 {const a=raw(sp.bid,D),b=raw(freshBid,D),d=a>b?a-b:b-a;if(b<=0n||d*10000n>a*BigInt(PRICE_DEVIATION_BPS))return stopAt('pre_submit_price_moved',{sell_plan:{...sp,bid_at_submit:freshBid}});}   // the market moved too far since planning: do not submit
 try{client.arm('sell',{bid:freshBid,capBtc:MAX_SELL_BTC});assertOrder(sellOrder,{sell:{bid:freshBid,capBtc:MAX_SELL_BTC}});}
 catch(e){return stopAt('pre_submit_guard_'+String(e.message).replace(/^okx_roundtrip_/,''),{sell_plan:{...sp,bid_at_submit:freshBid}});}
 R.sell_plan={...sp,bid_at_submit:freshBid};

 // the window must still be open at the moment of submission (the prechecks above take time)
 try{assertAuthorization(authorization,round,clock());}catch(e){return stopAt('authorization_expired_before_submit');}

 // SELL_SUBMITTED -> SELL_SETTLED (one IOC sell, never retried)
 R.ledger_update_required={consumed_round:round};   // after any submit attempt a reviewed PR must add this round to consumed_rounds before any new authorization
 const subS=await submit(client,sellOrder);
 if(subS.ambiguous)return stopAt('sell_post_ambiguous_'+subS.ambiguous,{orders_submitted:'unknown_0_or_1',ambiguous_order:{side:'sell',clOrdId:sellOrder.clOrdId,order_round:round},result:'reconcile_by_clOrdId_'+sellOrder.clOrdId+'_no_buy'});
 const placed=subS.res,sFirst=placed.data[0]||{};
 if(!placed.ok||String(sFirst.sCode||'')!=='0')return stopAt('sell_rejected',{error_code:String(sFirst.sCode||placed.code),sell:{clOrdId:sellOrder.clOrdId,reject_msg:String(sFirst.sMsg||placed.msg).slice(0,160)}});
 R.orders_submitted=1;go('SELL_SUBMITTED');
 const sOrdId=String(sFirst.ordId||''),sd=await settle(client,sOrdId,wait),sf=fillInfo(sd);
 R.sell={ordId:sOrdId,clOrdId:sellOrder.clOrdId,state:sf.state,px:sellOrder.px,sz_requested:sellOrder.sz,sold_btc:decimal(sf.qty,D),avg_fill_px:sd?.avgPx||null,
  gross_usdt:decimal(sf.gross,D),fee:sd?.fee||null,fee_ccy:sd?.feeCcy||null};
 go('SELL_SETTLED');
 if(!sd||!FINAL.includes(sf.state))return stopAt('sell_state_unconfirmed_no_buy',{result:'sell_unconfirmed_check_exchange'});   // reconcile by hand, never guess
 if(sf.qty<=0n)return stopAt('sell_not_filled_no_buy',{result:'sell_not_filled_no_buy'});
 if(sf.gross>raw(GROSS_TOLERANCE_USDT,D))return stopAt('policy_breach_sell_gross_above_tolerance',{policy_breach:true,result:'POLICY_BREACH_sell_gross_above_5.50_buyback_not_attempted_report_now'});   // a fill cannot be undone: stop and report
 if(sf.feeCcy!=='USDT'&&sf.fee>0n)return stopAt('sell_fee_not_in_usdt_no_buy',{result:'sell_filled_buyback_not_attempted'});
 const net=sf.gross-sf.fee;                                                         // net USDT proceeds after fees
 R.sell.net_usdt=decimal(net>0n?net:0n,D);

 // BUY_PLANNED: fresh book and balance, bounded by sold BTC, net proceeds, available USDT and 5 USDT
 let b1=null,tk2=null;
 try{[b1,tk2]=await Promise.all([client('GET','/api/v5/account/balance?ccy=BTC,USDT'),client('GET','/api/v5/market/ticker?instId=BTC-USDT')]);}catch{b1=null;}
 if(!b1||!tk2||!b1.ok||!tk2.ok||!tk2.data[0])return stopAt('buyback_market_read_failed',{result:'sell_filled_buyback_not_attempted'});
 let bp;
 try{bp=planBuy({soldBtc:decimal(sf.qty,D),netUsdt:decimal(net>0n?net:0n,D),availUsdt:trim(bal(b1,'USDT').available),ask:tk2.data[0].askPx,instrument:ins.data[0]});}
 catch(e){return stopAt('buy_plan_invalid_market_data_'+String(e.message).replace(/^okx_roundtrip_/,'').slice(0,40),{result:'sell_filled_buyback_not_attempted'});}   // R.sell keeps the accepted order ids
 R.buy_plan=bp;if(!bp.ok)return stopAt(bp.reason,{result:'sell_filled_buyback_not_attempted'});
 go('BUY_PLANNED');
 const buyOrder=buildOrder('buy',bp,round);
 const bctx={ask:bp.ask,maxBtc:decimal(sf.qty,D),budget:bp.budget_usdt};
 client.arm('buy',bctx);assertOrder(buyOrder,{buy:bctx});

 // BUY_SUBMITTED -> BUY_SETTLED (one IOC buy, never retried; an unfilled buy is reported, not replaced)
 const subB=await submit(client,buyOrder);
 if(subB.ambiguous)return stopAt('buy_post_ambiguous_'+subB.ambiguous,{ambiguous_order:{side:'buy',clOrdId:buyOrder.clOrdId,order_round:round},orders_submitted:'unknown_1_or_2',result:'sell_filled_buyback_unreconciled_check_'+buyOrder.clOrdId});
 const bplaced=subB.res,bFirst=bplaced.data[0]||{};
 if(!bplaced.ok||String(bFirst.sCode||'')!=='0')return stopAt('buy_rejected',{error_code:String(bFirst.sCode||bplaced.code),result:'sell_filled_buyback_rejected',buy:{clOrdId:buyOrder.clOrdId,reject_msg:String(bFirst.sMsg||bplaced.msg).slice(0,160)}});
 R.orders_submitted=2;go('BUY_SUBMITTED');
 const bOrdId=String(bFirst.ordId||''),bd=await settle(client,bOrdId,wait),bf=fillInfo(bd);
 R.buy={ordId:bOrdId,clOrdId:buyOrder.clOrdId,state:bf.state,px:buyOrder.px,sz_requested:buyOrder.sz,bought_btc:decimal(bf.qty,D),avg_fill_px:bd?.avgPx||null,
  gross_usdt:decimal(bf.gross,D),fee:bd?.fee||null,fee_ccy:bd?.feeCcy||null};
 go('BUY_SETTLED');
 let b2=null;try{b2=await client('GET','/api/v5/account/balance?ccy=BTC,USDT');}catch{b2=null;}
 if(b2&&b2.ok)R.post_balance={btc:bal(b2,'BTC'),usdt:bal(b2,'USDT')};
 {const d=bf.qty-(bf.feeCcy==='BTC'?bf.fee:0n)-sf.qty;      // a BTC-denominated buy fee reduces the BTC actually received
 R.net_btc_change=(d<0n?'-':'')+decimal(d<0n?-d:d,D);}
 R.result=!bd||!FINAL.includes(bf.state)?'buy_state_unconfirmed_check_exchange':bf.qty<=0n?'sell_filled_buyback_not_filled':bf.qty<raw(buyOrder.sz,D)?'sell_filled_buyback_partial':'roundtrip_complete';
 go('DONE');R.status='done:'+R.result;return R;
}
