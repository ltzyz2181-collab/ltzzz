import test from 'node:test';
import assert from 'node:assert/strict';
import { runChannels, hostAllowed, toMarkdown } from '../patrol-channels.mjs';

const cfg = (extra = {}) => ({
  allowed_host_suffixes: ['ltzyz2181.workers.dev'], timeout_ms: 500, retries: 1,
  channels: [
    { name: 'a', url: 'https://a.ltzyz2181.workers.dev/health', required: true, expect_ok: true },
    { name: 'b', url: 'https://b.ltzyz2181.workers.dev/health', required: false, expect_ok: true },
  ], ...extra });
const ok = () => Response.json({ ok: true });

test('all healthy => ok', async () => {
  const r = await runChannels(cfg(), { fetchImpl: async () => ok() });
  assert.equal(r.overall, 'ok');
});
test('required channel down (after one retry) => fail', async () => {
  let n = 0;
  const r = await runChannels(cfg(), { fetchImpl: async u => { if (String(u).includes('//a.')) { n++; return new Response('x', { status: 503 }); } return ok(); } });
  assert.equal(r.overall, 'fail'); assert.equal(n, 2); assert.equal(r.channels[0].reason, 'http_503');
});
test('optional channel down => degraded, not fail', async () => {
  const r = await runChannels(cfg(), { fetchImpl: async u => String(u).includes('//b.') ? Response.json({ ok: false }) : ok() });
  assert.equal(r.overall, 'degraded'); assert.equal(r.channels[1].reason, 'ok_not_true');
});
test('200 but body not ok:true is a failure, not a pass', async () => {
  const r = await runChannels(cfg(), { fetchImpl: async () => new Response('<html>', { status: 200 }) });
  assert.equal(r.overall, 'fail'); assert.equal(r.channels[0].reason, 'not_json');
});
test('transient failure recovers on retry', async () => {
  let n = 0;
  const r = await runChannels(cfg(), { fetchImpl: async u => { if (String(u).includes('//a.') && n++ === 0) throw new Error('boom'); return ok(); } });
  assert.equal(r.overall, 'ok');
});
test('non-allowlisted host and http are refused without any request', async () => {
  let reqs = 0;
  const c = cfg({ channels: [{ name: 'x', url: 'https://evil.example.com/health', required: true }, { name: 'y', url: 'http://a.ltzyz2181.workers.dev/health', required: true }] });
  const r = await runChannels(c, { fetchImpl: async () => { reqs++; return ok(); } });
  assert.equal(reqs, 0); assert.equal(r.overall, 'fail');
  assert.equal(hostAllowed('https://evilltzyz2181.workers.dev/', ['ltzyz2181.workers.dev']), false);
});
test('report never contains response bodies', async () => {
  const r = await runChannels(cfg(), { fetchImpl: async () => Response.json({ ok: true, secret: 'TOPSECRET' }) });
  assert.equal(JSON.stringify(r).includes('TOPSECRET'), false);
  assert.equal(toMarkdown('2026-12-07', r).includes('TOPSECRET'), false);
});
