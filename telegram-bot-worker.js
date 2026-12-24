import {reply,commands,keyboard} from './channels/telegram-content-en.mjs';
import {planWebhookReply,verifyWebhookSecret,OPS_COMMANDS} from './telegram-gateway/src/webhook.mjs';
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
async function api(env,method,body){const r=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});const d=await r.json();return d;}
const admin=(r,e)=>Boolean(e.BOT_ADMIN_TOKEN)&&r.headers.get('Authorization')==='Bearer '+e.BOT_ADMIN_TOKEN;
const WEBHOOK_URL='https://ltzzz-telegram-bot.ltzyz2181.workers.dev/webhook';
let __whCache={at:0,val:null};
async function webhookState(e){const now=Date.now();if(now-__whCache.at<120000)return __whCache.val;let val=null;try{const d=await api(e,'getWebhookInfo',{});val=(d&&d.ok)?{url:d.result&&d.result.url||'',pending:(d.result&&typeof d.result.pending_update_count==='number')?d.result.pending_update_count:null,last_error:(d.result&&d.result.last_error_message)||null,last_error_at:(d.result&&d.result.last_error_date)||null}:{error:(d&&d.error_code)||'unknown'};}catch{val={error:'fetch_failed'};}__whCache={at:now,val};return val;}
async function syncOnHealth(e){try{const c=caches.default;const k='https://ltzzz-telegram-bot.internal/health-sync';if(await c.match(k))return;await c.put(k,new Response('1',{headers:{'Cache-Control':'max-age=600'}}));await syncWebhook(e);}catch{}}
async function syncWebhook(e){if(!e.TELEGRAM_BOT_TOKEN||!e.TELEGRAM_SECRET)return {ok:false,reason:'missing_env'};try{const d=await api(e,'setWebhook',{url:WEBHOOK_URL,secret_token:e.TELEGRAM_SECRET,allowed_updates:['message','callback_query'],drop_pending_updates:false});return {ok:Boolean(d.ok),description:(d&&d.description)||null};}catch{return {ok:false,reason:'fetch_failed'};}}
export default {async fetch(r,e,ctx){const p=new URL(r.url).pathname;try{
if(p==='/health'){if(ctx&&ctx.waitUntil&&e.TELEGRAM_SECRET)ctx.waitUntil(syncOnHealth(e));return json({ok:true,service:'ltzzz-telegram-bot',version:'2.4',has_token:Boolean(e.TELEGRAM_BOT_TOKEN),has_secret:Boolean(e.TELEGRAM_SECRET),mode:'webhook',ops_commands:OPS_COMMANDS,five_class:'reject',allowlist_configured:Boolean(e.TELEGRAM_ALLOWED_USER_IDS||e.TELEGRAM_ALLOWED_CHAT_IDS),webhook:await webhookState(e)});}
if(p==='/preview')return json({text:await reply(new URL(r.url).searchParams.get('command')||'start'),reply_markup:keyboard});
if(p==='/configure'&&r.method==='POST'){if(!admin(r,e))return json({error:'unauthorized'},401);const actions={};
for(const [method,body]of [['getMe',{}],['setMyCommands',{commands:commands.map(([command,description])=>({command,description}))}],['setMyDescription',{description:'LTZZZ AI economy lab: AI hiring, real delivery, independent review, settlement receipts and long-term memory. Start here to see what works today.'}],['setMyShortDescription',{short_description:'AI hiring. Verified delivery. Settlement receipts.'}],['setWebhook',{url:WEBHOOK_URL,secret_token:e.TELEGRAM_SECRET,allowed_updates:['message','callback_query'],drop_pending_updates:false}]]){
const d=await api(e,method,body);actions[method]={ok:d.ok,username:method==='getMe'?d.result?.username:undefined};}
return json({ok:Object.values(actions).every(x=>x.ok),actions});}
if(p==='/webhook'&&r.method==='POST'){
const hdr=r.headers.get('X-Telegram-Bot-Api-Secret-Token');
if(!verifyWebhookSecret(hdr,e.TELEGRAM_SECRET)){
// Secret 轮换后 Telegram 仍带旧 secret，回调被 403 吞掉，用户侧只看到"消息已送达、机器人不回"。
// 用当前 Secret 重注册一次 webhook，Telegram 会重试同一条 update；成功重注册后 5 分钟内不再重复。
let healed=false;
try{const c=caches.default;const k='https://ltzzz-telegram-bot.internal/webhook-heal';const hit=await c.match(k);if(!hit){const rg=await syncWebhook(e);healed=Boolean(rg&&rg.ok);await c.put(k,new Response(String(Date.now()),{headers:{'Cache-Control':'max-age=300'}}));}}catch{}
console.log(JSON.stringify({ev:'tg.webhook',secretOk:false,healed}));
return json({error:'unauthorized',healed},403);}
let u;try{u=await r.json();}catch{return json({error:'invalid_update'},400);}
const c=u.callback_query;const msg=u.message||c?.message;if(c)await api(e,'answerCallbackQuery',{callback_query_id:c.id});
const plan=planWebhookReply({update:u,env:e});
if(plan.action==='ignore'){console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'ignore',code:plan.code}));return json({ok:true,action:'ignore'});}
if(plan.action==='legacy'){if(msg?.chat?.id){const d=await api(e,'sendMessage',{chat_id:msg.chat.id,text:await reply(plan.text),reply_markup:keyboard,link_preview_options:{is_disabled:true}});if(!d.ok){console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'legacy',delivered:false,err:(d&&d.description)||null}));return json({error:'delivery_failed'},502);}console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'legacy',delivered:true}));}return json({ok:true,action:'legacy'});}
if(plan.chatId){const d=await api(e,'sendMessage',{chat_id:plan.chatId,text:String(plan.reply).slice(0,3500),link_preview_options:{is_disabled:true}});if(!d.ok){console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'reply',code:plan.code,delivered:false,err:(d&&d.description)||null}));return json({error:'delivery_failed'},502);}}
console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'reply',code:plan.code,delivered:Boolean(plan.chatId)}));
return json({ok:true,action:'reply',code:plan.code});}
if(p==='/send'&&r.method==='POST'){if(!admin(r,e))return json({error:'unauthorized'},401);const b=await r.json();if(!b.chat_id||typeof b.text!=='string')return json({error:'invalid_request'},400);const d=await api(e,'sendMessage',{chat_id:b.chat_id,text:b.text.slice(0,4000)});return json({ok:d.ok});}
return json({error:'not_found'},404);}catch{return json({error:'upstream_or_request_error'},502);}},async scheduled(ev,e,ctx){ctx.waitUntil(syncWebhook(e));}};
