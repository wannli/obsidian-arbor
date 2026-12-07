import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// Compile just the real link actor, not the live entrypoint (which connects to CDP).
const script = await readFile(
  new URL('../scripts/check-watch-live-host.mjs', import.meta.url),
  'utf8',
);
const end = script.indexOf('  result.explicitMarkdownEscape = true;');
const start = script.lastIndexOf('  await host.evaluate(', end);
assert.ok(start >= 0 && end > start, 'The native link actor must remain identifiable.');
const actor = new Function('host', `return (async () => { ${script.slice(start, end)} })();`);

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function fixture({ notifyOnEmpty = true } = {}) {
  const file = { path: 'Arbor Watch Live actor.md' };
  const saved = '---\nplayback_seconds: 12\n---\n\nFixture transcript.\n';
  let editor = saved;
  const read = deferred(),
    readStarted = deferred(),
    empty = deferred(),
    emptyStarted = deferred(),
    emptyFinished = deferred();
  const calls = {
    escape: 0,
    read: [],
    editor: [],
    empty: [],
    links: [],
    on: [],
    offref: [],
    polls: [],
  };
  const listeners = new Map();
  const timers = [];
  const emitFileOpen = (opened) => {
    for (const callback of listeners.values()) callback(opened);
  };
  const sourceView = {
    file,
    getViewType: () => 'markdown',
    getMode: () => 'source',
    editor: {
      getValue() {
        calls.editor.push(editor);
        return editor;
      },
    },
  };
  const leaf = {
    view: undefined,
    async setViewState(state) {
      calls.empty.push(state);
      assert.deepEqual(state, { type: 'empty' });
      this.view = { getViewType: () => 'empty' };
      emptyStarted.resolve();
      await empty.promise;
      if (notifyOnEmpty) emitFileOpen(null);
      emptyFinished.resolve();
    },
  };
  const root = {
    querySelector(selector) {
      assert.equal(selector, '.view-actions [aria-label="Open Markdown"]');
      return {
        click() {
          calls.escape++;
          leaf.view = sourceView;
        },
      };
    },
    querySelectorAll(selector) {
      assert.equal(selector, '.arbor-watch-text');
      return Array.from({ length: 21 }, () => ({ textContent: 'Clean decoded caption prose.' }));
    },
  };
  const watch = () => ({ file, getViewType: () => 'arbor-youtube-watch', containerEl: root });
  leaf.view = watch();
  const leaves = [leaf];
  const app = {
    vault: {
      getAbstractFileByPath: (path) => (path === file.path ? file : null),
      async read(target) {
        assert.equal(target, file);
        calls.read.push(target);
        readStarted.resolve();
        return read.promise;
      },
    },
    workspace: {
      activeLeaf: leaf,
      iterateAllLeaves: (callback) => leaves.forEach(callback),
      on(event, callback) {
        assert.equal(event, 'file-open');
        const ref = { event };
        listeners.set(ref, callback);
        calls.on.push(ref);
        return ref;
      },
      offref(ref) {
        assert.equal(listeners.delete(ref), true, 'only the registered event reference is removed');
        calls.offref.push(ref);
      },
      async openLinkText(...args) {
        calls.links.push(args);
        leaf.view = watch();
        this.activeLeaf = leaf;
        emitFileOpen(file);
      },
    },
  };
  const state = { file, path: file.path, leaf, watchView: leaf.view };
  const window = { __arborWatchLiveProbe: state };
  const host = {
    evaluate(expression) {
      // Advance the actor's bounded native wait explicitly: no wall-clock polling
      // or application connection is needed to test notification ordering.
      return new Function('app', 'window', 'setTimeout', `return ${expression};`)(
        app,
        window,
        (callback, delay) => {
          calls.polls.push(delay);
          timers.push(callback);
          return calls.polls.length;
        },
      );
    },
  };
  const humanView = () => ({
    file: { path: 'Human.md' },
    getViewType: () => 'markdown',
    getMode: () => 'source',
    editor: { getValue: () => 'Unrelated human writing.' },
  });
  return {
    app,
    window,
    state,
    leaf,
    file,
    leaves,
    sourceView,
    saved,
    calls,
    read,
    readStarted,
    empty,
    emptyStarted,
    emptyFinished,
    listeners,
    emitFileOpen,
    advanceWait() {
      const callback = timers.shift();
      assert.equal(
        typeof callback,
        'function',
        'the actor must actually be waiting before it is advanced',
      );
      callback();
    },
    async drainWaits() {
      for (let step = 0; step < 1000; step++) {
        await tick();
        if (!timers.length) return;
        timers.shift()();
      }
      throw new Error('The actor did not finish its bounded notification wait');
    },
    humanView,
    setEditor(value) {
      editor = value;
    },
    editor: () => editor,
    run: () => actor(host),
  };
}

test('actual native link actor routes a clean unchanged source through owned empty into Watch', async () => {
  const f = fixture();
  const running = f.run();
  await f.readStarted.promise;
  assert.deepEqual(
    f.calls.editor,
    [],
    'Editor bytes must not be captured before the saved read settles.',
  );
  f.read.resolve(f.saved);
  await f.emptyStarted.promise;
  f.empty.resolve();
  await running;
  assert.equal(f.calls.escape, 1);
  assert.deepEqual(f.calls.editor, [f.saved]);
  assert.deepEqual(f.calls.empty, [{ type: 'empty' }]);
  assert.deepEqual(f.calls.links, [[f.file.path, '', false]]);
  assert.equal(f.app.workspace.activeLeaf, f.leaf);
  assert.equal(f.state.watchView, f.leaf.view);
  assert.equal(f.leaf.view.getViewType(), 'arbor-youtube-watch');
  assert.equal(f.calls.on.length, 1);
  assert.deepEqual(f.calls.offref, f.calls.on);
  assert.equal(f.listeners.size, 0);
});

test('actual native link actor waits for a genuine owned-empty file-open notification before reopening the link', async () => {
  const f = fixture({ notifyOnEmpty: false });
  f.read.resolve(f.saved);
  const running = f.run();
  await f.emptyStarted.promise;
  assert.equal(f.calls.on.length, 1, 'subscribe before beginning the empty transition');
  f.empty.resolve();
  await f.emptyFinished.promise;
  await tick();
  assert.deepEqual(
    f.calls.links,
    [],
    'a completed empty transition alone cannot defeat native event coalescing',
  );
  f.emitFileOpen(f.file);
  f.advanceWait();
  await tick();
  assert.deepEqual(f.calls.links, [], 'a nonempty file-open event is not the leave-Source signal');
  f.app.workspace.activeLeaf = { view: f.humanView() };
  f.emitFileOpen(null);
  f.app.workspace.activeLeaf = f.leaf;
  f.advanceWait();
  await tick();
  assert.deepEqual(
    f.calls.links,
    [],
    'null observed under another active leaf must not satisfy this actor',
  );
  f.emitFileOpen(undefined);
  f.advanceWait();
  await running;
  assert.deepEqual(f.calls.links, [[f.file.path, '', false]]);
  assert.equal(f.editor(), f.saved);
  assert.deepEqual(f.calls.offref, f.calls.on);
  assert.equal(f.listeners.size, 0);
});

test('actual native link actor times out without an empty notification, never opens a link, and removes its listener', async () => {
  const f = fixture({ notifyOnEmpty: false });
  f.read.resolve(f.saved);
  const running = f.run();
  await f.emptyStarted.promise;
  f.empty.resolve();
  await Promise.all([
    assert.rejects(running, /Timed out waiting for native navigation away from Markdown/u),
    f.drainWaits(),
  ]);
  assert.deepEqual(f.calls.links, []);
  assert.equal(f.calls.on.length, 1);
  assert.ok(
    f.calls.polls.length > 0,
    'the actual bounded wait, not a test-only failure, must reject',
  );
  assert.deepEqual(f.calls.offref, f.calls.on);
  assert.equal(f.listeners.size, 0);
  assert.equal(f.editor(), f.saved);
});

for (const change of ['dirty current editor', 'rebound Human.md']) {
  test(`actual native link actor preserves ${change} while its saved-file read is pending`, async () => {
    const f = fixture();
    f.empty.resolve(); // A regressed actor must finish unsafely, not leave the test hanging.
    const running = f.run();
    await f.readStarted.promise;
    const beforeReadSettled = f.calls.editor.slice();
    const human = f.humanView();
    if (change === 'dirty current editor') f.setEditor(f.saved + 'A new human edit.\n');
    else f.leaf.view = human;
    f.read.resolve(f.saved);
    await assert.rejects(running, /source editor changed|not clean/u);
    assert.deepEqual(beforeReadSettled, [], 'The editor comparison must happen after the await.');
    assert.deepEqual(f.calls.empty, [], 'No destructive empty navigation may start.');
    assert.deepEqual(f.calls.links, []);
    assert.equal(f.listeners.size, 0);
    if (change === 'dirty current editor') {
      assert.equal(f.leaf.view, f.sourceView);
      assert.equal(f.editor(), f.saved + 'A new human edit.\n');
    } else assert.equal(f.leaf.view, human);
  });
}

for (const change of [
  'active leaf',
  'workspace membership',
  'probe ownership',
  'actual empty view',
]) {
  test(`actual native link actor never opens a link after losing ${change} during the empty transition`, async () => {
    const f = fixture();
    f.read.resolve(f.saved);
    const running = f.run();
    await f.emptyStarted.promise;
    const human = f.humanView();
    if (change === 'active leaf') f.app.workspace.activeLeaf = { view: human };
    if (change === 'workspace membership') f.leaves.splice(0);
    if (change === 'probe ownership') f.window.__arborWatchLiveProbe = { human: true };
    if (change === 'actual empty view') f.leaf.view = human;
    const active = f.app.workspace.activeLeaf;
    const probe = f.window.__arborWatchLiveProbe;
    f.empty.resolve();
    await Promise.all([
      assert.rejects(
        running,
        /owned navigation context changed|Timed out waiting for native navigation away from Markdown/u,
      ),
      f.drainWaits(),
    ]);
    assert.deepEqual(f.calls.empty, [{ type: 'empty' }]);
    assert.deepEqual(
      f.calls.links,
      [],
      'Losing ownership after the await must block native link opening.',
    );
    assert.equal(f.app.workspace.activeLeaf, active);
    assert.equal(f.window.__arborWatchLiveProbe, probe);
    assert.equal(f.calls.on.length, 1);
    assert.deepEqual(f.calls.offref, f.calls.on);
    assert.equal(f.listeners.size, 0);
    if (change === 'actual empty view') assert.equal(f.leaf.view, human);
  });
}
