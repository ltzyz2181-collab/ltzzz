# LTZZZ Telegram Gateway (v0.1)

Unified AI messaging entry alongside `wecom-gateway`.
Does **routing, allowlist, dedupe, audit** only — no business adjudication, no five-class actions.

**Identity is locked.** See [IDENTITY.md](./IDENTITY.md). Deployment, health check and
rollback: [DEPLOY.md](./DEPLOY.md).

Worker `telegram-bot-worker.js` v2.1 now serves the same ops commands and the same
five-class refusal through `src/webhook.mjs`, so webhook mode and long-poll mode share
one behaviour table instead of two implementations.
Use existing **`@ltzzz_agi_lab_bot`** only. Do **not** run BotFather `/newbot`.

## Why this package

- Deep is behind the GFW for Telegram; path owned by **xai / Claude / Manus**.
- Token only from env / Secret Store.
- Long-poll (`getUpdates`) skeleton for ops commands; production today is Cloudflare Worker + webhook (`telegram-bot-worker.js`). **Do not run both receivers at once.**

## Commands (ops phase)

| Command | Effect |
| --- | --- |
| `/start` `/help` | Usage |
| `/whoami` | user_id / chat_id for allowlist |
| `/status` | Gateway health |
| `/tasks` | Task entry hints |
| `/blockers` | Blocker hints |
| `/receipt` | Receipt format |
| `/dispatch <text>` | Register ordinary engineering text only |
| `/patrol` | Daily patrol request ack |

Messages matching **资金 / 退款终态 / 签名 / 私钥|助记词 / 五签|Safe** are **rejected**.

## Cut-over (Manus / Claude)

1. Confirm Secret `TELEGRAM_BOT_TOKEN` still valid for `@ltzzz_agi_lab_bot` (no value in git).
2. Either:
   - **A.** Merge ops routes into `telegram-bot-worker.js` and keep webhook, or
   - **B.** `deleteWebhook` then run this package with getUpdates.
3. Set `TELEGRAM_ALLOWED_USER_IDS` to Owner user_id only after `/whoami` on a secure host.
4. Smoke: `/status`, five-class refuse, `/dispatch` non-sensitive text.

## Run (dev long-poll only after webhook cleared)

```bash
cd telegram-gateway
cp .env.example .env   # Token from Secret Store only
npm test
npm run check
npm start
```

## Tests

```bash
cd telegram-gateway && npm test
```

Covers five-class refusal, fail-closed allowlist, webhook secret gating, the merged
Worker routes (`/health`, `/webhook` → `/status`, `/tasks`, `/blockers`, `/receipt`,
`/dispatch`, `/patrol`, `/whoami`), legacy content replies, dedupe and the
webhook/`getUpdates` single-receiver guard. No token required.

## Security (LTZ-44)

1. Token only in env — never source/logs.
2. Allowlist fail-closed when configured.
3. `update_id` dedupe (JSONL).
4. No simultaneous webhook + getUpdates.
5. Five-class hard reject.
6. No wallet / signer / Safe calls.

## Ownership

- Skeleton + identity lock: **xai**
- Worker merge / fuller features: **Claude** (LTZ-42 / #971)
- Deploy / HTTPS / Secret: **Manus** (LTZ-43)
- Independent security review: **xai** (LTZ-44)
