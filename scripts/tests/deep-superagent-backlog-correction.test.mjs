import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel));
const readJson = (rel) => JSON.parse(read(rel));
const sha256 = (rel) => crypto.createHash('sha256').update(read(rel)).digest('hex');

const CORRECTION = 'knowledge/results/deep-superagent/backlog/correction-2026-12-17-ops-1.json';
const ORIGINAL_TRIAGE = 'knowledge/results/deep-superagent/backlog/triage-2026-12-17.json';
const OVERSIGHT = 'knowledge/results/dispatch/oversight/2026-12-17.json';
const EXPECTED_TRIAGE_SHA = '98c4279389e371039d38b2c987b1a407010a6b9b623ca7e9e1a4fe7b9df2077e';

test('append-only correction keeps original triage bytes unchanged and marks itself append-only', () => {
  const correction = readJson(CORRECTION);
  assert.equal(correction.schema, 'ltzzz.deep-superagent.backlog-correction.v1');
  assert.equal(correction.task_id, 'DEEP-SUPERAGENT-20261217-OPS-1');
  assert.equal(correction.kind, 'append_only_correction');
  assert.equal(correction.append_only, true);
  assert.equal(correction.overwrites_prior_artifact, false);
  assert.equal(correction.original_triage.path, ORIGINAL_TRIAGE);
  assert.equal(correction.original_triage.unchanged, true);
  assert.equal(sha256(ORIGINAL_TRIAGE), EXPECTED_TRIAGE_SHA);
  assert.equal(correction.original_triage.sha256, EXPECTED_TRIAGE_SHA);
  assert.equal(correction.citations.original_triage_sha256, EXPECTED_TRIAGE_SHA);
});

test('two-row delta matches existing oversight task IDs, missing stages and evidence files', () => {
  const correction = readJson(CORRECTION);
  const oversight = readJson(OVERSIGHT);
  const warningsByTask = new Map(oversight.warnings.map((row) => [row.task_id, row]));
  assert.equal(correction.delta.length, 2);
  assert.equal(new Set(correction.delta.map((row) => row.task_id)).size, 2);
  for (const row of correction.delta) {
    assert.ok(row.task_id && row.task_id.length > 0);
    assert.ok(row.missing_stage && row.missing_stage.length > 0);
    assert.equal(row.evidence_verified, true);
    const source = warningsByTask.get(row.task_id);
    assert.ok(source, `missing oversight warning for ${row.task_id}`);
    assert.equal(source.case_id, row.case_id);
    assert.equal(source.issue, row.missing_stage);
    assert.equal(source.assigned_to, row.seat);
    assert.equal(source.severity, row.severity);
    assert.ok(source.repair_file, 'oversight warning must cite a repair file');
    assert.ok(readJson(OVERSIGHT).tasks.some((task) => task.id === row.task_id), `missing oversight task ${row.task_id}`);
    for (const evidence of row.source_evidence) {
      assert.ok(fs.existsSync(path.join(ROOT, evidence)), `evidence file missing: ${evidence}`);
    }
  }
});

test('correction cites source summary, merge, CI, pages deployment and readback time', () => {
  const correction = readJson(CORRECTION);
  const c = correction.citations;
  assert.match(c.source_summary_sha256, /^[0-9a-f]{64}$/);
  assert.match(c.source_summary_baseline_sha256, /^[0-9a-f]{64}$/);
  assert.match(c.source_summary_current_readback_sha256, /^[0-9a-f]{64}$/);
  assert.equal(c.pr_number, 1120);
  assert.equal(c.merge_sha, 'a51a7e2c8213743e1616712c24dd7bdc2149f53a');
  assert.equal(c.ci_run_id, 49988489510);
  assert.equal(c.ci_conclusion, 'success');
  assert.equal(c.pages_deployment_run_id, 49988549893);
  assert.equal(c.pages_deployment_state_at_ruling, 'queued_not_verified');
  assert.ok(!Number.isNaN(Date.parse(c.readback_at_utc)));
  assert.equal(correction.merge_state.repository_write, 'performed');
  assert.equal(correction.merge_state.merged, 'performed');
  assert.equal(correction.merge_state.readback, 'performed');
  assert.equal(correction.pages_deployment.state_at_ruling, 'queued_not_verified');
  assert.notEqual(correction.pages_deployment.current_readback.readback_at_utc, undefined);
  assert.equal(correction.source_summary.ruling_435.open_warning_cases, 435);
  assert.equal(correction.source_summary.baseline_433.open_warning_cases, 433);
  assert.equal(correction.counts.delta_rows, 2);
  assert.equal(correction.counts.new_cards_created, 0);
  assert.equal(correction.counts.re_triaged_cases, 0);
  assert.equal(correction.counts.financial_execution, false);
});
