// HTTP 侧通道：/health、/notify、/task、/tasks。
// 从 gateway.mjs 拆出，便于用假 ws/taskStore 做席位鉴权集成测试。

import http from 'node:http';

import { healthIdentity } from './instance.mjs';
import { authorize } from './seat-auth.mjs';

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

function hasAnyToken(config) {
  return Boolean(config.notifyToken) || Object.keys(config.seatTokens || {}).length > 0;
}

export function createGatewayHttpServer({
  config,
  runtime,
  audit,
  taskStore,
  deduper,
  getGatewayStatus,
  sendMessage
}) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      if (req.method === 'GET' && url.pathname === '/health') {
        const status = getGatewayStatus ? getGatewayStatus() : {};
        return json(res, 200, {
          ok: true,
          service: 'ltzzz-wecom-gateway',
          ...healthIdentity(runtime),
          botId: config.botId,
          connected: Boolean(status.connected),
          authenticated: Boolean(status.authenticated),
          uptimeSec: status.uptimeSec || 0,
          tasks: taskStore.counts(),
          dedupeSize: deduper.size(),
          orchestratorConfigured: Boolean(config.orchestratorUrl),
          auth: config.isBootstrapAuth ? 'bootstrap' : 'allowlist',
          seatTokensConfigured: Boolean(config.hasSeatTokens),
          seatTokenCount: Object.keys(config.seatTokens || {}).length,
          lastError: status.lastError || ''
        });
      }

      if (url.pathname === '/notify' && req.method === 'POST') {
        if (!hasAnyToken(config)) return json(res, 503, { error: 'notify_token_not_configured' });
        const auth = authorize(req.headers.authorization, config);
        if (!auth.ok) return json(res, 401, { error: 'unauthorized' });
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
          await sendMessage(chatid, { msgtype: 'markdown', markdown: { content } });
        } catch (error) {
          await audit.info('notify_failed', { chatid, seat: auth.seat, error: describeError(error) });
          throw error;
        }
        await audit.info('sent', { chatid, chars: content.length, source: 'http_notify', seat: auth.seat });
        return json(res, 200, { ok: true, chatid, chars: content.length, seat: auth.seat });
      }

      if (url.pathname === '/task' && req.method === 'POST') {
        if (!hasAnyToken(config)) return json(res, 503, { error: 'notify_token_not_configured' });
        const auth = authorize(req.headers.authorization, config);
        if (!auth.ok) return json(res, 401, { error: 'unauthorized' });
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
          text,
          seat: auth.seat
        });
        await audit.info('task_created', {
          task_id: task.id,
          msgid,
          source: 'http_task',
          duplicate,
          seat: auth.seat
        });
        return json(res, 200, { ok: true, duplicate, task, seat: auth.seat });
      }

      if (url.pathname === '/tasks' && req.method === 'GET') {
        if (!hasAnyToken(config)) return json(res, 503, { error: 'notify_token_not_configured' });
        const auth = authorize(req.headers.authorization, config);
        if (!auth.ok) return json(res, 401, { error: 'unauthorized' });
        return json(res, 200, { ok: true, tasks: taskStore.recent(20), seat: auth.seat });
      }

      return json(res, 404, { error: 'not_found' });
    } catch (error) {
      return json(res, 500, { error: describeError(error) });
    }
  });
}
