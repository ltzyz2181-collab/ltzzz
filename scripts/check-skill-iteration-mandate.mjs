#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const MANDATE_SCHEMA = 'ltzzz.skill-iteration.mandate-check.v1';
export const START_MONTH = '2027-01';
export const DEADLINE_DAY_UTC = 15;

const MONTH_RE = /^(\d{4})-(\d{2})$/;
const COMMIT_RE = /^[a-f0-9]{40}$/;
const SHA_RE = /^[a-f0-9]{64}$/;
const ACTIVATION_RE = /^knowledge\/results\/skill-review\/[a-f0-9]{16}\/activation\.json$/;

export function monthKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw Error('invalid_mandate_clock');
  return date.toISOString().slice(0, 7);
}

function monthOrdinal(month) {
  if (!MONTH_RE.test(month || '')) throw Error('invalid_mandate_month:' + month);
  const [year, value] = month.split('-').map(Number);
  return year * 12 + value - 1;
}

function monthFromOrdinal(value) {
  const year = Math.floor(value / 12);
  const month = value % 12 + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function requiredMonths(startMonth, currentMonth) {
  const start = monthOrdinal(startMonth);
  const current = monthOrdinal(currentMonth);
  if (current < start) return [];
  return Array.from({length: current - start + 1}, (_, index) => monthFromOrdinal(start + index));
}

export function validateDeployedRecord(record, month) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return 'record_missing';
  if (record.month !== month) return 'month_mismatch';
  if (record.status !== 'deployed') return 'status_not_deployed';
  if (typeof record.decision_id !== 'string' || !record.decision_id.trim()) return 'decision_id_missing';
  const deployment = record.deployment;
  if (!deployment || typeof deployment !== 'object' || Array.isArray(deployment)) return 'deployment_missing';
  if (!COMMIT_RE.test(deployment.commit || '')) return 'deployment_commit_invalid';
  if (Number.isNaN(Date.parse(deployment.at_utc || ''))) return 'deployment_time_invalid';
  if (!SHA_RE.test(deployment.core_sha256 || '')) return 'deployment_core_sha256_invalid';
  if (!ACTIVATION_RE.test(deployment.activation_path || '')) return 'deployment_activation_path_invalid';
  return null;
}

export function evaluateMandate({now = new Date(), records = {}, startMonth = START_MONTH, deadlineDay = DEADLINE_DAY_UTC} = {}) {
  const currentMonth = monthKey(now);
  const day = (now instanceof Date ? now : new Date(now)).getUTCDate();
  const required = requiredMonths(startMonth, currentMonth);
  const deployed = [];
  const pending = [];
  const failures = [];

  for (const month of required) {
    const record = records[month];
    const invalid = validateDeployedRecord(record, month);
    if (!invalid) {
      deployed.push(month);
      continue;
    }
    const due = month < currentMonth || (month === currentMonth && day >= deadlineDay);
    if (!due) {
      pending.push(month);
      continue;
    }
    failures.push({month, reason: record ? invalid : 'monthly_deployment_record_missing'});
  }

  const status = failures.length ? 'failed' : pending.length ? 'pending' : 'ok';
  return {
    schema: MANDATE_SCHEMA,
    checked_at_utc: (now instanceof Date ? now : new Date(now)).toISOString(),
    current_month: currentMonth,
    start_month: startMonth,
    deadline_day_utc: deadlineDay,
    status,
    required_months: required,
    deployed_months: deployed,
    pending_months: pending,
    failures,
    next_action: status === 'ok'
      ? 'none'
      : status === 'pending'
        ? 'deploy_before_deadline_or_record_truthful_blocker'
        : 'skill_iteration_update_missing_create_deploy_or_blocked_record'
  };
}

function loadMonthlyRecords(root) {
  const dir = path.join(root, 'knowledge/results/skill-iteration');
  const records = {};
  if (!fs.existsSync(dir)) return records;
  for (const name of fs.readdirSync(dir).filter(file => /^\d{4}-\d{2}\.json$/.test(file)).sort()) {
    const month = name.slice(0, 7);
    try {
      records[month] = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    } catch {
      records[month] = {month, status: 'invalid_json'};
    }
  }
  return records;
}

export function runMandateCheck({root = '.'} = {}) {
  const report = evaluateMandate({now: new Date(), records: loadMonthlyRecords(root)});
  console.log(JSON.stringify(report, null, 2));
  return report;
}

const invoked = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invoked && invoked === import.meta.url) {
  const report = runMandateCheck();
  if (report.status === 'failed') process.exitCode = 1;
}
