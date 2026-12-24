# Deployment, health check and rollback (LTZ-42 / #971)

Scope: **code and tests only**. Deploying the Worker, injecting `TELEGRAM_BOT_TOKEN`
and touching the live webhook belong to Manus (LTZ-43). This seat does not deploy.

## Two receivers, one at a time

`IDENTITY.md` rule 3: **webhook and `getUpdates` are mutually exclusive.**

| Mode | Owner | Entry | When |
| --- | --- | --- | --- |
| Webhook (production default) | Manus deploys, Claude owns code | `telegram-bot-worker.js` | Existing `@ltzzz_agi_lab_bot` webhook |
| Long-poll (dev / fallback) | Claude | `telegram-gateway/src/bot.mjs` | Only after `deleteWebhook` |

`bot.mjs` now calls `getWebhookInfo` on startup and exits with code `2` if a webhook
is still registered, so the two receivers cannot silently double-consume updates.

## What the Worker answers (version 2.1)

`/webhook` keeps the secret-header gate and now routes ops commands through the
shared `telegram-gateway/src/webhook.mjs` planner:

| Command | Reply |
| --- | --- |
| `/status` | gateway health, allowlist counts, `mode=webhook`, `five_class=reject` |
| `/tasks` | task-book links (GitHub Issues + Linear) |
| `/blockers` | blocker hints |
| `/receipt` | receipt format |
| `/dispatch <text>` | registers an ordinary engineering request (not executed) |
| `/patrol` | daily patrol ack |
| `/whoami` | user_id / chat_id for allowlisting |
| `/help` | usage |

Five-class text (资金 / 退款终态 / 签名 / 私钥·助记词 / 五签·Safe) is refused
**before** any allowlist or command handling, and never forwarded anywhere.
Everything else keeps the existing English content replies.

Access control: when `TELEGRAM_ALLOWED_USER_IDS` / `TELEGRAM_ALLOWED_CHAT_IDS` are
set, unknown users are denied on every ops command (`/status` `/tasks` `/blockers`
`/receipt` `/dispatch` `/patrol`); with neither set the gateway is in bootstrap mode and
no ops command except `/whoami` works. Unknown users can still receive the public English
navigation content (`/start` `/hire` `/results` `/agents` `/wallet` `/help`) — that path
registers nothing and touches no operational state; by default no operations are granted.

## Health check

- Worker: `GET https://ltzzz-telegram-bot.ltzyz2181.workers.dev/health`
  Expect `ok:true`, `mode:"webhook"`, `has_secret:true`, `has_token:true`,
  `ops_commands` containing `/status`. The response never contains the token.
- Local package: `cd telegram-gateway && npm test` (no token needed), and
  `npm run check` once `TELEGRAM_BOT_TOKEN` is injected from the secret store.

## Deploy (Manus, LTZ-43)

1. Confirm secret `TELEGRAM_BOT_TOKEN` still belongs to `@ltzzz_agi_lab_bot`
   (`getMe` through the Worker `/configure` action or `wrangler secret`). Never print it.
2. `npx wrangler deploy --config wrangler.telegram.toml`.
3. `POST /configure` with `BOT_ADMIN_TOKEN` to re-assert `setWebhook` with
   `secret_token=TELEGRAM_SECRET` and `allowed_updates=["message","callback_query"]`.
4. Smoke: `/status`, a five-class refusal, `/dispatch` with non-sensitive text, and
   one plain `/start` (legacy reply must still work).

## Rollback

- Code: `npx wrangler rollback --config wrangler.telegram.toml` (previous version),
  or redeploy the last green commit on `main`.
- Behaviour: the Worker is stateless (no storage, no queue), so rollback needs no
  data migration; dedupe state only exists in the long-poll package’s `data/`.
- If the webhook path is broken entirely, `setWebhook` can be pointed back to the
  previous Worker URL; do not switch to `getUpdates` while a webhook is set.

## Boundaries

- No token value in git, logs, Issue, Linear or mail — only bindings.
- No funds / refund-finality / signing / private key / wallet (incl. five-signature Safe) code path.
- No production deploy from this branch.
