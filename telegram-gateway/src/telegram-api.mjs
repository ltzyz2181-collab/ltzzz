// Minimal Telegram Bot API client (no third-party dep).

const API = 'https://api.telegram.org';

export async function tgCall(token, method, body, { timeoutMs = 35000 } = {}) {
  const url = `${API}/bot${token}/${method}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const desc = data.description || res.statusText || 'telegram_api_error';
      const err = new Error(desc);
      err.code = data.error_code;
      err.payload = data;
      throw err;
    }
    return data.result;
  } finally {
    clearTimeout(t);
  }
}

export async function getMe(token) {
  return tgCall(token, 'getMe', {});
}

export async function getWebhookInfo(token) {
  return tgCall(token, 'getWebhookInfo', {});
}

export async function getUpdates(token, { offset, timeout }) {
  return tgCall(token, 'getUpdates', {
    offset,
    timeout,
    allowed_updates: ['message']
  }, { timeoutMs: (timeout + 10) * 1000 });
}

export async function sendMessage(token, chatId, text, extra = {}) {
  return tgCall(token, 'sendMessage', {
    chat_id: chatId,
    text: String(text || '').slice(0, 4000),
    disable_web_page_preview: true,
    ...extra
  });
}
