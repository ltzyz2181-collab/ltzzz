// 席位令牌解析：把 Bearer token 映射到具体席位，供 /notify、/task、/tasks 审计。
// 只做常量时间比较，不记录、不回显任何 token 值。

import { timingSafeEqual } from 'node:crypto';

export const LEGACY_SEAT = 'legacy';

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  if (x.length !== y.length) return false;
  return timingSafeEqual(x, y);
}

export function extractBearer(header) {
  const value = String(header || '');
  if (!value.startsWith('Bearer ')) return '';
  return value.slice(7).trim();
}

/**
 * token -> seat。
 * - 先匹配 GATEWAY_SEAT_TOKENS（seat -> token）
 * - 再匹配旧版 GATEWAY_NOTIFY_TOKEN，映射为 legacy 席位
 * - 都不匹配返回 null
 */
export function resolveSeat(token, { seatTokens = {}, legacyToken = '' } = {}) {
  const candidate = String(token || '');
  if (!candidate) return null;
  for (const [seat, expected] of Object.entries(seatTokens || {})) {
    if (safeEqual(candidate, expected)) return seat;
  }
  if (legacyToken && safeEqual(candidate, legacyToken)) return LEGACY_SEAT;
  return null;
}

export function authorize(authorization, config = {}) {
  const token = extractBearer(authorization);
  const seat = resolveSeat(token, {
    seatTokens: config.seatTokens || {},
    legacyToken: config.notifyToken || ''
  });
  return { ok: Boolean(seat), seat: seat || null };
}
