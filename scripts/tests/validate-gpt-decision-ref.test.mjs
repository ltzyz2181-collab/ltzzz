import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The CLI is the enforcement point for dispatch cards and execution receipts
// (task #720, P1.8). A card that does not name a GPT decision must fail closed.
const script = fileURLToPath(new URL('../validate-gpt-decision-ref.mjs', import.meta.url));
const decisionId = 'gpt-2026-11-28-authority-structure';
const taskId = 'LTZZZ-GPT-DECISION-REGISTRY-20261129';

function run(args, env = {}) {
  const merged = { ...process.env };
  for (const key of ['GPT_DECISION_ID', 'GPT_DECISION_STATUS', 'GPT_DECISION_SEAT']) delete merged[key];
  Object.assign(merged, env);
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: merged });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {}
  return { code: result.status, json, out: result.stdout, err: result.stderr };
}

function card(fields) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-decision-card-'));
  const file = path.join(root, 'card.json');
  fs.writeFileSync(file, JSON.stringify({ task_id: taskId, ...fields }));
  return { root, file };
}

test('a card carrying the GPT decision reference passes', () => {
  const { root, file } = card({ GPT_DECISION_ID: decisionId, GPT_DECISION_STATUS: 'issued' });
  const { code, json } = run(['--card', file]);
  assert.equal(code, 0, JSON.stringify(json));
  assert.equal(json.ok, true);
  assert.equal(json.decision_id, decisionId);
  fs.rmSync(root, { recursive: true });
});

test('a card missing GPT_DECISION_ID fails closed', () => {
  const { root, file } = card({ GPT_DECISION_STATUS: 'issued' });
  const { code, json } = run(['--card', file]);
  assert.equal(code, 1);
  assert.equal(json.error, 'gpt_decision_id_missing');
  fs.rmSync(root, { recursive: true });
});

test('a card missing GPT_DECISION_STATUS fails closed', () => {
  const { root, file } = card({ GPT_DECISION_ID: decisionId });
  const { code, json } = run(['--card', file]);
  assert.equal(code, 1);
  assert.equal(json.error, 'gpt_decision_status_missing');
  fs.rmSync(root, { recursive: true });
});

test('snake_case card fields are accepted, and a stale card status is rejected', () => {
  const ok = card({ gpt_decision_id: decisionId, gpt_decision_status: 'issued' });
  assert.equal(run(['--card', ok.file]).code, 0);
  fs.rmSync(ok.root, { recursive: true });
  const stale = card({ GPT_DECISION_ID: decisionId, GPT_DECISION_STATUS: 'delivered' });
  const { code, json } = run(['--card', stale.file]);
  assert.equal(code, 1);
  assert.equal(json.error, 'gpt_decision_status_mismatch');
  fs.rmSync(stale.root, { recursive: true });
});

test('an unreadable card and a non-GPT seat both fail closed', () => {
  const missing = run(['--card', path.join(os.tmpdir(), 'ltzzz-no-such-card.json')]);
  assert.equal(missing.code, 1);
  assert.equal(missing.json.error, 'dispatch_card_unreadable');
  const { root, file } = card({ GPT_DECISION_ID: decisionId, GPT_DECISION_STATUS: 'issued' });
  const relay = run(['--card', file, '--seat', 'relay_gpt']);
  assert.equal(relay.code, 1);
  assert.equal(relay.json.error, 'decision_seat_not_gpt');
  fs.rmSync(root, { recursive: true });
});

test('explicit flags win over card fields and the environment fallback works', () => {
  const { root, file } = card({ GPT_DECISION_ID: 'gpt-unknown-000000', GPT_DECISION_STATUS: 'issued' });
  assert.equal(run(['--card', file, '--decision-id', decisionId]).code, 0);
  const env = run(['--card', file], { GPT_DECISION_ID: decisionId, GPT_DECISION_STATUS: 'issued' });
  assert.equal(env.code, 0);
  fs.rmSync(root, { recursive: true });
});
