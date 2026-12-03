/**
 * Gemini 文本/对话适配器（OpenAI 兼容协议）。
 * 走 ltzzz-gemini-video-proxy Worker 的 /chat 透传，Key 只存在 Worker Secret，
 * 本脚本与 GitHub Actions 都不持有 GEMINI_API_KEY 原文。
 *
 * 环境变量：
 *   GEMINI_BASE_URL   默认 https://ltzzz-gemini-video-proxy.ltzyz2181.workers.dev
 *   GEMINI_CHAT_MODEL 默认 gemini-2.5-flash（可选 gemini-2.0-flash）
 *
 * owner 2026-12-03：「直接接入谷歌 key，让 GPT 更顺畅裁决，不要任何限制」——
 * 因此本适配器不做 task_class 准入、不做内容分级、不设人为速率上限，
 * 上游 429/5xx 原样返回给调用方，由调用方自行决定是否回退到付费席位。
 */

export const DEFAULT_BASE_URL = 'https://ltzzz-gemini-video-proxy.ltzyz2181.workers.dev';
export const DEFAULT_MODEL = 'gemini-2.5-flash';

export function geminiBaseUrl(env = process.env) {
  return (env.GEMINI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

export function geminiChatUrl(env = process.env) {
  return geminiBaseUrl(env) + '/chat';
}

export function geminiModel(env = process.env) {
  return (env.GEMINI_CHAT_MODEL || DEFAULT_MODEL).trim();
}

/**
 * @param {{prompt?:string, messages?:Array<object>, model?:string, maxTokens?:number,
 *          temperature?:number, stream?:boolean, fetchImpl?:Function, env?:object}} args
 * @returns {Promise<{ok:boolean,status:string,text?:string,model?:string,tokens_used?:number|null,error?:string,http_status?:number}>}
 */
export async function callGemini(args = {}) {
  const {
    prompt,
    messages,
    model,
    maxTokens = 4096,
    temperature,
    stream = false,
    fetchImpl = globalThis.fetch,
    env = process.env,
  } = args;

  const msgs = Array.isArray(messages) && messages.length
    ? messages
    : (typeof prompt === 'string' && prompt.trim()
      ? [{ role: 'user', content: prompt }]
      : null);
  if (!msgs) {
    return { ok: false, status: 'invalid_input', error: '需要 prompt 或 messages', tokens_used: null };
  }

  const body = {
    model: (model || geminiModel(env)).trim(),
    messages: msgs,
    max_tokens: maxTokens,
    stream,
  };
  if (typeof temperature === 'number') body.temperature = temperature;
  if (stream) body.stream_options = { include_usage: true };

  try {
    const response = await fetchImpl(geminiChatUrl(env), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180000),
    });

    if (!response.ok) {
      // 只回传状态码，不把上游错误正文整段抛出（可能含请求回显）
      return { ok: false, status: 'api_error', http_status: response.status, error: `HTTP ${response.status}`, model: body.model, tokens_used: null };
    }

    if (stream) {
      const text = await readOpenAIStream(response);
      return { ok: true, status: 'ok', model: body.model, text: text.text, tokens_used: text.tokensUsed };
    }

    const data = await response.json();
    const choice = (data.choices || [])[0] || {};
    const text = choice.message?.content ?? '';
    return {
      ok: true,
      status: 'ok',
      model: data.model || body.model,
      text: typeof text === 'string' ? text : JSON.stringify(text),
      tokens_used: data.usage?.total_tokens ?? null,
    };
  } catch (e) {
    return {
      ok: false,
      status: 'exception',
      error: 'gemini_transport_failed',
      detail: String(e?.message || e).slice(0, 120),
      tokens_used: null,
      automatic_retry_allowed: false,
    };
  }
}

/** 解析 OpenAI SSE 流，返回拼接文本与 usage。 */
export async function readOpenAIStream(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let tokensUsed = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') continue;
      let evt;
      try { evt = JSON.parse(payload); } catch { continue; }
      const delta = evt.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') text += delta;
      if (evt.usage?.total_tokens) tokensUsed = evt.usage.total_tokens;
    }
  }
  return { text, tokensUsed };
}
