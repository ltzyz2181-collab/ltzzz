// 实例身份：/health 与 /whoami 共用同一份 runtime，保证 hostname / version 一致。
import { hostname } from 'node:os';

export const SERVICE_NAME = 'ltzzz-wecom-gateway';
export const TIMEZONE = 'Asia/Shanghai';

// 去掉 userinfo / query / hash，避免把 URL 里的 token 写进 runtime 或回复。
export function sanitizeUpstream(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    u.search = '';
    u.hash = '';
    return `${u.origin}${u.pathname}`;
  } catch {
    return raw.split(/[?#]/)[0];
  }
}

export function buildRuntime({ version, config, startedAt = Date.now(), env = process.env, pid = process.pid, host = hostname() }) {
  const instanceId = String(env.GATEWAY_INSTANCE_ID || '').trim() || `${host}-${pid}`;
  return {
    service: SERVICE_NAME,
    version: String(version || '0.0.0'),
    hostname: host,
    instanceId,
    pid,
    nodeEnv: String(env.NODE_ENV || '').trim() || 'production',
    commit: String(env.GATEWAY_GIT_COMMIT || '').trim(),
    cluster: String(env.GATEWAY_CLUSTER || '').trim(),
    timezone: TIMEZONE,
    botId: config.botId,
    startedAt,
    orchestratorConfigured: Boolean(config.orchestratorUrl),
    upstream: sanitizeUpstream(config.orchestratorUrl),
    // 只保留布尔状态；凭据值永不进入 runtime。
    secrets: {
      botSecret: Boolean(config.secret),
      notifyToken: Boolean(config.notifyToken),
      orchestratorKey: Boolean(config.orchestratorKey)
    }
  };
}

// /health 里用于与 /whoami 对账的身份字段。
export function healthIdentity(runtime) {
  return {
    version: runtime.version,
    hostname: runtime.hostname,
    instanceId: runtime.instanceId,
    nodeEnv: runtime.nodeEnv,
    commit: runtime.commit,
    timezone: runtime.timezone
  };
}
