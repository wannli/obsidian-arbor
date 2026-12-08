import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture, ItemView, TFile } from './support/queue-host.mjs';
import { fakeFileclass } from './support/fileclass.mjs';

const support = new URL('./support/queue-host.mjs', import.meta.url).href;
const obsidianStub = `
  export {ItemView,TFile} from '${support}';
  export class Modal {}
  export {Notice} from '${new URL('./support/obsidian.mjs', import.meta.url).href}';
  export async function requestUrl(options) { globalThis.__watchRequests.push(options); return {status: 200, text: '', headers: {}}; }
`;
const {
  WatchHost,
  watchViewType,
  TFile: HostTFile,
  transcriptParagraphs,
  transcriptClipping,
} = await bundleTest(
  "export {WatchHost} from './src/watch/host.ts'; export {watchViewType} from './src/watch/view.ts'; export {TFile} from 'obsidian'; export {transcriptParagraphs,transcriptClipping} from './src/marking/transcript-selection.ts'; ",
  { obsidian: obsidianStub, external: ['file:*'] },
);

const url = 'https://www.youtube.com/watch?v=abcdefghijk';
function fixture({
  frontmatter = `kind: article\nsource: ${url}\ntitle: A meaningful title\n`,
  mobile = false,
  trash,
  cache,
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
      trash,
      cache,
      segments(snapshot) {
        calls.segments++;
        return transcriptParagraphs(snapshot);
      },
      canClip(snapshot, parts) {
        try {
          transcriptClipping(snapshot, parts);
          return true;
        } catch {
          return false;
        }
      },
      async clip(_file, _snapshot, parts) {
        calls.clippingParts = parts;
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

test('individual Cache resolves the current saved canonical video without navigation or metadata writes', async () => {
  const calls = [];
  const f = fixture({ cache: async (file, id) => calls.push([file.path, id]) });
  const before = f.bytes();
  assert.equal(typeof f.host.cache, 'function');
  await f.host.cache(f.file.path);
  assert.deepEqual(calls, [['Video.md', 'abcdefghijk']]);
  assert.equal(f.bytes(), before);
  assert.deepEqual(f.leaf.states, []);
  f.setBytes(before.replace(url, 'https://youtu.be/12345678901'));
  await f.host.cache(f.file.path);
  assert.deepEqual(calls.at(-1), ['Video.md', '12345678901']);
  for (const changed of [
    before.replace('kind: article', 'kind: other'),
    before.replace('kind: article', 'kind: [article, 42]'),
    before.replace('kind: article', 'kind: article\nreading: done'),
    before.replace(url, 'https://www.youtube.com/@channel'),
    before.replace(url, 'https://www.youtube.com/playlist?list=PL123'),
  ]) {
    f.setBytes(changed);
    await f.host.cache(f.file.path);
    assert.equal(calls.length, 2, 'rebound, Done or non-video note must not be queued');
  }
  f.signal.abort();
  await f.host.cache(f.file.path);
  assert.equal(calls.length, 2, 'unloaded host cannot queue');
  const unavailable = fixture();
  assert.equal(unavailable.host.cache, undefined, 'mobile/unconfigured host has no cache action');
});

test('explicit host open requests playback only on the refreshed, still-active Watch file', async () => {
  setOnline(false);
  const f = fixture();
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
  const view = f.factories.get(watchViewType)(f.leaf);
  f.leaf.view = view;
  await view.onOpen();
  await view.setState({ file: f.file.path }, {});
  let requested = 0;
  const requestPlayback = view.requestPlayback.bind(view);
  view.requestPlayback = () => {
    assert.equal(f.app.workspace.activeLeaf, f.leaf);
    assert.equal(f.leaf.view, view);
    assert.equal(view.file, f.file);
    requested++;
    requestPlayback();
  };
  await f.host.open(f.file.path);
  assert.equal(
    requested,
    1,
    'same-entry explicit selection requests playback without recreating the view',
  );
  assert.equal(f.leaf.states.length, 0);
  view.refreshIfChanged = async () => {
    f.leaf.view = { containerEl: f.leaf.contentEl, file: f.file };
  };
  await f.host.open(f.file.path);
  assert.equal(requested, 1, 'a view replaced during refresh receives no play request');
  await view.onClose();
});

test('fresh host open and changed-source selection request playback after the correct Watch state is ready', async () => {
  setOnline(false);
  const f = fixture();
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
  const setViewState = f.leaf.setViewState.bind(f.leaf);
  const requests = [];
  f.leaf.setViewState = async (state) => {
    await setViewState(state);
    const view = f.leaf.view;
    await view.onOpen();
    await view.setState(state.state, {});
    const playback = view.requestPlayback.bind(view);
    view.requestPlayback = () => {
      requests.push(view.getDisplayText());
      playback();
    };
  };
  await f.host.open(f.file.path);
  assert.deepEqual(requests, ['A meaningful title']);
  const view = f.leaf.view;
  f.setBytes(
    f.bytes().replace('abcdefghijk', 'M7lc1UVf-VE').replace('A meaningful title', 'Another video'),
  );
  await f.host.open(f.file.path);
  assert.equal(f.leaf.view, view);
  assert.deepEqual(requests, ['A meaningful title', 'Another video']);
  assert.equal(
    f.leaf.states.length,
    1,
    'refresh changes the source without recreating the Watch view',
  );
  await view.onClose();
});

test('host forwards safe Trash with a live ownership guard and its delete event resets the Watch player', async () => {
  setOnline(false);
  let seen;
  const f = fixture({
    trash: async (file, current) => {
      seen = { file, current };
      assert.equal(current(), true);
      f.deleteFile();
      f.events.delete(file);
      return { outcome: 'deleted', path: file.path };
    },
  });
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
  const cache = new HostTFile('attachments/arbor-videos/abcdefghijk.mp4');
  cache.extension = 'mp4';
  cache.stat = { size: 100, mtime: 1, ctime: 1 };
  const find = f.app.vault.getAbstractFileByPath;
  f.app.vault.getAbstractFileByPath = (path) => (path === cache.path ? cache : find(path));
  f.app.vault.getResourcePath = () => 'app://local/cached.mp4';
  const media = f.document.defaultView.HTMLMediaElement.prototype;
  media.load = () => {};
  media.pause = () => {};
  media.play = () => Promise.resolve();
  const view = f.factories.get(watchViewType)(f.leaf);
  f.leaf.view = view;
  await view.onOpen();
  await view.setState({ file: f.file.path }, {});
  const video = f.leaf.contentEl.querySelector('video');
  assert.ok(video);
  video.dispatchEvent(new f.document.defaultView.Event('loadedmetadata'));
  await new Promise((resolve) => setImmediate(resolve));
  f.document.body.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', {
      key: 'x',
      bubbles: true,
      cancelable: true,
    }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen?.file, f.file);
  assert.equal(seen.current(), false);
  assert.match(f.leaf.contentEl.textContent, /unavailable/);
  assert.equal(view.playbackObservation(), undefined);
  assert.equal(video.hasAttribute('src'), false);
  assert.equal(video.isConnected, false);
  await view.onClose();
});

test('an unloaded host refuses optional Trash even before its Watch view closes', async () => {
  setOnline(false);
  let trashes = 0;
  const f = fixture({
    trash: async (file) => {
      trashes++;
      return { outcome: 'deleted', path: file.path };
    },
  });
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
  const view = f.factories.get(watchViewType)(f.leaf);
  f.leaf.view = view;
  await view.onOpen();
  await view.setState({ file: f.file.path }, {});
  f.signal.abort();
  f.document.body.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'x', bubbles: true }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(trashes, 0);
  await view.onClose();
});

for (const bytes of [100, 0, 190_000_001]) {
  test(`host exposes only a present, nonempty, in-budget cached attachment (${bytes} bytes)`, async () => {
    setOnline(false);
    const f = fixture();
    Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
    const media = f.document.defaultView.HTMLMediaElement.prototype;
    media.load = () => {};
    media.pause = () => {};
    media.play = () => Promise.resolve();
    f.setBytes(f.bytes() + '\n## Transcript\n\n0:01 · Saved caption.\n');
    const cache = new HostTFile('attachments/arbor-videos/abcdefghijk.mp4');
    cache.extension = 'mp4';
    cache.stat = { size: bytes, mtime: 1, ctime: 1 };
    const original = f.app.vault.getAbstractFileByPath;
    f.app.vault.getAbstractFileByPath = (path) => (path === cache.path ? cache : original(path));
    let resources = 0;
    f.app.vault.getResourcePath = (file) => {
      assert.equal(file, cache);
      resources++;
      return 'app://local/video.mp4';
    };
    const view = f.factories.get(watchViewType)(f.leaf);
    f.leaf.view = view;
    await view.onOpen();
    await view.setState({ file: f.file.path }, {});
    const available = bytes > 0 && bytes <= 190_000_000;
    assert.equal(!!view.contentEl.querySelector('video'), available);
    assert.equal(resources, available ? 1 : 0);
    assert.equal(
      view.contentEl.querySelector('iframe'),
      null,
      'offline missing/invalid cache does not start YouTube',
    );
    await view.onClose();
  });
}

test('sidebar cache availability matches local playback guards and performs no downloads or note writes', () => {
  globalThis.__watchRequests = [];
  const f = fixture();
  const original = f.app.vault.getAbstractFileByPath;
  let cache = null;
  f.app.vault.getAbstractFileByPath = (path) =>
    path === 'attachments/arbor-videos/abcdefghijk.mp4' ? cache : original(path);
  f.app.vault.getResourcePath = () => 'app://local/video.mp4';
  const before = f.bytes();
  assert.equal(f.host.cached({ url }), false);
  for (const bytes of [0, 100, 190_000_000, 190_000_001]) {
    cache = new HostTFile('attachments/arbor-videos/abcdefghijk.mp4');
    cache.extension = 'mp4';
    cache.stat = { size: bytes };
    assert.equal(
      f.host.cached({ url: 'https://youtu.be/abcdefghijk?t=12' }),
      bytes > 0 && bytes <= 190_000_000,
    );
  }
  cache.stat.size = 100;
  for (const destination of [
    'https://www.youtube.com/c/3blue1brown',
    'https://youtube.com/playlist?list=PLexample',
    'https://example.com/',
  ])
    assert.equal(f.host.cached({ url: destination }), false);
  assert.equal(f.bytes(), before);
  assert.equal(globalThis.__watchRequests.length, 0);
  f.signal.abort();
  assert.equal(f.host.cached({ url }), false);
});

function setOnline(value) {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: value } });
}

test('playback observation delegates only for this host live WatchView and returns a frozen value snapshot without actions', async () => {
  setOnline(false);
  const f = fixture({
    frontmatter: `kind: article\nsource: ${url}\ntitle: A meaningful title\nplayback_seconds: 5\n`,
  });
  f.app.workspace.activeLeaf = null;
  f.setBytes(f.bytes() + '\n## Transcript\n\n0:01 · First cue.\n\n0:03 · Second cue.\n');
  assert.equal(
    f.host.playbackObservation(f.leaf),
    undefined,
    'ordinary views are not Watch instances',
  );
  const view = f.factories.get(watchViewType)(f.leaf);
  f.leaf.view = view;
  assert.equal(
    f.host.playbackObservation(f.leaf),
    undefined,
    'a Watch instance without an open document has no observation',
  );
  await view.onOpen();
  await view.setState({ file: f.file.path }, {});
  let queries = 0;
  const observe = view.playbackObservation.bind(view);
  view.playbackObservation = () => {
    queries++;
    return observe();
  };
  const before = { bytes: f.bytes(), calls: structuredClone(f.calls) };
  const observation = f.host.playbackObservation(f.leaf);
  assert.deepEqual(observation, {
    ready: false,
    seconds: undefined,
    activeCueSeconds: 3,
    cueStarts: [1, 3],
  });
  assert.equal(Object.isFrozen(observation), true);
  assert.equal(Object.isFrozen(observation.cueStarts), true);
  assert.deepEqual({ bytes: f.bytes(), calls: f.calls }, before);
  assert.equal(queries, 1);
  assert.equal(
    f.host.playbackObservation({ view: { getViewType: () => watchViewType } }),
    undefined,
    'a matching type name alone is not an instance',
  );
  assert.equal(
    f.host.playbackObservation({ view }),
    undefined,
    'another leaf cannot borrow this view',
  );
  const foreign = fixture();
  foreign.leaf.view = foreign.factories.get(watchViewType)(foreign.leaf);
  foreign.leaf.view.playbackObservation = () => {
    throw new Error('Foreign app must not be queried');
  };
  assert.equal(f.host.playbackObservation(foreign.leaf), undefined);
  assert.equal(queries, 1);
  await view.onClose();
  assert.equal(f.host.playbackObservation(f.leaf), undefined);
  const closedQueries = queries;
  f.signal.abort();
  assert.equal(f.host.playbackObservation(f.leaf), undefined);
  assert.equal(queries, closedQueries, 'an ended host never delegates');
});

test('routes YouTube source alias to the registered WatchView; meaningful titles do not fetch metadata', async () => {
  setOnline(true);
  globalThis.__watchRequests = [];
  const f = fixture();
  // This routing test has no IFrame API double; playback intent is tested separately.
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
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
  f.document.body.append(watchLeaf.contentEl);
  let openedURL;
  f.document.defaultView.open = (url) => {
    openedURL = url;
  };
  const handled = await f.host.route(watchLeaf, f.file, () => true);
  assert.equal(handled, true);
  assert.equal(state.type, watchViewType);
  assert.deepEqual(state.state, { file: 'Video.md' });
  const view = watchLeaf.view;
  await view.onOpen();
  await view.setState(state.state, {});
  assert.match(view.getDisplayText(), /A meaningful title/u);
  const previousActive = f.app.workspace.activeLeaf;
  f.app.workspace.activeLeaf = watchLeaf;
  assert.equal(f.host.activeFile(), f.file);
  assert.equal(f.host.keepClipping(), true);
  f.app.workspace.activeLeaf = previousActive;
  assert.equal(f.host.activeFile(), undefined);
  assert.equal(f.host.keepClipping(), false);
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
  f.document.querySelector('.view-actions [aria-label="Open in YouTube"]').click();
  assert.match(openedURL, /M7lc1UVf-VE/u);
  assert.equal(view.getDisplayText(), 'A changed human title');
  await view.onClose();
});

for (const newline of ['\n', '\r\n']) {
  test(`saved chapter headings stay inside Transcript bounds without changing clipping indices (${JSON.stringify(newline)})`, async (t) => {
    setOnline(false);
    const f = fixture();
    const source = (
      f.bytes() +
      [
        '',
        '# **Transcript**',
        '',
        '### **Opening &amp; _context_**',
        '',
        '0:12 · First caption.',
        '',
        '```markdown',
        '# Notes',
        '### Not a chapter',
        '```',
        '',
        'Second chapter',
        '--------------',
        '',
        '0:24 · Second caption.',
        '',
        '# Notes',
        '',
        '### Private notes heading',
        '',
        'Not transcript prose.',
        '',
      ].join('\n')
    ).replace(/\r?\n/gu, newline);
    f.setBytes(source);
    f.app.workspace.activeLeaf = null;
    const view = f.factories.get(watchViewType)(f.leaf);
    f.leaf.view = view;
    t.after(() => view.onClose());
    await view.onOpen();
    await view.setState({ file: f.file.path }, {});
    const transcript = f.leaf.contentEl.querySelector('.arbor-watch-transcript');
    const headings = [...transcript.querySelectorAll('.arbor-watch-heading')];
    assert.deepEqual(
      headings.map((heading) => [heading.tagName, heading.textContent]),
      [
        ['H3', 'Opening & context'],
        ['H2', 'Second chapter'],
      ],
    );
    assert.deepEqual(
      [...transcript.children].map((element) => element.tagName),
      ['H3', 'P', 'H2', 'P'],
    );
    assert.doesNotMatch(transcript.textContent, /Not a chapter|Private notes|Video body|0:12|0:24/);
    const spans = transcript.querySelectorAll('.arbor-watch-text');
    const range = f.document.createRange();
    range.selectNodeContents(spans[1]);
    f.document.getSelection().addRange(range);
    transcript.dispatchEvent(new f.document.defaultView.Event('mouseup'));
    view.keepClipping();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(f.calls.clippingParts, [{ index: 2, from: 0, to: 15 }]);
    assert.equal(
      f.bytes(),
      source,
      'rendering and clipping projection do not rewrite source bytes',
    );
    assert.throws(
      () =>
        transcriptClipping(source, [
          { index: 1, from: 0, to: 14 },
          { index: 2, from: 0, to: 15 },
        ]),
      /continuous|adjacent|unsupported/i,
      'chapter boundaries stay uncapturable through the existing source service',
    );
  });
}

for (const [heading, prefix] of [
  ['## Transcript', ''],
  ['## **Transcript**', ''],
  ['## Transcript', '\n```markdown\n## Transcript\n\nExample only.\n```\n'],
])
  test(
    'saved ' +
      heading +
      ' excludes descriptions, code examples and notes while clipping retains original indices: ' +
      !!prefix,
    async () => {
      setOnline(false);
      const f = fixture();
      setOnline(false);
      f.setBytes(
        f.bytes() +
          prefix +
          '\n' +
          heading +
          '\n\n0:12 · Actual caption paragraph.\n\n## Notes\n\nThis is not transcript content.\n',
      );
      const leaf = {
        app: f.app,
        contentEl: f.document.createElement('div'),
        async setViewState(state) {
          this.view = f.factories.get(state.type)(this);
        },
      };
      f.document.body.append(leaf.contentEl);
      await f.host.route(leaf, f.file, () => true);
      await leaf.view.onOpen();
      await leaf.view.setState({ file: f.file.path }, {});
      const transcript = leaf.contentEl.querySelector('.arbor-watch-transcript');
      assert.match(transcript.textContent, /Actual caption paragraph/u);
      assert.doesNotMatch(
        transcript.textContent,
        /0:12/u,
        'timestamps stay in source metadata, not visible transcript prose',
      );
      assert.doesNotMatch(transcript.textContent, /Video body|not transcript content/u);
      const node = transcript.querySelector('.arbor-watch-text').firstChild;
      const range = f.document.createRange();
      range.selectNodeContents(node);
      f.document.getSelection().addRange(range);
      transcript.dispatchEvent(new f.document.defaultView.Event('mouseup'));
      f.document.querySelector('.view-actions [aria-label="Keep clipping"]').click();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(f.calls.clippingParts[0].index, 1);
      await leaf.view.onClose();
    },
  );
test('chapter labels remain inert and their source boundaries still reject cross-heading clipping', async (t) => {
  setOnline(false);
  const f = fixture();
  const source =
    f.bytes() +
    '\n## Transcript\n\n0:12 · First caption.\n\n### [*Chapter*](https://example.com) `&amp;` &amp; <img src=x>\n\n0:24 · Second caption.\n\n## Notes\n';
  f.setBytes(source);
  f.app.workspace.activeLeaf = null;
  const view = f.factories.get(watchViewType)(f.leaf);
  f.leaf.view = view;
  t.after(() => view.onClose());
  await view.onOpen();
  await view.setState({ file: f.file.path }, {});
  const transcript = f.leaf.contentEl.querySelector('.arbor-watch-transcript');
  const heading = transcript.querySelector('.arbor-watch-heading');
  assert.equal(heading.textContent, 'Chapter &amp; &');
  assert.equal(heading.querySelector('a, img, code, button, [tabindex]'), null);
  const paragraphs = transcript.querySelectorAll('.arbor-watch-text');
  const range = f.document.createRange();
  range.setStart(paragraphs[0].firstChild, 0);
  range.setEnd(paragraphs[1].firstChild, 15);
  f.document.getSelection().addRange(range);
  transcript.dispatchEvent(new f.document.defaultView.Event('mouseup'));
  assert.equal(f.document.querySelector('[aria-label="Keep clipping"]').hidden, true);
  view.keepClipping();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls.clippingParts, undefined);
  assert.throws(
    () =>
      transcriptClipping(source, [
        { index: 1, from: 0, to: 14 },
        { index: 2, from: 0, to: 15 },
      ]),
    /continuous|adjacent|unsupported/i,
  );
  assert.equal(f.bytes(), source);
});

test('an empty saved Transcript section explains conservative Markdown recovery instead of a blank pane', async () => {
  setOnline(false);
  const f = fixture();
  f.setBytes(f.bytes() + '\n## Transcript\n');
  f.app.workspace.activeLeaf = null;
  const view = f.factories.get(watchViewType)(f.leaf);
  f.leaf.view = view;
  await view.onOpen();
  await view.setState({ file: f.file.path }, {});
  assert.match(
    f.leaf.contentEl.querySelector('.arbor-watch-transcript').textContent,
    /empty.*Open Markdown/iu,
  );
  assert.ok(
    [...f.leaf.contentEl.querySelectorAll('button')].some(
      (button) => button.textContent === 'Reload source',
    ),
  );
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
