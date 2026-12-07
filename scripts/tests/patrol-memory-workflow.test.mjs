import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync(
  new URL('../../.github/workflows/patrol-memory.yml', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n');

test('patrol workflow no longer references a non-existent date step', () => {
  assert.doesNotMatch(workflow, /steps\.date\.outputs\.day/);
  assert.match(workflow, /DAY=\$\(date -u \+%F\)/);
});

test('patrol workflow does not swallow a failed rebase', () => {
  assert.doesNotMatch(workflow, /pull --rebase origin main \|\| true/);
  assert.match(workflow, /git pull --rebase origin main\n/);
  assert.match(workflow, /git push origin HEAD:main/);
});

test('patrol workflow probes Linear with the Actions secret and records read-only health', () => {
  assert.match(workflow, /LINEAR_API_KEY: \$\{\{ secrets\.LINEAR_API_KEY \}\}/);
  assert.match(workflow, /node scripts\/patrol-linear-health\.mjs \/tmp\/linear-health\.json/);
  assert.match(workflow, /linear_channel_ok:/);
  assert.match(workflow, /linear_writes_performed: false/);
  assert.match(workflow, /Fail if Linear read-only channel is unhealthy/);
});
