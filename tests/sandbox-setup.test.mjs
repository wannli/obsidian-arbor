import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';

const run = promisify(execFile);
const base = fileURLToPath(new URL('../.sandbox/tests/', import.meta.url));
const sha = '9a1d7a981bdf409f31724476c65413703a5ad13e';

async function fixture(t) {
  await mkdir(base, { recursive: true });
  const project = await mkdtemp(join(base, 'sandbox-setup-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  await run('git', ['init', '--initial-branch=dev', project]);
  await mkdir(join(project, 'scripts'));
  for (const script of [
    'setup-sandbox.mjs',
    'sandbox-paths.mjs',
    'sandbox-source.mjs',
    'launch-sandbox.mjs',
  ]) {
    await copyFile(
      new URL(`../scripts/${script}`, import.meta.url),
      join(project, 'scripts', script),
    );
  }
  await mkdir(join(project, 'dist'));
  await writeFile(join(project, 'dist/main.js'), 'synthetic Arbor build');
  await writeFile(
    join(project, 'dist/styles.css'),
    '.arbor-clipped { text-decoration: underline; }',
  );
  await writeFile(join(project, 'dist/manifest.json'), '{"id":"arbor","version":"0.0.1"}');
  const vendor = join(project, `.sandbox/vendor/fileclass-${sha}`);
  await mkdir(vendor, { recursive: true });
  for (const name of ['main.js', 'styles.css', 'LICENSE'])
    await writeFile(join(vendor, name), 'synthetic vendor fixture');
  await writeFile(join(vendor, 'manifest.json'), '{"id":"fileclass","version":"0.2.15"}');
  return {
    project,
    vault: join(project, '.sandbox/vault'),
    run: (...args) =>
      run(process.execPath, [join(project, 'scripts/setup-sandbox.mjs'), ...args], {
        cwd: project,
      }),
  };
}

test('sandbox bootstrap stays in its repository and preserves edited fixtures on repetition', async (t) => {
  const environment = await fixture(t);
  await environment.run();
  const settings = JSON.parse(
    await readFile(join(environment.vault, '.obsidian/plugins/fileclass/data.json')),
  );
  assert.equal(settings.fileClassAlias, 'kind');
  assert.equal(
    await readFile(join(environment.vault, '.obsidian/plugins/arbor/styles.css'), 'utf8'),
    '.arbor-clipped { text-decoration: underline; }',
  );
  assert.equal(settings.enableCanvasEngine, false);
  assert.equal(settings.enableSchemaLog, false);
  assert.equal(
    (await readdir(environment.vault)).includes('Classes'),
    false,
    'loading is explicit, not bootstrap behavior',
  );
  const welcome = join(environment.vault, 'Welcome.md');
  await writeFile(welcome, 'user-edited synthetic fixture');
  await environment.run();
  assert.equal(await readFile(welcome, 'utf8'), 'user-edited synthetic fixture');
  const profile = JSON.parse(
    await readFile(join(environment.project, '.sandbox/profile/obsidian.json')),
  );
  assert.equal(Object.values(profile.vaults)[0].path, environment.vault);
});

test('sandbox generation and updates require the dev branch', async (t) => {
  const environment = await fixture(t);
  await run('git', ['switch', '--orphan', 'feature-test'], { cwd: environment.project });
  await assert.rejects(environment.run(), /only from the dev branch/u);
  await assert.rejects(environment.run('--update-plugin'), /only from the dev branch/u);
  assert.equal((await readdir(join(environment.project, '.sandbox'))).includes('vault'), false);
});

test('sandbox tooling rejects caller-selected vault paths and nonempty unowned vaults', async (t) => {
  const environment = await fixture(t);
  await assert.rejects(environment.run('--vault=/unapproved/path'), /no external vault paths/u);
  await mkdir(environment.vault);
  await writeFile(join(environment.vault, 'existing.md'), 'do not adopt');
  await assert.rejects(environment.run(), /nonempty, unmarked vault/u);
  assert.deepEqual(await readdir(environment.vault), ['existing.md']);
});

test('sandbox tooling refuses symlink escape even when the target is another disposable fixture', async (t) => {
  const environment = await fixture(t);
  const target = join(environment.project, 'unapproved-target');
  await mkdir(target);
  await symlink(target, environment.vault);
  await assert.rejects(environment.run(), /Refusing sandbox symlink/u);
  assert.deepEqual(await readdir(target), []);
});

test('explicit update changes only Arbor build artifacts and retains a backup', async (t) => {
  const environment = await fixture(t);
  await environment.run();
  const sample = join(environment.vault, 'Example article.md');
  const original = await readFile(sample, 'utf8');
  const fileclassSettings = join(environment.vault, '.obsidian/plugins/fileclass/data.json');
  const originalSettings = await readFile(fileclassSettings, 'utf8');
  await writeFile(join(environment.project, 'dist/main.js'), 'next synthetic build');
  await writeFile(join(environment.project, 'dist/styles.css'), 'next synthetic stylesheet');
  await environment.run('--update-plugin');
  assert.equal(
    await readFile(join(environment.vault, '.obsidian/plugins/arbor/main.js'), 'utf8'),
    'next synthetic build',
  );
  assert.equal(
    await readFile(join(environment.vault, '.obsidian/plugins/arbor/styles.css'), 'utf8'),
    'next synthetic stylesheet',
  );
  assert.equal(await readFile(sample, 'utf8'), original);
  assert.equal(await readFile(fileclassSettings, 'utf8'), originalSettings);
  const backups = join(environment.project, '.sandbox/backups');
  const [backup] = await readdir(backups);
  assert.equal(await readFile(join(backups, backup, 'main.js'), 'utf8'), 'synthetic Arbor build');
  assert.equal(
    await readFile(join(backups, backup, 'styles.css'), 'utf8'),
    '.arbor-clipped { text-decoration: underline; }',
  );
});

test('stylesheet addition supports an older owned build without weakening symlink checks', async (t) => {
  const environment = await fixture(t);
  await environment.run();
  const css = join(environment.vault, '.obsidian/plugins/arbor/styles.css');
  await rm(css);
  await environment.run('--update-plugin');
  assert.match(await readFile(css, 'utf8'), /arbor-clipped/u);
  await rm(css);
  const target = join(environment.project, 'unapproved.css');
  await writeFile(target, 'do not touch');
  await symlink(target, css);
  await assert.rejects(environment.run('--update-plugin'), /Refusing sandbox symlink/u);
  assert.equal(await readFile(target, 'utf8'), 'do not touch');
});

test('sandbox launcher supplies isolated app identity/environment and rejects an external vault registry', async (t) => {
  const environment = await fixture(t);
  await environment.run();
  const executable = join(environment.project, 'fake-obsidian.mjs');
  await writeFile(
    executable,
    '#!/usr/bin/env node\nconsole.log(JSON.stringify({args:process.argv.slice(2),home:process.env.HOME,config:process.env.XDG_CONFIG_HOME,cache:process.env.XDG_CACHE_HOME,data:process.env.XDG_DATA_HOME}));\n',
    { mode: 0o755 },
  );
  const launch = (...args) =>
    run(process.execPath, [join(environment.project, 'scripts/launch-sandbox.mjs'), ...args], {
      env: { ...process.env, OBSIDIAN_BIN: executable },
    });
  const { stdout } = await launch('--debug');
  const observed = JSON.parse(stdout);
  assert.deepEqual(observed.args, [
    `--user-data-dir=${join(environment.project, '.sandbox/profile')}`,
    '--remote-debugging-port=19223',
    '--remote-debugging-address=127.0.0.1',
  ]);
  for (const key of ['home', 'config', 'cache', 'data'])
    assert.equal(observed[key], join(environment.project, '.sandbox', key));
  await assert.rejects(launch('--user-data-dir=/unapproved'), /Only --debug is accepted/u);
  const registryPath = join(environment.project, '.sandbox/profile/obsidian.json');
  await writeFile(
    registryPath,
    JSON.stringify({
      vaults: { unexpected: { path: join(environment.project, 'unapproved-vault') } },
    }),
  );
  await assert.rejects(launch(), /refusing a changed vault registry/u);
});
