// Access control + five-class hard reject.

const FIVE_CLASS = /资金|退款\s*终态|退款终态|签名|私钥|助记词|seed\s*phrase|mnemonic|五签|safe\s*多签|wallet\s*sign/i;

export function isFiveClass(text) {
  return FIVE_CLASS.test(String(text || ''));
}

export function isAllowed(cfg, userId, chatId) {
  const uid = String(userId || '');
  const cid = String(chatId || '');
  if (cfg.isBootstrap) return { ok: true, mode: 'bootstrap' };
  if (uid && cfg.allowedUserIds.includes(uid)) return { ok: true, mode: 'user' };
  if (cid && cfg.allowedChatIds.includes(cid)) return { ok: true, mode: 'chat' };
  return { ok: false, mode: 'denied' };
}

export function bootstrapCommandAllowed(cmd) {
  return cmd === '/start' || cmd === '/help' || cmd === '/whoami';
}

export const FIVE_CLASS_REPLY =
  '拒绝：该内容触及资金/退款终态/签名/私钥或助记词/五签 Safe。xai 与本网关不执行五类操作，请走人工与既有受控通道。';
