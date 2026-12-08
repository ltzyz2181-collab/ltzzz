// LTZZZ 企业微信机器人网关 · 配置加载
// 所有凭据只从环境变量读取，不写入源码、不进入日志。

const DEFAULTS = {
  dataDir: './data',
  httpHost: '127.0.0.1',
  httpPort: 8787,
  maxReplyChars: 20000,
  allowedUserids: [],
  notifyToken: '',
  seatTokens: {},
  orchestratorUrl: '',
  orchestratorKey: '',
  orchestratorTimeoutMs: 60_000
};

function parseList(value) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// GATEWAY_SEAT_TOKENS 是 seat -> token 的 JSON 对象。
// 解析失败、空 token、过短 token、重复 token、保留席位名都 fail-closed，避免审计串席。
function parseSeatTokens(value) {
  const raw = String(value || '').trim();
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('GATEWAY_SEAT_TOKENS 必须是 JSON 对象');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('GATEWAY_SEAT_TOKENS 必须是 JSON 对象');
  }
  const out = {};
  const seen = new Set();
  for (const [rawSeat, rawToken] of Object.entries(parsed)) {
    const seat = String(rawSeat || '').trim();
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(seat)) {
      throw new Error(`GATEWAY_SEAT_TOKENS 席位名不合法：${seat || '(空)'}`);
    }
    if (seat.toLowerCase() === 'legacy') {
      throw new Error('GATEWAY_SEAT_TOKENS 不能使用保留席位名 legacy');
    }
    const token = String(rawToken || '').trim();
    if (!token) throw new Error(`GATEWAY_SEAT_TOKENS 席位 ${seat} 的 token 为空`);
    if (token.length < 16) throw new Error(`GATEWAY_SEAT_TOKENS 席位 ${seat} 的 token 长度不足 16`);
    if (seen.has(token)) throw new Error('GATEWAY_SEAT_TOKENS 存在重复 token');
    seen.add(token);
    out[seat] = token;
  }
  return out;
}

function parsePort(value) {
  if (value === undefined || value === null || value === '') return DEFAULTS.httpPort;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`GATEWAY_HTTP_PORT 必须是 1-65535 的整数，收到：${value}`);
  }
  return n;
}

function parsePositiveInt(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} 必须是正整数，收到：${value}`);
  return n;
}

export function loadConfig(env = process.env) {
  const botId = String(env.WECOM_BOT_ID || '').trim();
  const secret = String(env.WECOM_SECRET || '').trim();
  if (!botId) throw new Error('缺少 WECOM_BOT_ID');
  if (!secret) throw new Error('缺少 WECOM_SECRET');

  const dataDir = String(env.WECOM_DATA_DIR || DEFAULTS.dataDir).trim() || DEFAULTS.dataDir;
  const notifyToken = String(env.GATEWAY_NOTIFY_TOKEN || '').trim();
  const seatTokens = parseSeatTokens(env.GATEWAY_SEAT_TOKENS);
  // 旧 token 与任一席位 token 相同会造成席位归属歧义，直接拒绝。
  if (notifyToken && Object.values(seatTokens).includes(notifyToken)) {
    throw new Error('GATEWAY_NOTIFY_TOKEN 不能与席位 token 相同');
  }
  const httpHost = String(env.GATEWAY_HTTP_HOST || DEFAULTS.httpHost).trim() || DEFAULTS.httpHost;
  const httpPort = parsePort(env.GATEWAY_HTTP_PORT);

  // 生产环境要求：对外监听时必须配置席位令牌或旧版通知令牌，否则 fail-closed。
  const hasSeatTokens = Object.keys(seatTokens).length > 0;
  if (httpHost !== '127.0.0.1' && httpHost !== 'localhost' && !notifyToken && !hasSeatTokens) {
    throw new Error('GATEWAY_HTTP_HOST 不是回环地址时必须配置 GATEWAY_NOTIFY_TOKEN 或 GATEWAY_SEAT_TOKENS');
  }

  const allowedUserids = parseList(env.WECOM_ALLOWED_USERIDS);
  const orchestratorUrl = String(env.ORCHESTRATOR_URL || '').trim();
  const orchestratorKey = String(env.ORCHESTRATOR_KEY || '').trim();
  if (orchestratorUrl && !orchestratorKey) {
    throw new Error('配置了 ORCHESTRATOR_URL 但缺少 ORCHESTRATOR_KEY');
  }

  return {
    botId,
    secret,
    dataDir,
    httpHost,
    httpPort,
    notifyToken,
    seatTokens,
    hasSeatTokens,
    allowedUserids,
    orchestratorUrl,
    orchestratorKey,
    orchestratorTimeoutMs: parsePositiveInt(
      env.ORCHESTRATOR_TIMEOUT_MS,
      DEFAULTS.orchestratorTimeoutMs,
      'ORCHESTRATOR_TIMEOUT_MS'
    ),
    maxReplyChars: parsePositiveInt(env.MAX_REPLY_CHARS, DEFAULTS.maxReplyChars, 'MAX_REPLY_CHARS'),
    isBootstrapAuth: allowedUserids.length === 0
  };
}

export function publicConfig(config) {
  return {
    botId: config.botId,
    dataDir: config.dataDir,
    httpHost: config.httpHost,
    httpPort: config.httpPort,
    auth: config.isBootstrapAuth ? 'bootstrap(allow-all)' : 'allowlist',
    allowedUserids: config.allowedUserids,
    notifyTokenConfigured: Boolean(config.notifyToken),
    seatTokensConfigured: Boolean(config.hasSeatTokens),
    seatTokenCount: Object.keys(config.seatTokens || {}).length,
    orchestratorConfigured: Boolean(config.orchestratorUrl),
    maxReplyChars: config.maxReplyChars
  };
}
