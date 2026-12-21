/**
 * Offline tests for Telegram product + hire content honesty.
 * No TELEGRAM_BOT_TOKEN, no network to api.telegram.org.
 * task_id=TELEGRAM-LEARNING-20261219 seat=xai
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { reply as replyEn, commands as commandsEn } from '../../channels/telegram-content-en.mjs';
import { reply as replyZh, commands as commandsZh } from '../../channels/bot-content.mjs';

describe('telegram products/hire content (EN)', () => {
  it('registers products command', () => {
    assert.ok(commandsEn.some(([c]) => c === 'products'));
  });

  it('/products lists only Gumroad as buy-now and marks concepts', async () => {
    const t = await replyEn('products');
    assert.match(t, /\$19/);
    assert.match(t, /ltzyz\.gumroad\.com\/l\/ugyhy/);
    assert.match(t, /QUOTE FIRST|quote first|Confirm scope/i);
    assert.match(t, /CONCEPTS ONLY|not for sale/i);
    assert.doesNotMatch(t, /guaranteed public paid marketplace open/i);
  });

  it('/hire states lab/internal-credit truth', async () => {
    const t = await replyEn('hire');
    assert.match(t, /internal-credit|lab experiment/i);
    assert.match(t, /wep3\.html/);
    assert.match(t, /private keys|seed phrases/i);
  });

  it('help lists products', async () => {
    const t = await replyEn('help');
    assert.match(t, /\/products/);
  });
});

describe('telegram products/hire content (ZH)', () => {
  it('registers products command', () => {
    assert.ok(commandsZh.some(([c]) => c === 'products'));
  });

  it('商品文案保持诚实口径', async () => {
    const t = await replyZh('商品');
    assert.match(t, /\$19|Gumroad/);
    assert.match(t, /报价|确认范围/);
    assert.match(t, /尚未开售|概念/);
  });

  it('雇佣文案不宣称公众付费市场已全面开放', async () => {
    const t = await replyZh('雇佣');
    assert.match(t, /内部积分|实验室/);
    assert.doesNotMatch(t, /已全面开放公众付费下单/);
  });
});
