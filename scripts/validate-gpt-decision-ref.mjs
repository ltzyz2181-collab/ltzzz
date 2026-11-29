#!/usr/bin/env node
// Fail-closed validator for dispatch cards and execution receipts (task #720).
//
// Usage:
//   node scripts/validate-gpt-decision-ref.mjs --decision-id <id> --status <status> \
//        [--seat gpt] [--registry knowledge/results/decisions/registry.jsonl]
//   node scripts/validate-gpt-decision-ref.mjs --card ops/deep-superagent/tasks/<card>.json
//   GPT_DECISION_ID=... GPT_DECISION_STATUS=... node scripts/validate-gpt-decision-ref.mjs
//
// `--card` reads the dispatch-card / execution-receipt JSON and takes
// GPT_DECISION_ID / GPT_DECISION_STATUS from it. Explicit flags still win over
// card fields. A card without both fields fails closed.
//
// Exit 0 only when the reference exists in the registry and matches the latest
// record. Missing id/status, a non-GPT seat, an unknown decision or a status
// mismatch all exit 1 with a JSON error on stdout. No network, no writes.

import fs from 'node:fs';
import path from 'node:path';
import {parseRegistry, validateDecisionRef} from './lib/decision-registry.mjs';

const DEFAULT_REGISTRY = 'knowledge/results/decisions/registry.jsonl';

function arg(name) {
  const index = process.argv.indexOf('--' + name);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : undefined;
}

const cardPath = arg('card');
let card = null;
if (cardPath) {
  try {
    card = JSON.parse(fs.readFileSync(path.resolve(cardPath), 'utf8'));
  } catch (error) {
    process.stdout.write(JSON.stringify({ok: false, error: 'dispatch_card_unreadable', card: cardPath, detail: error.code ?? 'invalid_json'}, null, 2) + '\n');
    process.exit(1);
  }
}

const envValue = (name) => process.env[name]?.trim() || undefined;
const decisionId = arg('decision-id') ?? envValue('GPT_DECISION_ID') ?? card?.GPT_DECISION_ID ?? card?.gpt_decision_id;
const status = arg('status') ?? envValue('GPT_DECISION_STATUS') ?? card?.GPT_DECISION_STATUS ?? card?.gpt_decision_status;
const seat = arg('seat') ?? envValue('GPT_DECISION_SEAT') ?? card?.GPT_DECISION_SEAT ?? card?.gpt_decision_seat ?? 'gpt';
const registryPath = arg('registry') ?? DEFAULT_REGISTRY;

function report(result) {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.exit(result.ok ? 0 : 1);
}

if (!decisionId || !status) {
  report({ok: false, error: !decisionId ? 'gpt_decision_id_missing' : 'gpt_decision_status_missing', registry: registryPath, ...(cardPath ? {card: cardPath} : {})});
}

let text;
try {
  text = fs.readFileSync(path.resolve(registryPath), 'utf8');
} catch (error) {
  report({ok: false, error: 'decision_registry_unreadable', registry: registryPath, detail: error.code ?? 'unknown'});
}

const parsed = parseRegistry(text);
if (!parsed.ok) report({ok: false, ...parsed, registry: registryPath});

const result = validateDecisionRef({decision_id: decisionId, status, seat, entries: parsed.entries});
report({...result, registry: registryPath, ...(cardPath ? {card: cardPath} : {})});
