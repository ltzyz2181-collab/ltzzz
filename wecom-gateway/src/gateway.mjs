// LTZZZ 企业微信智能机器人网关
// 运行：node --env-file=.env src/gateway.mjs
// 只允许单实例：同一 Bot 只能被一个长连接订阅，因此用 dataDir/gateway.lock 防双开。

import http from 'node:http';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import AiBot, { generateReqId } from '@wecom/aibot-node-sdk';

import { loadConfig, publicConfig } from './config.mjs';
import { AuditLog } from './audit.mjs';
import { TaskStore } from './task-store.mjs';
import { MessageDeduper } from './dedupe.mjs';
import { routeMessage } from './router.mjs';
import { buildRuntime, healthIdentity } from './instance.mjs';
import { callOrchestrator } from './orchestrator.mjs';

// 版本号以 package.json 为唯一来源，保证 /health 与 /whoami 永远一致。
async function loadVersion() {
  try {
    const raw = await readFile(new URL('../package.json', import.meta.url), 'utf8');
    return String(JSON.parse(raw).version || '').trim() || '0.0.0';
  } catch {
    return '0.0.0';
  }
}
const VERSION = await loadVersion();

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  if (x.length !== y.length) return false;
  return timingSafeEqual(x, y);
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

async function readBody(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('body_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function fingerprint(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 10);
}
function describeError(error) {
  if (!error) return 'unknown_error';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  const parts = [];
  if (error.errcode !== undefined) parts.push(`errcode=${error.errcode}`);
  if (error.errmsg) parts.push(`errmsg=${error.errmsg}`);
  if (error.hint) parts.push(`hint=${error.hint}`);
  if (parts.length) return parts.join(' ');
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

async function acquireLock(dataDir) {
  await mkdir(dataDir, { recursive: true });
  const lockFile = path.join(dataDir, 'gateway.lock');
  try {
    const raw = await readFile(lockFile, 'utf8');
    const info = JSON.parse(raw);
    if (info && Number.isInteger(info.pid)) {
      try {
        process.kill(info.pid, 0);
        throw new Error(`已有网关实例在运行：pid=${info.pid} host=${info.host || '?'}`);
      } catch (error) {
        if (String(error.message).startsWith('已有网关实例')) throw error;
        // pid 不存在，锁文件是残留，继续清理
      }
    }
  } catch (error) {
    if (String(error.message).startsWith('已有网关实例')) throw error;
  }
  await writeFile(lockFile, JSON.stringify({ pid: process.pid, host: hostname(), at: new Date().toISOString() }), 'utf8');
  return async () => {
    try {
      await unlink(lockFile);
    } catch {
      // 已删除
    }
  };
}

function extractText(frame) {
  const body = frame && frame.body ? frame.body : {};
  if (body.text && typeof body.text.content === 'string') return body.text.content;
  if (body.voice && typeof body.voice.content === 'string') return body.voice.content;
  return '';
}

function extractContext(frame) {
  const body = frame && frame.body ? frame.body : {};
  return {
    msgid: String(body.msgid || ''),
    userid: String((body.from && body.from.userid) || ''),
    chattype: String(body.chattype || ''),
    chatid: String(body.chatid || ''),
    msgtype: String(body.msgtype || '')
  };
}

async function dispatchSeat({ seat, task, ctx, text }) {
  const safeSeat = String(seat || '').replace(/[^a-z0-9_]/g, '');
  if (!safeSeat) throw new Error('invalid_seat');
  const repoRoot = path.resolve(process.cwd(), '..');
  const dir = path.join(repoRoot, 'ops', 'dispatch', 'inbox', safeSeat);
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const file = path.join(dir, 'ORCH-' + stamp + '-' + safeSeat + '.md');
  const body = [
    '# 派单｜' + task.id, '', '- task_id: ' + task.id, '- 承接席：' + safeSeat,
    '- 来源：企业微信 ' + (ctx.chattype || 'single') + ' / @seat 分流',
    '- 建立时间：' + new Date().toISOString(),
    '- 性质：自动派单。不改资金/签名/凭据；做不到就回执 blocked，不要写 done。',
    '', '## 任务正文', '', text, '', '## 回执', '',
    '把结果写进同目录 ' + task.id + '-RECEIPT.md，含执行人、证据路径、状态（done/blocked）。',
    '', '完成后调用网关：POST http://127.0.0.1:8787/result  JSON {"task_id":"' + task.id + '","content":"..."}；网关会回发到原会话。'
  ].join('\n');
  await writeFile(file, body, 'utf8');
  return { path: file };
}

async function main() {
  const args = process.argv.slice(2);
  const config = loadConfig(process.env);

  if (args.includes('--check')) {
    log('config ok', JSON.stringify(publicConfig(config)));
    return;
  }

  await mkdir(config.dataDir, { recursive: true });
  const releaseLock = await acquireLock(config.dataDir);
  const audit = new AuditLog(config.dataDir);
  const taskStore = new TaskStore(config.dataDir);
  await taskStore.load();
  const deduper = new MessageDeduper(config.dataDir);
  await deduper.load();

  const startedAt = Date.now();
  const runtime = buildRuntime({ version: VERSION, config, startedAt });
  const gatewayStatus = {
    connected: false,
    authenticated: false,
    lastError: '',
    version: VERSION
  };

  const deps = {
    config,
    runtime,
    audit,
    taskStore,
    getGatewayStatus: () => ({
      ...gatewayStatus,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000)
    }),
    callOrchestrator: (question) => callOrchestrator(question, config),
    dispatchSeat: (args) => dispatchSeat(args)
  };

  const wsClient = new AiBot.WSClient({
    botId: config.botId,
    secret: config.secret,
    maxReconnectAttempts: -1,
    logger: {
      debug: () => {},
      info: (...a) => log('[sdk]', ...a),
      warn: (...a) => log('[sdk:warn]', ...a),
      error: (...a) => log('[sdk:error]', ...a)
    }
  });

  wsClient.on('connected', () => {
    gatewayStatus.connected = true;
    gatewayStatus.lastError = '';
    log('ws connected');
  });

  wsClient.on('authenticated', () => {
    gatewayStatus.authenticated = true;
    log('ws authenticated');
    audit.info('gateway_authenticated', { bot_id: config.botId });
  });

  wsClient.on('disconnected', (reason) => {
    gatewayStatus.connected = false;
    gatewayStatus.authenticated = false;
    log('ws disconnected', reason || '');
    audit.info('gateway_disconnected', { reason: String(reason || '') });
  });

  wsClient.on('reconnecting', (attempt) => {
    log('ws reconnecting', attempt);
  });

  wsClient.on('error', (error) => {
    gatewayStatus.lastError = String(error && error.message ? error.message : error);
    log('ws error', gatewayStatus.lastError);
    audit.info('gateway_error', { error: gatewayStatus.lastError });
  });

  wsClient.on('event.enter_chat', async (frame) => {
    try {
      await wsClient.replyWelcome(frame, {
        msgtype: 'text',
        text: {
          content:
            '我是 LTZZZ调度台。发 `/help` 看命令；发 `/whoami` 查看你的 userid；发 `/task <内容>` 建任务。'
        }
      });
    } catch (error) {
      log('welcome failed', error.message);
    }
  });

  wsClient.on('message.text', async (frame) => {
    const ctx = extractContext(frame);
    const text = extractText(frame);
    const msgid = ctx.msgid || fingerprint(`${ctx.userid}:${text}:${Date.now()}`);

    await audit.info('received', {
      msgid,
      userid: ctx.userid,
      chattype: ctx.chattype,
      chatid: ctx.chatid,
      text_preview: text.slice(0, 80)
    });

    const dedupe = await deduper.checkAndMark(msgid, { userid: ctx.userid, chattype: ctx.chattype });
    if (dedupe.duplicate) {
      await audit.info('duplicate_ignored', { msgid, userid: ctx.userid });
      return;
    }

    let reply;
    try {
      const result = await routeMessage({ ...ctx, text, msgid }, deps);
      reply = result.reply;
      await audit.info('processed', { msgid, task_id: result.task ? result.task.id : '', state: result.task ? result.task.state : 'command' });
    } catch (error) {
      reply = `处理失败：${String(error.message || error)}`;
      await audit.info('process_error', { msgid, error: String(error.message || error) });
    }

    try {
      const streamId = generateReqId('stream');
      await wsClient.replyStream(frame, streamId, reply, true);
      await audit.info('replied', { msgid, ok: true, chars: reply.length });
    } catch (error) {
      await audit.info('replied', { msgid, ok: false, error: String(error.message || error) });
      log('reply failed', error.message);
    }
  });

  wsClient.on('message.image', async (frame) => {
    const ctx = extractContext(frame);
    await audit.info('received', { msgid: ctx.msgid, userid: ctx.userid, chattype: ctx.chattype, msgtype: 'image' });
    try {
      await wsClient.replyStream(frame, generateReqId('stream'), '收到图片。v1 暂不解析图片，请改用文字或文件。', true);
    } catch (error) {
      log('image reply failed', error.message);
    }
  });

  wsClient.on('message.file', async (frame) => {
    const ctx = extractContext(frame);
    await audit.info('received', { msgid: ctx.msgid, userid: ctx.userid, chattype: ctx.chattype, msgtype: 'file' });
    try {
      await wsClient.replyStream(frame, generateReqId('stream'), '收到文件。v1 暂不落盘附件，请先把要点发成文字。', true);
    } catch (error) {
      log('file reply failed', error.message);
    }
  });

  const httpServer = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const authHeader = String(req.headers.authorization || '');
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
      const protectedOk = config.notifyToken ? safeEqual(bearer, config.notifyToken) : false;

      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, {
          ok: true,
          service: 'ltzzz-wecom-gateway',
          ...healthIdentity(runtime),
          botId: config.botId,
          connected: gatewayStatus.connected,
          authenticated: gatewayStatus.authenticated,
          uptimeSec: Math.round((Date.now() - startedAt) / 1000),
          tasks: taskStore.counts(),
          dedupeSize: deduper.size(),
          orchestratorConfigured: Boolean(config.orchestratorUrl),
          auth: config.isBootstrapAuth ? 'bootstrap' : 'allowlist',
          lastError: gatewayStatus.lastError
        });
      }

      if (url.pathname === '/notify' && req.method === 'POST') {
        if (!config.notifyToken) return json(res, 503, { error: 'notify_token_not_configured' });
        if (!protectedOk) return json(res, 401, { error: 'unauthorized' });
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          return json(res, 400, { error: 'invalid_json' });
        }
        const chatid = String((body && body.chatid) || '').trim();
        const content = String((body && body.content) || '').trim();
        if (!chatid || !content) return json(res, 400, { error: 'chatid and content are required' });
        if (content.length > config.maxReplyChars) return json(res, 413, { error: 'content_too_long' });
        try {
          await wsClient.sendMessage(chatid, { msgtype: 'markdown', markdown: { content } });
        } catch (error) {
          await audit.info('notify_failed', { chatid, error: describeError(error) });
          throw error;
        }
        await audit.info('sent', { chatid, chars: content.length, source: 'http_notify' });
        return json(res, 200, { ok: true, chatid, chars: content.length });
      }

      if (url.pathname === '/result' && req.method === 'POST') {
        if (!config.notifyToken) return json(res, 503, { error: 'notify_token_not_configured' });
        if (!protectedOk) return json(res, 401, { error: 'unauthorized' });
        const raw = await readBody(req);
        let body; try { body = JSON.parse(raw); } catch { return json(res, 400, { error: 'invalid_json' }); }
        const taskId = String((body && body.task_id) || '').trim();
        const content = String((body && body.content) || '').trim();
        if (!taskId || !content) return json(res, 400, { error: 'task_id and content are required' });
        const task = taskStore.get(taskId);
        if (!task) return json(res, 404, { error: 'task_not_found' });
        const target = String(task.chatid || task.userid || '').trim();
        if (!target) return json(res, 400, { error: 'no_target_for_task' });
        try { await wsClient.sendMessage(target, { msgtype: 'markdown', markdown: { content: content.slice(0, config.maxReplyChars) } }); }
        catch (error) { await audit.info('result_failed', { task_id: taskId, error: describeError(error), seat: matchedSeat }); return json(res, 502, { error: 'send_failed', detail: describeError(error) }); }
        await taskStore.transition(taskId, 'done', 'result posted');
        await audit.info('result_sent', { task_id: taskId, seat: matchedSeat, chars: content.length });
        return json(res, 200, { ok: true, task_id: taskId, target: task.chattype === 'group' ? 'group' : 'single' });
      }

      if (url.pathname === '/dispatch' && req.method === 'POST') {
        if (!config.notifyToken) return json(res, 503, { error: 'notify_token_not_configured' });
        if (!protectedOk) return json(res, 401, { error: 'unauthorized' });
        const raw = await readBody(req);
        let body; try { body = JSON.parse(raw); } catch { return json(res, 400, { error: 'invalid_json' }); }
        const ctx = { msgid: String(body.msgid || 'http-' + Date.now()), userid: String(body.userid || 'LiTianZhu'), chattype: String(body.chattype || 'single'), chatid: String(body.chatid || ''), text: String(body.text || '') };
        if (!ctx.text.trim()) return json(res, 400, { error: 'text is required' });
        const result = await routeMessage(ctx, deps);
        return json(res, 200, { ok: true, reply: result.reply, task: result.task });
      }

      if (url.pathname === '/task' && req.method === 'POST') {
        if (!config.notifyToken) return json(res, 503, { error: 'notify_token_not_configured' });
        if (!protectedOk) return json(res, 401, { error: 'unauthorized' });
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          return json(res, 400, { error: 'invalid_json' });
        }
        const text = String((body && body.text) || '').trim();
        if (!text) return json(res, 400, { error: 'text is required' });
        const msgid = String((body && body.msgid) || `http-${Date.now()}-${Math.random().toString(16).slice(2)}`);
        const { task, duplicate } = await taskStore.create({
          msgid,
          userid: String((body && body.userid) || 'http'),
          chattype: String((body && body.chattype) || 'single'),
          chatid: String((body && body.chatid) || ''),
          text
        });
        await audit.info('task_created', { task_id: task.id, msgid, source: 'http_task', duplicate });
        return json(res, 200, { ok: true, duplicate, task });
      }

      if (url.pathname === '/tasks' && req.method === 'GET') {
        if (!config.notifyToken) return json(res, 503, { error: 'notify_token_not_configured' });
        if (!protectedOk) return json(res, 401, { error: 'unauthorized' });
        return json(res, 200, { ok: true, tasks: taskStore.recent(20) });
      }

      return json(res, 404, { error: 'not_found' });
    } catch (error) {
      return json(res, 500, { error: describeError(error) });
    }
  });

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(config.httpPort, config.httpHost, resolve);
  });
  log(`http listening on ${config.httpHost}:${config.httpPort}`);

  wsClient.connect();
  log('gateway started', JSON.stringify(publicConfig(config)));

  const shutdown = async (signal) => {
    log('shutting down', signal);
    try {
      wsClient.disconnect();
    } catch {
      // 已断开
    }
    await new Promise((resolve) => httpServer.close(resolve));
    await releaseLock();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error(new Date().toISOString(), 'fatal', error.message || error);
  process.exit(1);
});
