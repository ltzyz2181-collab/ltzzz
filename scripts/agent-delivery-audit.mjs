#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  BUNDLE_SCHEMA, STAGE_ORDER, loadSchema, sealBundle, verifyBundle, renderHuman, bundleSha256, validateSchema
} from './lib/delivery-audit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FIXTURE_DIR = path.join(ROOT, 'fixtures', 'delivery-audit');
const SCHEMA_PATH = path.join(ROOT, 'schemas', 'agent-delivery-audit-pack.v1.json');

function usage() {
  console.error([
    'usage:',
    '  node scripts/agent-delivery-audit.mjs export --fixture <name> --out <file>',
    '  node scripts/agent-delivery-audit.mjs verify --bundle <file> [--expected-source-sha <sha>] [--root <dir>] [--json]',
    '  node scripts/agent-delivery-audit.mjs validate --bundle <file> [--json]',
    '  node scripts/agent-delivery-audit.mjs fixtures',
    '  node scripts/agent-delivery-audit.mjs schema'
  ].join('\n'));
}

function parse(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith('--')) throw Error('unexpected_argument:' + token);
    const key = token.slice(2);
    if (key === 'json') options.json = true;
    else {
      const value = rest[index + 1];
      if (value === undefined || value.startsWith('--')) throw Error('missing_value:' + key);
      options[key] = value;
      index += 1;
    }
  }
  return {command, options};
}

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function main(argv) {
  const {command, options} = parse(argv);
  if (command === 'schema') {
    console.log(JSON.stringify({schema: BUNDLE_SCHEMA, path: 'schemas/agent-delivery-audit-pack.v1.json'}, null, 2));
    return 0;
  }
  if (command === 'fixtures') {
    const names = fs.readdirSync(FIXTURE_DIR).filter(name => name.endsWith('.json')).sort();
    console.log(JSON.stringify({fixtures: names.map(name => name.replace(/\.json$/, ''))}, null, 2));
    return 0;
  }
  if (command === 'export') {
    if (!options.fixture || !options.out) {
      usage();
      return 2;
    }
    const fixture = path.join(FIXTURE_DIR, options.fixture + '.json');
    if (!fs.existsSync(fixture)) throw Error('fixture_not_found:' + options.fixture);
    const sealed = sealBundle(readJson(fixture));
    const out = path.resolve(options.out);
    fs.mkdirSync(path.dirname(out), {recursive: true});
    fs.writeFileSync(out, JSON.stringify(sealed, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({ok: true, exported: out, schema: BUNDLE_SCHEMA, bundle_sha256: sealed.bundle_sha256}, null, 2));
    return 0;
  }
  if (command === 'validate') {
    if (!options.bundle) {
      usage();
      return 2;
    }
    const bundle = readJson(options.bundle);
    const errors = validateSchema(bundle, loadSchema(SCHEMA_PATH));
    const payload = {ok: errors.length === 0, errors, bundle_sha256: bundleSha256(bundle)};
    console.log(options.json ? JSON.stringify(payload, null, 2) : (payload.ok ? 'schema OK' : 'schema FAIL\n' + JSON.stringify(errors, null, 2)));
    return payload.ok ? 0 : 1;
  }
  if (command === 'verify') {
    if (!options.bundle) {
      usage();
      return 2;
    }
    const bundle = readJson(options.bundle);
    const result = verifyBundle(bundle, {
      expectedSourceSha: options['expected-source-sha'] || null,
      root: options.root ? path.resolve(options.root) : null,
      schema: loadSchema(SCHEMA_PATH)
    });
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else console.log(renderHuman(result));
    return result.ok ? 0 : 1;
  }
  usage();
  return 2;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(JSON.stringify({ok: false, error: error.message, stages: STAGE_ORDER}, null, 2));
  process.exitCode = 2;
}
