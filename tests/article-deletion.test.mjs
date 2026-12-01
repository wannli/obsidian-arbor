import assert from 'node:assert/strict';
import { test } from 'node:test';
import { posix } from 'node:path';
import { parse, stringify } from 'yaml';
import { bundleTest } from './support/bundle.mjs';
import { JSDOM } from 'jsdom';
const window = new JSDOM('', { url: 'https://example.org/' }).window;
globalThis.DOMParser = window.DOMParser;
globalThis.document = window.document;

const { FeedHost, TFile, retainedArticle, rememberDeletedUrl } = await bundleTest(
  `
  export {FeedHost} from './src/feeds/host.ts';
  export {retainedArticle, rememberDeletedUrl} from './src/feeds/retention.ts';
  export {TFile} from 'obsidian';`,
  {
    obsidian: `
    export {TFile, parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
    export {parse as parseYaml} from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
    export function getFrontMatterInfo(text) {
      const match = /^(?:\\uFEFF)?---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/.exec(text);
      return {exists: !!match, frontmatter: match?.[1] ?? '', contentStart: match?.[0].length ?? 0};
    }`,
  },
);
const data = (file) => parse(/^---\r?\n([\s\S]*?)\r?\n---/.exec(file.bytes)?.[1] ?? '') ?? {};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

function fixture(
  properties = {},
  body = 'Publisher article with an [external link](https://example.org/reference).\n',
) {
  const files = new Map(),
    cache = new Map(),
    leaves = [],
    hooks = {},
    calls = [];
  const vaultEvents = new Map(),
    metadataEvents = new Map();
  const controller = new AbortController();
  const on = (events) => (name, fn) => {
    const callbacks = events.get(name) ?? [];
    callbacks.push(fn);
    events.set(name, callbacks);
    return {};
  };
  const emit = (events, name, ...args) => {
    for (const fn of events.get(name) ?? []) fn(...args);
  };
  const add = (path, props, text = '') => {
    const file = new TFile(path);
    file.bytes = `---\n${stringify(props)}---\n${text}`;
    file.stat = { size: Buffer.byteLength(file.bytes) };
    files.set(path, file);
    cache.set(file, { frontmatter: props });
    return file;
  };
  const article = add(
    'Articles/Article.md',
    { kind: 'article', reading: 'inbox', url: 'https://example.org/story#part', ...properties },
    body,
  );
  const update = (file, bytes, notify = true) => {
    file.bytes = bytes;
    file.stat.size = Buffer.byteLength(bytes);
    if (notify) emit(vaultEvents, 'modify', file);
    try {
      cache.set(file, { frontmatter: data(file) });
    } catch {
      cache.set(file, null);
    }
    if (notify) emit(metadataEvents, 'changed', file, bytes);
  };
  const api = {
    version: '1.1',
    async getSchema() {
      return {};
    },
    async listNotes(role) {
      return [...files.values()]
        .filter((file) => data(file).kind === role)
        .map((file) => ({ path: file.path }));
    },
    async explain(path) {
      await hooks.explain?.(path);
      const file = files.get(path);
      return file ? { fileClasses: [data(file).kind], fields: [] } : null;
    },
  };
  const plugin = { api, settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' } };
  const app = {
    fileManager: { getNewFileParent: () => ({ path: '' }) },
    workspace: {
      iterateAllLeaves(fn) {
        for (const leaf of leaves) fn(leaf);
      },
    },
    metadataCache: {
      on: on(metadataEvents),
      getFileCache: (file) => cache.get(file) ?? null,
      getFirstLinkpathDest(path, from) {
        const relative = posix.normalize(posix.join(posix.dirname(from), path));
        const direct =
          files.get(path) ??
          files.get(`${path}.md`) ??
          files.get(relative) ??
          files.get(`${relative}.md`);
        return (
          direct ??
          [...files.values()].find((file) =>
            file.path.replace(/\.md$/u, '').endsWith(`/${path.replace(/\.md$/u, '')}`),
          ) ??
          null
        );
      },
    },
    vault: {
      on: on(vaultEvents),
      getAbstractFileByPath: (path) => files.get(path) ?? null,
      getMarkdownFiles: () => [...files.values()],
      async read(file) {
        calls.push(['read', file.path]);
        await hooks.read?.(file);
        return file.bytes;
      },
      async process(file, fn) {
        calls.push(['process', file.path]);
        await hooks.beforeProcess?.(file);
        update(file, fn(file.bytes));
        await hooks.afterProcess?.(file);
      },
      async create(path, bytes) {
        const file = add(path, {});
        update(file, bytes);
        return file;
      },
      async trash(file, system) {
        calls.push(['trash', file.path, system]);
        await hooks.beforeTrash?.(file);
        files.delete(file.path);
        emit(vaultEvents, 'delete', file);
        await hooks.afterTrash?.(file);
      },
    },
  };
  const host = new FeedHost(
    app,
    () => plugin,
    () => 'article',
    async () => {
      await hooks.network?.();
      return {
        status: 200,
        text: '<rss><channel><item><title>Reimport</title><link>https://example.org/story</link><description>Original feed text.</description></item></channel></rss>',
      };
    },
    controller.signal,
    {
      isBusy: () => !!hooks.busy,
      async moveToDone(file) {
        calls.push(['done', file.path]);
        if (hooks.doneFailure) return false;
        update(file, file.bytes.replace(/reading: \w+/u, 'reading: done'));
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
  return {
    host,
    app,
    article,
    add,
    update,
    cache,
    files,
    leaves,
    hooks,
    calls,
    controller,
    plugin,
    emitVault: (event, file) => emit(vaultEvents, event, file),
  };
}
const wrote = (f) => f.calls.filter(([action]) => ['process', 'trash', 'done'].includes(action));

test('ordinary URL article goes to recoverable vault-local trash, without modifying its bytes', async () => {
  const f = fixture();
  const original = f.article.bytes;
  assert.deepEqual(await f.host.delete(f.article.path), {
    outcome: 'deleted',
    path: 'Articles/Article.md',
  });
  assert.deepEqual(wrote(f), [['trash', 'Articles/Article.md', false]]);
  assert.equal(f.article.bytes, original);
  assert.equal(f.files.has('Articles/Article.md'), false);
});

test('feed deletion appends normalized per-subscription suppression before trash; subsequent refresh never recreates it', async () => {
  const f = fixture({ feed: '[[Feeds/News.md]]' });
  const feed = f.add(
    'Feeds/News.md',
    { kind: 'feed', url: 'https://example.org/feed', enabled: true },
    'Subscription body.\n',
  );
  f.update(
    feed,
    feed.bytes
      .replace('kind: feed', '# User comment\nkind: feed')
      .replace(
        'enabled: true',
        'enabled: true\ncustom: value\ndeleted_urls:\n  - https://example.org/older # Keep this comment',
      ),
  );
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'deleted', result.message);
  assert.deepEqual(data(feed).deleted_urls, [
    'https://example.org/older',
    'https://example.org/story',
  ]);
  assert.equal(data(feed).custom, 'value');
  assert.match(feed.bytes, /User comment|Keep this comment/u);
  assert.ok(feed.bytes.endsWith('Subscription body.\n'));
  assert.deepEqual(
    wrote(f).map(([action]) => action),
    ['process', 'trash'],
  );
  const report = await f.host.refresh();
  assert.deepEqual(report.failures, []);
  assert.equal(report.imported, 0);
  assert.equal(report.suppressed, 1);
});

test('plain legacy feed paths and already-normalized suppression work without duplicate writes', async () => {
  const f = fixture({ feed: 'Feeds/News.md' });
  const feed = f.add('Feeds/News.md', {
    kind: 'feed',
    url: 'https://example.org/feed',
    deleted_urls: ['https://example.org/story#already'],
  });
  const before = feed.bytes;
  assert.equal((await f.host.delete(f.article.path)).outcome, 'deleted');
  assert.equal(feed.bytes, before);
  assert.equal(
    wrote(f).some(([action]) => action === 'process'),
    false,
  );
});

for (const [label, properties, body] of [
  ['topics', { topics: ['policy'] }, 'Article body.'],
  ['wiki link', {}, 'Text [[Notes/Related|Related]].'],
  ['Markdown vault link', {}, 'Text [Related](../Notes/Related.md).'],
  ['highlight', {}, 'An ==important passage==.'],
  ['rendered HTML highlight', {}, '<mark>important</mark>'],
  ['custom relationship', { related: { nested: ['[[Notes/Related]]'] } }, 'Article body.'],
])
  test(`retained ${label} keeps the source and moves it to Done without touching subscription suppression`, async () => {
    const f = fixture({ feed: '[[Missing feed]]', ...properties }, body);
    const original = f.article.bytes;
    const result = await f.host.delete(f.article.path);
    assert.equal(result.outcome, 'protected', result.message);
    assert.equal(data(f.article).reading, 'done');
    assert.equal(f.article.bytes, original.replace('reading: inbox', 'reading: done'));
    assert.deepEqual(wrote(f), [['done', 'Articles/Article.md']]);
  });

test('retained origin protects the source even when the referring note is not a current clipping member', async () => {
  const f = fixture();
  const owner = f.add(
    'Notes/Retained.md',
    { kind: 'custom', origin: '[[Articles/Article.md#^paragraph]]' },
    '> Quotation.\n',
  );
  const original = owner.bytes;
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'protected', result.message);
  assert.equal(owner.bytes, original);
  assert.equal(data(f.article).reading, 'done');
});

test('code, comments and source metadata are not annotations; literal publisher links remain disposable', () => {
  assert.equal(
    retainedArticle(
      '```md\n[[Literal]] ==not a mark==\n```\n`[[Literal]]`\n<!-- [[Literal]] <mark>Hidden</mark> -->\n[Publisher](https://example.org).',
      {
        kind: 'article',
        feed: '[[Feed]]',
        bookmark: '[[literal prose]]',
        error: '[[diagnostic]]',
        custom: 'Literal ==not a rendered mark==',
      },
      'kind',
    ),
    false,
  );
});

test('an unrelated broken short origin must not prevent deleting a newly extracted article', async () => {
  for (const dirty of [false, true]) {
    const f = fixture(
      { extraction: 'complete' },
      'Extracted article prose with an [external reference](https://example.org/source).',
    );
    const orphan = f.add('Notes/Orphan.md', {
      kind: 'clipping',
      origin: '[[Missing unrelated source#^paragraph]]',
    });
    if (dirty) f.emitVault('modify', orphan);
    const original = orphan.bytes;
    const result = await f.host.delete(f.article.path);
    assert.equal(orphan.bytes, original);
    assert.equal(result.outcome, 'deleted', result.message);
  }
});

test('a same-name ambiguous source origin remains protected from destructive guessing', async () => {
  const f = fixture();
  f.add('Other/Article.md', { kind: 'article' });
  f.add('Notes/Owner.md', { origin: '[[Article#^paragraph]]' });
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'blocked');
  assert.match(result.message, /Notes\/Owner.md: origin could refer/);
  assert.deepEqual(wrote(f), []);
});

test('unrelated cached notes and fully qualified broken origins do not trigger a vault-wide raw scan or block deletion', async () => {
  const f = fixture();
  const large = f.add('Other/Large.md', { kind: 'note' }, 'x'.repeat(210_000));
  const malformed = f.add(
    'Other/Broken.md',
    { origin: '[[Elsewhere/NotThisSource.md#^anchor]]' },
    'x'.repeat(210_000),
  );
  f.hooks.read = (file) => {
    if (file === large || file === malformed) throw Error('must not scan unrelated bytes');
  };
  assert.equal((await f.host.delete(f.article.path)).outcome, 'deleted');
  assert.equal(
    f.calls.some(([action, path]) => action === 'read' && path.startsWith('Other/')),
    false,
  );
});

test('dirty and uncached candidate origins are inspected; unresolved short origins block without any write', async () => {
  for (const dirty of [false, true]) {
    const f = fixture();
    const note = f.add('Notes/Unknown.md', { origin: '[[Article#^paragraph]]' });
    f.app.metadataCache.getFirstLinkpathDest = () => null;
    if (dirty) f.emitVault('modify', note);
    else f.cache.delete(note);
    const result = await f.host.delete(f.article.path);
    assert.equal(result.outcome, 'blocked');
    assert.match(result.message, /verify retained origins/);
    assert.match(result.message, /Notes\/Unknown.md: origin could refer to this article/);
    assert.deepEqual(wrote(f), []);
  }
});

test('a newly authored origin cannot hide behind an earlier negative metadata cache', async () => {
  const f = fixture();
  const owner = f.add('Notes/Owner.md', { kind: 'note' });
  owner.bytes = owner.bytes.replace(
    'kind: note',
    'kind: note\norigin: "[[Articles/Article.md#^paragraph]]"',
  );
  owner.stat.size = Buffer.byteLength(owner.bytes);
  f.emitVault('modify', owner);
  assert.equal((await f.host.delete(f.article.path)).outcome, 'protected');
});

test('candidate bounds and malformed or unreadable uncertain notes block safely', async () => {
  for (const mode of ['large', 'malformed', 'unreadable', 'count']) {
    const f = fixture();
    const note = f.add('Notes/Unknown.md', { origin: '[[Missing#^paragraph]]' });
    f.cache.delete(note);
    if (mode === 'large') note.stat.size = 200_001;
    if (mode === 'malformed') note.bytes = '---\norigin: [unterminated\n---\n';
    if (mode === 'unreadable')
      f.hooks.read = (file) => {
        if (file === note) throw Error('offline');
      };
    if (mode === 'count')
      for (let n = 0; n < 201; n++) {
        const file = f.add(`Unknown/${n}.md`, {});
        f.cache.delete(file);
      }
    const result = await f.host.delete(f.article.path);
    assert.equal(result.outcome, 'blocked', mode);
    assert.deepEqual(wrote(f), []);
  }
});

for (const [label, feedValue, feedProps] of [
  ['missing subscription', '[[Feeds/Missing.md]]', null],
  ['external provenance', 'https://example.org/feed', null],
  ['empty provenance', '', null],
  ['non-feed target', '[[Feeds/News.md]]', { kind: 'note', url: 'https://example.org/feed' }],
  [
    'malformed suppression',
    '[[Feeds/News.md]]',
    { kind: 'feed', url: 'https://example.org/feed', deleted_urls: 'not a list' },
  ],
  [
    'invalid old URL',
    '[[Feeds/News.md]]',
    { kind: 'feed', url: 'https://example.org/feed', deleted_urls: ['file:///bad'] },
  ],
])
  test(`${label} blocks rather than falling back to raw deletion`, async () => {
    const f = fixture({ feed: feedValue });
    if (feedProps) f.add('Feeds/News.md', feedProps);
    assert.equal((await f.host.delete(f.article.path)).outcome, 'blocked');
    assert.deepEqual(wrote(f), []);
  });

test('ambiguous basename provenance never chooses an arbitrary subscription', async () => {
  const f = fixture({ feed: '[[News]]' });
  f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed' });
  f.add('Other/News.md', { kind: 'feed', url: 'https://other.example/feed' });
  assert.equal((await f.host.delete(f.article.path)).outcome, 'blocked');
  assert.deepEqual(wrote(f), []);
});

test('open source editors, unsaved preview buffers and duplicate preview panes block deletion', async () => {
  for (const mode of ['source', 'unsaved', 'duplicate']) {
    const f = fixture();
    const view = {
      file: f.article,
      getViewType: () => 'markdown',
      getMode: () => (mode === 'source' ? 'source' : 'preview'),
      editor: { getValue: () => (mode === 'unsaved' ? 'unsaved' : f.article.bytes) },
      getViewData: () => (mode === 'unsaved' ? 'unsaved' : f.article.bytes),
    };
    f.leaves.push({ view });
    if (mode === 'duplicate') f.leaves.push({ view });
    assert.equal((await f.host.delete(f.article.path)).outcome, 'blocked', mode);
    assert.deepEqual(wrote(f), []);
  }
});

test('a stale inactive editor in native preview is not an unsaved author buffer', async () => {
  const f = fixture();
  f.leaves.push({
    view: {
      file: f.article,
      getViewType: () => 'markdown',
      getMode: () => 'preview',
      editor: { getValue: () => 'stale hidden source-mode data' },
      getViewData: () => f.article.bytes,
    },
  });
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'deleted', result.message);
});

test('extraction in progress, unload, membership loss, replaced identity and source edits all prevent trash', async () => {
  for (const mode of ['busy', 'unload', 'membership', 'replacement', 'edit']) {
    const f = fixture();
    if (mode === 'busy') f.hooks.busy = true;
    if (mode === 'unload') f.controller.abort();
    if (mode === 'membership')
      f.update(f.article, f.article.bytes.replace('kind: article', 'kind: note'));
    if (mode === 'replacement' || mode === 'edit')
      f.hooks.explain = () => {
        f.hooks.explain = undefined;
        if (mode === 'replacement') f.add('Articles/Article.md', { kind: 'article' });
        else f.update(f.article, f.article.bytes + '\nConcurrent edit.');
      };
    assert.equal((await f.host.delete(f.article.path)).outcome, 'blocked', mode);
    assert.deepEqual(wrote(f), []);
  }
});

test('subscription compare-and-swap conflict never trashes the source', async () => {
  const f = fixture({ feed: '[[Feeds/News.md]]' });
  const feed = f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed' });
  f.hooks.beforeProcess = () => f.update(feed, feed.bytes + '\nConcurrent subscription edit.');
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'blocked');
  assert.equal(f.files.has(f.article.path), true);
  assert.equal(
    f.calls.some(([action]) => action === 'trash'),
    false,
  );
  assert.equal(data(feed).deleted_urls, undefined);
});

test('uncertain suppression writes are reported once, never rolled back or retried', async () => {
  const f = fixture({ feed: '[[Feeds/News.md]]' });
  const feed = f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed' });
  f.hooks.afterProcess = () => {
    throw Error('provider committed then rejected');
  };
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'blocked');
  assert.match(result.message, /suppression may already be saved/);
  assert.deepEqual(data(feed).deleted_urls, ['https://example.org/story']);
  assert.equal(f.calls.filter(([action]) => action === 'process').length, 1);
  assert.equal(f.files.has(f.article.path), true);
});

test('reference changes during suppression prevent trash without undoing the suppression', async () => {
  const f = fixture({ feed: '[[Feeds/News.md]]' });
  const feed = f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed' });
  const owner = f.add('Notes/Owner.md', { kind: 'note' });
  f.hooks.afterProcess = () =>
    f.update(
      owner,
      owner.bytes.replace('kind: note', 'kind: note\norigin: "[[Articles/Article.md#^paragraph]]"'),
    );
  assert.equal((await f.host.delete(f.article.path)).outcome, 'blocked');
  assert.equal(f.files.has(f.article.path), true);
  assert.deepEqual(data(feed).deleted_urls, ['https://example.org/story']);
});

test('subscription edits after verified suppression are not ignored by the final reference guard', async () => {
  const f = fixture({ feed: '[[Feeds/News.md]]' });
  const feed = f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed' });
  let feedChecks = 0;
  f.hooks.explain = (path) => {
    if (path === feed.path && ++feedChecks === 2)
      f.update(
        feed,
        feed.bytes.replace('https://example.org/story', 'https://example.org/changed'),
      );
  };
  assert.equal((await f.host.delete(f.article.path)).outcome, 'blocked');
  assert.equal(
    f.calls.some(([action]) => action === 'trash'),
    false,
  );
});

test('feed refresh and deletion share one gate, preventing stale refresh from reimporting a deleted article', async () => {
  const f = fixture();
  f.add('Feeds/News.md', { kind: 'feed', url: 'https://example.org/feed', enabled: true });
  const started = deferred(),
    release = deferred();
  f.hooks.network = async () => {
    started.resolve();
    await release.promise;
  };
  const refresh = f.host.refresh();
  await started.promise;
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'blocked');
  assert.match(result.message, /current feed operation/);
  release.resolve();
  await refresh;
  assert.deepEqual(wrote(f), []);
});

test('native-view handoff runs only for disposable articles and cannot waive final source guards', async () => {
  const protectedSource = fixture({}, 'An ==annotated== passage.');
  let preparations = 0;
  const protectedResult = await protectedSource.host.delete(
    protectedSource.article.path,
    async () => {
      preparations++;
      return () => {};
    },
  );
  assert.equal(protectedResult.outcome, 'protected');
  assert.equal(preparations, 0);
  const f = fixture();
  const result = await f.host.delete(f.article.path, async () => {
    f.update(f.article, f.article.bytes + 'Concurrent change during view handoff.');
    return () => {};
  });
  assert.equal(result.outcome, 'blocked');
  assert.equal(
    f.calls.some(([action]) => action === 'trash'),
    false,
  );
});

test('a stale handoff guard stops native dispatch after all asynchronous validation', async () => {
  const f = fixture();
  const result = await f.host.delete(f.article.path, async () => () => {
    throw Error('The user changed reading panes');
  });
  assert.equal(result.outcome, 'blocked');
  assert.match(result.message, /changed reading panes/);
  assert.equal(
    f.calls.some(([action]) => action === 'trash'),
    false,
  );
});

test('native trash rejection after removal is unconfirmed and never retried', async () => {
  const f = fixture();
  f.hooks.afterTrash = () => {
    throw Error('native acknowledgement lost');
  };
  const result = await f.host.delete(f.article.path);
  assert.equal(result.outcome, 'blocked');
  assert.match(result.message, /Deletion was not confirmed/);
  assert.equal(f.calls.filter(([action]) => action === 'trash').length, 1);
  assert.equal(f.files.size, 0);
});

test('suppression serialization retains CRLF, comments, custom properties and the exact body', () => {
  const raw =
    '---\r\nkind: feed # Keep role comment\r\nurl: https://example.org/feed\r\ncustom: [a, b]\r\n---\r\nExact\r\nbody.\r\n';
  const saved = rememberDeletedUrl(raw, 'https://example.org/story#paragraph');
  assert.match(saved, /Keep role comment/);
  assert.ok(saved.endsWith('Exact\r\nbody.\r\n'));
  assert.equal(saved.replaceAll('\r\n', '').includes('\n'), false);
});
