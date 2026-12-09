# LTZZZ Telegram Gateway (v0.1)

Unified AI messaging entry alongside `wecom-gateway`.
Does **routing, allowlist, dedupe, audit** only — no business adjudication, no five-class actions.

## Why this package

- Deep is behind the GFW for Telegram; this path is owned by **xai / Claude / Manus**.
- Token only from env / Secret Store. Never commit, never log, never put in Linear/Issue/chat.
- Long-poll (`getUpdates`) first; webhook can be added later (must not run both).

## Commands (phase 1)

| Command | Effect |
| --- | --- |
| `/start` `/help` | Usage |
| `/whoami` | Your user/chat id (for allowlist) |
| `/status` | High-level service health |
| `/tasks` | Open task hints (GitHub/Linear links; no secrets) |
| `/blockers` | Known blockers summary |
| `/receipt` | How to file a receipt |
| `/dispatch <text>` | Register ordinary engineering task text only |
| `/patrol` | Acknowledge daily patrol trigger request |

Any message matching **资金 / 退款终态 / 签名 / 私钥|助记词 / 五签|Safe** is **rejected** with a fixed refusal.

## Run

```bash
cd telegram-gateway
cp .env.example .env
# put TELEGRAM_BOT_TOKEN and TELEGRAM_ALLOWED_USER_IDS in Secret Store / .env (600)
npm test
npm run check
npm start
```

## Security checklist (LTZ-44)

1. Token only in env — never source/logs.
2. Allowlist fail-closed for non-bootstrap commands.
3. `update_id` dedupe (append-only JSONL).
4. No simultaneous webhook + getUpdates in this v0.1 (poll only).
5. Five-class hard reject.
6. No wallet / signer / Safe calls.

## Ownership

- Core skeleton: **xai** (this branch)
- Packaging / fuller Bot features: **Claude** (LTZ-42 / #971)
- Deploy / HTTPS / Secret injection: **Manus** (LTZ-43)
- Independent security review: **xai** (LTZ-44)
