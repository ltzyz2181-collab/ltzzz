// LTZZZ 企业微信智能机器人网关
// 运行：node --env-file=.env src/gateway.mjs
// 只允许单实例：同一 Bot 只能被一个长连接订阅，因此用 dataDir/gateway.lock 防双开。

import path from 'node:path';
import { createHash } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import AiBot, { generateReqId } from '@wecom/aibot-node-sdk';

import { loadConfig, publicConfig } from './config.mjs';
import { AuditLog } from './audit.mjs';
import { TaskStore } from './task-store.mjs';
import { MessageDeduper } from './dedupe.mjs';
import { routeMessage } from './router.mjs';
import { buildRuntime } from './instance.mjs';
import { callOrchestrator } from './orchestrator.mjs';
import { createGatewayHttpServer } from './http.mjs';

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

function fingerprint(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 10);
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
    callOrchestrator: (question) => callOrchestrator(question, config)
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

  const httpServer = createGatewayHttpServer({
    config,
    runtime,
    audit,
    taskStore,
    deduper,
    getGatewayStatus: () => ({
      ...gatewayStatus,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000)
    }),
    sendMessage: (chatid, message) => wsClient.sendMessage(chatid, message)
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
