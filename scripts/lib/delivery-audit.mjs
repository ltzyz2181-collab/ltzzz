import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

export const BUNDLE_SCHEMA = 'ltzzz.agent-delivery-audit-pack.v1';
export const STAGE_ORDER = [
  'generated', 'submitted', 'reviewed', 'ci_passed', 'merged',
  'deployed', 'health_readback', 'same_sha_smoke'
];

export const sha256 = value => createHash('sha256').update(value).digest('hex');

export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function bundleSha256(bundle) {
  const {bundle_sha256, ...rest} = bundle || {};
  return sha256(Buffer.from(canonicalJson(rest), 'utf8'));
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  if (typeof value === 'number' && Number.isFinite(value)) return 'number';
  return typeof value;
}

function matchesType(value, expected) {
  const actual = typeOf(value);
  if (expected === 'number') return actual === 'number' || actual === 'integer';
  if (expected === 'integer') return actual === 'integer';
  return actual === expected;
}

function resolveRef(ref, root) {
  if (!ref.startsWith('#/')) throw Error('unsupported_schema_ref:' + ref);
  return ref.slice(2).split('/').reduce((node, key) => node?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], root);
}

export function validateSchema(value, schema, root = schema, pointer = '$') {
  const errors = [];
  if (schema.$ref) return validateSchema(value, resolveRef(schema.$ref, root), root, pointer);
  if (schema.anyOf) {
    const attempts = schema.anyOf.map(option => validateSchema(value, option, root, pointer));
    if (!attempts.some(result => result.length === 0)) {
      errors.push({path: pointer, code: 'anyOf', message: 'value does not match any allowed shape'});
    }
  }
  if (schema.const !== undefined && canonicalJson(value) !== canonicalJson(schema.const)) {
    errors.push({path: pointer, code: 'const', message: 'expected constant ' + JSON.stringify(schema.const)});
  }
  if (Array.isArray(schema.enum) && !schema.enum.some(option => canonicalJson(option) === canonicalJson(value))) {
    errors.push({path: pointer, code: 'enum', message: 'not in enum ' + JSON.stringify(schema.enum)});
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some(type => matchesType(value, type))) {
      errors.push({path: pointer, code: 'type', message: 'expected ' + types.join('|') + ' got ' + typeOf(value)});
      return errors;
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push({path: pointer, code: 'minLength', message: 'shorter than ' + schema.minLength});
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
      errors.push({path: pointer, code: 'pattern', message: 'does not match ' + schema.pattern});
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push({path: pointer, code: 'minimum', message: 'below ' + schema.minimum});
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push({path: pointer, code: 'maximum', message: 'above ' + schema.maximum});
    }
  }
  if (Array.isArray(value) && schema.items) {
    value.forEach((item, index) => errors.push(...validateSchema(item, schema.items, root, pointer + '[' + index + ']')));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (!(key in value)) errors.push({path: pointer, code: 'required', message: 'missing ' + key});
    }
    for (const [key, child] of Object.entries(schema.properties || {})) {
      if (key in value) errors.push(...validateSchema(value[key], child, root, pointer + '.' + key));
    }
    if (schema.additionalProperties === false) {
      const allowed = new Set(Object.keys(schema.properties || {}));
      for (const key of Object.keys(value)) {
        if (!allowed.has(key)) errors.push({path: pointer, code: 'additionalProperties', message: 'unexpected ' + key});
      }
    }
  }
  return errors;
}

export function loadSchema(schemaPath) {
  const file = schemaPath || path.join(process.cwd(), 'schemas', 'agent-delivery-audit-pack.v1.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Fill declared hashes from inline content. Never invent missing evidence: an
// artifact without content keeps its existing hash or stays null.
export function sealBundle(bundle) {
  const copy = structuredClone(bundle);
  for (const list of [copy.inputs, copy.outputs]) {
    for (const artifact of list || []) {
      if (typeof artifact.content === 'string') {
        const buffer = Buffer.from(artifact.content, 'utf8');
        artifact.bytes = buffer.length;
        artifact.sha256 = sha256(buffer);
      }
    }
  }
  copy.bundle_sha256 = bundleSha256(copy);
  return copy;
}

const SECRET_PATTERNS = [
  {re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, code: 'private_key_material'},
  {re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/, code: 'github_token_material'},
  {re: /\bAKIA[0-9A-Z]{16}\b/, code: 'aws_key_material'},
  {re: /\bsk-[A-Za-z0-9]{24,}\b/, code: 'api_key_material'},
  {re: /(?:password|passwd|secret|auth_code)\s*[:=]\s*["']?[^\s"']{6,}/i, code: 'credential_assignment'}
];

export function scanForSecrets(bundle) {
  const findings = [];
  const text = JSON.stringify(bundle);
  for (const {re, code} of SECRET_PATTERNS) {
    if (re.test(text)) findings.push(code);
  }
  return findings;
}

function stage(status, evidence, reason = null) {
  return {status, evidence, reason};
}

export function computeStages(bundle) {
  const source = bundle.source?.commit_sha || null;
  const pr = bundle.vcs?.pr || {};
  const runs = bundle.ci?.runs || [];
  const checks = bundle.ci?.required_checks || [];
  const deploy = bundle.deploy || {};
  const health = deploy.health || {};
  const smoke = deploy.smoke || {};

  const ciOk = runs.length > 0 && runs.every(run => run.conclusion === 'success' && run.head_sha === source)
    && checks.length > 0 && checks.every(check => check.conclusion === 'success');

  return {
    generated: stage(
      bundle.task && bundle.source && (bundle.outputs?.length ?? 0) > 0 ? 'passed' : 'missing',
      {task_id: bundle.task?.task_id ?? null, commit: source, outputs: bundle.outputs?.length ?? 0}
    ),
    submitted: stage(
      pr.number != null || (bundle.vcs?.commits?.length ?? 0) > 0 ? 'passed' : 'missing',
      {pr: pr.number ?? null, commits: bundle.vcs?.commits?.length ?? 0}
    ),
    reviewed: stage(
      bundle.review?.status === 'complete' && bundle.review?.verdict ? 'passed'
        : bundle.review?.status === 'unknown' ? 'unknown' : 'missing',
      {reviewer_seat: bundle.review?.reviewer_seat ?? null, verdict: bundle.review?.verdict ?? null}
    ),
    ci_passed: stage(ciOk ? 'passed' : runs.length || checks.length ? 'failed' : 'missing', {
      runs: runs.map(run => ({run_id: run.run_id, conclusion: run.conclusion, same_sha: run.head_sha === source})),
      required_checks: checks.map(check => ({name: check.name, conclusion: check.conclusion}))
    }),
    merged: stage(
      pr.state === 'merged' && /^[0-9a-f]{40}$/.test(pr.merge_sha || '') ? 'passed'
        : pr.state === 'none' ? 'not_claimed' : 'missing',
      {pr: pr.number ?? null, state: pr.state ?? null, merge_sha: pr.merge_sha ?? null}
    ),
    deployed: stage(
      deploy.status === 'deployed' && deploy.source_sha === source ? 'passed'
        : deploy.status === 'not_deployed' ? 'not_claimed' : deploy.status === 'deployed' ? 'failed' : 'missing',
      {status: deploy.status ?? null, source_sha: deploy.source_sha ?? null, target: deploy.target ?? null}
    ),
    health_readback: stage(
      health.status === 'ok' && health.source_sha === source ? 'passed'
        : health.status === 'unknown' ? 'missing' : 'failed',
      {status: health.status ?? null, same_sha: health.source_sha === source, evidence: health.evidence ?? null}
    ),
    same_sha_smoke: stage(
      smoke.status === 'ok' && smoke.source_sha === source ? 'passed'
        : smoke.status === 'unknown' ? 'missing' : 'failed',
      {status: smoke.status ?? null, same_sha: smoke.source_sha === source, evidence: smoke.evidence ?? null}
    )
  };
}

export function verifyBundle(bundle, {expectedSourceSha = null, root = null, schema = null} = {}) {
  const errors = [];
  const warnings = [];
  const add = (code, message, at = null) => errors.push({code, message, path: at});

  const schemaErrors = validateSchema(bundle, schema || loadSchema());
  for (const issue of schemaErrors) add('schema_' + issue.code, issue.message, issue.path);
  if (schemaErrors.length) {
    return {ok: false, errors, warnings, stages: null, bundle_sha256: null};
  }

  const source = bundle.source.commit_sha;
  if (expectedSourceSha && source !== expectedSourceSha) {
    add('source_sha_mismatch', 'bundle source ' + source + ' != expected ' + expectedSourceSha, '$.source.commit_sha');
  }

  for (const listName of ['inputs', 'outputs']) {
    const list = bundle[listName] || [];
    for (const [index, artifact] of list.entries()) {
      const at = '$.' + listName + '[' + index + ']';
      if (typeof artifact.content === 'string') {
        const buffer = Buffer.from(artifact.content, 'utf8');
        if (!artifact.sha256) add('artifact_hash_missing', 'inline content has no sha256', at);
        else if (artifact.sha256 !== sha256(buffer)) add('artifact_hash_mismatch', 'declared sha256 does not match content', at);
        if (artifact.bytes != null && artifact.bytes !== buffer.length) add('artifact_bytes_mismatch', 'declared bytes != content length', at);
      } else if (!artifact.sha256) {
        add('artifact_hash_missing', 'artifact has neither content nor sha256', at);
      }
      if (root && artifact.path) {
        const file = path.join(root, artifact.path);
        if (!fs.existsSync(file)) add('artifact_file_missing', 'file not found: ' + artifact.path, at);
        else if (artifact.sha256 && sha256(fs.readFileSync(file)) !== artifact.sha256) {
          add('artifact_file_hash_mismatch', 'on-disk file hash differs: ' + artifact.path, at);
        }
      }
    }
  }

  // CI/test failures are facts the bundle is allowed to report honestly: they
  // fail the corresponding stage but do not by themselves make the bundle a lie.
  // Claiming merged/deployed still requires the stages below to line up.
  for (const run of bundle.ci.runs) {
    if (run.conclusion === 'failure') warnings.push({code: 'ci_run_failed', message: 'CI run ' + run.run_id + ' failed'});
    if (run.head_sha !== source) add('ci_head_sha_mismatch', 'CI run ' + run.run_id + ' not on source SHA');
  }
  for (const check of bundle.ci.required_checks) {
    if (check.conclusion !== 'success') warnings.push({code: 'required_check_not_success', message: 'required check ' + check.name + ' is ' + check.conclusion});
  }

  const testFailed = bundle.tests.filter(test => test.exit_code !== 0);
  if (testFailed.length) warnings.push({code: 'test_failed', message: 'declared test command(s) failed: ' + testFailed.map(t => t.command).join(', ')});

  if (!bundle.task.decision_id) warnings.push({code: 'decision_id_missing', message: 'bundle is not linked to a decision id'});
  if (bundle.review.status !== 'complete') warnings.push({code: 'independent_review_missing', message: 'review status is ' + bundle.review.status});

  const deploy = bundle.deploy;
  const health = deploy.health;
  const smoke = deploy.smoke;
  const claims = bundle.claims;

  if (claims.merged) {
    if (bundle.vcs.pr.state !== 'merged') add('pr_not_merged', 'claim merged=true but PR state is ' + bundle.vcs.pr.state);
    if (!/^[0-9a-f]{40}$/.test(bundle.vcs.pr.merge_sha || '')) add('merge_sha_missing', 'claim merged=true but merge_sha is missing');
  }
  if (deploy.status === 'deployed') {
    if (deploy.source_sha !== source) add('deploy_source_sha_mismatch', 'deployed SHA is not the audited source SHA');
    if (deploy.job_conclusion === 'success' && health.status !== 'ok') {
      add('deploy_job_success_without_health', 'deploy job success alone is not a health readback');
    }
    if (health.status === 'ok' && health.source_sha !== source) add('health_sha_mismatch', 'health readback is for another SHA');
    if (smoke.status !== 'ok') add('smoke_missing', 'deployed bundle has no same-SHA smoke pass');
    if (smoke.status === 'ok' && smoke.source_sha !== source) add('smoke_sha_mismatch', 'smoke is for another SHA');
    if (!deploy.rollback) add('rollback_path_missing', 'deployed bundle must declare a rollback path');
  }
  if (claims.deployed && deploy.status !== 'deployed') add('deploy_not_recorded', 'claim deployed=true but deploy.status is ' + deploy.status);
  if (claims.health_ok && health.status !== 'ok') add('health_not_ok', 'claim health_ok=true but health.status is ' + health.status);
  if (claims.same_sha_smoke && !(smoke.status === 'ok' && smoke.source_sha === source)) {
    add('same_sha_smoke_failed', 'claim same_sha_smoke=true without a same-SHA smoke pass');
  }
  if (claims.email_inbox_delivered && bundle.email.delivery_status !== 'inbox_confirmed') {
    if (bundle.email.smtp_code === 250) add('smtp_250_is_not_inbox_delivery', 'SMTP 250 is server acceptance, not inbox delivery');
    else add('email_delivery_unverified', 'claim inbox delivery without inbox-level evidence');
  }
  if (claims.provider_attested && bundle.provider.attestation_source !== 'provider_response') {
    add('provider_self_report_not_attestation', 'model self-report is not provider attestation');
  }
  if (claims.provider_attested && (!bundle.provider.actual_provider || !bundle.provider.model)) {
    add('provider_identity_missing', 'provider attestation requires actual_provider and model');
  }
  if (claims.cost_official_bill && bundle.provider.usage.cost_source !== 'official_bill') {
    add('cost_estimate_not_official_bill', 'estimated cost is not an official bill');
  }

  for (const finding of scanForSecrets(bundle)) {
    add('secret_or_customer_data_' + finding, 'bundle appears to contain credentials or customer data');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stages: computeStages(bundle),
    bundle_sha256: bundleSha256(bundle),
    task_id: bundle.task.task_id,
    decision_id: bundle.task.decision_id,
    source_commit: source,
    generated_at_utc: bundle.generated_at_utc
  };
}

export function renderHuman(result) {
  const lines = [];
  lines.push('LTZZZ Agent Delivery Audit Pack');
  lines.push('verdict: ' + (result.ok ? 'PASS' : 'FAIL'));
  if (result.task_id) lines.push('task: ' + result.task_id + (result.decision_id ? ' / ' + result.decision_id : ''));
  if (result.source_commit) lines.push('source: ' + result.source_commit);
  if (result.bundle_sha256) lines.push('bundle_sha256: ' + result.bundle_sha256);
  for (const name of STAGE_ORDER) {
    const item = result.stages?.[name];
    if (!item) continue;
    lines.push('  ' + name.padEnd(16) + item.status + (item.reason ? ' (' + item.reason + ')' : ''));
  }
  for (const error of result.errors) lines.push('ERROR ' + error.code + ': ' + error.message);
  for (const warning of result.warnings) lines.push('WARN  ' + warning.code + ': ' + warning.message);
  return lines.join('\n');
}
