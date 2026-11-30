import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, cp, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  nextVersion,
  stableNotes,
  stampMetadata,
  validateMetadata,
} from '../scripts/release-support.mjs';

const commit = (message) => ({ sha: 'a'.repeat(40), message });
test('Release Please starts at 0.1.0 and follows pre-1.0 conventional versioning', () => {
  assert.equal(nextVersion(undefined, []), '0.1.0');
  assert.equal(nextVersion('0.1.0', [commit('fix: repair reading')]), '0.1.1');
  assert.equal(nextVersion('0.1.0', [commit('feat: add reading queue')]), '0.2.0');
  assert.equal(nextVersion('0.1.0', [commit('feat!: replace reading model')]), '0.2.0');
  assert.equal(nextVersion('0.1.0', [commit('docs: update guide')]), '0.1.1');
  assert.throws(() => nextVersion('v0.1.0', []));
});

test('Release Please notes include features and fixes and identify their source', async () => {
  const notes = await stableNotes(
    '0.2.0',
    '0.1.0',
    [commit('feat: add queues'), commit('fix: restore bookmark')],
    'wannli/obsidian-arbor',
    'b'.repeat(40),
  );
  assert.match(notes, /Added/);
  assert.match(notes, /add queues/);
  assert.match(notes, /Fixed/);
  assert.match(notes, /restore bookmark/);
  assert.match(notes, /compare\/0.1.0\.\.\.0.2.0/);
  assert.match(notes, new RegExp(`commit/${'b'.repeat(40)}`));
});

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'arbor-release-test-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const repo = join(base, 'repo'),
    remote = join(base, 'remote.git'),
    bin = join(base, 'bin'),
    temp = join(base, 'runner');
  await Promise.all([repo, bin, temp].map((p) => mkdir(p)));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  execFileSync('git', ['init', '--bare', remote], { stdio: 'ignore' });
  git('init', '-b', 'dev');
  git('config', 'user.name', 'Release test');
  git('config', 'user.email', '57009124+wannli@users.noreply.github.com');
  git('remote', 'add', 'origin', remote);
  await mkdir(join(repo, 'scripts'));
  for (const name of ['release.mjs', 'release-support.mjs'])
    await cp(new URL(`../scripts/${name}`, import.meta.url), join(repo, 'scripts', name));
  await symlink(
    new URL('../node_modules', import.meta.url).pathname,
    join(repo, 'node_modules'),
    'dir',
  );
  await writeFile(join(repo, '.gitignore'), 'node_modules/\ndist/\n');
  for (const [name, data] of Object.entries({
    'package.json': { type: 'module', version: '0.0.1' },
    'package-lock.json': { version: '0.0.1', packages: { '': { version: '0.0.1' } } },
    'manifest.json': { version: '0.0.1', minAppVersion: '1.12.7' },
    'versions.json': { '0.0.1': '1.12.7' },
  }))
    await writeFile(join(repo, name), JSON.stringify(data));
  git('add', '.');
  git('commit', '-m', 'feat: initial reading');
  git('branch', 'main');
  git('push', 'origin', 'main', 'dev');
  const source = git('rev-parse', 'HEAD');
  const store = join(base, 'github.json');
  await writeFile(store, '{}');
  // Stateful GitHub double. Real git operations still use a disposable bare remote.
  await writeFile(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2), file = process.env.FAKE_GITHUB;
const db = JSON.parse(fs.readFileSync(file));
const value = (flag) => args[args.indexOf(flag) + 1];
if (args[0] === 'api') { console.log(JSON.stringify([Object.values(db)])); process.exit(0); }
const action = args[1], tag = args[2];
if (action === 'create') db[tag] = { tag_name: tag, draft: true, prerelease: args.includes('--prerelease'), assets: {}, body: fs.readFileSync(value('--notes-file'), 'utf8') };
else {
  const release = db[tag]; if (!release) process.exit(1);
  if (action === 'edit') {
    if (args.includes('--draft=true')) release.draft = true;
    if (args.includes('--draft=false')) release.draft = false;
    if (args.includes('--prerelease')) release.prerelease = true;
    if (args.includes('--notes-file')) release.body = fs.readFileSync(value('--notes-file'), 'utf8');
  } else if (action === 'view') console.log(JSON.stringify({ assets: Object.keys(release.assets).map(name => ({name})) }));
  else if (action === 'upload') {
    const name = path.basename(args[3]);
    if (process.env.FAIL_UPLOAD === name) process.exit(2);
    if (release.assets[name] && !args.includes('--clobber')) process.exit(3);
    release.assets[name] = fs.readFileSync(args[3]).toString('base64');
  } else if (action === 'download') {
    for (let i = 0; i < args.length; i++) if (args[i] === '--pattern') {
      const name = args[++i];
      fs.writeFileSync(path.join(value('--dir'), name), Buffer.from(release.assets[name], 'base64'));
    }
  } else process.exit(4);
}
fs.writeFileSync(file, JSON.stringify(db));
`,
    { mode: 0o755 },
  );
  const env = {
    ...process.env,
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: 'wannli/obsidian-arbor',
    GITHUB_SHA: source,
    RUNNER_TEMP: temp,
    GH_TOKEN: 'test',
    FAKE_GITHUB: store,
    PATH: `${bin}:${process.env.PATH}`,
  };
  const run = (phase, channel, extra = {}, success = true) => {
    const result = spawnSync(process.execPath, ['scripts/release.mjs', phase, channel], {
      cwd: repo,
      env: { ...env, ...extra },
      encoding: 'utf8',
    });
    if (success) assert.equal(result.status, 0, result.stderr + result.stdout);
    else assert.notEqual(result.status, 0, 'Expected failure');
    return result;
  };
  const build = async (text = 'checked bundle') => {
    await mkdir(join(repo, 'dist'), { recursive: true });
    await cp(join(repo, 'manifest.json'), join(repo, 'dist/manifest.json'));
    await writeFile(join(repo, 'dist/main.js'), text);
    await writeFile(join(repo, 'dist/styles.css'), '/* checked styles */');
  };
  return { repo, git, source, store, run, build, env };
}

test('metadata stays synchronized and rejects mismatched or v-prefixed tags', async (t) => {
  const { repo } = await fixture(t);
  const root = pathToFileURL(`${repo}/`);
  await stampMetadata(root, '0.1.0');
  await validateMetadata(root, '0.1.0');
  await assert.rejects(validateMetadata(root, '0.2.0'), /Tag differs/);
  await assert.rejects(validateMetadata(root, 'v0.1.0'), /Tag differs/);
  const path = join(repo, 'versions.json');
  await writeFile(path, '{}');
  await assert.rejects(validateMetadata(root), /minimum Obsidian/);
});

test('stable publishes checked assets, retries a partial upload and never replaces a published release', async (t) => {
  const f = await fixture(t);
  f.run('prepare', 'stable');
  await f.build();
  f.run('publish', 'stable', { FAIL_UPLOAD: 'manifest.json' }, false);
  let db = JSON.parse(await readFile(f.store));
  assert.equal(db['0.1.0'].draft, true);
  assert.deepEqual(Object.keys(db['0.1.0'].assets), ['main.js']);
  const tag = f.git('rev-parse', '0.1.0');
  assert.equal(f.git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0], tag);
  f.run('prepare', 'stable');
  await f.build();
  f.run('publish', 'stable');
  db = JSON.parse(await readFile(f.store));
  assert.equal(db['0.1.0'].draft, false);
  assert.equal(db['0.1.0'].prerelease, false);
  assert.deepEqual(Object.keys(db['0.1.0'].assets).sort(), [
    'main.js',
    'manifest.json',
    'styles.css',
  ]);
  await f.build('different bytes must not overwrite');
  f.run('publish', 'stable');
  assert.deepEqual(JSON.parse(await readFile(f.store)), db);
  assert.equal(f.git('rev-parse', '0.1.0'), tag);
});

test('the next main promotion automatically releases a minor version with synchronized metadata', async (t) => {
  const f = await fixture(t);
  f.run('prepare', 'stable');
  await f.build();
  f.run('publish', 'stable');
  f.git('checkout', '-B', 'main', 'origin/main');
  await writeFile(join(f.repo, 'feature.txt'), 'new feature');
  f.git('add', 'feature.txt');
  f.git('commit', '-m', 'feat: add next queue');
  f.git('push', 'origin', 'main');
  const source = f.git('rev-parse', 'HEAD');
  f.run('prepare', 'stable', { GITHUB_SHA: source });
  await f.build();
  f.run('publish', 'stable');
  const db = JSON.parse(await readFile(f.store));
  assert.deepEqual(Object.keys(db), ['0.1.0', '0.2.0']);
  assert.equal(db['0.2.0'].draft, false);
  assert.match(db['0.2.0'].body, /add next queue/);
  assert.doesNotMatch(db['0.2.0'].body, /initial reading/);
  assert.equal(JSON.parse(f.git('show', '0.2.0:manifest.json')).version, '0.2.0');
  assert.equal(JSON.parse(f.git('show', '0.2.0:versions.json'))['0.2.0'], '1.12.7');
  assert.equal(JSON.parse(f.git('show', '0.2.0:package-lock.json')).packages[''].version, '0.2.0');
  // Manual dispatch at the bot's release commit retries, rather than bumping again.
  f.run('prepare', 'stable', { GITHUB_SHA: f.git('rev-parse', 'HEAD') });
  await f.build();
  f.run('publish', 'stable');
  assert.deepEqual(Object.keys(JSON.parse(await readFile(f.store))), ['0.1.0', '0.2.0']);
});

test('stable draft rejects different existing assets', async (t) => {
  const f = await fixture(t);
  f.run('prepare', 'stable');
  await f.build();
  f.run('publish', 'stable', { FAIL_UPLOAD: 'manifest.json' }, false);
  await f.build('different bundle');
  const result = f.run('publish', 'stable', {}, false);
  assert.match(result.stderr, /refusing overwrite/);
  assert.equal(JSON.parse(await readFile(f.store))['0.1.0'].draft, true);
});

test('rolling preview replaces one prerelease and moves its tag without creating stable releases', async (t) => {
  const f = await fixture(t);
  f.run('prepare', 'preview');
  await f.build();
  f.run('publish', 'preview');
  const firstTag = f.git('ls-remote', 'origin', 'refs/tags/dev').split(/\s/)[0];
  f.git('checkout', '-f', 'dev');
  await writeFile(join(f.repo, 'change.txt'), 'next development change');
  f.git('add', 'change.txt');
  f.git('commit', '-m', 'feat: next development change');
  f.git('push', 'origin', 'dev');
  const source = f.git('rev-parse', 'HEAD');
  f.run('prepare', 'preview', { GITHUB_SHA: source });
  await f.build('next bundle');
  f.run('publish', 'preview');
  const db = JSON.parse(await readFile(f.store));
  assert.deepEqual(Object.keys(db), ['dev']);
  assert.equal(db.dev.draft, false);
  assert.equal(db.dev.prerelease, true);
  assert.match(db.dev.body, new RegExp(source));
  assert.notEqual(f.git('ls-remote', 'origin', 'refs/tags/dev').split(/\s/)[0], firstTag);
  assert.equal(Buffer.from(db.dev.assets['main.js'], 'base64').toString(), 'next bundle');
});

test('publication refuses empty assets and a source branch that advanced during checks', async (t) => {
  const f = await fixture(t);
  f.run('prepare', 'stable');
  await f.build('');
  assert.match(f.run('publish', 'stable', {}, false).stderr, /Empty asset/);
  await f.build();
  const prepared = f.git('rev-parse', 'HEAD');
  f.git('checkout', 'main');
  f.git('commit', '--allow-empty', '-m', 'fix: newer promoted snapshot');
  f.git('push', 'origin', 'main');
  f.git('checkout', '--detach', prepared);
  assert.match(f.run('publish', 'stable', {}, false).stderr, /Branch advanced/);
  assert.deepEqual(JSON.parse(await readFile(f.store)), {});
});
