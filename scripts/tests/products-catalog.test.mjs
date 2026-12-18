import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'products.json'), 'utf8'));
const page = fs.readFileSync(path.join(root, 'products-en.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'products-refresh.js'), 'utf8');
const byId = new Map(catalog.products.map(p => [p.id, p]));
const publicIds = catalog.products.filter(p => p.public_listing === true).map(p => p.id);
const pageIds = [...page.matchAll(/data-product-id="([^"]+)"/g)].map(m => m[1]);
const articleFor = id => {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = page.match(new RegExp('<article\\b[^>]*data-product-id="' + escaped + '"[^>]*>[\\s\\S]*?</article>'));
  return match ? match[0] : null;
};

test('catalog entries declare currency, price mode and public listing status', () => {
  assert.equal(catalog.version, '2.0.0');
  assert.equal(catalog.updated, '2026-12-18');
  assert.equal(catalog.currency, 'CNY');
  const ids = catalog.products.map(p => p.id);
  assert.equal(new Set(ids).size, ids.length, 'product ids must be unique');
  assert.equal(ids.length, 11);
  for (const p of catalog.products) {
    assert.match(p.currency, /^[A-Z]{3}$/, p.id + ' must declare an ISO currency');
    assert.ok(Number.isFinite(p.price) && p.price > 0, p.id + ' must have a positive numeric price');
    assert.ok(['on_sale', 'inquiry_only', 'not_listed'].includes(p.availability), p.id + ' availability');
    assert.ok(['fixed', 'from_reference', 'legacy_reference_only'].includes(p.pricing_mode), p.id + ' pricing mode');
    assert.equal(typeof p.public_listing, 'boolean', p.id + ' public listing flag');
    if (p.availability === 'on_sale') assert.equal(typeof p.purchase_url, 'string');
    else assert.equal(p.purchase_url, null, p.id + ' must not expose a direct purchase URL');
  }
});

test('Gumroad starter kit is the only on-sale fixed-price entry and uses USD', () => {
  const kit = byId.get('agent-economy-kit');
  assert.ok(kit, 'agent-economy-kit must exist in products.json');
  assert.equal(kit.name, 'AI Agent Economy Starter Kit');
  assert.equal(kit.price, 19);
  assert.equal(kit.currency, 'USD');
  assert.equal(kit.availability, 'on_sale');
  assert.equal(kit.pricing_mode, 'fixed');
  assert.equal(kit.public_listing, true);
  assert.equal(kit.platform, 'Gumroad');
  assert.equal(kit.purchase_url, 'https://ltzyz.gumroad.com/l/ugyhy');
  assert.deepEqual(catalog.products.filter(p => p.availability === 'on_sale').map(p => p.id), ['agent-economy-kit']);
});

test('two public services are CNY starting references with scoped quotes, not fixed checkout totals', () => {
  const expected = {'ai-automation-monthly': {name_en: 'AI Automation Service', price: 299, unit: '月'}, 'small-agent-service': {name_en: 'Custom Agent Service', price: 499, unit: '次'}};
  for (const [id, want] of Object.entries(expected)) {
    const p = byId.get(id);
    assert.ok(p, id + ' must exist');
    assert.equal(p.name_en, want.name_en);
    assert.equal(p.price, want.price);
    assert.equal(p.currency, 'CNY');
    assert.equal(p.unit, want.unit);
    assert.equal(p.availability, 'inquiry_only');
    assert.equal(p.pricing_mode, 'from_reference');
    assert.equal(p.public_listing, true);
    assert.equal(p.purchase_url, null);
    assert.equal(p.contact_url, 'https://t.me/ltzzz_agi_lab_bot');
    assert.match(p.description_zh, /确认|报价/);
    assert.match(p.description_en, /confirmed before payment|confirmed in the quote before payment/);
  }
});

test('legacy catalog entries are explicitly not listed and never appear as public offers', () => {
  const legacy = catalog.products.filter(p => p.availability === 'not_listed');
  assert.deepEqual(legacy.map(p => p.id), ['ai-template-pack', 'ltzzz-member-yearly', 'enterprise-automation', 'weekly-report', 'ai-customer-service', 'data-dashboard', 'tg-bot-custom', 'ltzzz-member-quarterly']);
  for (const p of legacy) {
    assert.equal(p.public_listing, false);
    assert.equal(p.pricing_mode, 'legacy_reference_only');
    assert.equal(p.currency, 'CNY');
  }
});

test('English page product cards match exactly the public catalog entries and order', () => {
  assert.deepEqual(publicIds, ['agent-economy-kit', 'ai-automation-monthly', 'small-agent-service']);
  assert.deepEqual(pageIds, publicIds);
  for (const id of pageIds) assert.ok(articleFor(id), id + ' must have one product card');
});

test('English kit card shows the verified $19 USD Gumroad purchase path', () => {
  const card = articleFor('agent-economy-kit');
  assert.match(card, /<h3>AI Agent Economy Starter Kit<\/h3>/);
  assert.match(card, /\$19\s*<small>USD · Gumroad<\/small>/);
  assert.match(card, /href="https:\/\/ltzyz\.gumroad\.com\/l\/ugyhy"/);
  assert.match(card, />View on Gumroad ↗<\/a>/);
});

test('English service cards show quote-required CNY reference prices and no direct purchase button', () => {
  const cases = [
    {id: 'ai-automation-monthly', name: 'AI Automation Service', price: 'From ¥299', unit: 'CNY / month · reference only', copy: 'confirmed before payment'},
    {id: 'small-agent-service', name: 'Custom Agent Service', price: 'From ¥499', unit: 'CNY / engagement · reference only', copy: 'confirmed in the quote before payment'}
  ];
  for (const c of cases) {
    const card = articleFor(c.id);
    assert.match(card, new RegExp('<h3>' + c.name + '<\\/h3>'));
    assert.ok(card.includes(c.price), c.id + ' must show its catalog reference price');
    assert.ok(card.includes(c.unit), c.id + ' must label currency and reference-only state');
    assert.match(card, />Quote required<\/span>/);
    assert.ok(card.includes(c.copy), c.id + ' must keep scope/delivery contingent');
    assert.match(card, /href="https:\/\/t\.me\/ltzzz_agi_lab_bot"/);
    assert.match(card, />Discuss this task →<\/a>/);
    assert.ok(!/gumroad|add to cart|buy now|checkout/i.test(card), c.id + ' must not look directly purchasable');
  }
});

test('experimental items remain concepts only and are not storefront product IDs', () => {
  const start = page.indexOf('id="innovationTitle"');
  assert.ok(start > 0);
  const concepts = page.slice(start, page.indexOf('</section>', start));
  assert.ok(concepts.includes('Concepts only · not for sale yet'));
  for (const name of ['AI-paid tasks', 'AGI-402 trial card', 'LTZZZ Pass']) assert.ok(concepts.includes(name));
  assert.ok(concepts.includes('3 USDC'));
  assert.ok(concepts.includes('100 USDC'));
  assert.ok(concepts.includes('proposed budget'));
  assert.ok(concepts.includes('proposed price'));
  assert.ok(concepts.includes('Nothing is charged for this today'));
  assert.ok(!/data-product-id=/.test(concepts));
});

test('dynamic Chinese page keeps currency-aware references and checks catalog metadata on refresh', () => {
  assert.match(script, /function formatReference\(p\)/);
  assert.match(script, /p\.public_listing !== true/);
  assert.match(script, /p\.currency/);
  for (const id of publicIds) assert.ok(script.includes(id));
});
