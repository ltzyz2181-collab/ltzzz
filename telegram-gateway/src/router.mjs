// Command router — no business adjudication.

import { isFiveClass, isAllowed, bootstrapCommandAllowed, FIVE_CLASS_REPLY } from './policy.mjs';

const HELP = `LTZZZ Telegram 入口（v0.1）

/start /help — 说明
/whoami — 查看你的 user_id / chat_id（用于白名单）
/status — 网关状态
/tasks — 任务入口提示
/blockers — 阻塞提示
/receipt — 回执写法
/dispatch <内容> — 登记普通工程任务（非五类）
/patrol — 请求触发每日巡检

边界：不执行资金/退款终态/签名/私钥/五签。Token 只在 Secret Store。`;

export function parseCommand(text) {
  const raw = String(text || '').trim();
  if (!raw.startsWith('/')) return { cmd: null, arg: raw };
  const m = raw.match(/^\/([a-zA-Z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
  if (!m) return { cmd: null, arg: raw };
  return { cmd: '/' + m[1].toLowerCase(), arg: (m[2] || '').trim() };
}

export function routeMessage({ cfg, text, userId, chatId, username }) {
  if (isFiveClass(text)) {
    return { ok: false, reply: FIVE_CLASS_REPLY, code: 'five_class_reject' };
  }

  const access = isAllowed(cfg, userId, chatId);
  const { cmd, arg } = parseCommand(text);

  if (!access.ok) {
    if (cmd && bootstrapCommandAllowed(cmd)) {
      // allow limited bootstrap commands even when allowlist empty or user not listed
    } else if (cfg.isBootstrap && cmd && bootstrapCommandAllowed(cmd)) {
      // ok
    } else if (!cfg.isBootstrap) {
      return {
        ok: false,
        reply: '未授权。请管理员将你的 user_id 加入 TELEGRAM_ALLOWED_USER_IDS。发送 /whoami 可查看 id。',
        code: 'not_allowed'
      };
    } else if (cmd && !bootstrapCommandAllowed(cmd)) {
      return {
        ok: false,
        reply: 'bootstrap 模式仅允许 /start /help /whoami。请先配置 TELEGRAM_ALLOWED_USER_IDS。',
        code: 'bootstrap_limited'
      };
    }
  }

  if (!cmd) {
    return {
      ok: true,
      reply: '请使用命令，发送 /help 查看。普通闲聊不会派单。',
      code: 'no_command'
    };
  }

  switch (cmd) {
    case '/start':
    case '/help':
      return { ok: true, reply: HELP, code: 'help' };
    case '/whoami':
      return {
        ok: true,
        reply: `user_id=${userId}\nchat_id=${chatId}\nusername=${username || '-'}\naccess=${access.mode}`,
        code: 'whoami'
      };
    case '/status':
      return {
        ok: true,
        reply: [
          'LTZZZ telegram-gateway ok',
          `bootstrap=${cfg.isBootstrap}`,
          `allow_users=${cfg.allowedUserIds.length}`,
          `allow_chats=${cfg.allowedChatIds.length}`,
          `wecom_bridge=${Boolean(cfg.wecomNotifyUrl)}`,
          'five_class=reject',
          `mode=${cfg.mode || 'getUpdates'}`
        ].join('\n'),
        code: 'status'
      };
    case '/tasks':
      return {
        ok: true,
        reply:
          '任务主账：GitHub Issues + Linear LTZZZ。\n' +
          'https://github.com/ltzyz2181-collab/ltzzz/issues\n' +
          'https://linear.app/ltzzz\n' +
          '用 /dispatch <简述> 登记普通工程项（非五类）。',
        code: 'tasks'
      };
    case '/blockers':
      return {
        ok: true,
        reply:
          '阻塞请看 hub:blocked 标签与各席回执。\n' +
          'Deep 不承担 Telegram 部署；本链路由 xai/Claude/Manus 处理。',
        code: 'blockers'
      };
    case '/receipt':
      return {
        ok: true,
        reply:
          '回执格式建议：\n' +
          '[claimed|delivered|blocked] seat=<name> issue=<N> evidence=<url/sha>\n' +
          '发到对应 GitHub Issue 评论，并抄共享邮箱前缀 [seat:xxx]。',
        code: 'receipt'
      };
    case '/dispatch': {
      if (!arg || arg.length < 4) {
        return { ok: false, reply: '用法：/dispatch <普通工程任务描述>', code: 'dispatch_need_arg' };
      }
      if (isFiveClass(arg)) {
        return { ok: false, reply: FIVE_CLASS_REPLY, code: 'five_class_reject' };
      }
      return {
        ok: true,
        reply:
          `已登记本地派单请求（不自动执行、不碰五类）：\n` +
          arg.slice(0, 500) +
          '\n请在 GitHub 开卡或由 Claude/Manus 落 PR。',
        code: 'dispatch',
        dispatchText: arg.slice(0, 2000)
      };
    }
    case '/patrol':
      return {
        ok: true,
        reply: '已记录 /patrol 请求。xai 每日巡检为站立任务；请同时在 Gmail/Issue 留痕。',
        code: 'patrol'
      };
    default:
      return { ok: false, reply: `未知命令 ${cmd}。发送 /help。`, code: 'unknown_cmd' };
  }
}
