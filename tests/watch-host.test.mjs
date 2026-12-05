import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture, ItemView, TFile } from './support/queue-host.mjs';
import { fakeFileclass } from './support/fileclass.mjs';

const support = new URL('./support/queue-host.mjs', import.meta.url).href;
const obsidianStub = `
  export {ItemView,TFile} from '${support}';
  export {Notice} from '${new URL('./support/obsidian.mjs', import.meta.url).href}';
  export async function requestUrl(options) { globalThis.__watchRequests.push(options); return {status: 200, text: '', headers: {}}; }
`;
const {
  WatchHost,
  watchViewType,
  TFile: HostTFile,
} = await bundleTest(
  "export {WatchHost} from './src/watch/host.ts'; export {watchViewType} from './src/watch/view.ts'; export {TFile} from 'obsidian';",
  { obsidian: obsidianStub, external: ['file:*'] },
);

const url = 'https://www.youtube.com/watch?v=abcdefghijk';
function fixture({
  frontmatter = `kind: article\nsource: ${url}\ntitle: A meaningful title\n`,
  mobile = false,
} = {}) {
  const document = documentFixture();
  const proto = document.defaultView.HTMLElement.prototype;
  proto.createSpan = function (options = {}) {
    return this.createEl('span', options);
  };
  proto.scrollIntoView = function () {};
  const contentEl = document.querySelector('#content');
  if (mobile) document.body.classList.add('is-mobile', 'is-phone');
  const file = new HostTFile('Video.md');
  let bytes = `---\n${frontmatter}---\nVideo body\n`;
  const events = {};
  let exists = true;
  const membershipApi = {
    version: '1.1',
    async explain() {
      return {
        fileClasses: ['article'],
        fields: [
          { name: 'title', type: 'Input' },
          { name: 'bookmark', type: 'Input' },
          { name: 'playback_seconds', type: 'Number' },
        ],
      };
    },
  };
  const pluginFileclass = fakeFileclass(membershipApi);
  const leaf = {
    app: null,
    contentEl,
    view: { getViewType: () => 'markdown', file },
    states: [],
    async setViewState(state) {
      this.states.push(state);
      this.view = factories.get(state.type)?.(this) ?? this.view;
      if (this.view instanceof ItemView) this.view.containerEl = this.contentEl;
    },
  };
  const leaves = [leaf];
  const calls = {
    flush: 0,
    back: 0,
    markdown: 0,
    segments: 0,
    split: 0,
    rootLeaf: 0,
    tab: 0,
    active: [],
  };
  const app = {
    vault: {
      getAbstractFileByPath: (path) => (exists && path === file.path ? file : null),
      read: async () => bytes,
      async process(_file, transform) {
        bytes = transform(bytes);
      },
      on(event, callback) {
        events[event] = callback;
        return {};
      },
    },
    workspace: {
      activeLeaf: leaf,
      rootSplit: {},
      leftSplit: {
        collapse() {
          calls.split++;
        },
      },
      rightSplit: {
        collapse() {
          calls.split++;
        },
      },
      iterateAllLeaves(callback) {
        for (const current of leaves) callback(current);
      },
      getMostRecentLeaf() {
        calls.rootLeaf++;
        return leaf;
      },
      getLeavesOfType(type) {
        return type === watchViewType ? leaves.filter((item) => item.view instanceof ItemView) : [];
      },
      getLeaf(which) {
        calls.tab++;
        assert.equal(which, 'tab');
        return leaf;
      },
      setActiveLeaf(item, options) {
        calls.active.push([item, options]);
        this.activeLeaf = item;
      },
    },
  };
  leaf.app = app;
  const signal = new AbortController();
  const host = new WatchHost(
    app,
    () => pluginFileclass,
    () => 'article',
    signal.signal,
    {
      async flush() {
        calls.flush++;
      },
      async back() {
        calls.back++;
      },
      async markdown() {
        calls.markdown++;
      },
      async done() {
        return 'Done';
      },
      segments() {
        calls.segments++;
        return [];
      },
      async clip() {
        return { snapshot: bytes, message: 'Clipped' };
      },
    },
  );
  const factories = new Map();
  const plugin = {
    registerView(type, factory) {
      factories.set(type, factory);
    },
    registerEvent() {},
  };
  host.register(plugin);
  return {
    app,
    file,
    leaf,
    host,
    plugin,
    factories,
    events,
    calls,
    document,
    bytes: () => bytes,
    setBytes: (v) => (bytes = v),
    deleteFile: () => (exists = false),
    signal,
  };
}

function setOnline(value) {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: value } });
}

test('routes YouTube source alias to the registered WatchView; meaningful titles do not fetch metadata', async () => {
  setOnline(true);
  globalThis.__watchRequests = [];
  const f = fixture();
  let state;
  const watchLeaf = {
    app: f.app,
    contentEl: f.document.createElement('div'),
    states: [],
    async setViewState(next) {
      this.states.push(next);
      state = next;
      this.view = f.factories.get(next.type)(this);
    },
  };
  const handled = await f.host.route(watchLeaf, f.file, () => true);
  assert.equal(handled, true);
  assert.equal(state.type, watchViewType);
  assert.deepEqual(state.state, { file: 'Video.md' });
  const view = watchLeaf.view;
  await view.onOpen();
  await view.setState(state.state, {});
  assert.match(watchLeaf.contentEl.textContent, /A meaningful title/u);
  assert.deepEqual(globalThis.__watchRequests, []);
  f.app.workspace.getMostRecentLeaf = () => watchLeaf;
  await f.host.open(f.file.path);
  assert.equal(
    watchLeaf.states.length,
    1,
    'refocusing the same video must not reset its live view',
  );
  assert.equal(watchLeaf.view, view);
  f.setBytes(
    f
      .bytes()
      .replace('abcdefghijk', 'M7lc1UVf-VE')
      .replace('A meaningful title', 'A changed human title'),
  );
  await f.host.open(f.file.path);
  assert.equal(watchLeaf.states.length, 1);
  assert.equal(watchLeaf.view, view);
  assert.match(watchLeaf.contentEl.querySelector('.arbor-watch-controls a').href, /M7lc1UVf-VE/u);
  assert.equal(watchLeaf.contentEl.querySelector('h1').textContent, 'A changed human title');
  await view.onClose();
});

test('unrelated articles return false; stale and dirty-source route attempts refuse safely', async () => {
  const unrelated = fixture({ frontmatter: 'kind: article\ntitle: Notes\n' });
  assert.equal(await unrelated.host.route(unrelated.leaf, unrelated.file, () => true), false);
  let current = true;
  const read = unrelated.app.vault.read;
  unrelated.app.vault.read = async (file) => {
    const snapshot = await read(file);
    current = false;
    return snapshot;
  };
  await assert.rejects(
    unrelated.host.route(unrelated.leaf, unrelated.file, () => current),
    /active note changed/u,
  );
  unrelated.app.workspace.iterateAllLeaves = (callback) =>
    callback({
      view: {
        getViewType: () => 'markdown',
        file: unrelated.file,
        getMode: () => 'source',
        editor: { getValue: () => unrelated.bytes() + 'unsaved' },
      },
    });
  await assert.rejects(
    unrelated.host.route(unrelated.leaf, unrelated.file, () => true),
    /unsaved/u,
  );
  assert.equal(unrelated.leaf.states.length, 0);
});

test('list opening selects root or new tab and collapses mobile sidebars', async () => {
  setOnline(false);
  const f = fixture({ mobile: true });
  await f.host.open('Video.md');
  assert.equal(f.calls.rootLeaf, 1);
  assert.deepEqual(f.leaf.states.at(-1), {
    type: watchViewType,
    state: { file: 'Video.md' },
    active: true,
  });
  assert.equal(f.calls.split, 2);
  await f.host.open('Video.md', true);
  assert.equal(f.calls.tab, 1);
  assert.equal(f.calls.split, 4);
  assert.deepEqual(f.calls.active.at(-1)[1], { focus: true });
});

test('external deletion marks the displayed item unavailable without throwing', async () => {
  const f = fixture();
  const leaf = f.leaf;
  const view = f.factories.get(watchViewType)(leaf);
  leaf.view = view;
  await view.onOpen();
  await view.setState({ file: f.file.path }, {});
  const unavailable = new Promise((resolve) => {
    const observer = new f.document.defaultView.MutationObserver(() => {
      if (/unavailable/u.test(leaf.contentEl.textContent)) {
        observer.disconnect();
        resolve();
      }
    });
    observer.observe(leaf.contentEl, { childList: true, subtree: true, characterData: true });
  });
  f.deleteFile();
  f.events.delete(f.file);
  await unavailable;
  assert.match(leaf.contentEl.textContent, /unavailable/u);
  await view.onClose();
});

test('route failures are returned as rejections and do not leak unhandled promises', async () => {
  const f = fixture();
  const unhandled = [];
  const listener = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', listener);
  try {
    await assert.rejects(
      f.host.route(f.leaf, f.file, () => {
        throw new Error('stale route');
      }),
      /stale route/u,
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', listener);
  }
});
