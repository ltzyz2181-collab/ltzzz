// 消息路由：企业微信文本 → 命令解析 → 任务创建 / 编排调用 → 回复文本。
// 原则：Gateway 只做入口、路由、审计，不替各 AI 席位做业务裁决。

import { TASK_STATES } from './task-store.mjs';

function truncate(text, max) {
  const s = String(text == null ? '' : text);
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 20)) + '\n\n…（内容过长，已截断）';
}

function isAuthorized(userid, config) {
  if (config.isBootstrapAuth) return true;
  return config.allowedUserids.includes(String(userid || ''));
}

function formatTask(task) {
  return [
    `**任务** \`${task.id}\``,
    `状态：\`${task.state}\``,
    `来源：${task.chattype === 'group' ? '群聊' : '单聊'}${task.chatid ? ` / ${task.chatid}` : ''}`,
    `内容：${truncate(task.text, 300)}`
  ].join('\n');
}

function helpText(config) {
  return [
    '**LTZZZ调度台 · 命令**',
    '',
    '- `/whoami` 查看你的 userid / 会话信息',
    '- `/ping` 连通性探测',
    '- `/status` 网关状态与任务统计',
    '- `/task <内容>` 建任务并交给编排服务（未配置编排时只登记）',
    '- `/tasks` 最近 5 个任务',
    '- 直接发文本 = `/task`',
    '',
    `鉴权：${config.isBootstrapAuth ? 'bootstrap（尚未设置 allowlist）' : `allowlist（${config.allowedUserids.length} 人）`}`,
    `编排：${config.orchestratorConfigured ? '已配置' : '未配置（本地登记）'}`
  ].join('\n');
}

function statusText(deps) {
  const counts = deps.taskStore.counts();
  const countsLine = TASK_STATES.map((s) => `${s}:${counts[s] || 0}`).join(' · ');
  const gateway = deps.getGatewayStatus ? deps.getGatewayStatus() : {};
  return [
    '**LTZZZ调度台 · 状态**',
    '',
    `连接：${gateway.connected ? '已认证' : '未连接'}`,
    `运行：${gateway.uptimeSec ?? 0}s`,
    `任务：${countsLine}`,
    `鉴权：${deps.config.isBootstrapAuth ? 'bootstrap' : 'allowlist'}`,
    `编排：${deps.config.orchestratorConfigured ? '已配置' : '未配置'}`
  ].join('\n');
}

function whoamiText(ctx) {
  return [
    '**你的会话信息**',
    '',
    `userid：\`${ctx.userid || '(空)'}\``,
    `chattype：\`${ctx.chattype || '(空)'}\``,
    `chatid：\`${ctx.chatid || '(空)'}\``,
    `msgid：\`${ctx.msgid || '(空)'}\``
  ].join('\n');
}

async function handleTask(text, ctx, deps) {
  const { task, duplicate } = await deps.taskStore.create({
    msgid: ctx.msgid,
    userid: ctx.userid,
    chattype: ctx.chattype,
    chatid: ctx.chatid,
    text
  });

  if (duplicate) {
    await deps.audit.info('task_duplicate', { task_id: task.id, msgid: ctx.msgid });
    return { reply: `重复消息，已返回已有任务：\n\n${formatTask(task)}`, task };
  }

  await deps.taskStore.note(task.id, 'gateway: accepted');
  await deps.audit.info('task_created', { task_id: task.id, msgid: ctx.msgid, userid: ctx.userid });

  if (!deps.config.orchestratorConfigured) {
    await deps.taskStore.transition(task.id, 'done', 'local-only: no orchestrator configured');
    return {
      reply: `已登记任务（未配置编排服务，仅落账）：\n\n${formatTask(deps.taskStore.get(task.id))}`,
      task: deps.taskStore.get(task.id)
    };
  }

  await deps.taskStore.transition(task.id, 'routed', 'to orchestrator');
  await deps.audit.info('task_routed', { task_id: task.id, url: deps.config.orchestratorUrl });

  try {
    const result = await deps.callOrchestrator(text);
    await deps.taskStore.transition(task.id, 'done', 'orchestrator ok');
    await deps.audit.info('task_done', { task_id: task.id });
    return {
      reply: [
        `已办理：\`${task.id}\``,
        '',
        truncate(result.text || '（编排服务未返回可读摘要）', deps.config.maxReplyChars),
        '',
        '状态：`done`'
      ].join('\n'),
      task: deps.taskStore.get(task.id)
    };
  } catch (error) {
    await deps.taskStore.transition(task.id, 'failed', String(error.message || error));
    await deps.audit.info('task_failed', { task_id: task.id, error: String(error.message || error) });
    return {
      reply: [
        `任务 \`${task.id}\` 调用编排失败，已标记 failed。`,
        '',
        `原因：${truncate(error.message || error, 500)}`
      ].join('\n'),
      task: deps.taskStore.get(task.id)
    };
  }
}

export async function routeMessage(ctx, deps) {
  const text = String(ctx.text || '').trim();
  const lower = text.toLowerCase();

  if (!text) {
    return { reply: '收到空消息。发 `/help` 查看命令。' };
  }

  // 自报身份命令始终允许，用于首次拿到 userid 后配置 allowlist。
  if (lower === '/whoami' || lower === 'whoami') {
    return { reply: whoamiText(ctx), task: null };
  }

  if (lower === '/help' || lower === 'help' || lower === '?') {
    return { reply: helpText(deps.config), task: null };
  }

  const authorized = isAuthorized(ctx.userid, deps.config);
  if (!authorized) {
    await deps.audit.info('auth_denied', { userid: ctx.userid, msgid: ctx.msgid });
    return {
      reply: `未授权：你的 userid 是 \`${ctx.userid || '(空)'}\`。\n请让 owner 把它加入 \`WECOM_ALLOWED_USERIDS\`。`,
      task: null
    };
  }

  if (lower === '/ping' || lower === 'ping') {
    return { reply: 'pong', task: null };
  }

  if (lower === '/status' || lower === 'status') {
    return { reply: statusText(deps), task: null };
  }

  if (lower === '/tasks' || lower === 'tasks') {
    const recent = deps.taskStore.recent(5);
    if (!recent.length) return { reply: '还没有任务。发 `/task <内容>` 建一个。', task: null };
    return {
      reply: ['**最近任务**', '', ...recent.map((t) => `- \`${t.id}\` ${t.state} · ${truncate(t.text, 60)}`)].join('\n'),
      task: null
    };
  }

  let taskText = text;
  if (lower.startsWith('/task ')) {
    taskText = text.slice(6).trim();
  } else if (lower === '/task') {
    return { reply: '用法：`/task <要办理的内容>`', task: null };
  }

  if (!taskText) return { reply: '任务内容不能为空。', task: null };

  return handleTask(taskText, ctx, deps);
}

export { isAuthorized, truncate, helpText, formatTask };
