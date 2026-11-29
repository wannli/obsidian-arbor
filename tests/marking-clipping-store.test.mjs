import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const { createClippingStore } = await bundleTest(
  `export {createClippingStore} from './src/marking/store.ts';`,
  {
    obsidian: `export {parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};`,
  },
);

function fixture() {
  const source = { path: 'Source.md', extension: 'md', content: 'Saved prose.\n' };
  const files = new Map([[source.path, source]]),
    editors = [];
  let writes = 0;
  const app = {
    vault: {
      getAbstractFileByPath: (path) => files.get(path),
      read: async (file) => file.content,
      process: async (file, update) => {
        writes++;
        file.content = update(file.content);
      },
    },
    workspace: {
      iterateAllLeaves: (callback) =>
        editors.forEach((editor) =>
          callback({
            view: {
              file: source,
              editor,
              getViewType: () => 'markdown',
              getMode: () => 'source',
            },
          }),
        ),
    },
    metadataCache: { getFirstLinkpathDest: () => source },
    fileManager: { generateMarkdownLink: (_file, _destination, subpath) => `[[Source${subpath}]]` },
  };
  const provider = {
    isMember: async () => false,
    verify: async () => {},
    complete: async () => true,
  };
  const store = createClippingStore(
    { app },
    source,
    provider,
    () => {},
    () => 'article',
    async () => {},
  );
  return {
    store,
    source,
    files,
    editors,
    app,
    get writes() {
      return writes;
    },
  };
}

test('clipping source adapter checks every open editor, not just the capture view', async () => {
  const f = fixture();
  f.editors.push(
    { getValue: () => f.source.content },
    { getValue: () => 'divergent unsaved bytes' },
  );
  await assert.rejects(
    f.store.processSource((bytes) => bytes + ' ^anchor'),
    /unsaved/,
  );
  assert.equal(f.writes, 0);
  assert.equal(f.source.content, 'Saved prose.\n');
});

test('clipping source adapter rejects an exact-byte conflict inside process without retrying', async () => {
  const f = fixture();
  let calls = 0;
  f.app.vault.process = async (file, update) => {
    calls++;
    file.content = 'Concurrent edit.\n';
    update(file.content);
  };
  await assert.rejects(
    f.store.processSource((bytes) => bytes + ' ^anchor'),
    /source changed/,
  );
  assert.equal(calls, 1);
  assert.equal(f.source.content, 'Concurrent edit.\n');
});

test('clipping source adapter keeps an uncertain successful write and never resubmits it', async () => {
  const f = fixture();
  let calls = 0;
  f.app.vault.process = async (file, update) => {
    calls++;
    file.content = update(file.content);
    throw new Error('Disconnected after write');
  };
  await assert.rejects(
    f.store.processSource((bytes) => bytes + ' ^anchor'),
    /Disconnected after write/,
  );
  assert.equal(calls, 1);
  assert.equal(f.source.content, 'Saved prose.\n ^anchor');
});

test('saved clipping origins use the shared native-link parser, including encoded Markdown links', async () => {
  const f = fixture();
  f.store.origin('anchor', 'Clipping.md');
  const file = {
    path: 'Clipping.md',
    extension: 'md',
    content: '---\norigin: "[source](Source.md%23%5Eanchor)"\n---\n> quote\n',
  };
  await f.store.verify(file);
  file.content = file.content.replace('%5Eanchor', '%5Eother');
  await assert.rejects(f.store.verify(file), /origin no longer resolves/);
});
