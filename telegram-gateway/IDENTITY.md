# LTZZZ Telegram identity (locked)

**Do not create a second bot.**

| Item | Value |
|------|--------|
| Bot username | `@ltzzz_agi_lab_bot` |
| Bot link | https://t.me/ltzzz_agi_lab_bot |
| Channel | `@ltzzz_agi_lab` · https://t.me/ltzzz_agi_lab |
| Historical receipt | `knowledge/results/bots/38230379204.json` (2026-10-12 getMe + setWebhook) |
| Existing Worker | `telegram-bot-worker.js` |
| Historical webhook | `https://ltzzz-telegram-bot.ltzyz2181.workers.dev/webhook` |

## Rules

1. BotFather `/newbot` is **forbidden** for LTZZZ ops unless Owner explicitly retires the old bot in writing.
2. Token only in Cloudflare Secret / local 600 env. Never chat, Linear, Issue, git.
3. **Webhook and getUpdates are mutually exclusive.** Clear webhook before long-poll; set webhook only when Worker is the sole consumer.
4. New ops commands (`/status` `/tasks` `/blockers` `/receipt` `/dispatch` `/patrol`, five-class reject) must attach to **this** username — either patch `telegram-bot-worker.js` or cut over after `deleteWebhook`.
5. Channel `@ltzzz_agi_lab` is broadcast; private commands go to the bot DM.

## Ownership

- Identity lock + security review: xai (LTZ-44)
- Command merge into Worker / packaging: Claude (LTZ-42 / #971)
- Deploy / Secret / live webhook health: Manus (LTZ-43)
