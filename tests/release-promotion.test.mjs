import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import YAML from 'yaml';

const workflow = YAML.parse(
  await readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8'),
);
test('main and dev pushes publish without a release PR or second approval', () => {
  assert.deepEqual(workflow.on.push.branches, ['main', 'dev']);
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(workflow.jobs.release.permissions.contents, 'write');
  assert.equal(workflow.jobs.release.environment, undefined);
  const steps = workflow.jobs.release.steps;
  assert.equal(steps[0].with['persist-credentials'], false);
  assert.equal(steps[0].with['fetch-depth'], 0);
  assert.deepEqual(
    steps.filter((s) => s.run).map((s) => s.run),
    [
      'npm ci',
      'node scripts/release.mjs prepare "$CHANNEL"',
      'npm run check',
      'node scripts/release.mjs publish "$CHANNEL"',
    ],
  );
  assert.ok(!steps.some((s) => s.uses?.includes('release-please-action')));
});

test('pull requests get a read-only check without publishing', async () => {
  const ci = YAML.parse(
    await readFile(new URL('../.github/workflows/check.yml', import.meta.url), 'utf8'),
  );
  assert.ok(Object.hasOwn(ci.on, 'pull_request'));
  assert.equal(ci.permissions.contents, 'read');
  assert.ok(ci.jobs.check.steps.some((s) => s.run === 'npm run check'));
  assert.ok(!JSON.stringify(ci).includes('GH_TOKEN'));
});
