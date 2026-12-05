import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { credentialPattern } from '../../patchgate-secret-scan.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const registry = readFileSync(join(root, 'docs/CREDENTIAL-IDENTITY-REGISTRY.md'), 'utf8');
const workflowDir = join(root, '.github/workflows');

function workflowSecretNames() {
  const names = new Set();
  for (const file of readdirSync(workflowDir)) {
    if (!/\.ya?ml$/.test(file)) continue;
    const text = readFileSync(join(workflowDir, file), 'utf8');
    for (const expr of text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
      for (const m of expr[1].matchAll(/secrets\.([A-Za-z0-9_]+)/g)) names.add(m[1]);
    }
  }
  return [...names].sort();
}

function registryNames() {
  return [...registry.matchAll(/^\| `([A-Z][A-Z0-9_]+)`/gm)].map((m) => m[1]).sort();
}

test('every workflow Secret name is registered', () => {
  const registered = new Set(registryNames());
  const missing = workflowSecretNames().filter((n) => !registered.has(n));
  assert.deepEqual(missing, [], `unregistered secrets: ${missing.join(', ')}`);
});

test('registry contains no credential-shaped values', () => {
  assert.equal(credentialPattern(registry), false, 'registry must never contain secret values');
});

test('registry states its read-only boundary', () => {
  assert.match(registry, /未读取/);
  assert.match(registry, /零执行/);
  assert.match(registry, /不得写入本文件/);
});

test('reserved-family names are registered but not read', () => {
  const names = registryNames();
  for (const name of ['CDP_WALLET_SECRET', 'COINBASE_WALLET_SECRET', 'MINIPROGRAM_PRIVATE_KEY', 'LTZZZ_WALLET_PRIVATE_KEY']) {
    assert.ok(names.includes(name), `missing reserved-family name ${name}`);
  }
  const reservedRows = registry.split('\n').filter((l) => /(?:CDP_WALLET_SECRET|COINBASE_WALLET_SECRET|MINIPROGRAM_PRIVATE_KEY|LTZZZ_WALLET_PRIVATE_KEY)/.test(l));
  for (const row of reservedRows) assert.match(row, /仅登记，不读取\/不使用/);
});
