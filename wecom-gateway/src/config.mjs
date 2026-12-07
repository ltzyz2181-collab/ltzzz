// LTZZZ 企业微信机器人网关 · 配置加载
// 所有凭据只从环境变量读取，不写入源码、不进入日志。

const DEFAULTS = {
  dataDir: './data',
  httpHost: '127.0.0.1',
  httpPort: 8787,
  maxReplyChars: 20000,
  allowedUserids: [],
  notifyToken: '',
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
  const httpHost = String(env.GATEWAY_HTTP_HOST || DEFAULTS.httpHost).trim() || DEFAULTS.httpHost;
  const httpPort = parsePort(env.GATEWAY_HTTP_PORT);

  // 生产环境要求：对外监听时必须配置通知令牌，否则 fail-closed。
  if (httpHost !== '127.0.0.1' && httpHost !== 'localhost' && !notifyToken) {
    throw new Error('GATEWAY_HTTP_HOST 不是回环地址时必须配置 GATEWAY_NOTIFY_TOKEN');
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
    orchestratorConfigured: Boolean(config.orchestratorUrl),
    maxReplyChars: config.maxReplyChars
  };
}
