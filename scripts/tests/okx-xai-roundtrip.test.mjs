import test from 'node:test';
import assert from 'node:assert/strict';
import {assertAuthorization,GROSS_TOLERANCE_USDT,PRICE_DEVIATION_BPS,planSell,planBuy,buildOrder,assertOrder,clientOrderId,okxRoundtripClient,runRoundtrip,assertNoSecrets,consumed,MAX_SELL_BTC,INST} from '../lib/okx-xai-roundtrip.mjs';
import {accountHash} from '../lib/okx-xai-subaccount.mjs';

const UID='900000000000000500',MAIN='900000000000000000',HASH=accountHash(UID);
const INSTR={lotSz:'0.00000001',tickSz:'0.1',minSz:'0.00001'};
const CREDS={key:'KEY-VALUE-123456',secret:'SECRET-VALUE-123456',pass:'PASS-VALUE-123456'};

// stateful fake exchange behind the real client (allowlist, signing and per-side limits are exercised)
function exchange(o={}){
 const calls=[],posts=[];let tick=0;
 const fetcher=async(url,init)=>{
  const p=url.replace('https://www.okx.com','');calls.push(init.method+' '+p);
  const J=x=>({ok:true,status:200,json:async()=>x});
  if(p==='/api/v5/account/config')return J(o.config??{code:'0',data:[{uid:UID,mainUid:MAIN,label:'xai-sub',perm:'read_only,trade',type:'1'}]});
  if(p.startsWith('/api/v5/account/balance'))return J({code:'0',data:[{details:[{ccy:'BTC',availBal:o.btc??'0.0005',eq:o.btc??'0.0005'},{ccy:'USDT',availBal:posts.length?(o.usdtAfter??'5.5'):(o.usdt??'0.002'),eq:'1'}]}]});
  if(p.startsWith('/api/v5/public/instruments'))return J({code:'0',data:[INSTR]});
  if(p.startsWith('/api/v5/market/ticker'))return J({code:'0',data:[{bidPx:o.bidSeq?o.bidSeq[Math.min(tick++,o.bidSeq.length-1)]:(o.bid??'100000.0'),askPx:posts.length&&o.askAfter!==undefined?o.askAfter:(o.ask??'100000.1')}]});
  if(p.startsWith('/api/v5/trade/orders-pending'))return J(o.pending??{code:'0',data:[]});
  if(p.startsWith('/api/v5/trade/orders-history-archive'))return J(o.archive??{code:'0',data:[]});
  if(p.startsWith('/api/v5/trade/orders-history'))return J(o.history??{code:'0',data:[]});
  if(p.includes('clOrdId=')){const cid=p.split('clOrdId=')[1],hit=posts.find(x=>x.clOrdId===cid);if(hit&&!o.lookupError)return o.notLanded?J({code:'51603',msg:'Order does not exist',data:[]}):J({code:'0',data:[{ordId:hit.side==='sell'?'111':'222',clOrdId:cid,state:'filled'}]});if(hit&&o.lookupError)return J({code:'50011',msg:'rate limit',data:[]});}
  if(p.includes('clOrdId='))return J(o.dupErr?{code:'50011',msg:'rate limit',data:[]}:o.dup?{code:'0',data:[{ordId:'777',state:'filled'}]}:{code:'51603',msg:'Order does not exist',data:[]});
  if(init.method==='POST'){
   const b=JSON.parse(init.body);posts.push(b);
   if((b.side==='sell'&&o.sellPostThrows)||(b.side==='buy'&&o.buyPostThrows))throw new TypeError('fetch failed');
   const rej=b.side==='sell'?o.sellReject:o.buyReject;
   return J(rej?{code:'1',msg:'x',data:[{sCode:'51008',sMsg:'insufficient'}]}:{code:'0',data:[{ordId:b.side==='sell'?'111':'222',clOrdId:b.clOrdId,sCode:'0',sMsg:''}]});
  }
  if(o.detailThrows==='sell'&&p.endsWith('ordId=111'))throw new TypeError('fetch failed');
  if(o.detailThrows==='buy'&&p.endsWith('ordId=222'))throw new TypeError('fetch failed');
  if(p.endsWith('ordId=111')){const b=posts.find(x=>x.side==='sell');return J({code:'0',data:[o.sellDetail??{state:'filled',accFillSz:b.sz,avgPx:'100000',fee:'-0.005',feeCcy:'USDT'}]});}
  if(p.endsWith('ordId=222')){const b=posts.find(x=>x.side==='buy');return J({code:'0',data:[o.buyDetail??{state:'filled',accFillSz:b.sz,avgPx:'100000.1',fee:'-0.0000000001',feeCcy:'BTC'}]});}
  throw Error('unexpected '+p);
 };
 return {fetcher,calls,posts};
}
const AUTH={schema:'okx-roundtrip-authorization-v1',authorized_round:'RT-20261218-01',authorized_at:'2026-12-20T00:00:00Z',expires_at:'2026-12-20T01:30:00Z',consumed_rounds:[]},NOW=()=>new Date('2026-12-20T00:30:00Z');
const run=(o={},opts={})=>{const ex=exchange(o);
 return runRoundtrip({makeClient:()=>okxRoundtripClient(CREDS,{fetcher:ex.fetcher}),expectedHash:HASH,pinnedHash:HASH,round:'RT-20261218-01',execute:true,wait:async()=>{},authorization:AUTH,clock:NOW,...opts}).then(r=>({r,ex}));};

test('sell sizing: 5 USDT notional is the binding cap, plus BTC cap, lot floor, min size, 99.5% price floor',()=>{
 let p=planSell({availBtc:'0.0005',bid:'100000.0',instrument:INSTR});
 assert.equal(p.px,'99500');assert.ok(Number(p.notional_usdt)<=5);assert.equal(p.sz,'0.00005');assert.ok(Number(p.max_fill_notional_usdt)<=5);   // target ~5 USDT at the best bid
 p=planSell({availBtc:'0.00002',bid:'100000.0',instrument:INSTR});assert.equal(p.sz,'0.00002');            // only what is available
 p=planSell({availBtc:'1',bid:'1000.0',instrument:INSTR});assert.equal(p.sz,MAX_SELL_BTC.slice(0,10));     // BTC cap binds on a cheap price
 assert.ok(Number(p.sz)<=Number(MAX_SELL_BTC));
 p=planSell({availBtc:'0.000009',bid:'100000.0',instrument:INSTR});assert.equal(p.ok,false);assert.equal(p.reason,'btc_below_min_order_size');
 p=planSell({availBtc:'1',bid:'47533.5',instrument:{...INSTR,tickSz:'1'}});assert.equal(p.px,'47296');
});

test('buy sizing: min(5.50 USDT tolerance, net proceeds, available USDT), never more BTC than sold, price <= 100.5% of ask',()=>{
 const base={soldBtc:'0.00005',netUsdt:'4.99',availUsdt:'50',ask:'100000.1',instrument:INSTR};
 let p=planBuy(base);assert.equal(p.ok,true);assert.ok(Number(p.sz)<=0.00005);assert.ok(Number(p.notional_usdt)<=4.99);assert.ok(Number(p.px)<=100000.1*1.005);
 p=planBuy({...base,netUsdt:'2',soldBtc:'1'});assert.ok(Number(p.notional_usdt)<=2&&Number(p.notional_usdt)>1.9);                    // net proceeds bind
 p=planBuy({...base,availUsdt:'1.5'});assert.ok(Number(p.notional_usdt)<=1.5&&Number(p.notional_usdt)>1.4);                          // available USDT binds
 p=planBuy({...base,netUsdt:'900',availUsdt:'900',soldBtc:'1'});assert.ok(Number(p.notional_usdt)<=5.5);  // never above the 5.50 tolerance band
 p=planBuy({...base,soldBtc:'0.00002',netUsdt:'5',availUsdt:'5'});assert.equal(p.sz,'0.00002');            // BTC bought never exceeds BTC sold
 p=planBuy({...base,netUsdt:'0'});assert.equal(p.ok,false);assert.equal(p.reason,'no_net_proceeds_to_spend');
 p=planBuy({...base,netUsdt:'0.1'});assert.equal(p.ok,false);assert.equal(p.reason,'buyback_below_min_order_size');
});

test('order guard: exact sell/buy IOC shapes only; caps, floor and ceiling enforced',()=>{
 const sp=planSell({availBtc:'1',bid:'100000.0',instrument:INSTR}),sell=buildOrder('sell',sp,'R-1'),sctx={sell:{bid:'100000.0',capBtc:MAX_SELL_BTC}};
 assertOrder(sell,sctx);
 for(const [name,mut] of [['other pair',o=>o.instId='ETH-USDT'],['market',o=>o.ordType='market'],['limit',o=>o.ordType='limit'],['margin',o=>o.tdMode='cross'],
  ['above 5 USDT',o=>o.sz='0.0001'],['estimated above 5.50 USDT',o=>o.sz='0.000056'],['below floor',o=>o.px='99499.9'],['extra field',o=>o.reduceOnly='true'],['bad id',o=>o.clOrdId='abc'],['sell id on buy side',o=>o.side='buy'],['bad side',o=>o.side='short']]){
  const o={...sell};mut(o);assert.throws(()=>assertOrder(o,sctx),/okx_roundtrip_/,name);
 }
 const bp=planBuy({soldBtc:sp.sz,netUsdt:'4.9',availUsdt:'9',ask:'100000.1',instrument:INSTR}),buy=buildOrder('buy',bp,'R-1');
 const bctx={buy:{ask:'100000.1',maxBtc:sp.sz,budget:bp.budget_usdt}};assertOrder(buy,bctx);
 for(const [name,mut] of [['more BTC than sold',o=>o.sz='0.00005026'],['price above ceiling',o=>o.px='100600.0'],['over budget',o=>o.sz='0.00005'],['sell id on buy',o=>o.clOrdId=clientOrderId('sell','R-1')],['market',o=>o.ordType='market']]){
  const o={...buy};mut(o);assert.throws(()=>assertOrder(o,bctx),/okx_roundtrip_/,name);
 }
 assert.throws(()=>assertOrder(buy,sctx),/okx_roundtrip_/,'buy without an armed buy context');
 assert.throws(()=>assertOrder(sell,{}),/okx_roundtrip_/,'sell without an armed sell context');
 assert.notEqual(clientOrderId('sell','R-1'),clientOrderId('buy','R-1'));assert.equal(clientOrderId('sell','R-1'),clientOrderId('sell','R-1'));
});

test('transport: fixed reads, one POST per side, no buy until armed, nothing else reaches the network',async()=>{
 const ex=exchange();const c=okxRoundtripClient(CREDS,{fetcher:ex.fetcher});
 for(const [m,p] of [['POST','/api/v5/asset/withdrawal'],['POST','/api/v5/asset/transfer'],['POST','/api/v5/trade/cancel-order'],['POST','/api/v5/trade/order?x=1'],['GET','/api/v5/account/balance'],
  ['GET','/api/v5/asset/balances'],['DELETE','/api/v5/trade/order'],['GET','/api/v5/trade/order?instId=ETH-USDT&ordId=1']])await assert.rejects(c(m,p,{}),/okx_roundtrip_/,m+' '+p);
 const sp=planSell({availBtc:'1',bid:'100000.0',instrument:INSTR}),sell=buildOrder('sell',sp,'R-9');
 await assert.rejects(c('POST','/api/v5/trade/order',sell),/okx_roundtrip_order_shape_forbidden/);       // not armed
 c.arm('sell',{bid:'100000.0',capBtc:MAX_SELL_BTC});await c('POST','/api/v5/trade/order',sell);
 await assert.rejects(c('POST','/api/v5/trade/order',sell),/okx_roundtrip_second_order_forbidden/);        // no retry, no replacement
 const buy=buildOrder('buy',planBuy({soldBtc:sp.sz,netUsdt:'4',availUsdt:'4',ask:'100000.1',instrument:INSTR}),'R-9');
 await assert.rejects(c('POST','/api/v5/trade/order',buy),/okx_roundtrip_order_shape_forbidden/);          // buy not armed
 c.arm('buy',{ask:'100000.1',maxBtc:sp.sz,budget:'4'});await c('POST','/api/v5/trade/order',buy);
 await assert.rejects(c('POST','/api/v5/trade/order',buy),/okx_roundtrip_second_order_forbidden/);
 assert.deepEqual(c.sent(),{sell:1,buy:1});assert.equal(ex.posts.length,2);
});

test('execute: one sell then one buy-back; net BTC change <= 0; secrets never in the receipt',async()=>{
 const {r,ex}=await run();
 assert.equal(r.status,'done:roundtrip_complete');assert.equal(r.orders_submitted,2);assert.equal(ex.posts.length,2);
 assert.deepEqual(r.trace,['PRECHECK','SELL_PLANNED','SELL_SUBMITTED','SELL_SETTLED','BUY_PLANNED','BUY_SUBMITTED','BUY_SETTLED','DONE']);
 assert.deepEqual(ex.posts.map(b=>b.side),['sell','buy']);
 assert.ok(Number(r.buy.bought_btc)<=Number(r.sell.sold_btc));assert.ok(Number(r.net_btc_change)<=0);
 assert.ok(Number(r.buy_plan.notional_usdt)<=Number(r.sell.net_usdt));assert.ok(Number(r.buy_plan.notional_usdt)<=5);
 assert.equal(r.sell.net_usdt,'4.995');
 for(const b of ex.posts){assert.equal(b.ordType,'ioc');assert.equal(b.instId,INST);assert.equal(b.tdMode,'cash');}
 const text=JSON.stringify(r);for(const s of [UID,MAIN,...Object.values(CREDS)])assert.equal(text.includes(s),false);
 assert.doesNotThrow(()=>assertNoSecrets(r,Object.values(CREDS)));
});

test('dryrun never posts; stops are final',async()=>{
 const {r,ex}=await run({},{execute:false});assert.equal(r.status,'dry_run_ready_not_submitted');assert.equal(r.orders_submitted,0);assert.equal(ex.posts.length,0);
});

test('sell not filled: no buy. sell partial: buy back no more than filled. unconfirmed: no buy',async()=>{
 let {r,ex}=await run({sellDetail:{state:'canceled',accFillSz:'0',avgPx:'',fee:'0',feeCcy:'USDT'}});
 assert.equal(r.status,'stopped:sell_not_filled_no_buy');assert.equal(r.orders_submitted,1);assert.deepEqual(ex.posts.map(b=>b.side),['sell']);
 ({r,ex}=await run({sellDetail:{state:'canceled',accFillSz:'0.00002',avgPx:'100000',fee:'-0.002',feeCcy:'USDT'}}));
 assert.equal(r.orders_submitted,2);assert.ok(Number(ex.posts[1].sz)<=0.00002);assert.ok(Number(r.buy_plan.notional_usdt)<=Number(r.sell.net_usdt));
 ({r,ex}=await run({sellDetail:{state:'live',accFillSz:'0',avgPx:'',fee:'0',feeCcy:'USDT'}}));
 assert.equal(r.status,'stopped:sell_state_unconfirmed_no_buy');assert.deepEqual(ex.posts.map(b=>b.side),['sell']);
});

test('buy-back stops cleanly: below minimum, rejected, unfilled, partial; never replaced',async()=>{
 let {r,ex}=await run({sellDetail:{state:'canceled',accFillSz:'0.000005',avgPx:'100000',fee:'-0.0005',feeCcy:'USDT'}});
 assert.equal(r.status,'stopped:buyback_below_min_order_size');assert.equal(r.result,'sell_filled_buyback_not_attempted');assert.deepEqual(ex.posts.map(b=>b.side),['sell']);
 ({r,ex}=await run({buyReject:true}));assert.equal(r.status,'stopped:buy_rejected');assert.equal(r.result,'sell_filled_buyback_rejected');assert.equal(r.orders_submitted,1);assert.equal(ex.posts.filter(b=>b.side==='buy').length,1);
 ({r,ex}=await run({buyDetail:{state:'canceled',accFillSz:'0',avgPx:'',fee:'0',feeCcy:'BTC'}}));assert.equal(r.result,'sell_filled_buyback_not_filled');assert.equal(ex.posts.length,2);
 ({r,ex}=await run({buyDetail:{state:'canceled',accFillSz:'0.00001',avgPx:'100000.1',fee:'0',feeCcy:'BTC'}}));assert.equal(r.result,'sell_filled_buyback_partial');assert.equal(ex.posts.length,2);
 ({r,ex}=await run({sellReject:true}));assert.equal(r.status,'stopped:sell_rejected');assert.equal(r.orders_submitted,0);assert.deepEqual(ex.posts.map(b=>b.side),['sell']);
});

test('fails closed: wrong hash, main account, read-only, withdraw permission stop before any balance read',async()=>{
 for(const [name,o] of [['hash mismatch',{config:{code:'0',data:[{uid:'1',mainUid:MAIN,perm:'trade'}]}}],['main account',{config:{code:'0',data:[{uid:UID,mainUid:UID,perm:'trade'}]}}],
  ['read only',{config:{code:'0',data:[{uid:UID,mainUid:MAIN,perm:'read_only'}]}}],['withdraw perm',{config:{code:'0',data:[{uid:UID,mainUid:MAIN,perm:'trade,withdraw'}]}}]]){
  const {r,ex}=await run(o);assert.equal(r.status,'stopped:account_or_permission',name);assert.equal(r.orders_submitted,0,name);assert.equal(r.pre_balance,null,name);assert.deepEqual(ex.calls,['GET /api/v5/account/config'],name);
 }
});

test('fails closed: open spot order, earlier round or old sell, lookup errors, reused round id',async()=>{
 let {r,ex}=await run({pending:{code:'0',data:[{ordId:'9'}]}});assert.equal(r.status,'stopped:open_spot_orders_exist');assert.equal(ex.posts.length,0);
 ({r,ex}=await run({pending:{code:'50011',msg:'x',data:[]}}));assert.equal(r.status,'stopped:open_orders_lookup_indeterminate');assert.equal(ex.posts.length,0);
 const done=id=>({clOrdId:id,state:'filled',accFillSz:'0.00005'});
 for(const id of ['lzrts'+'a'.repeat(24),'lzrtb'+'b'.repeat(24),'lzsell'+'c'.repeat(24)]){
  ({r,ex}=await run({history:{code:'0',data:[done(id)]}}));assert.equal(r.status,'stopped:authorization_consumed',id);assert.equal(ex.posts.length,0);       // one round only, ever
  ({r,ex}=await run({archive:{code:'0',data:[done(id)]}}));assert.equal(r.status,'stopped:authorization_consumed',id);
 }
 ({r,ex}=await run({history:{code:'0',data:[{clOrdId:'other',state:'filled',accFillSz:'9'}]}}));assert.equal(r.status,'done:roundtrip_complete');          // unrelated orders do not count
 ({r,ex}=await run({history:{code:'0',data:[{clOrdId:'lzrts'+'a'.repeat(24),state:'live',accFillSz:'0'}]}}));assert.equal(r.status,'stopped:open_order_exists');
 for(const o of [{history:{code:'50011',msg:'x',data:[]}},{archive:{code:'50011',msg:'x',data:[]}},{history:{code:'0',data:Array.from({length:100},()=>({clOrdId:'other',state:'filled',accFillSz:'0'}))}}]){
  ({r,ex}=await run(o));assert.equal(r.status,'stopped:history_lookup_indeterminate');assert.equal(ex.posts.length,0);
 }
 ({r,ex}=await run({dupErr:true}));assert.equal(r.status,'stopped:duplicate_lookup_indeterminate');assert.equal(ex.posts.length,0);
 ({r,ex}=await run({dup:true}));assert.equal(r.status,'stopped:order_round_already_used');assert.equal(ex.posts.length,0);
 assert.equal(consumed([{clOrdId:'lzrts'+'a'.repeat(24),state:'filled',accFillSz:'0.0001'},{clOrdId:'lzrtb'+'a'.repeat(24),state:'filled',accFillSz:'0.00005'}]).sold,100000000n);
 {const {r:rr}=await run({btc:'0'});assert.equal(rr.status,'stopped:btc_below_min_order_size');}
});

test('target account is pinned in code, not chosen by the caller',async()=>{
 await assert.rejects(runRoundtrip({makeClient:()=>null,expectedHash:HASH,pinnedHash:'0123456789abcdef',round:'R-1',execute:true}),/expected_hash_not_pinned_target/);
 await assert.rejects(runRoundtrip({makeClient:()=>null,expectedHash:HASH,round:'R-1',execute:true}),/expected_hash_not_pinned_target/);
 await assert.rejects(runRoundtrip({makeClient:()=>null,expectedHash:'zz',round:'R-1',execute:true}),/expected_hash_invalid/);
 const {r,ex}=await run({},{pinnedHash:'dc5657b650a7580e',expectedHash:'dc5657b650a7580e'});
 assert.equal(r.status,'stopped:account_or_permission');assert.deepEqual(ex.calls,['GET /api/v5/account/config']);
});

test('price check: the bid is re-read just before submit; a move of more than 2% stops without an order',async()=>{
 let {r,ex}=await run({bidSeq:['100000.0','103000.0']});                       // +3% between planning and submit
 assert.equal(r.status,'stopped:pre_submit_price_moved');assert.equal(ex.posts.length,0);assert.equal(r.orders_submitted,0);assert.equal(r.sell_plan.bid_at_submit,'103000');
 ({r,ex}=await run({bidSeq:['100000.0','96000.0']}));assert.equal(r.status,'stopped:pre_submit_price_moved');assert.equal(ex.posts.length,0);   // a drop of 4% too
 ({r,ex}=await run({bidSeq:['100000.0','101500.0']}));assert.equal(r.status,'stopped:pre_submit_guard_price_below_floor');assert.equal(ex.posts.length,0);   // a smaller rise: the 99.5% floor refuses the stale limit price
 ({r,ex}=await run({bidSeq:['100000.0','99000.0']}));assert.equal(r.status,'done:roundtrip_complete');   // a 1% drop is inside the band
 ({r,ex}=await run({bidSeq:['100000.0','100000.0']}));assert.equal(r.status,'done:roundtrip_complete');
 ({r,ex}=await run({},{execute:false}));assert.equal(r.status,'dry_run_ready_not_submitted');
});


test('ambiguous POST: reconcile by clOrdId, never retry; unresolved leaves an actionable handle and no buy',async()=>{
 let {r,ex}=await run({sellPostThrows:true});                                    // landed: the lookup finds it, flow continues
 assert.equal(r.status,'done:roundtrip_complete');assert.deepEqual(ex.posts.map(b=>b.side),['sell','buy']);
 ({r,ex}=await run({sellPostThrows:true,notLanded:true}));
 assert.equal(r.status,'stopped:sell_post_ambiguous_not_found');assert.match(r.ambiguous_order.clOrdId,/^lzrts[0-9a-f]{24}$/);assert.equal(r.ambiguous_order.side,'sell');assert.equal(ex.posts.length,1);assert.equal(r.orders_submitted,'unknown_0_or_1');
 ({r,ex}=await run({sellPostThrows:true,lookupError:true}));
 assert.equal(r.status,'stopped:sell_post_ambiguous_unreconciled');assert.ok(r.ambiguous_order.clOrdId);assert.equal(ex.posts.length,1);        // one POST only, no retry, no buy
 ({r,ex}=await run({buyPostThrows:true}));assert.equal(r.status,'done:roundtrip_complete');assert.equal(ex.posts.length,2);
 ({r,ex}=await run({buyPostThrows:true,notLanded:true}));
 assert.equal(r.status,'stopped:buy_post_ambiguous_not_found');assert.equal(r.orders_submitted,'unknown_1_or_2');assert.match(r.ambiguous_order.clOrdId,/^lzrtb[0-9a-f]{24}$/);assert.equal(ex.posts.length,2);
});

test('buy budget reserves a USDT-denominated fee; a BTC-denominated fee is included in the reported BTC change',async()=>{
 const p=planBuy({soldBtc:'1',netUsdt:'900',availUsdt:'900',ask:'100000.1',instrument:INSTR});
 assert.ok(Number(p.notional_usdt)*1.01<=5.5+1e-9,'notional plus a 1% quote fee stays within the 5.50 band');
 const q=planBuy({soldBtc:'1',netUsdt:'3',availUsdt:'3',ask:'100000.1',instrument:INSTR});assert.ok(Number(q.notional_usdt)*1.01<=3+1e-9);
 const {r}=await run({buyDetail:null,btc:'0.0005',sellDetail:undefined});
 const sold=Number(r.sell.sold_btc),bought=Number(r.buy.bought_btc);assert.ok(bought>0);
 const {r:r2}=await run({buyDetail:{state:'filled',accFillSz:r.buy.bought_btc,avgPx:'100000.1',fee:'-0.0000001',feeCcy:'BTC'}});
 assert.ok(Math.abs(Number(r2.net_btc_change)-(bought-0.0000001-sold))<1e-11,'BTC fee reduces the BTC received');
 assert.ok(Number(r2.net_btc_change)<Number(r.net_btc_change));
});

test('settlement read failures keep the order ids and never leak an exception; a failed sell read means no buy',async()=>{
 let {r,ex}=await run({detailThrows:'sell'});
 assert.equal(r.status,'stopped:sell_state_unconfirmed_no_buy');assert.equal(r.sell.ordId,'111');assert.match(r.sell.clOrdId,/^lzrts/);assert.equal(r.orders_submitted,1);assert.equal(ex.posts.length,1);
});

test('bad post-sale ask data keeps the sell receipt and stops without a buy',async()=>{
 const {r,ex}=await run({askAfter:'0'});
 assert.match(r.status,/^stopped:buy_plan_invalid_market_data/);assert.equal(r.sell.ordId,'111');assert.equal(r.orders_submitted,1);assert.deepEqual(ex.posts.map(b=>b.side),['sell']);
});

test('tolerance band: target ~5 USDT, estimated notional above 5.50 is refused, a gross above 5.50 is a POLICY_BREACH with no buy-back',async()=>{
 const p=planSell({availBtc:'1',bid:'100000.0',instrument:INSTR});assert.ok(Number(p.sz)*100000<=5);
 const ok=buildOrder('sell',{...p,sz:'0.000054'},'R-1');assertOrder(ok,{sell:{bid:'100000.0',capBtc:MAX_SELL_BTC}});          // 5.40 estimated: inside the band
 assert.throws(()=>assertOrder(buildOrder('sell',{...p,sz:'0.000056'},'R-1'),{sell:{bid:'100000.0',capBtc:MAX_SELL_BTC}}),/size_above_limit/);   // 5.60 estimated: refused before any I/O
 assert.throws(()=>assertOrder(buildOrder('sell',{...p,sz:'0.0000552'},'R-1'),{sell:{bid:'100000.0',capBtc:MAX_SELL_BTC}}),/size_above_limit/);   // limit value 5.49 but 5.52 at the bid: the estimate uses the bid, the price an IOC sell fills at
 assert.equal(GROSS_TOLERANCE_USDT,'5.50');assert.equal(PRICE_DEVIATION_BPS,200);
 let {r,ex}=await run({sellDetail:{state:'filled',accFillSz:'0.00005',avgPx:'105000',fee:'-0.005',feeCcy:'USDT'}});   // 5.25 gross: inside the band, flow continues
 assert.equal(r.status,'done:roundtrip_complete');assert.deepEqual(ex.posts.map(b=>b.side),['sell','buy']);
 ({r,ex}=await run({sellDetail:{state:'filled',accFillSz:'0.00005',avgPx:'112000',fee:'-0.005',feeCcy:'USDT'}}));   // 5.60 gross
 assert.equal(r.status,'stopped:policy_breach_sell_gross_above_tolerance');assert.equal(r.policy_breach,true);assert.match(r.result,/^POLICY_BREACH/);assert.equal(r.sell.ordId,'111');assert.deepEqual(ex.posts.map(b=>b.side),['sell']);
});

test('execute needs a dated, round-specific authorization (max 2h window); dry-run does not; nothing is sent when it fails',async()=>{
 const bad=async(authorization,clock=NOW,reason)=>{const {r,ex}=await run({}, {authorization,clock});
  assert.equal(r.status,'stopped:'+reason);assert.equal(ex.calls.length,0);assert.equal(ex.posts.length,0);};
 await bad(null,NOW,'authorization_missing');
 await bad({...AUTH,schema:'x'},NOW,'authorization_missing');
 await bad({...AUTH,authorized_round:'RT-OTHER-01'},NOW,'authorization_round_not_authorized');
 await bad({...AUTH,authorized_round:null},NOW,'authorization_round_not_authorized');
 await bad({...AUTH,consumed_rounds:undefined},NOW,'authorization_ledger_missing');       // no ledger: cannot prove earlier rounds, fail closed
 await bad({...AUTH,consumed_rounds:['RT-20261218-01']},NOW,'authorization_round_already_consumed');   // a consumed round is never reusable
 await bad({...AUTH,consumed_rounds:'RT-20261218-01'},NOW,'authorization_ledger_missing');
 await bad(AUTH,()=>new Date('2026-12-19T23:59:59Z'),'authorization_not_in_window');
 await bad(AUTH,()=>new Date('2026-12-20T01:30:01Z'),'authorization_not_in_window');
 await bad({...AUTH,expires_at:'2026-12-20T02:00:01Z'},NOW,'authorization_window_invalid');   // longer than 2h
 await bad({...AUTH,expires_at:'garbage'},NOW,'authorization_window_invalid');
 await bad({...AUTH,expires_at:AUTH.authorized_at},NOW,'authorization_window_invalid');
 assert.ok(assertAuthorization({...AUTH,expires_at:'2026-12-20T02:00:00Z'},AUTH.authorized_round,NOW()));     // exactly 2h is allowed
 const {r}=await run({}, {execute:false,authorization:null});assert.equal(r.status,'dry_run_ready_not_submitted');   // dry-run needs no authorization
 let n=0;const {r:late,ex}=await run({}, {clock:()=>new Date(n++<1?'2026-12-20T01:00:00Z':'2026-12-20T01:31:00Z')});   // valid at the start, expired by submit time
 assert.equal(late.status,'stopped:authorization_expired_before_submit');assert.equal(ex.posts.length,0);
});
