// Webhook adapter for the existing Cloudflare Worker (telegram-bot-worker.js).
// Pure functions only: no fs, no network, no token values.
// The Worker keeps webhook mode; the ops commands and the five-class reject are
// shared with the long-poll gateway so both receivers behave identically.

import { FIVE_CLASS_REPLY, isFiveClass } from './policy.mjs';
import { parseCommand, routeMessage } from './router.mjs';

export const OPS_COMMANDS = Object.freeze([
  '/help',
  '/whoami',
  '/status',
  '/tasks',
  '/blockers',
  '/receipt',
  '/dispatch',
  '/patrol'
]);

function parseList(value) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Build the same config shape the long-poll gateway uses, from Worker bindings.
 * Token is deliberately not part of this view.
 */
export function configFromEnv(env = {}) {
  const allowedUserIds = parseList(env.TELEGRAM_ALLOWED_USER_IDS);
  const allowedChatIds = parseList(env.TELEGRAM_ALLOWED_CHAT_IDS);
  return {
    allowedUserIds,
    allowedChatIds,
    isBootstrap: allowedUserIds.length === 0 && allowedChatIds.length === 0,
    wecomNotifyUrl: String(env.WECOM_NOTIFY_URL || '').trim(),
    mode: 'webhook'
  };
}

/**
 * Fail closed: an unset secret never authorizes a webhook call.
 * Constant-time compare keeps the header from being probed byte by byte.
 */
export function verifyWebhookSecret(headerValue, expectedSecret) {
  const expected = String(expectedSecret || '');
  const actual = String(headerValue || '');
  if (!expected || !actual) return false;
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return diff === 0;
}

function textOf(update) {
  const cb = update?.callback_query;
  const msg = update?.message || cb?.message;
  const text = cb?.data || msg?.text || msg?.caption || '';
  return { cb, msg, text: String(text || '').trim() };
}

/**
 * Webhook and getUpdates must never consume updates at the same time.
 * Returns a short blocker code when a webhook is still registered.
 */
export function webhookConflict(webhookInfo) {
  const url = String(webhookInfo?.url || '').trim();
  return url ? 'webhook_is_set' : null;
}

export function isOpsCommand(text) {
  const { cmd } = parseCommand(text);
  return Boolean(cmd && OPS_COMMANDS.includes(cmd));
}

/**
 * Decide what the Worker should do with one Telegram update.
 * action: 'ignore' | 'reply' (ops command or five-class reject) | 'legacy' (existing content replies)
 */
export function planWebhookReply({ update, env = {} } = {}) {
  const { msg, text } = textOf(update);
  const chatId = msg?.chat?.id ?? null;
  if (!text) return { action: 'ignore', code: 'no_text', chatId };

  if (isFiveClass(text)) {
    return { action: 'reply', ok: false, code: 'five_class_reject', reply: FIVE_CLASS_REPLY, chatId };
  }
  if (!isOpsCommand(text)) {
    return { action: 'legacy', code: 'content_route', chatId, text };
  }

  const result = routeMessage({
    cfg: configFromEnv(env),
    text,
    userId: msg?.from?.id,
    chatId: msg?.chat?.id,
    username: msg?.from?.username
  });
  return { action: 'reply', ok: result.ok, code: result.code, reply: result.reply, chatId };
}
