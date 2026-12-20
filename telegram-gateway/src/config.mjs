// LTZZZ Telegram gateway · config
// Credentials only from env. Never log token values.

const DEFAULTS = {
  dataDir: './data',
  pollTimeout: 25,
  maxReplyChars: 3500
};

function parseList(value) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parsePositiveInt(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be positive integer, got: ${value}`);
  return n;
}

export function loadConfig(env = process.env) {
  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) throw new Error('missing TELEGRAM_BOT_TOKEN');
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
    throw new Error('TELEGRAM_BOT_TOKEN format invalid (expected botId:secret)');
  }

  const dataDir = String(env.TELEGRAM_DATA_DIR || DEFAULTS.dataDir).trim() || DEFAULTS.dataDir;
  const allowedUserIds = parseList(env.TELEGRAM_ALLOWED_USER_IDS);
  const allowedChatIds = parseList(env.TELEGRAM_ALLOWED_CHAT_IDS);
  const pollTimeout = Math.min(
    50,
    Math.max(1, parsePositiveInt(env.TELEGRAM_POLL_TIMEOUT, DEFAULTS.pollTimeout, 'TELEGRAM_POLL_TIMEOUT'))
  );

  const wecomNotifyUrl = String(env.WECOM_NOTIFY_URL || '').trim();
  const wecomNotifyToken = String(env.WECOM_NOTIFY_TOKEN || '').trim();
  if (wecomNotifyUrl && !wecomNotifyToken) {
    throw new Error('WECOM_NOTIFY_URL set but WECOM_NOTIFY_TOKEN missing');
  }

  return {
    token,
    dataDir,
    allowedUserIds,
    allowedChatIds,
    pollTimeout,
    maxReplyChars: parsePositiveInt(env.MAX_REPLY_CHARS, DEFAULTS.maxReplyChars, 'MAX_REPLY_CHARS'),
    wecomNotifyUrl,
    wecomNotifyToken,
    isBootstrap: allowedUserIds.length === 0 && allowedChatIds.length === 0
  };
}

/** Safe view for /health /status — never includes token */
export function publicConfig(cfg) {
  return {
    dataDir: cfg.dataDir,
    pollTimeout: cfg.pollTimeout,
    maxReplyChars: cfg.maxReplyChars,
    allowedUserIdsCount: cfg.allowedUserIds.length,
    allowedChatIdsCount: cfg.allowedChatIds.length,
    isBootstrap: cfg.isBootstrap,
    wecomBridgeConfigured: Boolean(cfg.wecomNotifyUrl),
    tokenConfigured: true
  };
}
