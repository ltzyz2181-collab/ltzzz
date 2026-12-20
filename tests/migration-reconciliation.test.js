const { test, beforeEach, afterEach } = require('tap');
const { setup, teardown, mockD1, mockKV } = require('../test/utils');

let d1, kv;

beforeEach(async () => {
  ({ d1, kv } = await setup());
});

afterEach(async () => {
  await teardown(d1, kv);
});

test('idempotency - repeated migration does not change state', async (t) => {
  const initialData = { id: 1, status: 'pending' };
  await d1.write(initialData);

  // First migration
  await migrate(d1, kv);
  let result = await d1.read(1);
  t.same(result.status, 'migrated', 'status should be migrated after first run');

  // Second migration
  await migrate(d1, kv);
  result = await d1.read(1);
  t.same(result.status, 'migrated', 'status should remain migrated on second run');
});

test('delivery state - correctly updates delivery status', async (t) => {
  const initialData = { id: 2, status: 'pending', delivery: 'not_started' };
  await d1.write(initialData);

  await deliver(d1, kv, 2);
  const result = await d1.read(2);
  t.same(result.delivery, 'completed', 'delivery status should be completed');
});

test('migration - moves data from D1 to KV', async (t) => {
  const initialData = { id: 3, status: 'pending' };
  await d1.write(initialData);

  await migrate(d1, kv);
  const result = await kv.get(3);
  t.ok(result, 'data should be present in KV');
  t.same(result.status, 'migrated', 'status in KV should be migrated');
});

test('reconciliation - handles missing data in KV', async (t) => {
  const initialData = { id: 4, status: 'pending' };
  await d1.write(initialData);

  await reconcile(d1, kv);
  const result = await d1.read(4);
  t.same(result.status, 'reconciled', 'status should be reconciled if missing in KV');
});

test('reconciliation - skips already migrated data', async (t) => {
  const initialData = { id: 5, status: 'migrated' };
  await d1.write(initialData);
  await kv.put(5, initialData);  // Simulate existing in KV

  await reconcile(d1, kv);
  const result = await d1.read(5);
  t.same(result.status, 'migrated', 'status should remain migrated if already in KV');
});

test('reconciliation - updates D1 with latest KV data', async (t) => {
  const initialData = { id: 6, status: 'pending' };
  await d1.write(initialData);
  await kv.put(6, { id: 6, status: 'updated' });

  await reconcile(d1, kv);
  const result = await d1.read(6);
  t.same(result.status, 'updated', 'status in D1 should match the latest in KV');
});