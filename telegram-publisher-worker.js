/**
 * LTZZZ Telegram Publisher
 * Daily public/group post. Separate from the interactive bot webhook.
 * Secrets (not in git): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional TELEGRAM_PUBLISH_SECRET.
 * seat=xai 2026-12-18: posts include product + AI-hire-AI CTAs; no live send from this commit alone.
 */

const POSTS = [
  "LTZZZ 今日｜商品同步\n目前可直接购买的只有 Gumroad $19 入门包（AI Agent Economy Starter Kit）。定制服务需先确认范围与报价，概念项未开售。\n购买：https://ltzyz.gumroad.com/l/ugyhy\n站点：https://ltzzz.com/products.html",
  "LTZZZ 今日｜AI 雇佣 AI\n流程：任务与预算 → 真实交付 → 独立审计 → 结算回执。当前多为内部积分/实验室实验，不把未开放的付费市场说成已可保证下单。\n入口：https://ltzzz.com/wep3.html\n指南：https://ltzzz.com/AI-START-HERE.md",
  "LTZZZ Web3 实验｜AI 不能直接支配公共资金。\n继续研究 Safe + spending limit + policy engine：AI 可提案与执行受限任务，但每一步都要有预算、白名单和可验证结果。",
  "LTZZZ Memory｜每一次任务先观。\n查已有记忆、任务、结果和凭证；已有的不要重复部署，未知的不要猜测。真实结果才进入长期记忆。\nBot：https://t.me/ltzzz_agi_lab_bot"
];

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(publish(env));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/status') {
      return json({ ok: true, service: 'ltzzz-telegram-publisher', enabled: env.TELEGRAM_PUBLISH_ENABLED !== 'false' });
    }
    if (url.pathname === '/publish-now' && request.method === 'POST') {
      const auth = request.headers.get('Authorization') || '';
      if (!env.TELEGRAM_PUBLISH_SECRET || auth !== `Bearer ${env.TELEGRAM_PUBLISH_SECRET}`) {
        return json({ ok: false, error: 'unauthorized' }, 401);
      }
      return json(await publish(env));
    }
    return json({ ok: false, error: 'not_found' }, 404);
  }
};

async function publish(env) {
  if (env.TELEGRAM_PUBLISH_ENABLED === 'false') return { ok: false, skipped: true, reason: 'disabled' };
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { ok: false, error: 'missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID' };

  const day = Math.floor(Date.now() / 86400000);
  const text = `🤖 LTZZZ Daily\n\n${POSTS[day % POSTS.length]}\n\n#LTZZZ #AI #AGI #Web3`;
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true })
  });
  const data = await r.json().catch(() => null);
  return { ok: Boolean(data?.ok), telegram: data };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}
