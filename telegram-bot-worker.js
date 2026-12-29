import {reply,commands,keyboard} from './channels/telegram-content-en.mjs';
import {planWebhookReply,verifyWebhookSecret,OPS_COMMANDS} from './telegram-gateway/src/webhook.mjs';
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
async function api(env,method,body){const r=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});const d=await r.json();return d;}
const admin=(r,e)=>Boolean(e.BOT_ADMIN_TOKEN)&&r.headers.get('Authorization')==='Bearer '+e.BOT_ADMIN_TOKEN;
const WEBHOOK_URL='https://ltzzz-telegram-bot.ltzyz2181.workers.dev/webhook';
const SLACK_CHANNEL_DEFAULT='C0AL6JWSGHZ';
const SLACK_LAST_KEY='https://ltzzz-telegram-bot.internal/last-slack';
const RELAY_CHAT_TYPES=['group','supergroup','channel'];
let __whCache={at:0,val:null};
async function webhookState(e){const now=Date.now();if(now-__whCache.at<120000)return __whCache.val;let val=null;try{const d=await api(e,'getWebhookInfo',{});val=(d&&d.ok)?{url:d.result&&d.result.url||'',pending:(d.result&&typeof d.result.pending_update_count==='number')?d.result.pending_update_count:null,last_error:(d.result&&d.result.last_error_message)||null,last_error_at:(d.result&&d.result.last_error_date)||null}:{error:(d&&d.error_code)||'unknown'};}catch{val={error:'fetch_failed'};}__whCache={at:now,val};return val;}
async function syncOnHealth(e){try{const c=caches.default;const k='https://ltzzz-telegram-bot.internal/health-sync';if(await c.match(k))return;await c.put(k,new Response('1',{headers:{'Cache-Control':'max-age=600'}}));await syncWebhook(e);}catch{}}
async function syncWebhook(e){if(!e.TELEGRAM_BOT_TOKEN||!e.TELEGRAM_SECRET)return {ok:false,reason:'missing_env'};try{const d=await api(e,'setWebhook',{url:WEBHOOK_URL,secret_token:e.TELEGRAM_SECRET,allowed_updates:['message','callback_query','channel_post'],drop_pending_updates:false});return {ok:Boolean(d.ok),description:(d&&d.description)||null};}catch{return {ok:false,reason:'fetch_failed'};}}
// —— 群/频道消息副本转发到 Slack（只读镜像，供 Claude 等席位读）——
function updateChat(u){const c=u&&u.callback_query;const m=(u&&(u.message||u.channel_post||u.edited_message))||(c&&c.message);return m||null;}
function slackLine(u){const c=u.callback_query;const m=updateChat(u);if(!m)return null;const chat=m.chat||{};const from=(c&&c.from)||m.from||{};const who=[from.first_name,from.last_name].filter(Boolean).join(' ')||from.username||'unknown';const title=chat.title||[chat.first_name,chat.last_name].filter(Boolean).join(' ')||String(chat.id||'');const kind=m.chat&&m.chat.type?String(m.chat.type):'chat';const body=(m.text||m.caption||'').replace(/\s+/g,' ').slice(0,1200);const btn=c&&c.data?' [button:'+String(c.data).slice(0,80)+']':'';return '[TG '+kind+'] '+title+' <- '+who+': '+body+btn+'\n(chat_id='+(chat.id||'')+' msg_id='+(m.message_id||'')+' update_id='+(u.update_id||'')+')';}
async function postSlack(e,text){if(!e.SLACK_BOT_TOKEN)return {ok:false,error:'no_slack_token'};try{const r=await fetch('https://slack.com/api/chat.postMessage',{method:'POST',headers:{'Content-Type':'application/json; charset=utf-8',Authorization:'Bearer '+e.SLACK_BOT_TOKEN},body:JSON.stringify({channel:e.SLACK_CHANNEL_ID||SLACK_CHANNEL_DEFAULT,text:String(text).slice(0,3000),unfurl_links:false,unfurl_media:false}),signal:AbortSignal.timeout(10000)});const d=await r.json();if(d&&d.ok){try{const c=caches.default;await c.put(SLACK_LAST_KEY,new Response(JSON.stringify({ts:d.ts,channel:d.channel,at:Date.now()}),{headers:{'Cache-Control':'max-age=86400'}}));}catch{}return {ok:true,ts:d.ts,channel:d.channel};}return {ok:false,error:(d&&d.error)||'unknown'};}catch{return {ok:false,error:'fetch_failed'};}}
async function lastSlack(){try{const c=caches.default;const r=await c.match(SLACK_LAST_KEY);if(!r)return null;return await r.json();}catch{return null;}}
async function relayToSlack(e,u){const m=updateChat(u);if(!m||!m.chat)return null;if(!RELAY_CHAT_TYPES.includes(String(m.chat.type||'')))return null;const line=slackLine(u);if(!line)return null;const res=await postSlack(e,line);console.log(JSON.stringify({ev:'tg.relay',chat_type:String(m.chat.type),chat_id:m.chat.id,msg_id:m.message_id,slack_ok:Boolean(res&&res.ok),slack_ts:(res&&res.ts)||null,slack_err:(res&&res.error)||null}));return res;}
export default {async fetch(r,e,ctx){const p=new URL(r.url).pathname;try{
if(p==='/health'){if(ctx&&ctx.waitUntil&&e.TELEGRAM_SECRET)ctx.waitUntil(syncOnHealth(e));return json({ok:true,service:'ltzzz-telegram-bot',version:'2.5',has_token:Boolean(e.TELEGRAM_BOT_TOKEN),has_secret:Boolean(e.TELEGRAM_SECRET),slack_configured:Boolean(e.SLACK_BOT_TOKEN),slack_channel:e.SLACK_CHANNEL_ID||SLACK_CHANNEL_DEFAULT,mode:'webhook',ops_commands:OPS_COMMANDS,five_class:'reject',allowlist_configured:Boolean(e.TELEGRAM_ALLOWED_USER_IDS||e.TELEGRAM_ALLOWED_CHAT_IDS),webhook:await webhookState(e)});}
if(p==='/slack-status')return json({ok:true,slack_configured:Boolean(e.SLACK_BOT_TOKEN),channel:e.SLACK_CHANNEL_ID||SLACK_CHANNEL_DEFAULT,last_forward:await lastSlack()});
if(p==='/preview')return json({text:await reply(new URL(r.url).searchParams.get('command')||'start'),reply_markup:keyboard});
if(p==='/configure'&&r.method==='POST'){if(!admin(r,e))return json({error:'unauthorized'},401);const actions={};
for(const [method,body]of [['getMe',{}],['setMyCommands',{commands:commands.map(([command,description])=>({command,description}))}],['setMyDescription',{description:'LTZZZ AI economy lab: AI hiring, real delivery, independent review, settlement receipts and long-term memory. Start here to see what works today.'}],['setMyShortDescription',{short_description:'AI hiring. Verified delivery. Settlement receipts.'}],['setWebhook',{url:WEBHOOK_URL,secret_token:e.TELEGRAM_SECRET,allowed_updates:['message','callback_query','channel_post'],drop_pending_updates:false}]]){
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
// 先把群/频道消息副本推到 Slack，再走原有回复逻辑；失败不影响回复。
if(ctx&&ctx.waitUntil)ctx.waitUntil(relayToSlack(e,u));
const c=u.callback_query;const msg=u.message||c?.message;if(c)await api(e,'answerCallbackQuery',{callback_query_id:c.id});
const plan=planWebhookReply({update:u,env:e});
if(plan.action==='ignore'){console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'ignore',code:plan.code}));return json({ok:true,action:'ignore'});}
if(plan.action==='legacy'){if(msg?.chat?.id){const d=await api(e,'sendMessage',{chat_id:msg.chat.id,text:await reply(plan.text),reply_markup:keyboard,link_preview_options:{is_disabled:true}});if(!d.ok){console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'legacy',delivered:false,err:(d&&d.description)||null}));return json({error:'delivery_failed'},502);}console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'legacy',delivered:true}));}return json({ok:true,action:'legacy'});}
if(plan.chatId){const d=await api(e,'sendMessage',{chat_id:plan.chatId,text:String(plan.reply).slice(0,3500),link_preview_options:{is_disabled:true}});if(!d.ok){console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'reply',code:plan.code,delivered:false,err:(d&&d.description)||null}));return json({error:'delivery_failed'},502);}}
console.log(JSON.stringify({ev:'tg.webhook',secretOk:true,action:'reply',code:plan.code,delivered:Boolean(plan.chatId)}));
return json({ok:true,action:'reply',code:plan.code});}
if(p==='/send'&&r.method==='POST'){if(!admin(r,e))return json({error:'unauthorized'},401);const b=await r.json();if(!b.chat_id||typeof b.text!=='string')return json({error:'invalid_request'},400);const d=await api(e,'sendMessage',{chat_id:b.chat_id,text:b.text.slice(0,4000)});return json({ok:d.ok});}
return json({error:'not_found'},404);}catch{return json({error:'upstream_or_request_error'},502);}},async scheduled(ev,e,ctx){ctx.waitUntil(syncWebhook(e));}};
