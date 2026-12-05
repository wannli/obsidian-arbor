import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const { ReadingRouter, MarkdownView, drainPositionBeforeStop } = await bundleTest(
  `
  export { ReadingRouter } from './src/reading/router.ts';
  export { drainPositionBeforeStop } from './src/reading/commands.ts';
  export { MarkdownView } from 'obsidian';
`,
  { obsidian: 'export class MarkdownView {} export class Notice {}' },
);

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

function fixture({
  explain = async () => ({ fileClasses: ['article'] }),
  focused = false,
  positionShow = () => {},
  watchRoute,
} = {}) {
  const lifetime = new AbortController();
  const file = { path: 'article.md' };
  const calls = { show: [], remove: [], position: [], modes: [], disposed: 0 };
  let mode = 'source';
  const view = Object.assign(new MarkdownView(), {
    file,
    getMode: () => mode,
    editor: { hasFocus: () => focused },
  });
  const leaf = {
    view,
    getViewState: () => ({ type: 'markdown', state: { file: file.path, mode } }),
    async setViewState(state) {
      calls.modes.push(state.state.mode);
      mode = state.state.mode;
    },
  };
  view.leaf = leaf;
  const events = new Map();
  const workspace = {
    activeLeaf: leaf,
    getLeavesOfType: () => [leaf],
    getActiveFile: () => workspace.activeLeaf?.view.file ?? null,
    on: (name, callback) => {
      events.set(name, callback);
      return {};
    },
    onLayoutReady() {},
  };
  const fileclass = {
    settings: { classFilesPath: 'Classes', fileClassAlias: 'kind' },
    api: { version: '1.1', explain },
  };
  const router = new ReadingRouter(
    { workspace, metadataCache: { on: () => ({}) } },
    () => fileclass,
    () => 'article',
    lifetime.signal,
    {
      show: (...args) => calls.show.push(args),
      remove: (target) => calls.remove.push(target),
      dispose: () => {
        calls.disposed++;
      },
    },
    {
      reconcile() {},
      show: (...args) => {
        calls.position.push(args);
        return positionShow(...args);
      },
    },
    watchRoute,
  );
  return { router, file, leaf, view, workspace, lifetime, calls, events };
}

test('confirmed articles route to preview, and an explicit Markdown choice survives later routing', async () => {
  const f = fixture();
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, ['preview']);
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  assert.equal(f.calls.position.length, 1);
  await f.router.openAsMarkdown(f.view);
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, ['preview', 'source']);
  assert.equal(f.view.getMode(), 'source');
  f.lifetime.abort();
  f.router.dispose();
});

test('YouTube handoff runs before prose controls and preserves explicit Markdown escape', async () => {
  const routed = [];
  const f = fixture({
    watchRoute: async (leaf, file, current) => {
      assert.equal(current(), true);
      routed.push(file.path);
      return true;
    },
  });
  await f.router.route(f.file);
  assert.deepEqual(routed, ['article.md']);
  assert.deepEqual(f.calls.show, []);
  assert.deepEqual(f.calls.position, []);
  await f.router.openMarkdownFile(f.file, f.leaf);
  await f.router.route(f.file);
  assert.deepEqual(routed, ['article.md']);
  assert.equal(f.view.getMode(), 'source');
  f.lifetime.abort();
  f.router.dispose();
});

test('focused source editing never invokes the Watch handoff', async () => {
  const f = fixture({
    focused: true,
    watchRoute: async () => {
      throw new Error('must not route');
    },
  });
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, []);
  f.lifetime.abort();
  f.router.dispose();
});

test('opening waits for reading-position setup before notifying extraction, even when routing overlaps', async () => {
  const positionReady = deferred();
  const f = fixture({ positionShow: () => positionReady.promise });
  const opened = [];
  f.router.register({ registerEvent() {} }, (file) => opened.push(file));
  f.events.get('file-open')(f.file);
  const overlapping = f.router.route(f.file);
  await settle();
  assert.deepEqual(opened, []);
  assert.equal(f.calls.position.length, 1);
  positionReady.resolve();
  await overlapping;
  await settle();
  assert.deepEqual(opened, [f.file]);
  f.lifetime.abort();
  f.router.dispose();
});

test('a focused source editor keeps source mode while receiving native controls', async () => {
  const f = fixture({ focused: true });
  await f.router.route(f.file);
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, []);
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  assert.equal(f.calls.show.length, 2);
  f.lifetime.abort();
  f.router.dispose();
});

test('a stale membership result cannot route a file after the leaf changes', async () => {
  const membership = deferred();
  const f = fixture({ explain: () => membership.promise });
  const routing = f.router.route(f.file);
  await settle();
  f.workspace.activeLeaf = { view: new MarkdownView() };
  membership.resolve({ fileClasses: ['article'] });
  await routing;
  assert.deepEqual(f.calls.modes, []);
  assert.deepEqual(f.calls.show, []);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  f.lifetime.abort();
  f.router.dispose();
});

test('a newer routing request wins over an older membership result', async () => {
  const older = deferred();
  let inspections = 0;
  const f = fixture({
    explain: () =>
      ++inspections === 1 ? older.promise : Promise.resolve({ fileClasses: ['article'] }),
  });
  const first = f.router.route(f.file);
  await settle();
  await f.router.route(f.file);
  const before = f.calls.show.length;
  older.resolve({ fileClasses: ['article'] });
  await first;
  assert.equal(f.calls.show.length, before);
  assert.deepEqual(f.calls.modes, ['preview']);
  f.lifetime.abort();
  f.router.dispose();
});

test('new articles retry Fileclass recognition without guessing membership', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let inspections = 0;
  const f = fixture({
    explain: async () => ({ fileClasses: ++inspections === 1 ? [] : ['article'] }),
  });
  await f.router.route(f.file);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  assert.deepEqual(f.calls.modes, []);
  t.mock.timers.tick(250);
  await settle();
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  assert.deepEqual(f.calls.modes, ['preview']);
  f.lifetime.abort();
  f.router.dispose();
});

test('unknown membership retries only twice and leaves native Markdown untouched', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let inspections = 0;
  const f = fixture({
    explain: async () => {
      inspections++;
      throw new Error('Unavailable');
    },
  });
  await f.router.route(f.file);
  t.mock.timers.tick(250);
  await settle();
  t.mock.timers.tick(750);
  await settle();
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(inspections, 3);
  assert.deepEqual(f.calls.modes, []);
  assert.deepEqual(f.calls.show, []);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  f.lifetime.abort();
  f.router.dispose();
});

test('a recognition retry cannot route after the active leaf changes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let inspections = 0;
  const f = fixture({
    explain: async () => {
      inspections++;
      return null;
    },
  });
  await f.router.route(f.file);
  f.workspace.activeLeaf = { view: new MarkdownView() };
  t.mock.timers.tick(250);
  await settle();
  assert.equal(inspections, 1);
  assert.deepEqual(f.calls.modes, []);
  f.lifetime.abort();
  f.router.dispose();
});

test('a host mode transition that finishes in source is retried and confirmed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  const accept = f.leaf.setViewState;
  let transitions = 0;
  f.leaf.setViewState = async (state) => {
    if (++transitions > 1) await accept(state);
  };
  await f.router.route(f.file);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  t.mock.timers.tick(250);
  await settle();
  assert.equal(transitions, 2);
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  f.lifetime.abort();
  f.router.dispose();
});

test('unload rejects pending membership and stops routing previously seen articles', async () => {
  const membership = deferred();
  const f = fixture({ explain: () => membership.promise });
  const routing = f.router.route(f.file);
  f.lifetime.abort();
  f.router.dispose();
  membership.resolve({ fileClasses: ['article'] });
  await routing;
  await f.router.route(f.file);
  assert.deepEqual(f.calls.show, []);
  assert.deepEqual(f.calls.modes, []);
  assert.equal(f.calls.disposed, 1);
});

test('routing after unload cannot recreate controls for an already seen article', async () => {
  const f = fixture();
  await f.router.route(f.file);
  const before = f.calls.show.length;
  f.lifetime.abort();
  f.router.dispose();
  await f.router.route(f.file);
  assert.equal(f.calls.show.length, before);
});

test('drain-before-stop disposes capture immediately but leaves the writer alive until writes settle', async () => {
  const lifetime = new AbortController();
  const drain = deferred();
  const calls = [];
  drainPositionBeforeStop(
    { dispose: () => calls.push('dispose') },
    {
      drain: () => {
        calls.push('drain');
        return drain.promise;
      },
    },
    lifetime,
  );
  assert.deepEqual(calls, ['dispose', 'drain']);
  assert.equal(lifetime.signal.aborted, false);
  drain.resolve();
  await settle();
  assert.equal(lifetime.signal.aborted, true);
});
