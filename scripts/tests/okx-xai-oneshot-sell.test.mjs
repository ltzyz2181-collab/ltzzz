import test from 'node:test';
import assert from 'node:assert/strict';
import {planSell,buildOrder,assertOrder,clientOrderId,okxOneShotClient,runOneShotSell,assertNoSecrets,consumedBtc,MAX_BTC,INST} from '../lib/okx-xai-oneshot-sell.mjs';
import {accountHash} from '../lib/okx-xai-subaccount.mjs';

const UID='900000000000000500',MAIN='900000000000000000',HASH=accountHash(UID);
const INSTR={lotSz:'0.00000001',tickSz:'0.1',minSz:'0.00001'};
const OK=data=>({http:200,code:'0',msg:'',data,ok:true});
const CREDS={key:'KEY-VALUE-123456',secret:'SECRET-VALUE-123456',pass:'PASS-VALUE-123456'};

// fake exchange behind the real client (so the allowlist and signing path are exercised)
function exchange(o={}){
 const calls=[];let posted=0;
 const fetcher=async(url,init)=>{
  const p=url.replace('https://www.okx.com','');calls.push(init.method+' '+p);
  const J=x=>({ok:true,status:200,json:async()=>x});
  if(p==='/api/v5/account/config')return J(o.config??{code:'0',data:[{uid:UID,mainUid:MAIN,label:'xai-sub',perm:'read_only,trade',type:'1'}]});
  if(p.startsWith('/api/v5/account/balance'))return J({code:'0',data:[{details:[{ccy:'BTC',availBal:o.btc??'0.0005',eq:o.btc??'0.0005'},{ccy:'USDT',availBal:posted?'11.5':'0.002',eq:posted?'11.5':'0.002'}]}]});
  if(p.startsWith('/api/v5/public/instruments'))return J({code:'0',data:[INSTR]});
  if(p.startsWith('/api/v5/market/ticker'))return J({code:'0',data:[{bidPx:o.bid??'47500.0',askPx:'47500.1'}]});
  if(p.startsWith('/api/v5/trade/orders-history-archive'))return J(o.archive??{code:'0',data:[]});
  if(p.startsWith('/api/v5/trade/orders-history'))return J(o.history??{code:'0',data:[]});
  if(p.includes('clOrdId='))return J(o.dupErr?{code:'50011',msg:'rate limit',data:[]}:o.dup?{code:'0',data:[{ordId:'777',state:'filled'}]}:{code:'51603',msg:'Order does not exist',data:[]});
  if(init.method==='POST'){posted++;calls.push('BODY '+init.body);return J(o.reject?{code:'1',msg:'x',data:[{sCode:'51008',sMsg:'insufficient'}]}:{code:'0',data:[{ordId:'12345',clOrdId:JSON.parse(init.body).clOrdId,sCode:'0',sMsg:''}]});}
  if(p.includes('ordId='))return J({code:'0',data:[o.detail??{state:'filled',accFillSz:'0.00024416',avgPx:'47510.5',fee:'-0.0116',feeCcy:'USDT'}]});
  throw Error('unexpected '+p);
 };
 return {fetcher,calls,posted:()=>posted};
}
const run=(o={},opts={})=>{const ex=exchange(o);
 return runOneShotSell({makeClient:bid=>okxOneShotClient(CREDS,{fetcher:ex.fetcher,bid}),expectedHash:HASH,pinnedHash:HASH,round:'SELL-20261216-01',execute:true,wait:async()=>{},...opts}).then(r=>({r,ex}));};

test('sizing: cap, lot floor, min size, price floor at 99.5% of bid',()=>{
 let p=planSell({availBtc:'0.0005',bid:'47500.0',instrument:INSTR});
 assert.equal(p.sz,'0.00024416');assert.ok(Number(p.sz)<=Number(MAX_BTC));
 assert.equal(p.px,'47262.5');           // ceil(47500*0.995)=47262.5
 p=planSell({availBtc:'0.0001',bid:'47500.0',instrument:INSTR});assert.equal(p.sz,'0.0001');   // sells only what is available
 p=planSell({availBtc:'0.000009',bid:'47500.0',instrument:INSTR});assert.equal(p.ok,false);assert.equal(p.reason,'btc_below_min_order_size');
 p=planSell({availBtc:'0',bid:'47500.0',instrument:INSTR});assert.equal(p.ok,false);
 p=planSell({availBtc:'1',bid:'47533.5',instrument:{...INSTR,tickSz:'1'}});assert.equal(p.px,'47296');   // ceil to tick, never below the floor
 assert.ok(Number(p.min_px)<=Number(p.px));
});

test('order guard: only the exact BTC-USDT sell IOC shape under the cap and above the floor',()=>{
 const good=buildOrder(planSell({availBtc:'1',bid:'47500.0',instrument:INSTR}),'R-1');
 assert.deepEqual(Object.keys(good),['instId','tdMode','side','ordType','px','sz','clOrdId']);
 assertOrder(good,'47500.0');
 for(const [name,mut] of [['buy',o=>o.side='buy'],['other pair',o=>o.instId='ETH-USDT'],['market',o=>o.ordType='market'],['limit not ioc',o=>o.ordType='limit'],
  ['margin',o=>o.tdMode='cross'],['above cap',o=>o.sz='0.00024417'],['below floor',o=>o.px='47262.4'],['extra field',o=>o.reduceOnly='true'],['bad clOrdId',o=>o.clOrdId='abc']]){
  const o={...good};mut(o);assert.throws(()=>assertOrder(o,'47500.0'),/okx_oneshot_/,name);
 }
 assert.equal(clientOrderId('R-1'),clientOrderId('R-1'));assert.notEqual(clientOrderId('R-1'),clientOrderId('R-2'));
});

test('transport allowlist: only fixed reads and the single order POST',async()=>{
 const ex=exchange();const c=okxOneShotClient(CREDS,{fetcher:ex.fetcher,bid:'47500.0'});
 for(const [m,p] of [['POST','/api/v5/asset/withdrawal'],['POST','/api/v5/asset/transfer'],['POST','/api/v5/trade/cancel-order'],['POST','/api/v5/trade/order?x=1'],
  ['GET','/api/v5/account/balance'],['GET','/api/v5/asset/balances'],['DELETE','/api/v5/trade/order'],['GET','/api/v5/trade/order?instId=ETH-USDT&ordId=1']])
  await assert.rejects(c(m,p,{}),/okx_oneshot_/,m+' '+p);
 await assert.rejects(okxOneShotClient(CREDS,{fetcher:ex.fetcher})('POST','/api/v5/trade/order',{}),/okx_oneshot_bid_required/);
 assert.equal(ex.calls.length,0);   // nothing reached the network
});

test('execute: sells within the limit, reports fill evidence and balances',async()=>{
 const {r,ex}=await run();
 assert.equal(r.status,'order_submitted_filled');assert.equal(r.orders_submitted,1);assert.equal(ex.posted(),1);
 assert.equal(r.order.ordId,'12345');assert.equal(r.order.sold_btc,'0.00024416');assert.equal(r.order.avg_fill_px,'47510.5');
 assert.equal(r.order.fee,'-0.0116');assert.equal(r.order.fee_ccy,'USDT');assert.equal(r.order.gross_usdt,'11.60016368');
 assert.equal(r.pre_balance.btc.available,'0.0005');assert.equal(r.post_balance.usdt.available,'11.5');
 const body=JSON.parse(ex.calls.find(c=>c.startsWith('BODY ')).slice(5));
 assert.equal(body.side,'sell');assert.equal(body.ordType,'ioc');assert.equal(body.instId,INST);assert.ok(Number(body.sz)<=Number(MAX_BTC));
 assert.equal(ex.calls.filter(c=>c.startsWith('POST')).length,1);
 const text=JSON.stringify(r);for(const s of [UID,MAIN,...Object.values(CREDS)])assert.equal(text.includes(s),false);
 assert.doesNotThrow(()=>assertNoSecrets(r,Object.values(CREDS)));
});

test('dryrun never posts; partial and unfilled IOC are reported as such',async()=>{
 let {r,ex}=await run({},{execute:false});assert.equal(r.status,'dry_run_ready_not_submitted');assert.equal(r.orders_submitted,0);assert.equal(ex.posted(),0);
 ({r}=await run({detail:{state:'canceled',accFillSz:'0.0001',avgPx:'47600',fee:'-0.0047',feeCcy:'USDT'}}));assert.equal(r.result,'partially_filled_remainder_canceled');assert.equal(r.order.sold_btc,'0.0001');
 ({r}=await run({detail:{state:'canceled',accFillSz:'0',avgPx:'',fee:'0',feeCcy:'USDT'}}));assert.equal(r.result,'not_filled_ioc_canceled');assert.equal(r.order.sold_btc,'0');
});

test('fails closed: wrong account, main account, read-only, withdraw perm stop before any balance read or order',async()=>{
 const cases=[
  ['hash mismatch',{config:{code:'0',data:[{uid:'1',mainUid:MAIN,perm:'trade'}]}}],
  ['main account',{config:{code:'0',data:[{uid:UID,mainUid:UID,perm:'trade'}]}}],
  ['read only',{config:{code:'0',data:[{uid:UID,mainUid:MAIN,perm:'read_only'}]}}],
  ['withdraw perm',{config:{code:'0',data:[{uid:UID,mainUid:MAIN,perm:'trade,withdraw'}]}}]
 ];
 for(const [name,o] of cases){
  const {r,ex}=await run(o);
  assert.equal(r.status,'blocked_account_or_permission',name);assert.equal(r.orders_submitted,0,name);assert.equal(r.pre_balance,null,name);
  assert.deepEqual(ex.calls,['GET /api/v5/account/config'],name);
 }
});

test('blocks: no BTC, dust below minimum, reused round, rejected order',async()=>{
 let {r,ex}=await run({btc:'0'});assert.equal(r.status,'blocked_btc_below_min_order_size');assert.equal(ex.posted(),0);
 ({r,ex}=await run({btc:'0.000005'}));assert.equal(r.status,'blocked_btc_below_min_order_size');assert.equal(ex.posted(),0);
 ({r,ex}=await run({dup:true}));assert.equal(r.status,'blocked_order_round_already_used');assert.equal(ex.posted(),0);assert.equal(r.orders_submitted,0);
 ({r,ex}=await run({reject:true}));assert.equal(r.status,'order_rejected');assert.equal(r.orders_submitted,0);assert.equal(r.error_code,'51008');
 await assert.rejects(runOneShotSell({makeClient:()=>null,expectedHash:'zz',round:'R-1',execute:true}),/expected_hash_invalid/);
});

test('one-time authorization is cumulative across runs and read from the exchange',async()=>{
 const sold=(sz,state='filled',id='lzsell'+'a'.repeat(24))=>({clOrdId:id,state,accFillSz:sz});
 // fully consumed by an earlier run (fresh order_round must not help)
 let {r,ex}=await run({history:{code:'0',data:[sold('0.00024416')]}});
 assert.equal(r.status,'blocked_btc_below_min_order_size');assert.equal(ex.posted(),0);assert.equal(r.authorization.remaining_btc,'0.00000000559');   // only dust left
 ({r,ex}=await run({history:{code:'0',data:[sold('0.00024416559')]}}));assert.equal(r.status,'blocked_authorization_consumed');assert.equal(ex.posted(),0);
 // an earlier partial fill leaves only the remainder
 ({r,ex}=await run({archive:{code:'0',data:[sold('0.0001')]}}));
 assert.equal(r.status,'order_submitted_filled');assert.equal(r.authorization.already_sold_btc,'0.0001');
 assert.ok(Number(JSON.parse(ex.calls.find(c=>c.startsWith('BODY ')).slice(5)).sz)<=0.00014416559);
 // unrelated orders do not count; an earlier lzsell order still open blocks
 ({r}=await run({history:{code:'0',data:[{clOrdId:'other',state:'filled',accFillSz:'1'}]}}));assert.equal(r.status,'order_submitted_filled');
 ({r,ex}=await run({history:{code:'0',data:[sold('0','live')]}}));assert.equal(r.status,'blocked_open_order_exists');assert.equal(ex.posted(),0);
 assert.equal(consumedBtc([sold('0.0001'),sold('0.00005')]),150000000n);
});

test('fails closed on any indeterminate lookup',async()=>{
 for(const [name,o] of [['history error',{history:{code:'50011',msg:'rate limit',data:[]}}],['archive error',{archive:{code:'50011',msg:'x',data:[]}}],
  ['history page full',{history:{code:'0',data:Array.from({length:100},()=>({clOrdId:'other',state:'filled',accFillSz:'0'}))}}]]){
  const {r,ex}=await run(o);assert.equal(r.status,'blocked_history_lookup_indeterminate',name);assert.equal(ex.posted(),0,name);
 }
 const {r,ex}=await run({dupErr:true});assert.equal(r.status,'blocked_duplicate_lookup_indeterminate');assert.equal(ex.posted(),0);assert.equal(r.orders_submitted,0);
});

test('target account is pinned in code, not chosen by the caller',async()=>{
 // caller supplies the hash of another sub-account that is not the pinned target
 await assert.rejects(runOneShotSell({makeClient:()=>null,expectedHash:HASH,pinnedHash:'0123456789abcdef',round:'R-1',execute:true}),/expected_hash_not_pinned_target/);
 // default pin (the repo constant) also refuses an arbitrary hash
 await assert.rejects(runOneShotSell({makeClient:()=>null,expectedHash:HASH,round:'R-1',execute:true}),/expected_hash_not_pinned_target/);
 // key belongs to a different sub-account than the pin: stops before any balance read
 const {r,ex}=await run({},{pinnedHash:'dc5657b650a7580e',expectedHash:'dc5657b650a7580e'});
 assert.equal(r.status,'blocked_account_or_permission');assert.deepEqual(ex.calls,['GET /api/v5/account/config']);
});

test('the legacy sell shares the cap with the round-trip workflow (lzrts counts, an open lzrtb blocks)',()=>{
 const row=(id,sz,state='filled')=>({clOrdId:id,state,accFillSz:sz});
 assert.equal(consumedBtc([row('lzrts'+'a'.repeat(24),'0.0001')]),100000000n);
 assert.equal(consumedBtc([row('lzrtb'+'b'.repeat(24),'0.0001')]),0n);
 assert.throws(()=>consumedBtc([row('lzrtb'+'b'.repeat(24),'0','live')]),/open_order_exists/);
});
