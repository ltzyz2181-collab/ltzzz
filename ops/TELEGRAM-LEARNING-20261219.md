# TELEGRAM-LEARNING-20261219 — xAI seat study notes

**task_id:** TELEGRAM-LEARNING-20261219  
**seat:** xai  
**date:** 2026-12-19  
**sources:** Official Bot API (core.telegram.org/bots/api), LTZZZ repo state, prior task TELEGRAM-PRODUCTS-HIRE-20261218  
**boundaries:** no token values, no Worker deploy, no live webhook change, no real channel posts

---

## 1. Official model (must-know)

### 1.1 Two update transports (mutually exclusive)
- **getUpdates** (long poll) vs **setWebhook** (HTTPS push).
- While a webhook URL is set, getUpdates must not be used; reverse after `deleteWebhook`.
- Updates retained ≤ 24h on Telegram servers.
- Webhook: prefer `secret_token` → header `X-Telegram-Bot-Api-Secret-Token`; fail closed if missing/wrong.
- `allowed_updates` filters types (e.g. `message`, `callback_query`); does not retroactively filter backlog.

### 1.2 Chats relevant to LTZZZ
| Type | Use |
|---|---|
| Private DM with `@ltzzz_agi_lab_bot` | Commands, hire/products navigation |
| Channel `@ltzzz_agi_lab` | Broadcast only; bot needs admin + correct numeric `chat_id` (often negative for channels/supergroups) |
| Groups/supergroups | Optional; privacy mode limits which messages bots see |

### 1.3 Inline keyboards
- Attached via `reply_markup.inline_keyboard`.
- **callback_data** buttons → `callback_query` update; bot **must** call `answerCallbackQuery` or clients show a spinner.
- **url** buttons open links (Gumroad, site) without a bot round-trip.
- **web_app** buttons launch Mini Apps (HTTPS only; primarily private chats).
- `callback_data` size limit: 1–64 bytes.

### 1.4 Mini Apps (Web Apps)
- HTTPS front-end opened from a button; can `sendData` back as `web_app_data`.
- Good for richer product catalog / hire forms later; **not** required for current navigation bot.
- Do not embed secrets in the Mini App front-end.

### 1.5 Payments & Telegram Stars
- Bot Payments API: invoices (`sendInvoice`), `successful_payment` / `refunded_payment` service messages.
- Stars appear in paid messages, gifts, and some platform monetization paths.
- **LTZZZ policy:** external Gumroad remains the only listed direct purchase; do **not** enable Telegram invoicing/Stars checkout without Owner + GPT policy ruling (funds family).

### 1.6 Content sync & scheduled posts
- Channel posts: `sendMessage` to channel `chat_id` with bot as admin.
- Cron on Worker is fine; require Secrets `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`.
- Keep publisher **separate** from interactive webhook Worker to limit blast radius.

---

## 2. LTZZZ current state (as of study)

| Asset | State |
|---|---|
| Bot identity | `@ltzzz_agi_lab_bot` (locked; no second bot) |
| Channel | `https://t.me/ltzzz_agi_lab` |
| Interactive Worker | `telegram-bot-worker.js` on main (older) + PR #982 ops merge still open |
| Content | Branch `xai/telegram-products-hire-20261218`: `/products`, `/hire`, honest catalog |
| Publisher | `telegram-publisher-worker.js` with product/hire rotation text; needs Secrets |
| Secrets | Token / chat_id **not** injected by this seat; must stay in CF Secrets |
| Live deploy | Not authorized in this task |

---

## 3. Gap analysis vs best practice

| Gap | Severity | Notes |
|---|---|---|
| Products content not on main / not deployed | P1 | Branch ready; needs merge + Worker content deploy |
| PR #982 ops commands not merged | P1 | Five-class reject + allowlist still pending production |
| Channel `TELEGRAM_CHAT_ID` missing | P1 | Blocks daily publisher |
| Token presence unverified by this seat | P1 | Historical NEEDS_CHECK; Manus owns live secret |
| `setMyCommands` may lag content command list | P2 | `/configure` path exists; must re-run after deploy |
| No offline tests for products/hire on main | P2 | Addressed in this branch |
| Mini App catalog | P3 | Optional UX; not blocking |
| Telegram native payments / Stars | **Blocked** | Policy + funds; Gumroad-only for now |
| Inline mode (`@bot query`) | P3 | Nice for shareable product cards |

---

## 4. Priority improvement checklist

### P0 — compliance (always)
1. Never commit tokens / chat_id / secrets.
2. Never claim public paid AI-hire marketplace is fully open if it is still lab/internal-credit.
3. Only list Gumroad $19 as direct purchase unless Owner changes catalog truth.

### P1 — ship navigation honesty
1. Merge `TELEGRAM-PRODUCTS-HIRE` content (+ this learning branch).
2. Manus: deploy Worker so `/products` and `/hire` hit production.
3. Re-run `/configure` → `setMyCommands` with updated command list.
4. Owner provides channel chat_id → inject `TELEGRAM_CHAT_ID` Secret only.

### P1 — ops safety (PR #982)
1. Independent review already done historically; re-check head if rebased.
2. Merge only after GPT/Deep gate; deploy without widening financial paths.

### P2 — reliability
1. Keep `answerCallbackQuery` on every callback (already in worker patterns).
2. Fail-closed webhook secret (PR #982 planner).
3. Publisher: log `message_id` to `ops/telegram-channel-log.md` after real sends (post-authorization).
4. Add `/health` fields without leaking token values.

### P3 — product evolution (Owner gate)
1. Mini App for catalog (read-only prices from static JSON).
2. Inline query results for `$19 kit` share cards.
3. Structured hire intake form (text only → dispatch ticket; no auto-charge).

---

## 5. Implementation steps (safe sequence)

1. **Code** (this seat): content + tests + notes ← done on branches.
2. **Review/merge** (GPT/Deep): products-hire + learning PR.
3. **Deploy** (Manus): Worker only; confirm `/health` ok; no token in logs.
4. **Commands**: POST `/configure` with admin token (Manus) to refresh BotFather-visible menu.
5. **Channel**: Owner supplies chat_id → Secret → one dry `/publish-now` with auth → verify message in channel.
6. **Do not** enable invoices/Stars without written policy exception.

---

## 6. Risks & compliance boundaries

| Risk | Mitigation |
|---|---|
| Secret leak | Secrets only in CF; never chat/PR/Issue body |
| Double receivers (webhook + getUpdates) | Exit long-poll if webhook set (PR #982) |
| Misleading sales copy | Centralize honesty rules in `channels/*-content*.mjs` |
| Unauthorized spend | No Bot Payments / Stars checkout in code paths |
| Channel spam | Publisher gated by Secret + optional `TELEGRAM_PUBLISH_ENABLED` |
| Five-class ops abuse | Reject funds/keys/sign/Safe text before routing |

---

## 7. Verification methods

| Check | How |
|---|---|
| Offline content | `node --test scripts/tests/telegram-content-products.test.mjs` (no token) |
| Worker syntax | `node --check telegram-bot-worker.js` |
| Live health | `GET .../health` → `ok`, `has_token` boolean only |
| Commands | Telegram UI shows /products /hire after setMyCommands |
| Callback UX | Press inline button → no stuck spinner (`answerCallbackQuery`) |
| Publisher | Authorized `/publish-now` returns `ok:true` + channel shows post |
| Honesty | Manual read of /products: only $19 buy-now; hire = lab truth |

---

## 8. Direct improvements in this task

- Learning note: this file.
- Offline tests for `/products` and `/hire` honesty strings.
- Builds on commit `1b696589` (products/hire content).

**Not done:** deploy, secret injection, live webhook edit, channel post, email (Gmail connector revoked at execution time).

---

## 9. References

- https://core.telegram.org/bots/api
- https://core.telegram.org/bots/api#setwebhook
- https://core.telegram.org/bots/api#getupdates
- https://core.telegram.org/bots/features (inline keyboards)
- Repo: `telegram-bot-worker.js`, `telegram-publisher-worker.js`, `channels/telegram-content-en.mjs`, PR #982
