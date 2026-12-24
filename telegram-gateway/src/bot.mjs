// LTZZZ Telegram gateway entry — long-poll only (v0.1).
// Run: node --env-file=.env src/bot.mjs

import { mkdir, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, publicConfig } from './config.mjs';
import { UpdateDeduper } from './dedupe.mjs';
import { routeMessage } from './router.mjs';
import { getMe, getUpdates, getWebhookInfo, sendMessage } from './telegram-api.mjs';
import { webhookConflict } from './webhook.mjs';

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

async function audit(dataDir, event) {
  await mkdir(dataDir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = path.join(dataDir, `audit-${day}.jsonl`);
  await appendFile(file, JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n', 'utf8');
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  const cfg = loadConfig(process.env);
  const me = await getMe(cfg.token);
  log('bot', me.username, 'id', me.id);
  log('public_config', JSON.stringify(publicConfig(cfg)));

  const conflict = webhookConflict(await getWebhookInfo(cfg.token));
  if (conflict) {
    log('refusing_to_long_poll', conflict);
    console.error(
      'A webhook is still registered on this bot. Webhook and getUpdates are mutually exclusive (IDENTITY.md rule 3): ' +
        'keep the Cloudflare Worker as the only receiver, or call deleteWebhook before running this gateway.'
    );
    process.exit(2);
  }

  if (checkOnly) {
    log('check ok');
    process.exit(0);
  }

  const deduper = new UpdateDeduper(cfg.dataDir);
  await deduper.load();
  let offset = 0;

  log('polling getUpdates…');
  for (;;) {
    let updates = [];
    try {
      updates = await getUpdates(cfg.token, { offset, timeout: cfg.pollTimeout });
    } catch (err) {
      log('getUpdates error', err.message);
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }

    for (const u of updates) {
      offset = Math.max(offset, (u.update_id || 0) + 1);
      const key = `upd:${u.update_id}`;
      const { duplicate } = await deduper.checkAndMark(key, { update_id: u.update_id });
      if (duplicate) continue;

      const msg = u.message;
      if (!msg || !msg.chat) continue;
      const text = msg.text || msg.caption || '';
      if (!text) continue;

      const userId = msg.from?.id;
      const chatId = msg.chat.id;
      const username = msg.from?.username;

      await audit(cfg.dataDir, {
        type: 'received',
        update_id: u.update_id,
        user_id: userId,
        chat_id: chatId,
        text_len: text.length
      });

      const result = routeMessage({
        cfg,
        text,
        userId,
        chatId,
        username
      });

      try {
        await sendMessage(cfg.token, chatId, result.reply);
        await audit(cfg.dataDir, {
          type: 'replied',
          update_id: u.update_id,
          code: result.code,
          ok: result.ok
        });
      } catch (err) {
        log('sendMessage error', err.message);
        await audit(cfg.dataDir, {
          type: 'reply_failed',
          update_id: u.update_id,
          error: err.message
        });
      }
    }
  }
}

main().catch((err) => {
  console.error(new Date().toISOString(), 'fatal', err.message);
  process.exit(1);
});
