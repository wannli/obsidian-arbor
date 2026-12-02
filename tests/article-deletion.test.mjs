import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, stringify } from 'yaml';
import { bundleTest } from './support/bundle.mjs';
import { JSDOM } from 'jsdom';
const window = new JSDOM('', { url: 'https://example.org/' }).window;
globalThis.DOMParser = window.DOMParser;
globalThis.document = window.document;

const { FeedHost, TFile, rememberDeletedUrl } = await bundleTest(
  `export {FeedHost} from './src/feeds/host.ts';
   export {rememberDeletedUrl} from './src/feeds/retention.ts';
   export {TFile} from 'obsidian';`,
  {
    obsidian: `export {TFile, parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
    export {parse as parseYaml} from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
    export function getFrontMatterInfo(text) {
      const match = /^(?:\\uFEFF)?---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/.exec(text);
      return {exists: !!match, frontmatter: match?.[1] ?? '', contentStart: match?.[0].length ?? 0};
    }`,
  },
);
const data = (file) => parse(/^---\r?\n([\s\S]*?)\r?\n---/u.exec(file.bytes)?.[1] ?? '') ?? {};
function fixture(properties = {}, body = 'Publisher text.\n') {
  const files = new Map(),
    calls = [],
    hooks = {},
    leaves = [];
  const controller = new AbortController();
  const add = (path, props, text = '') => {
    const file = new TFile(path);
    file.bytes = `---\n${stringify(props)}---\n${text}`;
    file.stat = { size: Buffer.byteLength(file.bytes) };
    files.set(path, file);
    return file;
  };
  const article = add(
    'Articles/Article.md',
    {
      kind: 'article',
      reading: 'inbox',
      url: 'https://example.org/story#part',
      ...properties,
    },
    body,
  );
  const app = {
    fileManager: { getNewFileParent: () => ({ path: '' }) },
    workspace: {
      iterateAllLeaves(callback) {
        leaves.forEach(callback);
      },
    },
    metadataCache: {
      on() {
        return {};
      },
      getFileCache(file) {
        return { frontmatter: data(file) };
      },
      getFirstLinkpathDest(path) {
        return files.get(path) ?? files.get(`${path}.md`) ?? null;
      },
    },
    vault: {
      on() {
        return {};
      },
      getAbstractFileByPath(path) {
        return files.get(path) ?? null;
      },
      getMarkdownFiles() {
        return [...files.values()];
      },
      async read(file) {
        calls.push(['read', file.path]);
        await hooks.read?.(file);
        return file.bytes;
      },
      async process(file, update) {
        calls.push(['process', file.path]);
        await hooks.beforeProcess?.(file);
        file.bytes = update(file.bytes);
        file.stat.size = Buffer.byteLength(file.bytes);
        await hooks.afterProcess?.(file);
      },
      async trash(file, system) {
        calls.push(['trash', file.path, system]);
        files.delete(file.path);
        await hooks.afterTrash?.(file);
      },
    },
  };
  const plugin = { api: {}, settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' } };
  const host = new FeedHost(
    app,
    () => plugin,
    () => 'article',
    async () => ({ status: 200, text: '' }),
    controller.signal,
    {
      isBusy: () => !!hooks.busy,
      async moveToDone() {
        calls.push(['done']);
        return true;
      },
    },
    undefined,
    {
      async prepare() {
        return () => {};
      },
    },
  );
  host.register({ registerEvent() {} });
  return { host, app, article, add, files, calls, hooks, leaves, controller };
}
const writes = (f) => f.calls.filter(([action]) => ['process', 'trash', 'done'].includes(action));

test('ordinary and annotated articles go directly to recoverable vault-local trash', async () => {
  for (const [properties, body] of [
    [{}, 'Plain article.'],
    [{ topics: ['[[Topic]]'] }, 'Article with ==highlights== and [[Links]].'],
    [{ custom: '[[Person]]' }, 'Article with a [vault link](Other.md).'],
  ]) {
    const f = fixture(properties, body);
    const original = f.article.bytes;
    f.add('Notes/Clipping.md', { kind: 'clipping', origin: '[[Articles/Article#^block]]' });
    assert.equal((await f.host.delete(f.article.path)).outcome, 'deleted');
    assert.deepEqual(writes(f), [['trash', f.article.path, false]]);
    assert.equal(f.article.bytes, original);
  }
});

test('open editors, multiple panes, busy extraction and unknown Fileclass do not guard trash', async () => {
  const f = fixture();
  f.hooks.busy = true;
  f.leaves.push({
    view: { file: f.article, getViewType: () => 'markdown', getMode: () => 'source' },
  });
  f.leaves.push({
    view: { file: f.article, getViewType: () => 'markdown', getMode: () => 'preview' },
  });
  assert.equal((await f.host.delete(f.article.path)).outcome, 'deleted');
  assert.deepEqual(writes(f), [['trash', f.article.path, false]]);
});

test('feed suppression is persisted before trash so the URL is not reimported', async () => {
  const f = fixture({ feed: '[[Feeds/News.md]]' });
  const feed = f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed' });
  assert.equal((await f.host.delete(f.article.path)).outcome, 'deleted');
  assert.deepEqual(data(feed).deleted_urls, ['https://example.org/story']);
  assert.deepEqual(writes(f), [
    ['process', feed.path],
    ['trash', f.article.path, false],
  ]);
});

test('missing feed or failed suppression does not trash an article that could be reimported', async () => {
  const missing = fixture({ feed: '[[Feeds/Missing.md]]' });
  assert.equal((await missing.host.delete(missing.article.path)).outcome, 'blocked');
  assert.deepEqual(writes(missing), []);
  const f = fixture({ feed: '[[Feeds/News.md]]' });
  f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed' });
  f.hooks.beforeProcess = () => {
    throw Error('write failed');
  };
  assert.equal((await f.host.delete(f.article.path)).outcome, 'blocked');
  assert.equal(
    writes(f).some(([action]) => action === 'trash'),
    false,
  );
});

test('view handoff stages before trash, and stale handoff rejects without dispatch', async () => {
  const f = fixture();
  const stages = [];
  assert.equal(
    (
      await f.host.delete(f.article.path, async () => {
        stages.push('prepare');
        return () => stages.push('validate');
      })
    ).outcome,
    'deleted',
  );
  assert.deepEqual(stages, ['prepare', 'validate']);
  const stale = fixture();
  assert.equal(
    (
      await stale.host.delete(stale.article.path, async () => () => {
        throw Error('changed pane');
      })
    ).outcome,
    'blocked',
  );
  assert.deepEqual(writes(stale), []);
});

test('native trash rejection after removal is uncertain and is not retried', async () => {
  const f = fixture();
  f.hooks.afterTrash = () => {
    throw Error('acknowledgement lost');
  };
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'blocked');
  assert.match(result.message, /Deletion was not confirmed/);
  assert.equal(writes(f).length, 1);
});

test('suppression serialization preserves CRLF, comments and body', () => {
  const raw =
    '---\r\nkind: feed # Keep comment\r\nurl: https://example.org/feed\r\n---\r\nExact\r\nbody.\r\n';
  const saved = rememberDeletedUrl(raw, 'https://example.org/story#paragraph');
  assert.match(saved, /Keep comment/);
  assert.ok(saved.endsWith('Exact\r\nbody.\r\n'));
});
