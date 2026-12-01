import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {
  BUNDLE_SCHEMA, STAGE_ORDER, loadSchema, sealBundle, verifyBundle, validateSchema,
  bundleSha256, scanForSecrets, computeStages
} from '../lib/delivery-audit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const FIXTURES = path.join(ROOT, 'fixtures', 'delivery-audit');
const SCHEMA = loadSchema(path.join(ROOT, 'schemas', 'agent-delivery-audit-pack.v1.json'));

const loadFixture = name => JSON.parse(fs.readFileSync(path.join(FIXTURES, name + '.json'), 'utf8'));
const clone = value => structuredClone(value);
const codes = result => result.errors.map(error => error.code);
const warningCodes = result => result.warnings.map(warning => warning.code);

function sealed(name) {
  return sealBundle(loadFixture(name));
}

function verify(bundle, options = {}) {
  return verifyBundle(bundle, {schema: SCHEMA, ...options});
}

test('schema validates the complete and incomplete synthetic fixtures', () => {
  for (const name of ['complete', 'incomplete']) {
    const errors = validateSchema(loadFixture(name), SCHEMA);
    assert.deepEqual(errors, [], name + ' should satisfy the schema');
  }
});

test('schema rejects unknown fields and wrong types instead of silently passing', () => {
  const bundle = loadFixture('complete');
  bundle.unexpected = true;
  bundle.source.commit_sha = 'not-a-sha';
  const errors = validateSchema(bundle, SCHEMA);
  assert.ok(errors.some(error => error.code === 'additionalProperties'));
  assert.ok(errors.some(error => error.code === 'pattern'));
});

test('seal fills hashes from inline content and keeps nulls when evidence is absent', () => {
  const bundle = sealed('complete');
  for (const artifact of [...bundle.outputs, ...bundle.inputs]) {
    assert.match(artifact.sha256, /^[a-f0-9]{64}$/);
    assert.equal(artifact.bytes, Buffer.byteLength(artifact.content, 'utf8'));
  }
  assert.match(bundle.bundle_sha256, /^[a-f0-9]{64}$/);
  assert.equal(bundle.bundle_sha256, bundleSha256(bundle));
});

test('complete bundle verifies and every stage is passed', () => {
  const result = verify(sealed('complete'));
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.stages), STAGE_ORDER);
  for (const name of STAGE_ORDER) assert.equal(result.stages[name].status, 'passed', name);
});

test('incomplete bundle verifies honestly: gaps are stages, not invented passes', () => {
  const result = verify(sealed('incomplete'));
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.stages.reviewed.status, 'missing');
  assert.equal(result.stages.ci_passed.status, 'failed');
  assert.equal(result.stages.merged.status, 'missing');
  assert.equal(result.stages.deployed.status, 'not_claimed');
  assert.equal(result.stages.health_readback.status, 'missing');
  assert.equal(result.stages.same_sha_smoke.status, 'missing');
  assert.ok(warningCodes(result).includes('independent_review_missing'));
});

test('missing same-SHA smoke on a deployed bundle is an error', () => {
  const bundle = sealed('complete');
  bundle.deploy.smoke = {status: 'unknown', source_sha: null, evidence: null};
  bundle.claims.same_sha_smoke = false;
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('smoke_missing'));
  assert.equal(result.stages.same_sha_smoke.status, 'missing');
});

test('source SHA mismatch against the expected commit is an error', () => {
  const bundle = sealed('complete');
  const result = verify(bundle, {expectedSourceSha: 'f'.repeat(40)});
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('source_sha_mismatch'));
});

test('deploy job success without a health readback is an error', () => {
  const bundle = sealed('complete');
  bundle.deploy.health = {status: 'unknown', source_sha: null, checked_at_utc: null, evidence: null};
  bundle.claims.health_ok = false;
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('deploy_job_success_without_health'));
  assert.equal(result.stages.health_readback.status, 'missing');
});

test('SMTP 250 is not inbox delivery', () => {
  const bundle = sealed('complete');
  bundle.email.delivery_status = 'smtp_accepted';
  bundle.email.smtp_code = 250;
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('smtp_250_is_not_inbox_delivery'));
});

test('model self-report is not provider attestation', () => {
  const bundle = sealed('complete');
  bundle.provider.attestation_source = 'self_report';
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('provider_self_report_not_attestation'));
});

test('estimated cost is not an official bill', () => {
  const bundle = sealed('complete');
  bundle.provider.usage.cost_source = 'estimated';
  bundle.claims.cost_official_bill = true;
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('cost_estimate_not_official_bill'));
});

test('CI run for another SHA is rejected', () => {
  const bundle = sealed('complete');
  bundle.ci.runs[0].head_sha = 'e'.repeat(40);
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('ci_head_sha_mismatch'));
  assert.equal(result.stages.ci_passed.status, 'failed');
});

test('tampered inline content is rejected by hash comparison', () => {
  const bundle = sealed('complete');
  bundle.outputs[0].content = 'tampered\n';
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('artifact_hash_mismatch'));
});

test('on-disk artifacts are compared when --root is supplied', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-audit-'));
  const file = path.join(dir, 'artifact.txt');
  fs.writeFileSync(file, 'on disk\n', 'utf8');
  const bundle = sealed('complete');
  bundle.outputs[0] = {name: 'disk', path: 'artifact.txt', sha256: null, bytes: null, content: null};
  bundle.outputs[0].sha256 = bundleSha256({x: 1});
  const bad = verify(bundle, {root: dir});
  assert.equal(bad.ok, false);
  assert.ok(codes(bad).includes('artifact_file_hash_mismatch'));

  const good = sealed('complete');
  good.inputs = [];
  good.outputs = [{name: 'disk', path: 'artifact.txt', sha256: null, bytes: null, content: 'on disk\n'}];
  const sealedGood = sealBundle(good);
  const ok = verify(sealedGood, {root: dir});
  assert.equal(ok.ok, true);
});

test('merge claims require a merge SHA', () => {
  const bundle = sealed('complete');
  bundle.vcs.pr.merge_sha = null;
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('merge_sha_missing'));
});

test('deployed bundles must declare a rollback path', () => {
  const bundle = sealed('complete');
  bundle.deploy.rollback = null;
  const result = verify(bundle);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('rollback_path_missing'));
});

test('credentials or customer data block the bundle', () => {
  const bundle = sealed('complete');
  bundle.outputs[0].content = '-----BEGIN PRIVATE KEY-----\nabc\n';
  const resealed = sealBundle(bundle);
  assert.ok(scanForSecrets(resealed).includes('private_key_material'));
  const result = verify(resealed);
  assert.equal(result.ok, false);
  assert.ok(codes(result).some(code => code.startsWith('secret_or_customer_data_')));
});

test('computeStages never infers a pass from a single success flag', () => {
  const bundle = sealed('complete');
  bundle.deploy.health = {status: 'unknown', source_sha: null, checked_at_utc: null, evidence: null};
  const stages = computeStages(bundle);
  assert.equal(stages.deployed.status, 'passed');
  assert.equal(stages.health_readback.status, 'missing');
});

test('CLI exports and verifies a synthetic bundle, with non-zero exit on failure', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-audit-cli-'));
  const out = path.join(dir, 'bundle.json');
  const exported = execFileSync(process.execPath, ['scripts/agent-delivery-audit.mjs', 'export', '--fixture', 'complete', '--out', out], {cwd: ROOT, encoding: 'utf8'});
  assert.match(exported, /"ok": true/);
  const pass = spawnSync(process.execPath, ['scripts/agent-delivery-audit.mjs', 'verify', '--bundle', out], {cwd: ROOT, encoding: 'utf8'});
  assert.equal(pass.status, 0, pass.stderr + pass.stdout);
  assert.match(pass.stdout, /verdict: PASS/);

  const bundle = JSON.parse(fs.readFileSync(out, 'utf8'));
  bundle.deploy.smoke = {status: 'unknown', source_sha: null, evidence: null};
  bundle.claims.same_sha_smoke = false;
  fs.writeFileSync(out, JSON.stringify(bundle), 'utf8');
  const fail = spawnSync(process.execPath, ['scripts/agent-delivery-audit.mjs', 'verify', '--bundle', out, '--json'], {cwd: ROOT, encoding: 'utf8'});
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /smoke_missing/);
});

test('bundle schema identity is stable', () => {
  assert.equal(BUNDLE_SCHEMA, 'ltzzz.agent-delivery-audit-pack.v1');
  const bundle = sealed('complete');
  assert.equal(bundle.schema, BUNDLE_SCHEMA);
  assert.equal(validateSchema(bundle, SCHEMA).length, 0);
});

test('the legacy export-audit-bundle entry forwards to the new CLI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltzzz-audit-legacy-'));
  const out = path.join(dir, 'legacy.json');
  const run = spawnSync(process.execPath, ['scripts/export-audit-bundle.js', 'export', '--fixture', 'complete', '--out', out], {cwd: ROOT, encoding: 'utf8'});
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.ok(fs.existsSync(out));
  const check = spawnSync(process.execPath, ['scripts/agent-delivery-audit.mjs', 'verify', '--bundle', out], {cwd: ROOT, encoding: 'utf8'});
  assert.equal(check.status, 0, check.stderr + check.stdout);
  assert.match(check.stdout, /verdict: PASS/);
});
