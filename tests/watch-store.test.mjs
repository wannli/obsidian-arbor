import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from 'yaml';
import { bundleTest } from './support/bundle.mjs';
import { fakeFileclass } from './support/fileclass.mjs';

const { createWatchStore, TFile } = await bundleTest(
  "export {createWatchStore} from './src/watch/store.ts'; export {TFile} from 'obsidian';",
  {
    external: ['file:*'],
    obsidian: `
      export {parse as parseYaml, stringify as stringifyYaml} from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
      export {TFile} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
      export function getFrontMatterInfo(text) {
        const match = text.match(/^---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/);
        return {exists: !!match, frontmatter: match?.[1] ?? '', contentStart: match?.[0].length ?? 0};
      }
    `,
  },
);

function fixture({ playback = 'Number', bookmark = 'Input', titleKind = 'Input' } = {}) {
  const file = new TFile('Video.md');
  let bytes =
    '---\nkind: article\n# keep this note about playback\nplayback_seconds: 0\nbookmark: old\ncustom: yes\n---\nBody\r\n';
  let buffer;
  let member = true;
  let beforeProcess = () => {};
  const controller = new AbortController();
  const api = {
    version: '1.1',
    async explain() {
      return {
        fileClasses: member ? ['article'] : [],
        fields: [
          ...(playback === null ? [] : [{ name: 'playback_seconds', type: playback }]),
          ...(bookmark === null ? [] : [{ name: 'bookmark', type: bookmark }]),
          ...(titleKind === null ? [] : [{ name: 'title', type: titleKind }]),
        ],
      };
    },
  };
  let plugin = fakeFileclass(api);
  const app = {
    workspace: {
      iterateAllLeaves(callback) {
        if (buffer !== undefined)
          callback({
            view: {
              file,
              getViewType: () => 'markdown',
              getMode: () => 'source',
              editor: { getValue: () => buffer },
            },
          });
      },
    },
    vault: {
      getAbstractFileByPath: (path) => (path === file.path ? file : null),
      read: async () => bytes,
      async process(_file, transform) {
        beforeProcess();
        bytes = transform(bytes);
        if (buffer !== undefined) buffer = bytes;
      },
    },
  };
  const store = createWatchStore(
    app,
    () => plugin,
    () => 'article',
    controller.signal,
  );
  return {
    store,
    file,
    app,
    controller,
    bytes: () => bytes,
    values: () => parse(bytes.split('---\n')[1]),
    setBytes: (x) => (bytes = x),
    edit: (x) => (buffer = x),
    process: (fn) => (beforeProcess = fn),
    setPlugin: (x) => (plugin = x),
    unclassify: () => (member = false),
  };
}

test('read permits missing playback, preserves zero, and save changes only requested fields and preserves body', async () => {
  const f = fixture();
  assert.equal((await f.store.read(f.file)).seconds, 0);
  const before = f.bytes();
  const next = await f.store.save(f.file, before, { playback_seconds: 12.9 });
  assert.equal(parse(next.split('---\n')[1]).playback_seconds, 12);
  assert.equal(parse(next.split('---\n')[1]).bookmark, 'old');
  assert.equal(parse(next.split('---\n')[1]).custom, 'yes');
  assert.match(next, /# keep this note about playback/u);
  assert.ok(next.endsWith('Body\r\n'));
  const missing = fixture();
  missing.setBytes('---\nkind: article\n---\nVideo\n');
  assert.equal((await missing.store.read(missing.file)).seconds, undefined);
});

test('reads and saves refuse dirty source editors', async () => {
  const dirty = fixture();
  dirty.edit(dirty.bytes() + 'typing');
  await assert.rejects(dirty.store.read(dirty.file), /unsaved/u);
});

test('save refuses dirty editors, stale snapshots, invalid values and unsupported declarations', async () => {
  const dirty = fixture();
  const original = dirty.bytes();
  dirty.edit(original + 'typing');
  await assert.rejects(dirty.store.save(dirty.file, original, { playback_seconds: 2 }), /unsaved/u);
  const stale = fixture();
  await assert.rejects(stale.store.save(stale.file, 'stale', { playback_seconds: 2 }), /changed/u);
  await assert.rejects(
    fixture().store.save(fixture().file, '', { playback_seconds: -1 }),
    /Invalid/u,
  );
  const noField = fixture({ playback: null });
  await assert.rejects(
    noField.store.save(noField.file, noField.bytes(), { playback_seconds: 3 }),
    /playback_seconds.*Number/u,
  );
  const wrongKind = fixture({ playback: 'Input' });
  await assert.rejects(
    wrongKind.store.save(wrongKind.file, wrongKind.bytes(), { playback_seconds: 3 }),
    /playback_seconds.*Number/u,
  );
});

test('title saves require a bounded meaningful title and preserve playback, bookmark and body', async () => {
  const f = fixture();
  const snapshot = f.bytes();
  const next = await f.store.save(f.file, snapshot, { title: 'A meaningful title' });
  assert.equal(parse(next.split('---\n')[1]).title, 'A meaningful title');
  assert.equal(parse(next.split('---\n')[1]).playback_seconds, 0);
  assert.equal(parse(next.split('---\n')[1]).bookmark, 'old');
  assert.ok(next.endsWith('Body\r\n'));
  for (const title of ['', '  ', 'x'.repeat(513)])
    await assert.rejects(f.store.save(f.file, f.bytes(), { title }), /title.*512|Invalid title/u);
  const missing = fixture({ titleKind: null });
  await assert.rejects(
    missing.store.save(missing.file, missing.bytes(), { title: 'Meaningful' }),
    /title as Input/u,
  );
  const wrongKind = fixture({ titleKind: 'Number' });
  await assert.rejects(
    wrongKind.store.save(wrongKind.file, wrongKind.bytes(), { title: 'Meaningful' }),
    /title as Input/u,
  );
});

test('read rejects malformed saved values; writes fail closed on races and unavailable identity', async () => {
  const invalid = fixture();
  invalid.setBytes('---\nkind: article\nplayback_seconds: nope\n---\n');
  await assert.rejects(invalid.store.read(invalid.file), /playback_seconds/u);
  const race = fixture();
  const original = race.bytes();
  race.process(() => race.setBytes(original + 'external'));
  await assert.rejects(race.store.save(race.file, original, { playback_seconds: 3 }));
  assert.ok(race.bytes().endsWith('external'));
  const gone = fixture();
  gone.unclassify();
  await assert.rejects(gone.store.read(gone.file));
});
