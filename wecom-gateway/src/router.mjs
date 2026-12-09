// 消息路由：企业微信文本 → 命令解析 → 任务创建 / 编排调用 → 回复文本。
// 原则：Gateway 只做入口、路由、审计，不替各 AI 席位做业务裁决。

import { TASK_STATES } from './task-store.mjs';
import { sanitizeUpstream } from './instance.mjs';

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
    '- `/whoami` 部署自检：服务名、实例、版本、服务端时间、chat_id、上游（不含凭据）',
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

// 固定输出 Asia/Shanghai 时间，不依赖进程 TZ，避免部署机时区不一致。
function formatShanghai(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
    .formatToParts(date)
    .reduce((acc, p) => {
      if (p.type !== 'literal') acc[p.type] = p.value;
      return acc;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} +08:00 (Asia/Shanghai)`;
}

function maskId(value) {
  const s = String(value || '');
  if (!s) return '(空)';
  if (s.length <= 8) return `${s.slice(0, 2)}…`;
  return `${s.slice(0, 8)}…`;
}

/**
 * /whoami：部署自检。不带任何凭据值，只回布尔状态。
 * 不依赖上下文之外的鉴权，任何能与机器人单聊的成员都可触发。
 */
function whoamiText(ctx, deps) {
  const runtime = (deps && deps.runtime) || {};
  const config = (deps && deps.config) || {};
  const status = deps && deps.getGatewayStatus ? deps.getGatewayStatus() : {};
  const secrets = runtime.secrets || {};
  const upstream = sanitizeUpstream(runtime.upstream || config.orchestratorUrl);
  const yes = (v) => (v ? '已配置' : '未配置');
  const startTs = Number(runtime.startedAt || 0);
  const uptimeSec = status.uptimeSec ?? (startTs ? Math.round((Date.now() - startTs) / 1000) : 0);
  const authLabel = config.isBootstrapAuth
    ? 'bootstrap（未设白名单）'
    : `allowlist（${(config.allowedUserids || []).length} 人）`;

  return [
    '**LTZZZ调度台 · whoami（部署自检）**',
    '',
    `服务：\`${runtime.service || 'ltzzz-wecom-gateway'}\``,
    `实例：\`${runtime.hostname || '(unknown)'}\` · instance_id \`${runtime.instanceId || '(未设置)'}\` · pid ${runtime.pid ?? '(未知)'}`,
    `环境：\`${runtime.nodeEnv || 'production'}\` · 版本 \`${runtime.version || config.version || 'unknown'}\`${runtime.commit ? ` · commit \`${String(runtime.commit).slice(0, 12)}\`` : ''}`,
    `时间：${formatShanghai(new Date())} · 已运行 ${uptimeSec}s`,
    `连接：${status.connected ? 'ws connected' : 'ws 未连接'} / ${status.authenticated ? 'authenticated' : '未认证'}`,
    `会话：chattype \`${ctx.chattype || '(空)'}\` · chat_id \`${ctx.chatid || '(空)'}\` · userid \`${ctx.userid || '(空)'}\``,
    `上游：${runtime.orchestratorConfigured ? upstream : '未配置（本地登记）'}${runtime.cluster ? ` · cluster \`${runtime.cluster}\`` : ''}`,
    `凭据（仅布尔）：bot_secret ${yes(secrets.botSecret)} · notify_token ${yes(secrets.notifyToken)} · orchestrator_key ${yes(secrets.orchestratorKey)}`,
    `bot_id：\`${maskId(runtime.botId || config.botId)}\``,
    `鉴权：${authLabel}；/whoami 不受白名单限制（供首次抓取 userid）`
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

const SEAT_ALIASES = Object.freeze({
  gpt: 'desktop_gpt', desktop_gpt: 'desktop_gpt', relay_gpt: 'relay_gpt',
  claude: 'desktop_claude', desktop_claude: 'desktop_claude', relay_claude: 'relay_claude',
  grok: 'xai', xai: 'xai',
  kimi: 'kimi_cn', kimi_cn: 'kimi_cn',
  doubao: 'doubao', qianwen: 'qianwen', meta: 'meta', workbuddy: 'workbuddy', manus: 'manus',
  deep: 'deep', deepseek: 'deep', codex: 'desktop_codex', desktop_codex: 'desktop_codex'
});

async function handleSeatTask(seat, taskText, ctx, deps) {
  const { task, duplicate } = await deps.taskStore.create({
    msgid: ctx.msgid, userid: ctx.userid, chattype: ctx.chattype, chatid: ctx.chatid, text: taskText
  });
  if (duplicate) return { reply: '重复消息，已有任务：\n\n' + formatTask(task), task };
  await deps.taskStore.note(task.id, 'seat:' + seat);
  await deps.audit.info('seat_dispatch', { task_id: task.id, seat, msgid: ctx.msgid, userid: ctx.userid });
  try {
    const dispatched = await deps.dispatchSeat({ seat, task, ctx, text: taskText });
    await deps.taskStore.transition(task.id, 'routed', 'to seat:' + seat);
    return { reply: ['已分流至 ' + seat, '任务号：' + task.id, '派单卡：' + (dispatched.path || '(未返回路径)'), '', '席位完成后会回执到本会话。'].join('\n'), task: deps.taskStore.get(task.id) };
  } catch (error) {
    await deps.taskStore.transition(task.id, 'failed', String(error.message || error));
    await deps.audit.info('seat_dispatch_failed', { task_id: task.id, seat, error: String(error.message || error) });
    return { reply: '分流到 ' + seat + ' 失败：' + truncate(error.message || error, 500), task: deps.taskStore.get(task.id) };
  }
}

export async function routeMessage(ctx, deps) {
  let text = String(ctx.text || '').trim();
  // 群聊消息自带 @机器人 前缀；先剥离，否则 /help、/whoami 会被当成任务。
  if (ctx.chattype === 'group') {
    // 只剥离网关机器人自己的 @ 前缀，不能误伤 @claude / @gpt 这类席位前缀。
    text = text.replace(/^@LTZZZ调度台\s*/i, '').trim();
  }
  const lower = text.toLowerCase();

  if (!text) {
    return { reply: '收到 @，但没有任务内容。请把内容放在同一条消息，例如：@LTZZZ调度台 @claude 审一下这个任务' };
  }

  // 自报身份命令始终允许，用于首次拿到 userid 后配置 allowlist。
  if (lower === '/whoami' || lower === 'whoami') {
    return { reply: whoamiText(ctx, deps), task: null };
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

  const seatMatch = text.match(/^@([A-Za-z0-9_]+)\s+([\s\S]+)$/);
  if (seatMatch) {
    const rawSeat = seatMatch[1].toLowerCase();
    const seat = SEAT_ALIASES[rawSeat];
    if (seat) return handleSeatTask(seat, seatMatch[2].trim(), ctx, deps);
    return { reply: '未知席位 @' + rawSeat + '。可用：' + [...new Set(Object.values(SEAT_ALIASES))].join(', '), task: null };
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

export { isAuthorized, truncate, helpText, formatTask, whoamiText, formatShanghai, sanitizeUpstream };
