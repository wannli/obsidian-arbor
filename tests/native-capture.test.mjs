import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NativeArticleCapture,
  registerNativeArticleCapture,
  sourceLink,
} from '../src/capture/native.ts';

function fixture(content = '[Saved title](https://example.org/article)') {
  const file = {
    path: 'Reading/Inbox/Saved title.md',
    basename: 'Saved title',
    extension: 'md',
    content,
  };
  const files = new Map([[file.path, file]]);
  const controller = new AbortController();
  const state = { writes: 0, extracted: [], leaves: [], beforeProcess: undefined };
  const app = {
    workspace: { iterateAllLeaves: (fn) => state.leaves.forEach(fn) },
    vault: {
      getAbstractFileByPath: (path) => files.get(path),
      read: async (f) => f.content,
      process: async (f, update) => {
        state.beforeProcess?.();
        f.content = update(f.content);
        state.writes++;
      },
    },
  };
  const plugin = {
    settings: { classFilesPath: 'schemas', fileClassAlias: 'kind' },
    api: { version: '1.1', getSchema: async () => ({}), explain: async () => null },
  };
  const dependencies = {
    app,
    getFileclass: () => plugin,
    articleClass: () => 'article',
    signal: controller.signal,
    extract: async (f) => {
      state.extracted.push(f);
    },
  };
  const capture = new NativeArticleCapture(dependencies);
  return { file, files, controller, state, plugin, capture, app, dependencies };
}

test('recovers the exact legacy standalone-link capture in place before extraction', async () => {
  const f = fixture();
  await f.capture.run(f.file);
  assert.match(f.file.content, /kind: article/);
  assert.match(f.file.content, /reading: inbox/);
  assert.match(f.file.content, /extraction: pending/);
  assert.match(f.file.content, /url: https:\/\/example.org\/article/);
  assert.ok(f.file.content.endsWith('[Saved title](https://example.org/article)'));
  assert.deepEqual(f.state.extracted, [f.file]);
  assert.equal(f.file.path, 'Reading/Inbox/Saved title.md');
});

test('recognizes multiline share labels, YouTube, fragments, and rejects unsafe or authored bodies', () => {
  assert.equal(
    sourceLink('[Name\n355 likes · 23 replies](https://x.com/name/status/123)'),
    'https://x.com/name/status/123',
  );
  assert.equal(sourceLink('[Video](https://youtu.be/AabK-NTWK5s)'), 'https://youtu.be/AabK-NTWK5s');
  assert.equal(sourceLink('[Title](https://example.org/#part)'), 'https://example.org/#part');
  for (const body of [
    'https://example.org',
    '[Title](https://example.org)\nMy writing',
    '![Image](https://example.org)',
    '[One](https://example.org) [Two](https://example.org)',
    '[Title](javascript:alert)',
    '[Title](https://user:password@example.org)',
    '[Title](https://example.org)\n<!-- annotation -->',
    '[==mark==](https://example.org)',
  ])
    assert.equal(sourceLink(body), undefined, body);
});

test('does not infer article type from a folder, a general link note, or existing metadata', async () => {
  for (const [path, content] of [
    ['Notes/Link.md', '[Title](https://example.org)'],
    ['Reading/Inbox/Prose.md', '[Title](https://example.org)\nMy writing'],
    ['Reading/Inbox/Typed.md', '---\nkind: person\n---\n[Title](https://example.org)'],
    ['Templates/Reading/Inbox/Link.md', '[Title](https://example.org)'],
    ['Reading/Inbox/.private/Link.md', '[Title](https://example.org)'],
  ]) {
    const f = fixture(content);
    f.files.delete(f.file.path);
    f.file.path = path;
    f.files.set(path, f.file);
    await f.capture.run(f.file);
    assert.equal(f.file.content, content);
    assert.equal(f.state.writes, 0);
    assert.equal(f.state.extracted.length, 0);
  }
});

test('explicit pending shortcut captures work anywhere with configured binding and no body', async () => {
  const f = fixture(
    '---\nkind: article\nurl: https://example.org\nreading: inbox\nextraction: pending\n---\n',
  );
  f.files.delete(f.file.path);
  f.file.path = 'Captures/Shortcut.md';
  f.files.set(f.file.path, f.file);
  await f.capture.run(f.file);
  assert.equal(f.state.writes, 0);
  assert.deepEqual(f.state.extracted, [f.file]);
});

test('failed and populated notes are not retried automatically', async () => {
  for (const content of [
    '---\nkind: article\nurl: https://example.org\nextraction: failed\n---\n',
    '---\nkind: article\nurl: https://example.org\nextraction: pending\n---\nMy writing',
  ]) {
    const f = fixture(content);
    await f.capture.run(f.file);
    assert.equal(f.state.extracted.length, 0);
    assert.equal(f.file.content, content);
  }
});

test('shares concurrent recovery, never overwrites an intervening edit, and refuses dirty editors', async () => {
  const f = fixture();
  const first = f.capture.run(f.file),
    second = f.capture.run(f.file);
  assert.equal(first, second);
  await first;
  assert.equal(f.state.writes, 1);
  const edited = fixture();
  edited.state.beforeProcess = () => {
    edited.file.content += '\nMy writing';
  };
  await edited.capture.run(edited.file);
  assert.equal(edited.state.writes, 0);
  assert.match(edited.file.content, /My writing/);
  const dirty = fixture();
  dirty.state.leaves.push({
    view: {
      file: dirty.file,
      getViewType: () => 'markdown',
      getMode: () => 'source',
      editor: { getValue: () => 'unsaved writing' },
    },
  });
  await assert.rejects(dirty.capture.run(dirty.file), /unsaved/);
  assert.equal(dirty.state.writes, 0);
});

test('configuration loss and shutdown prevent conversion', async () => {
  for (const change of [
    (f) => f.controller.abort(),
    (f) => {
      f.plugin.api.getSchema = async () => null;
    },
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(f.capture.run(f.file));
    assert.equal(f.state.writes, 0);
  }
});

const flush = () => new Promise((resolve) => setImmediate(resolve));
function hostFixture(t) {
  const f = fixture();
  const events = new Map(),
    dom = new Map();
  const on = (name, callback) => {
    events.set(name, callback);
    return {};
  };
  f.app.vault.on = on;
  f.app.vault.getMarkdownFiles = () => [...f.files.values()];
  f.app.metadataCache = {
    on: (name, callback) => on('metadata-' + name, callback),
    getFileCache: () => ({ frontmatter: { extraction: 'pending' } }),
  };
  f.app.workspace.onLayoutReady = (callback) => {
    f.start = callback;
  };
  const host = {
    registerEvent() {},
    registerDomEvent: (target, name, callback) => dom.set(name, callback),
  };
  const previousWindow = globalThis.window;
  globalThis.window = {};
  t.after(() => {
    f.controller.abort();
    globalThis.window = previousWindow;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  f.reports = [];
  registerNativeArticleCapture(host, f.dependencies, (message) => f.reports.push(message));
  return { ...f, events, dom };
}

test('startup, sync/create and online triggers debounce and recover without opening notes', async (t) => {
  const f = hostFixture(t);
  f.start();
  f.events.get('create')(f.file);
  f.events.get('metadata-changed')(f.file);
  t.mock.timers.tick(349);
  await flush();
  assert.equal(f.state.writes, 0);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(f.state.writes, 1);
  assert.equal(f.state.extracted.length, 1);
  // Offline extraction left a valid pending note; reconnect retries it without another conversion.
  f.dom.get('online')();
  t.mock.timers.tick(350);
  await flush();
  assert.equal(f.state.writes, 1);
  assert.equal(f.state.extracted.length, 2);
});

test('the event queue limits concurrent work to two and unload cancels queued captures', async (t) => {
  const f = fixture();
  let active = 0,
    maximum = 0;
  const releases = [];
  f.dependencies.extract = async () => {
    active++;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => releases.push(resolve));
    active--;
  };
  const events = new Map();
  const files = Array.from({ length: 5 }, (_, i) => ({
    path: `Reading/Inbox/Capture ${i}.md`,
    basename: `Capture ${i}`,
    extension: 'md',
    content: `[Title](https://example.org/${i})`,
  }));
  f.files.clear();
  for (const file of files) f.files.set(file.path, file);
  f.app.vault.on = (name, cb) => {
    events.set(name, cb);
    return {};
  };
  f.app.vault.getMarkdownFiles = () => files;
  f.app.metadataCache = { on: () => ({}), getFileCache: () => null };
  f.app.workspace.onLayoutReady = (callback) => callback();
  const previousWindow = globalThis.window;
  globalThis.window = {};
  t.after(() => {
    f.controller.abort();
    globalThis.window = previousWindow;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  registerNativeArticleCapture(
    { registerEvent() {}, registerDomEvent() {} },
    f.dependencies,
    assert.fail,
  );
  t.mock.timers.tick(350);
  await flush();
  assert.equal(active, 2);
  assert.equal(maximum, 2);
  assert.equal(f.state.writes, 2);
  releases.shift()();
  await flush();
  assert.equal(maximum, 2);
  assert.equal(f.state.writes, 3);
  f.controller.abort();
  for (const release of releases) release();
  await flush();
  assert.equal(f.state.writes, 3);
});

test('deletion removes queued work and existing Fileclass bindings are never reclassified', async (t) => {
  const f = hostFixture(t);
  f.start();
  f.events.get('delete')(f.file);
  f.files.clear();
  t.mock.timers.tick(350);
  await flush();
  assert.equal(f.state.writes, 0);
  const bound = fixture();
  bound.plugin.api.explain = async () => ({ fileClasses: ['person'] });
  await bound.capture.run(bound.file);
  assert.equal(bound.state.writes, 0);
});
