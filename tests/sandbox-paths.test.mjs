import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { assertSandboxPath } from '../scripts/sandbox-paths.mjs';

const base = fileURLToPath(new URL('../.sandbox/tests/', import.meta.url));

test('sandbox containment refuses symlinked read targets, evidence directories, and existing evidence files', async (t) => {
  await mkdir(base, { recursive: true });
  const repository = await mkdtemp(join(base, 'path-guard-'));
  t.after(() => rm(repository, { recursive: true, force: true }));
  await mkdir(join(repository, '.sandbox/vault'), { recursive: true });
  const unrelated = join(repository, 'unapproved-fixture');
  await mkdir(unrelated);
  const protectedFile = join(unrelated, 'unchanged.txt');
  await writeFile(protectedFile, 'do not read or overwrite through a link');
  const linkedNote = join(repository, '.sandbox/vault/Note.md');
  await symlink(protectedFile, linkedNote);
  await assert.rejects(assertSandboxPath(repository, linkedNote), /sandbox symlink/u);
  const linkedEvidence = join(repository, '.sandbox/evidence');
  await symlink(unrelated, linkedEvidence);
  await assert.rejects(
    assertSandboxPath(repository, join(linkedEvidence, 'screenshot.png')),
    /sandbox symlink/u,
  );
  await rm(linkedEvidence);
  await mkdir(linkedEvidence);
  const linkedScreenshot = join(linkedEvidence, 'screenshot.png');
  await symlink(protectedFile, linkedScreenshot);
  await assert.rejects(assertSandboxPath(repository, linkedScreenshot), /sandbox symlink/u);
  await assert.rejects(assertSandboxPath(repository, protectedFile), /Not an Arbor sandbox path/u);
  await assertSandboxPath(repository, join(repository, '.sandbox/evidence/new.png'));
  assert.equal(await readFile(protectedFile, 'utf8'), 'do not read or overwrite through a link');
});
