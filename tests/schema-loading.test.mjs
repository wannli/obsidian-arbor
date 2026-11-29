import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { loadSuppliedSchemas } from '../src/schemas/loading.ts';

const sandboxRoot = fileURLToPath(new URL('../.sandbox/tests/', import.meta.url));
const bundle = await Promise.all(
  [
    'article',
    'feed',
    'clipping',
    'person',
    'entity',
    'location',
    'topic',
    'claim',
    'ground',
    'warrant',
    'backing',
    'question',
  ].map(async (name) => {
    const markdown = await readFile(new URL(`../schemas/${name}.md`, import.meta.url), 'utf8');
    return { name, markdown, fields: parse(markdown.split('---\n')[1]).fields };
  }),
);

async function fixture(t) {
  await mkdir(sandboxRoot, { recursive: true });
  const root = await mkdtemp(join(sandboxRoot, 'schema-load-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const vault = {
    async kind(path) {
      try {
        return (await lstat(join(root, path))).isDirectory() ? 'folder' : 'file';
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async createFolder(path) {
      await mkdir(join(root, path));
    },
    async create(path, content) {
      await writeFile(join(root, path), content, { flag: 'wx' });
    },
  };
  const plugin = {
    settings: { classFilesPath: 'Classes/', fileClassAlias: 'kind' },
    api: {
      version: '1.1',
      async listFileClasses() {
        try {
          return (await readdir(join(root, 'Classes')))
            .filter((name) => name.endsWith('.md'))
            .map((name) => ({ name: name.slice(0, -3) }));
        } catch (error) {
          if (error.code === 'ENOENT') return [];
          throw error;
        }
      },
      async getSchema(name) {
        try {
          const text = await readFile(join(root, `Classes/${name}.md`), 'utf8');
          return { name, fields: parse(text.split('---\n')[1]).fields };
        } catch (error) {
          if (error.code === 'ENOENT') return null;
          throw error;
        }
      },
    },
  };
  return { root, vault, plugin, getFileclass: () => plugin };
}

test('explicit loading creates all twelve lowercase schemas and reports actual recognition', async (t) => {
  const environment = await fixture(t);
  const settingsBefore = structuredClone(environment.plugin.settings);
  const report = await loadSuppliedSchemas(environment, bundle);
  assert.equal(report.error, undefined);
  assert.deepEqual(
    report.files.map(({ name, outcome, ready }) => ({ name, outcome, ready })),
    [
      { name: 'article', outcome: 'created', ready: true },
      { name: 'feed', outcome: 'created', ready: true },
      { name: 'clipping', outcome: 'created', ready: true },
      ...bundle.slice(3).map(({ name }) => ({ name, outcome: 'created', ready: true })),
    ],
  );
  assert.deepEqual(await readdir(environment.root), ['Classes']);
  assert.deepEqual(
    (await readdir(join(environment.root, 'Classes'))).sort(),
    bundle.map(({ name }) => `${name}.md`).sort(),
  );
  for (const asset of bundle) {
    assert.equal(
      await readFile(join(environment.root, `Classes/${asset.name}.md`), 'utf8'),
      asset.markdown,
    );
  }
  assert.deepEqual(
    environment.plugin.settings,
    settingsBefore,
    'Fileclass settings including nondefault alias remain unchanged',
  );
});

test('occupied schema files and directories remain untouched, including on repeated loading', async (t) => {
  const environment = await fixture(t);
  await mkdir(join(environment.root, 'Classes/clipping.md'), { recursive: true });
  await writeFile(join(environment.root, 'Classes/article.md'), 'user-owned schema\n');
  const report = await loadSuppliedSchemas(environment, bundle);
  assert.deepEqual(
    report.files.map(({ outcome }) => outcome),
    ['occupied', 'created', 'occupied', ...bundle.slice(3).map(() => 'created')],
  );
  assert.equal(
    await readFile(join(environment.root, 'Classes/article.md'), 'utf8'),
    'user-owned schema\n',
  );
  assert.equal((await lstat(join(environment.root, 'Classes/clipping.md'))).isDirectory(), true);
  const repeated = await loadSuppliedSchemas(environment, bundle);
  assert.deepEqual(
    repeated.files.map(({ outcome }) => outcome),
    bundle.map(() => 'occupied'),
  );
});

test('missing dependency or unsafe configuration fails before any vault write', async (t) => {
  const environment = await fixture(t);
  for (const folder of [
    '',
    '/',
    '../elsewhere',
    '.obsidian/plugins',
    '/outside',
    'Classes/../Elsewhere',
  ]) {
    environment.plugin.settings.classFilesPath = folder;
    const report = await loadSuppliedSchemas(environment, bundle);
    assert.ok(report.error, folder);
    assert.deepEqual(report.files, []);
    assert.deepEqual(await readdir(environment.root), []);
  }
  const missing = await loadSuppliedSchemas({ ...environment, getFileclass: () => null }, bundle);
  assert.match(missing.error, /Fileclass/u);
  assert.deepEqual(await readdir(environment.root), []);
});

test(
  'an aborted metadata wait keeps saved files and returns even if Fileclass never answers',
  { timeout: 1_000 },
  async (t) => {
    const environment = await fixture(t);
    environment.plugin.api.listFileClasses = () => new Promise(() => {});
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50);
    t.after(() => clearTimeout(timer));
    const report = await loadSuppliedSchemas(environment, bundle, controller.signal);
    assert.match(report.error, /cancelled/u);
    assert.deepEqual(
      report.files.map(({ outcome, ready }) => ({ outcome, ready })),
      [...bundle.map(() => ({ outcome: 'created', ready: false }))],
    );
    assert.deepEqual(
      (await readdir(join(environment.root, 'Classes'))).sort(),
      bundle.map(({ name }) => `${name}.md`).sort(),
    );
  },
);

test('a write failure preserves successful schemas and does not prevent other independent files loading', async (t) => {
  const environment = await fixture(t);
  const create = environment.vault.create;
  environment.vault.create = async (path, content) => {
    if (path.endsWith('/feed.md')) throw new Error('Synthetic write denial');
    await create(path, content);
  };
  const report = await loadSuppliedSchemas(environment, bundle);
  assert.deepEqual(
    report.files.map(({ outcome, ready }) => ({ outcome, ready })),
    [
      { outcome: 'created', ready: true },
      { outcome: 'failed', ready: false },
      { outcome: 'created', ready: true },
      ...bundle.slice(3).map(() => ({ outcome: 'created', ready: true })),
    ],
  );
  assert.match(report.files[1].message, /write denial/u);
  assert.deepEqual(
    (await readdir(join(environment.root, 'Classes'))).sort(),
    bundle
      .filter(({ name }) => name !== 'feed')
      .map(({ name }) => `${name}.md`)
      .sort(),
  );
});

test('an unconfirmed write outcome keeps the file without claiming it was an untouched pre-existing path', async (t) => {
  const environment = await fixture(t);
  const create = environment.vault.create;
  environment.vault.create = async (path, content) => {
    await create(path, content);
    if (path.endsWith('/article.md')) throw new Error('Write completion uncertain');
  };
  const report = await loadSuppliedSchemas(environment, bundle);
  assert.equal(report.files[0].outcome, 'failed');
  assert.equal(report.files[0].ready, false);
  assert.match(report.files[0].message, /uncertain/u);
  assert.equal(
    await readFile(join(environment.root, 'Classes/article.md'), 'utf8'),
    bundle[0].markdown,
  );
});

test('metadata settlement is verified rather than assumed after file creation', async (t) => {
  const environment = await fixture(t);
  const actualSchema = environment.plugin.api.getSchema;
  let settled = false;
  environment.plugin.api.getSchema = async (name) =>
    settled ? actualSchema(name) : { name, fields: [] };
  const timer = setTimeout(() => {
    settled = true;
  }, 40);
  t.after(() => clearTimeout(timer));
  const report = await loadSuppliedSchemas(environment, bundle);
  assert.equal(report.error, undefined);
  assert.equal(
    report.files.every(({ ready }) => ready),
    true,
  );
});

test('a Fileclass reload interrupts loading without deleting files already created', async (t) => {
  const environment = await fixture(t);
  const create = environment.vault.create;
  let connected = true;
  const original = environment.getFileclass;
  environment.getFileclass = () => (connected ? original() : null);
  environment.vault.create = async (path, content) => {
    await create(path, content);
    connected = false;
  };
  const report = await loadSuppliedSchemas(environment, bundle);
  assert.match(report.error, /changed/u);
  assert.deepEqual(
    report.files.map(({ name, outcome }) => ({ name, outcome })),
    [{ name: 'article', outcome: 'created' }],
  );
  assert.equal(
    await readFile(join(environment.root, 'Classes/article.md'), 'utf8'),
    bundle[0].markdown,
  );
});
