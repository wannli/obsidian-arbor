import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { parse, stringify } from 'yaml';
import { fakeFileclass } from './support/fileclass.mjs';

// Bundle only the adapter against a minimal Obsidian host. Native Fileclass behavior
// still requires the separate Obsidian proof; this catches our integration contract.
const { createReadingQueues, TFile } = await bundleTest(
  "export {createReadingQueues} from './src/states/host.ts'; export {TFile} from 'obsidian';",
  {
    external: ['file:*'],
    obsidian: `import {parse} from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
        export {TFile} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
        export const parseYaml = parse;
        export function getFrontMatterInfo(text) {
          const match = text.match(/^---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/);
          return {exists: !!match, frontmatter: match?.[1] ?? ''};
        }`,
  },
);

function fixture() {
  const file = new TFile('Article.md');
  let content =
    '---\nkind: article\nreading: inbox\nextraction: complete\ncustom: kept\n---\nUser **writing**.\n';
  let member = true;
  let active = true;
  const calls = [];
  const api = {
    version: '1.1',
    async getSchema(name) {
      return name === 'article' ? { name } : null;
    },
    async listNotes(name, options) {
      calls.push(['list', name, options]);
      return member ? [{ path: file.path, values: parse(content.split('---\n')[1]) }] : [];
    },
    async explain(path) {
      calls.push(['explain', path]);
      return member ? { fileClasses: ['article'] } : null;
    },
    async setValue(path, field, state) {
      calls.push(['set', path, field, state]);
      const [, yaml, body] = content.split('---\n');
      content = `---\n${stringify({ ...parse(yaml), [field]: state })}---\n${body}`;
      return { ok: true };
    },
  };
  const plugin = fakeFileclass(api); // Configuration is validated; membership still belongs to Fileclass.
  const app = {
    vault: {
      getAbstractFileByPath: (path) => (file.path === path ? file : null),
      read: async () => content,
    },
  };
  const queues = createReadingQueues(
    app,
    () => (active ? plugin : null),
    () => 'article',
  );
  return {
    app,
    file,
    api,
    calls,
    queues,
    content: () => content,
    disable: () => {
      active = false;
    },
    unclassify: () => {
      member = false;
    },
  };
}

test('adapter uses Fileclass membership and its validated writer, not a binding alias or type field', async () => {
  const f = fixture();
  assert.equal((await f.queues.list('inbox')).length, 1);
  assert.deepEqual(f.calls[0], [
    'list',
    'article',
    {
      columns: [
        'title',
        'reading',
        'published',
        'feed',
        'articles_source',
        'articles_edition',
        'articles_sequence',
        'edition',
        'bookmark',
        'extraction',
        'error',
        'url',
        'source',
        'author',
        'playback_seconds',
        'video_cache_status',
        'video_cache_error',
      ],
    },
  ]);
  assert.equal((await f.queues.move('Article.md', 'later')).outcome, 'saved');
  assert.deepEqual(
    f.calls.find(([action]) => action === 'set'),
    ['set', 'Article.md', 'reading', 'later'],
  );
  const values = parse(f.content().split('---\n')[1]);
  assert.equal(values.kind, 'article');
  assert.equal(values.extraction, 'complete');
  assert.equal(values.custom, 'kept');
  assert.equal(f.content().split('---\n')[2], 'User **writing**.\n');
});

test('Watch status/error survive the real Fileclass column projection', async () => {
  const f = fixture();
  const values = {
    url: 'https://youtu.be/abcdefghijk',
    title: 'Video',
    reading: 'later',
    video_cache_status: 'failed',
    video_cache_error: 'Provider requires sign-in.',
  };
  f.api.listNotes = async (_name, { columns }) => [
    {
      path: 'Video.md',
      values: Object.fromEntries(
        columns.filter((key) => key in values).map((key) => [key, values[key]]),
      ),
    },
  ];
  const [entry] = await f.queues.watchEntries();
  assert.equal(entry.cacheStatus, 'failed');
  assert.equal(entry.cacheError, 'Provider requires sign-in.');
});

test('adapter refuses unavailable Fileclass or schema, rather than reporting empty results', async () => {
  const f = fixture();
  f.disable();
  await assert.rejects(f.queues.list('inbox'), /Enable Fileclass/u);
  const other = fixture();
  other.api.getSchema = async () => null;
  await assert.rejects(other.queues.list('inbox'), /schema/u);
});

test('reclassification during inspection prevents writing; moved identities use their new paths', async () => {
  const f = fixture();
  let inspections = 0;
  f.api.explain = async () => (++inspections === 1 ? { fileClasses: ['article'] } : null);
  assert.equal((await f.queues.move('Article.md', 'done')).outcome, 'unconfirmed');
  assert.equal(
    f.calls.some(([action]) => action === 'set'),
    false,
  );
  const moved = fixture();
  moved.api.explain = async () => {
    moved.file.path = 'Moved.md';
    return { fileClasses: ['article'] };
  };
  assert.equal((await moved.queues.move('Article.md', 'done')).path, 'Moved.md');
  assert.deepEqual(
    moved.calls.find(([action]) => action === 'set'),
    ['set', 'Moved.md', 'reading', 'done'],
  );
});

test('replacement files and dependency unloads during inspection cannot authorize writes', async () => {
  const replaced = fixture();
  let inspections = 0;
  replaced.api.explain = async () => {
    if (++inspections === 2)
      replaced.app.vault.getAbstractFileByPath = () => new TFile('Article.md');
    return { fileClasses: ['article'] };
  };
  assert.equal((await replaced.queues.move('Article.md', 'done')).outcome, 'unconfirmed');
  assert.equal(
    replaced.calls.some(([action]) => action === 'set'),
    false,
  );
  const disabled = fixture();
  disabled.api.explain = async () => {
    disabled.disable();
    return { fileClasses: ['article'] };
  };
  // The pinned read fails before mutation eligibility; no write has started to report as uncertain.
  await assert.rejects(disabled.queues.move('Article.md', 'done'), /changed/u);
  assert.equal(
    disabled.calls.some(([action]) => action === 'set'),
    false,
  );
});

test('schema validation errors and failed verification remain unconfirmed', async () => {
  const f = fixture();
  f.api.setValue = async () => ({ ok: false, message: 'Invalid choice' });
  const rejected = await f.queues.move('Article.md', 'done');
  assert.equal(rejected.outcome, 'unconfirmed');
  assert.match(rejected.message, /Invalid choice/u);
  f.api.setValue = async () => ({ ok: true }); // Provider says success without saving.
  assert.equal((await f.queues.move('Article.md', 'done')).outcome, 'unconfirmed');
});

test('queue projection supports both source-qualified editions and legacy issue IDs', async () => {
  const f = fixture();
  for (const fields of [{ articles_edition: 'nrc/21' }, { edition: '21' }]) {
    const values = { reading: 'stream', articles_source: 'nrc', ...fields };
    f.api.listNotes = async (_name, { columns }) => [
      {
        path: 'Article.md',
        values: Object.fromEntries(columns.filter((k) => k in values).map((k) => [k, values[k]])),
      },
    ];
    const [item] = await f.queues.list('stream');
    assert.equal(item.sourceId, 'nrc');
    assert.equal(item.editionId, 'nrc/21');
  }
});
