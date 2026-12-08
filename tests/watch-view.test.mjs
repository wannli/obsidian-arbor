import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { bundleTest } from './support/bundle.mjs';
import { sameWatchFixture } from '../scripts/support/watch-fixture.mjs';
import { documentFixture, Notice, TFile } from './support/queue-host.mjs';
const host = new URL('./support/queue-host.mjs', import.meta.url).href;
const {
  WatchView,
  WatchPlayer,
  watchViewType,
  decorateClippingParagraph,
  transcriptParagraphs,
  BaseItemView,
} = await bundleTest(
  "export {WatchView,watchViewType} from './src/watch/view.ts'; export {WatchPlayer} from './src/watch/player.ts'; export {decorateClippingParagraph} from './src/marking/highlights/preview.ts'; export {transcriptParagraphs} from './src/marking/transcript-selection.ts'; export {ItemView as BaseItemView} from 'obsidian';",
  { obsidian: `export {ItemView,TFile,Notice} from '${host}';` },
);
const css = await readFile(new URL('../src/watch/view.css', import.meta.url), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));
function setup({ active = true } = {}) {
  const document = documentFixture(
    '<section id="watch-pane"><div class="view-header-title">Watch</div><div id="content"></div></section><section id="other-pane"><div class="view-header-title">Other pane</div></section>',
  );
  const proto = document.defaultView.HTMLElement.prototype;
  proto.createSpan = function (opts = {}) {
    return this.createEl('span', opts);
  };
  proto.scrollIntoView = function () {};
  const contentEl = document.querySelector('#content');
  const file = new TFile('Video.md');
  const files = new Map([[file.path, file]]);
  const app = { vault: { getAbstractFileByPath: (path) => files.get(path) ?? null } };
  const leaf = { app, contentEl };
  const workspaceEvents = {};
  app.workspace = {
    activeLeaf: active ? leaf : null,
    on(event, callback) {
      workspaceEvents[event] = callback;
      return {};
    },
  };
  const calls = [];
  const snapshots = new Map();
  let callbacks;
  const services = {
    async read(f) {
      calls.push(['read', f.path]);
      return {
        snapshot: snapshots.get(f.path) ?? `source-${f.path}`,
        title: 'A video',
        destination: {
          kind: 'video',
          url: 'https://youtube.com/watch?v=abcdefghijk',
          videoId: 'abcdefghijk',
          seconds: 0,
        },
        seconds: 12,
        segments: [{ text: 'Transcript words here.', lineStart: 1, lineEnd: 1, seconds: 4 }],
      };
    },
    async save(f, snapshot, patch) {
      calls.push(['save', f.path, snapshot, patch]);
      snapshots.set(f.path, 'saved');
      return 'saved';
    },
    canClip() {
      return true;
    },
    async clip(f, snapshot, parts, seconds) {
      calls.push(['clip', f.path, snapshot, parts, seconds]);
      snapshots.set(f.path, 'clipped');
      return { snapshot: 'clipped', message: 'Clipped.' };
    },
    async back() {
      calls.push(['back']);
    },
    async markdown(f) {
      calls.push(['markdown', f.path]);
    },
    async done(f) {
      calls.push(['done', f.path]);
      return 'Done.';
    },
    player(container, id, cb) {
      callbacks = cb;
      calls.push(['player', id]);
      return {
        async load(s) {
          calls.push(['load', s]);
        },
        seek(s) {
          calls.push(['seek', s]);
        },
        pause() {
          calls.push(['pause']);
        },
        currentTime() {
          return 8;
        },
        observeTime() {
          return 8;
        },
        destroy() {
          calls.push(['destroy']);
        },
      };
    },
  };
  const view = new WatchView(leaf, services);
  leaf.view = view;
  view.containerEl = document.querySelector('#watch-pane');
  return {
    document,
    contentEl,
    file,
    files,
    calls,
    services,
    get transcript() {
      return contentEl.querySelector('.arbor-watch-transcript');
    },
    activate() {
      app.workspace.activeLeaf = leaf;
      workspaceEvents['active-leaf-change']?.(leaf);
    },
    deactivate() {
      app.workspace.activeLeaf = null;
      workspaceEvents['active-leaf-change']?.(null);
    },
    get callbacks() {
      return callbacks;
    },
    view,
  };
}
test('background cache metadata adoption preserves the player, transcript DOM and live selection even when local media arrives', async () => {
  const f = setup();
  const baseRead = f.services.read;
  let currentSnapshot = '---\nkind: article\n---\nBody\n';
  let localVideoUrl;
  let lineStart = 2;
  f.services.read = async (file) => ({
    ...(await baseRead(file)),
    snapshot: currentSnapshot,
    localVideoUrl,
    segments: [
      { text: 'Transcript words here.', lineStart, lineEnd: lineStart, seconds: 4, sourceIndex: 0 },
    ],
  });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const transcript = f.transcript;
  const paragraph = transcript.querySelector('.arbor-watch-paragraph');
  const text = paragraph.querySelector('.arbor-watch-text').firstChild;
  const range = f.document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, 10);
  f.document.getSelection().addRange(range);
  f.view.captureSelection();
  const selectionBefore = f.document.getSelection().toString();
  const destroyCount = f.calls.filter(([name]) => name === 'destroy').length;
  const seekCount = f.calls.filter(([name]) => name === 'seek').length;
  currentSnapshot = currentSnapshot.replace(
    'kind: article',
    'kind: article\nvideo_cache_status: cached',
  );
  localVideoUrl = 'app://local/video.mp4';
  lineStart = 5;
  await f.view.refreshIfChanged({ cacheMetadataOnly: true });
  assert.equal(f.view.snapshot, currentSnapshot);
  assert.equal(f.view.doc.segments[0].lineStart, 5, 'adopt latest source line coordinates');
  assert.equal(f.transcript, transcript);
  assert.equal(transcript.querySelector('.arbor-watch-paragraph'), paragraph);
  assert.equal(f.document.getSelection().toString(), selectionBefore);
  assert.equal(f.calls.filter(([name]) => name === 'destroy').length, destroyCount);
  assert.equal(f.calls.filter(([name]) => name === 'seek').length, seekCount);
  localVideoUrl = 'app://local/video-replaced.mp4';
  await f.view.refreshIfChanged({ cacheMetadataOnly: true });
  assert.equal(f.view.doc.localVideoUrl, 'app://local/video-replaced.mp4');
  assert.equal(
    f.transcript,
    transcript,
    'resource-only background adoption also avoids a DOM rebuild',
  );
  assert.equal(f.calls.filter(([name]) => name === 'destroy').length, destroyCount);
  await f.view.onClose();
});

test('background cache refresh ignores foreign body or frontmatter changes without reloading', async () => {
  for (const change of [
    (snapshot) => snapshot.replace('Body', 'Foreign body'),
    (snapshot) => snapshot.replace('kind: article', 'kind: clipping'),
  ]) {
    const f = setup();
    const baseRead = f.services.read;
    let currentSnapshot = '---\nkind: article\n---\nBody\n';
    f.services.read = async (file) => ({ ...(await baseRead(file)), snapshot: currentSnapshot });
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    const originalDoc = f.view.doc;
    const destroys = f.calls.filter(([name]) => name === 'destroy').length;
    currentSnapshot = change(
      currentSnapshot.replace('kind: article', 'kind: article\nvideo_cache_status: failed'),
    );
    await f.view.refreshIfChanged({ cacheMetadataOnly: true });
    assert.equal(f.view.snapshot, originalDoc.snapshot);
    assert.equal(f.view.doc, originalDoc);
    assert.equal(f.calls.filter(([name]) => name === 'destroy').length, destroys);
    await f.view.onClose();
  }
});

test('Keep clipping rereads cache-only metadata and recaptures the live text selection against fresh line coordinates', async () => {
  const f = setup();
  const baseRead = f.services.read;
  let currentSnapshot = '---\nkind: article\n---\nBody\n';
  let lineStart = 2;
  f.services.read = async (file) => ({
    ...(await baseRead(file)),
    snapshot: currentSnapshot,
    segments: [
      { text: 'A 😀 words here.', lineStart, lineEnd: lineStart, seconds: 4, sourceIndex: 7 },
    ],
  });
  let clipping;
  f.services.clip = async (file, snapshot, parts, seconds) => {
    clipping = { file, snapshot, parts, seconds };
    currentSnapshot = 'clipped';
    return { snapshot: currentSnapshot, message: 'Clipped.' };
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const span = f.transcript.querySelector('.arbor-watch-text');
  const range = f.document.createRange();
  range.setStart(span.firstChild, 0);
  range.setEnd(span.firstChild, 10);
  f.document.getSelection().addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  currentSnapshot = currentSnapshot.replace(
    'kind: article',
    'kind: article\nvideo_cache_status: downloading',
  );
  const expectedSnapshot = currentSnapshot;
  lineStart = 6;
  f.view.keepClipping();
  await tick();
  await tick();
  assert.equal(clipping.snapshot, expectedSnapshot);
  assert.equal(clipping.file, f.file);
  assert.deepEqual(clipping.parts, [{ index: 7, from: 0, to: 10 }]);
  await f.view.onClose();
});

test('Keep clipping cancels if a delayed cache-only reread sees identical words selected at another source index', async () => {
  const f = setup();
  const originalRead = f.services.read;
  let snapshot = '---\nkind: article\n---\nBody\n';
  const segments = [
    { text: 'Repeat words.', lineStart: 3, lineEnd: 3, seconds: 4, sourceIndex: 10 },
    { text: 'Repeat words.', lineStart: 5, lineEnd: 5, seconds: 8, sourceIndex: 20 },
  ];
  let reads = 0;
  let releaseRead;
  let beginRead;
  const readStarted = new Promise((resolve) => (beginRead = resolve));
  const holdRead = new Promise((resolve) => (releaseRead = resolve));
  f.services.read = async (file) => {
    reads++;
    if (reads === 2) {
      beginRead();
      await holdRead;
    }
    return { ...(await originalRead(file)), snapshot, segments };
  };
  f.services.canClip = () => true;
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const paragraphs = f.transcript.querySelectorAll('.arbor-watch-text');
  const select = (span) => {
    const range = f.document.createRange();
    range.setStart(span.firstChild, 0);
    range.setEnd(span.firstChild, 'Repeat'.length);
    const selection = f.document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  };
  select(paragraphs[0]);
  f.view.keepClipping();
  await readStarted;
  select(paragraphs[1]);
  snapshot = snapshot.replace('kind: article', 'kind: article\nvideo_cache_status: cached');
  releaseRead();
  await tick();
  await tick();
  assert.equal(
    f.calls.some(([name]) => name === 'clip'),
    false,
  );
  assert.match(
    f.contentEl.querySelector('[role="alert"]')?.textContent ?? '',
    /selected passage changed/u,
  );
  await f.view.onClose();
});

test('Watch cache action hides unsupported sources and disables while busy, trashed, or closed', async () => {
  const f = setup();
  f.services.cache = async () => {};
  await f.view.onOpen();
  const action =
    f.headerActions?.find?.((item) => item.dataset.watchCacheAction === 'true') ??
    f.contentEl.ownerDocument.querySelector('[data-watch-cache-action="true"]');
  assert.ok(action);
  assert.equal(action.hidden, true, 'before a video document is loaded');
  await f.view.setState({ file: f.file.path }, {});
  assert.equal(action.hidden, false);
  f.services.cache = async () => {
    throw new Error('Cache request failed.');
  };
  action.click();
  await tick();
  assert.match(
    f.contentEl.querySelector('[role="alert"]')?.textContent ?? '',
    /Cache request failed/u,
  );
  f.view.busy = true;
  f.view.renderInspectionControls();
  assert.equal(action.disabled, true);
  f.view.busy = false;
  f.view.trashGeneration = f.view.generation;
  f.view.renderInspectionControls();
  assert.equal(action.disabled, true);
  f.view.trashGeneration = undefined;
  f.view.closed = true;
  f.view.renderInspectionControls();
  assert.equal(action.disabled, true);
  await f.view.onClose();

  const unsupported = setup();
  unsupported.services.cache = async () => {};
  const read = unsupported.services.read;
  unsupported.services.read = async (file) => ({
    ...(await read(file)),
    destination: { kind: 'playlist', url: 'https://youtube.com/playlist?list=PL123' },
  });
  await unsupported.view.onOpen();
  await unsupported.view.setState({ file: unsupported.file.path }, {});
  const unsupportedAction = unsupported.document.querySelector('[data-watch-cache-action="true"]');
  assert.equal(unsupportedAction.hidden, true, 'non-video source');
  await unsupported.view.onClose();
});

function trashKey(f, options = {}, target = f.document.body) {
  const event = new f.document.defaultView.KeyboardEvent('keydown', {
    key: 'x',
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event;
}

test('active Watch x flushes progress before guarded safe Trash without marking Done or adding a header action', async () => {
  const f = setup();
  f.services.trash = async (file, current) => {
    assert.equal(file, f.file);
    assert.equal(current(), true);
    f.calls.push(['trash', file.path]);
    return { outcome: 'deleted', path: file.path };
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  f.callbacks.time(20);
  const event = trashKey(f, {}, f.transcript.querySelector('.arbor-watch-text'));
  await tick();
  assert.equal(event.defaultPrevented, true);
  const saved = f.calls.findIndex((call) => call[0] === 'save');
  const trashed = f.calls.findIndex((call) => call[0] === 'trash');
  assert.ok(saved >= 0 && trashed > saved, 'progress is confirmed before the safe service runs');
  assert.equal(f.calls.filter((call) => call[0] === 'trash').length, 1);
  assert.equal(
    f.calls.some((call) => call[0] === 'done'),
    false,
  );
  assert.equal(f.document.querySelector('[aria-label="Trash"]'), null);
  await f.view.onClose();
});

for (const guard of [
  'typing',
  'focused typing',
  'button',
  'video',
  'focused video',
  'iframe',
  'modal',
  'menu',
  'selection',
  'inactive',
  'replaced view',
  'repeat',
  'ctrl',
  'meta',
  'alt',
  'shift',
  'composing',
  'prevented',
  'missing port',
  'closed',
]) {
  test(`Watch x ignores unsafe input: ${guard}`, async (t) => {
    const f = setup();
    t.after(() => f.view.onClose());
    let trashes = 0;
    f.services.trash = async (file) => {
      trashes++;
      return { outcome: 'deleted', path: file.path };
    };
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    let target = f.document;
    const options = {};
    if (guard === 'typing' || guard === 'focused typing') {
      const input = f.contentEl.createEl('textarea');
      input.focus();
      if (guard === 'typing') target = input;
    }
    if (guard === 'button') target = f.contentEl.createEl('button');
    if (['video', 'focused video', 'iframe'].includes(guard)) {
      const media = f.contentEl
        .querySelector('.arbor-watch-player')
        .createEl(guard === 'iframe' ? 'iframe' : 'video');
      media.tabIndex = 0;
      if (guard === 'focused video') media.focus();
      else target = media;
    }
    if (guard === 'modal' || guard === 'menu')
      f.document.body.createDiv({ cls: guard === 'modal' ? 'modal-container' : 'menu' });
    if (guard === 'selection') {
      const range = f.document.createRange();
      range.selectNodeContents(f.transcript.querySelector('.arbor-watch-text'));
      f.document.getSelection().addRange(range);
    }
    if (guard === 'inactive') f.deactivate();
    if (guard === 'replaced view') f.view.leaf.view = {};
    if (guard === 'repeat') options.repeat = true;
    if (['ctrl', 'meta', 'alt', 'shift'].includes(guard)) options[`${guard}Key`] = true;
    if (guard === 'composing') options.isComposing = true;
    if (guard === 'prevented')
      f.document.addEventListener('keydown', (event) => event.preventDefault(), { capture: true });
    if (guard === 'missing port') delete f.services.trash;
    if (guard === 'closed') await f.view.onClose();
    const event = trashKey(f, options, target);
    await tick();
    assert.equal(trashes, 0);
    if (guard !== 'prevented') assert.equal(event.defaultPrevented, false);
  });
}

for (const loss of [
  'inactive',
  'focus changed',
  'view replaced',
  'file replaced',
  'renamed',
  'source switched',
  'closed',
  'save failed',
]) {
  test(`Watch x cancels before safe Trash when ownership changes during progress flush: ${loss}`, async (t) => {
    const f = setup();
    t.after(() => f.view.onClose());
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const save = f.services.save;
    f.services.save = async (...args) => {
      await gate;
      if (loss === 'save failed') throw new Error('Write not confirmed');
      return save(...args);
    };
    let trashes = 0;
    f.services.trash = async (file) => {
      trashes++;
      return { outcome: 'deleted', path: file.path };
    };
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    f.callbacks.time(20);
    trashKey(f);
    await tick();
    assert.equal(trashes, 0, 'Trash waits for the queued save');
    let transition;
    if (loss === 'inactive') f.deactivate();
    if (loss === 'focus changed') {
      const foreign = f.document.querySelector('#other-pane');
      foreign.tabIndex = 0;
      foreign.focus();
    }
    if (loss === 'view replaced') f.view.leaf.view = {};
    if (loss === 'file replaced') f.files.set(f.file.path, new TFile(f.file.path));
    if (loss === 'renamed') f.file.path = 'Renamed.md';
    if (loss === 'source switched') {
      f.files.set('Other.md', new TFile('Other.md'));
      transition = f.view.setState({ file: 'Other.md' }, {});
    }
    if (loss === 'closed') transition = f.view.onClose();
    release();
    await transition;
    await tick();
    assert.equal(trashes, 0);
    if (loss === 'save failed') assert.match(f.contentEl.textContent, /Save not confirmed/);
  });
}

test('Watch x does not overlap a pending Trash, and stale completion cannot clear newer busy state', async (t) => {
  const f = setup();
  t.after(() => f.view.onClose());
  const pending = [];
  f.services.trash = (file, current) =>
    new Promise((resolve) => {
      pending.push({ file, current, resolve });
    });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  trashKey(f);
  await tick();
  trashKey(f);
  await tick();
  assert.equal(pending.length, 1);
  f.files.set('Other.md', new TFile('Other.md'));
  await f.view.setState({ file: 'Other.md' }, {});
  trashKey(f);
  await tick();
  assert.equal(pending.length, 2, 'a new source has an independent busy generation');
  assert.equal(pending[0].current(), false);
  pending[0].resolve({ outcome: 'blocked', path: f.file.path, message: 'Stale failure' });
  await tick();
  trashKey(f);
  await tick();
  assert.equal(pending.length, 2, 'old cleanup cannot unlock the new pending request');
  assert.doesNotMatch(f.contentEl.textContent, /Stale failure/);
  pending[1].resolve({
    outcome: 'blocked',
    path: 'Other.md',
    message: 'Inspect Trash before retrying.',
  });
  await tick();
  assert.match(f.contentEl.textContent, /Inspect Trash before retrying/);
});

for (const targetKind of ['foreign pane', 'sidebar link', 'body with sidebar focus', 'document']) {
  test(`Watch x never trashes the active video from ${targetKind} while workspace activeLeaf is stale`, async (t) => {
    const f = setup();
    t.after(() => f.view.onClose());
    let trashes = 0;
    f.services.trash = async (file) => {
      trashes++;
      return { outcome: 'deleted', path: file.path };
    };
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    const foreign =
      targetKind === 'foreign pane'
        ? f.document.querySelector('#other-pane')
        : f.document.body.createEl('a', { text: 'Selected sidebar entry', href: '#other' });
    foreign.tabIndex = 0;
    foreign.focus();
    assert.equal(f.view.app.workspace.activeLeaf, f.view.leaf);
    assert.equal(f.document.activeElement, foreign);
    const target =
      targetKind === 'document'
        ? f.document
        : targetKind === 'body with sidebar focus'
          ? f.document.body
          : foreign;
    trashKey(f, {}, target);
    await tick();
    assert.equal(trashes, 0, 'DOM focus ownership is required independently of Scope event order');
    assert.equal(f.files.get(f.file.path), f.file, 'the active video source remains untouched');
    assert.equal(f.view.file, f.file);
  });
}

test('Watch x cannot start while a clipping write is in flight', async (t) => {
  const f = setup();
  t.after(() => f.view.onClose());
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const clip = f.services.clip;
  f.services.clip = async (...args) => {
    await gate;
    return clip(...args);
  };
  let trashes = 0;
  f.services.trash = async (file) => {
    trashes++;
    return { outcome: 'deleted', path: file.path };
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const range = f.document.createRange();
  range.selectNodeContents(f.transcript.querySelector('.arbor-watch-text'));
  f.document.getSelection().addRange(range);
  f.view.keepClipping();
  await tick();
  f.document.getSelection().removeAllRanges();
  const event = trashKey(f);
  await tick();
  assert.equal(trashes, 0);
  assert.equal(event.defaultPrevented, false);
  release();
  await tick();
});

for (const outcome of ['blocked', 'protected', 'throws']) {
  test(`Watch x reports its safe port's ${outcome} result once without automatic retry or Done`, async (t) => {
    const f = setup();
    t.after(() => f.view.onClose());
    let calls = 0;
    f.services.trash = async (file) => {
      calls++;
      if (outcome === 'throws') throw new Error('Deletion was not confirmed; inspect Trash.');
      return { outcome, path: file.path, message: 'Inspect the note before retrying.' };
    };
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    trashKey(f);
    await tick();
    await tick();
    assert.equal(calls, 1);
    assert.match(f.contentEl.querySelector('.arbor-watch-status').textContent, /inspect/i);
    assert.equal(
      f.calls.some((call) => call[0] === 'done'),
      false,
    );
  });
}

test('Watch x remains guarded after same-source rendering and source replacement', async (t) => {
  const f = setup();
  t.after(() => f.view.onClose());
  const trashed = [];
  f.services.trash = async (file) => {
    trashed.push(file.path);
    return { outcome: 'blocked', path: file.path, message: 'Blocked safely.' };
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  f.document.querySelector('[aria-label="Done"]').click();
  await tick();
  await tick();
  trashKey(f);
  await tick();
  f.files.set('Other.md', new TFile('Other.md'));
  await f.view.setState({ file: 'Other.md' }, {});
  trashKey(f);
  await tick();
  assert.deepEqual(
    trashed,
    ['Video.md', 'Other.md'],
    'one listener survives each render lifecycle',
  );
});

test('explicit Watch selection resumes a paused local player without reload/seek; fresh sources autoplay only once', async (t) => {
  const f = setup();
  t.after(() => f.view.onClose());
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    localVideoUrl: 'app://local/cached.mp4',
  });
  delete f.services.player;
  const media = f.document.defaultView.HTMLMediaElement.prototype;
  let paused = true,
    plays = 0,
    loads = 0;
  Object.defineProperty(media, 'paused', { configurable: true, get: () => paused });
  media.load = () => loads++;
  media.pause = function () {
    paused = true;
    this.dispatchEvent(new f.document.defaultView.Event('pause'));
  };
  media.play = function () {
    plays++;
    paused = false;
    this.dispatchEvent(new f.document.defaultView.Event('playing'));
    return Promise.resolve();
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const video = f.contentEl.querySelector('video');
  f.view.requestPlayback();
  assert.equal(plays, 0, 'loading metadata retains the one existing autoplay path');
  video.dispatchEvent(new f.document.defaultView.Event('loadedmetadata'));
  await tick();
  assert.equal(plays, 1);
  video.currentTime = 26;
  video.pause();
  f.deactivate();
  f.activate();
  assert.equal(plays, 1, 'passive refocus preserves intentional pause');
  f.view.requestPlayback();
  assert.equal(plays, 2, 'explicit selection is new playback intent');
  assert.equal(video.currentTime, 26);
  assert.equal(loads, 1);
  f.view.requestPlayback();
  assert.equal(plays, 2, 'already playing is not replayed');
  f.files.set('Other.md', new TFile('Other.md'));
  await f.view.setState({ file: 'Other.md' }, {});
  const next = f.contentEl.querySelector('video');
  assert.notEqual(next, video);
  f.view.requestPlayback();
  assert.equal(plays, 2);
  next.dispatchEvent(new f.document.defaultView.Event('loadedmetadata'));
  await tick();
  f.view.requestPlayback();
  assert.equal(plays, 3, 'switching sources uses one fresh metadata autoplay');
});

test('explicit playback requests coalesce until a state/error callback and preserve a rejected Play prompt', async (t) => {
  const f = setup();
  t.after(() => f.view.onClose());
  const factory = f.services.player;
  let playing = false,
    plays = 0;
  f.services.player = (...args) => ({
    ...factory(...args),
    isPlaying: () => playing,
    play: () => plays++,
  });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  await tick();
  f.view.requestPlayback();
  f.view.requestPlayback();
  assert.equal(plays, 1);
  f.callbacks.error('Tap Play on the cached video to start playback.');
  f.view.requestPlayback();
  assert.equal(plays, 2, 'a new explicit selection may retry a rejected request');
  assert.match(f.contentEl.textContent, /Tap Play/);
  playing = true;
  f.callbacks.state('playing');
  f.view.requestPlayback();
  assert.equal(plays, 2);
  assert.doesNotMatch(f.contentEl.querySelector('.arbor-watch-status').textContent, /Tap Play/);
  f.deactivate();
  f.view.requestPlayback();
  assert.equal(plays, 2, 'inactive views cannot be started through the public request');
  await f.view.onClose();
  f.view.requestPlayback();
  assert.equal(plays, 2);
});

test('offline Watch uses the actual local player without an iframe or remote API and keeps resume/inspection separate', async () => {
  const f = setup();
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    localVideoUrl: 'app://local/cached.mp4',
  });
  delete f.services.player;
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
  const media = f.document.defaultView.HTMLMediaElement.prototype;
  let paused = true,
    playCalls = 0;
  Object.defineProperty(media, 'paused', { configurable: true, get: () => paused });
  media.load = () => {};
  media.pause = () => {
    paused = true;
  }; // Native state precedes its queued pause event.
  media.play = () => {
    paused = false;
    playCalls++;
    return Promise.resolve();
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const video = f.contentEl.querySelector('video');
  assert.ok(video);
  assert.equal(f.contentEl.querySelector('iframe'), null);
  assert.equal(f.document.querySelector('script'), null);
  video.dispatchEvent(new f.document.defaultView.Event('loadedmetadata'));
  await tick();
  assert.equal(video.currentTime, 12);
  assert.equal(f.view.playbackObservation().seconds, 12);
  assert.equal(
    f.calls.some((call) => call[0] === 'save'),
    false,
  );
  f.transcript.querySelector('.arbor-watch-paragraph').click();
  assert.equal(video.currentTime, 4);
  assert.equal(
    f.calls.some((call) => call[0] === 'save'),
    false,
    'inspection does not adopt progress',
  );
  video.dispatchEvent(new f.document.defaultView.Event('playing'));
  f.deactivate();
  video.dispatchEvent(new f.document.defaultView.Event('pause'));
  f.activate();
  assert.equal(playCalls, 2, 'actual local adapter resumes after its background pause');
  assert.equal(video.currentTime, 4, 'resume does not seek or adopt the inspected point');
  video.pause(); // Intentional native pause; its callback is still queued.
  f.deactivate();
  video.dispatchEvent(new f.document.defaultView.Event('pause'));
  f.activate();
  assert.equal(playCalls, 2, 'authoritative native pause survives a stale playing callback');
  await f.view.onClose();
  assert.equal(video.hasAttribute('src'), false);
});

test('reopening a selected Watch entry adopts a newly synced local source even when Markdown is unchanged', async () => {
  const f = setup();
  let localVideoUrl;
  const read = f.services.read;
  f.services.read = async (file) => ({ ...(await read(file)), localVideoUrl });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  await tick();
  assert.equal(f.calls.filter((call) => call[0] === 'player').length, 1);
  localVideoUrl = 'app://local/newly-synced.mp4';
  await f.view.refreshIfChanged();
  await tick();
  assert.equal(f.calls.filter((call) => call[0] === 'destroy').length, 1);
  assert.equal(f.calls.filter((call) => call[0] === 'player').length, 2);
  await f.view.refreshIfChanged();
  assert.equal(
    f.calls.filter((call) => call[0] === 'player').length,
    2,
    'unchanged cache does not restart',
  );
  await f.view.onClose();
});

test('a Done readback cannot hide a newly synced source from the next Watch reselect', async () => {
  const f = setup();
  let localVideoUrl;
  const read = f.services.read;
  f.services.read = async (file) => ({ ...(await read(file)), localVideoUrl });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  await tick();
  localVideoUrl = 'app://local/synced-during-done.mp4';
  f.view.containerEl.querySelector('[aria-label="Done"]').click();
  await tick();
  await tick();
  assert.equal(f.calls.filter((call) => call[0] === 'player').length, 1);
  await f.view.refreshIfChanged();
  await tick();
  assert.equal(
    f.calls.filter((call) => call[0] === 'player').length,
    2,
    'compare against initialized playback, not a fresh unrelated readback',
  );
  await f.view.onClose();
});

test('returning to a background-paused Watch player resumes exactly once, preserving an intentional pause', async () => {
  const f = setup();
  const factory = f.services.player;
  f.services.player = (...args) => {
    const player = factory(...args);
    return {
      ...player,
      play() {
        f.calls.push(['play']);
        args[2].state('playing');
      },
    };
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  await tick();
  f.callbacks.state('playing');
  f.deactivate();
  f.callbacks.state('paused');
  f.deactivate();
  f.activate();
  f.activate();
  assert.equal(f.calls.filter((call) => call[0] === 'play').length, 1);
  f.callbacks.state('paused');
  f.deactivate();
  f.activate();
  assert.equal(
    f.calls.filter((call) => call[0] === 'play').length,
    1,
    'a deliberate pause is not overridden',
  );
  assert.equal(
    f.calls.filter((call) => call[0] === 'player').length,
    1,
    'resume does not recreate the media or seek',
  );
  await f.view.onClose();
});

test('finishing playback never marks a video Done; only the explicit Done action does', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  await tick();
  f.callbacks.state('playing');
  f.callbacks.time(329.856);
  f.callbacks.state('ended');
  await tick();
  assert.equal(f.calls.filter((call) => call[0] === 'done').length, 0);
  f.view.containerEl.querySelector('[aria-label="Done"]').click();
  await tick();
  await tick();
  assert.equal(f.calls.filter((call) => call[0] === 'done').length, 1);
  await f.view.onClose();
});

test('dark-mode current passage uses a theme-accent background without a frame', () => {
  const rule = css.match(/\.theme-dark \.arbor-watch-paragraph\.is-active\s*\{([^}]+)\}/u)?.[1];
  assert.ok(rule);
  assert.match(rule, /background-color:.*color-mix.*--interactive-accent/u);
  assert.doesNotMatch(rule, /(?:border|outline|box-shadow|border-radius)\s*:/u);
});

test('current-passage padding is reserved for every paragraph without moving text when cues change', () => {
  const base = css.match(/\.arbor-watch-paragraph\s*\{([^}]+)\}/u)?.[1];
  assert.match(base, /padding:\s*0\.25rem\s+0\.4rem/u);
  assert.match(base, /margin:\s*0\s+-0\.4rem\s+1rem/u);
  for (const active of css.matchAll(/\.arbor-watch-paragraph\.is-active\s*\{([^}]+)\}/gu))
    assert.doesNotMatch(active[1], /(?:padding|margin|border|outline|box-shadow)\s*:/u);
});

function activeCueFixture(options) {
  const f = setup(options);
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    segments: [
      { text: 'First paragraph.', seconds: 4, lineStart: 1, lineEnd: 1 },
      { text: 'Middle paragraph.', seconds: 10, lineStart: 2, lineEnd: 2 },
      { text: 'Untimed prose.', lineStart: 3, lineEnd: 3 },
      { text: 'Final paragraph.', seconds: 20, lineStart: 4, lineEnd: 4 },
    ],
  });
  return f;
}
function assertActiveCue(f, index) {
  const paragraphs = [...f.transcript.querySelectorAll('.arbor-watch-paragraph')];
  assert.deepEqual(
    paragraphs.filter((p) => p.classList.contains('is-active')).map((p) => Number(p.dataset.index)),
    index === undefined ? [] : [index],
  );
  assert.deepEqual(
    paragraphs
      .filter((p) => p.getAttribute('aria-current') === 'true')
      .map((p) => Number(p.dataset.index)),
    index === undefined ? [] : [index],
  );
  for (const paragraph of paragraphs)
    if (Number(paragraph.dataset.index) !== index)
      assert.equal(paragraph.hasAttribute('aria-current'), false);
}

for (const fileAfterDetach of ['retained', 'cleared', 'rebound']) {
  test(`live cleanup composes actual WatchView.onClose retaining its pinned file, with framework file ${fileAfterDetach} after detach`, async () => {
    const f = setup({ active: false });
    const stamp = 'owned-test';
    const bytes = `---\nplayback_seconds: 12\nwatch_probe: ${stamp}\n---\n\n## Transcript\n\n0:04 · Transcript words here.\n`;
    const read = f.services.read;
    f.services.read = async (file) => ({ ...(await read(file)), snapshot: bytes });
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    const app = f.view.app;
    const leaf = f.view.leaf;
    leaf.view = f.view;
    const originalLeaf = {
      view: { getViewType: () => 'arbor-youtube-watch', getState: () => ({ file: 'Sam.md' }) },
    };
    const leaves = [originalLeaf, leaf];
    app.workspace.activeLeaf = leaf;
    app.workspace.iterateAllLeaves = (callback) => leaves.forEach(callback);
    const events = [];
    app.workspace.setActiveLeaf = (target, options) => {
      assert.equal(
        target,
        originalLeaf,
        'deferred original membership, not mounted DOM, permits restore',
      );
      assert.deepEqual(options, { focus: false });
      app.workspace.activeLeaf = target;
      events.push('restore');
    };
    const close = f.view.onClose.bind(f.view);
    f.view.onClose = async () => {
      await close(); // Exercise the actual WatchView, not a file=null cleanup double.
      assert.equal(f.view.file, f.file);
      assert.equal(f.view.getState().file, f.file.path);
      events.push('close');
    };
    leaf.detach = () => {
      assert.equal(f.view.file, f.file, 'before-detach ownership still pins the original file');
      leaves.splice(leaves.indexOf(leaf), 1);
      leaf.view = null; // Detached leaves need not retain their previous view.
      if (fileAfterDetach === 'cleared') f.view.file = null;
      if (fileAfterDetach === 'rebound') f.view.file = new TFile('Human navigation.md');
      events.push('detach');
    };
    app.vault.read = async (file) => {
      assert.equal(file, f.file);
      return bytes;
    };
    app.vault.delete = async (file) => {
      assert.equal(file, f.file);
      f.files.delete(file.path);
      events.push('delete');
    };
    const window = {
      __arborWatchLiveProbe: {
        stamp,
        path: f.file.path,
        file: f.file,
        leaf,
        watchView: f.view,
        originalLeaf,
        verified: true,
        verifiedSnapshot: bytes,
      },
    };
    const host = {
      evaluate: (expression) => new Function('app', 'window', `return ${expression};`)(app, window),
      save: async (name, source) => {
        assert.equal(name, `watch-live-${stamp}-source.md`);
        assert.equal(source, bytes);
        events.push('evidence');
      },
    };
    // Compile only the actual cleanup block; never import/run the live-host entrypoint.
    const script = await readFile(
      new URL('../scripts/check-watch-live-host.mjs', import.meta.url),
      'utf8',
    );
    const start = script.indexOf('const cleanupGuards = ');
    const end = script.indexOf('\ntry {\n  result = await host.evaluate', start);
    assert.ok(start >= 0 && end > start);
    const cleanup = new Function(
      'host',
      'assert',
      'sameWatchFixture',
      'stamp',
      'fixturePath',
      'result',
      `${script.slice(start, end)}\nreturn cleanupFixture();`,
    );
    const completion = cleanup(host, assert, sameWatchFixture, stamp, f.file.path, {});
    if (fileAfterDetach === 'rebound') {
      await assert.rejects(completion, /Fixture changed before deletion/u);
      assert.deepEqual(events, ['evidence', 'close', 'detach', 'restore']);
      assert.equal(window.__arborWatchLiveProbe.cleanupPhase, 'detached');
      assert.equal(
        f.files.has(f.file.path),
        true,
        'an unexpected file binding retains the fixture and probe',
      );
    } else {
      assert.equal(await completion, true);
      assert.deepEqual(events, ['evidence', 'close', 'detach', 'restore', 'delete']);
      assert.equal('__arborWatchLiveProbe' in window, false);
      assert.equal(f.files.has(f.file.path), false);
    }
    assert.equal(app.workspace.activeLeaf, originalLeaf);
    assert.equal(
      f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
      false,
    );
  });
}

test('playback observation returns only frozen copied values and the current owned active cue without actions', async () => {
  const f = activeCueFixture();
  const read = f.services.read;
  let document;
  f.services.read = async (file) => (document = await read(file));
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const before = f.calls.slice();
  const observation = f.view.playbackObservation();
  assert.deepEqual(observation, {
    ready: true,
    seconds: 8,
    activeCueSeconds: 10,
    cueStarts: [4, 10, 20],
  });
  assert.equal(Object.isFrozen(observation), true);
  assert.equal(Object.isFrozen(observation.cueStarts), true);
  assert.throws(() => {
    observation.seconds = 99;
  }, TypeError);
  assert.throws(() => observation.cueStarts.push(99), TypeError);
  assertActiveCue(f, 1); // Observation must not adopt the earlier SDK time or seek/follow it.
  assert.deepEqual(f.calls, before);
  document.segments[0].seconds = 5;
  assert.deepEqual(
    observation.cueStarts,
    [4, 10, 20],
    'later input changes cannot mutate a snapshot',
  );
  assert.deepEqual(f.view.playbackObservation().cueStarts, [5, 10, 20]);
  f.callbacks.time(23);
  assert.equal(f.view.playbackObservation().activeCueSeconds, 20);
  f.callbacks.time(0);
  assert.equal(f.view.playbackObservation().activeCueSeconds, undefined);
  const closing = f.view.onClose();
  assert.equal(f.view.playbackObservation(), undefined);
  await closing;
  assert.equal(f.view.playbackObservation(), undefined);
});

test('playback observation never queries the SDK during loading and reports finite actual time only after readiness', async () => {
  const f = activeCueFixture();
  const player = f.services.player;
  let release,
    queries = 0,
    normalQueries = 0,
    ready = false;
  f.services.player = (...args) => ({
    ...player(...args),
    load: () =>
      new Promise((resolve) => {
        release = () => {
          ready = true;
          resolve();
        };
      }),
    currentTime() {
      normalQueries++;
      throw new Error('Normal reporting getter must not be used by observation');
    },
    observeTime() {
      queries++;
      if (!ready) throw new Error('SDK getter unavailable before ready');
      return 37;
    },
  });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const before = f.calls.slice();
  assert.deepEqual(f.view.playbackObservation(), {
    ready: false,
    seconds: undefined,
    activeCueSeconds: 10,
    cueStarts: [4, 10, 20],
  });
  assert.equal(queries, 0);
  assert.deepEqual(f.calls, before);
  release();
  await tick();
  const observation = f.view.playbackObservation();
  assert.equal(observation.ready, true);
  assert.equal(observation.seconds, 37);
  assert.equal(queries, 1);
  assert.equal(normalQueries, 0);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('playback observation treats absent, nonfinite or throwing SDK time as unready without UI or action side effects', async () => {
  const f = activeCueFixture();
  const player = f.services.player;
  let actual,
    throwing = false,
    normalQueries = 0;
  f.services.player = (...args) => ({
    ...player(...args),
    currentTime() {
      normalQueries++;
      throw new Error('Normal reporting getter must not be used by observation');
    },
    observeTime() {
      if (throwing) throw new Error('Unavailable SDK');
      return actual;
    },
  });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const before = f.calls.slice();
  const prose = f.contentEl.textContent;
  for (const value of [undefined, NaN, Infinity, -Infinity, 0, 12.5]) {
    actual = value;
    const observation = f.view.playbackObservation();
    const finite = value !== undefined && Number.isFinite(value);
    assert.equal(observation.ready, finite);
    assert.equal(
      observation.seconds,
      finite ? value : undefined,
      'no saved or inspected-time fallback is actual playback',
    );
    assert.equal(observation.activeCueSeconds, 10);
  }
  throwing = true;
  assert.equal(f.view.playbackObservation().ready, false);
  assert.equal(f.view.playbackObservation().seconds, undefined);
  assert.equal(f.contentEl.textContent, prose);
  assert.deepEqual(f.calls, before);
  assert.equal(normalQueries, 0);
  await f.view.onClose();
});

test('composed real WatchPlayer observation is passive on SDK failure while ordinary time queries still report feedback', async (t) => {
  const f = activeCueFixture();
  let wrapped,
    events,
    fail = false,
    normalQueries = 0,
    sdkQueries = 0;
  const errors = [];
  f.services.player = (container, id, callbacks) => {
    wrapped = new WatchPlayer(
      container,
      id,
      {
        ...callbacks,
        error(message) {
          errors.push(message);
          callbacks.error(message);
        },
      },
      {
        factory(_mount, _videoId, handlers) {
          events = handlers;
          return {
            getCurrentTime() {
              sdkQueries++;
              if (fail) throw new Error('Composed SDK read failed');
              return 13;
            },
            seekTo() {
              f.calls.push(['seek']);
            },
            pauseVideo() {},
            destroy() {},
          };
        },
      },
    );
    const reporting = wrapped.currentTime.bind(wrapped);
    wrapped.currentTime = () => {
      normalQueries++;
      return reporting();
    };
    return wrapped;
  };
  await f.view.onOpen();
  t.after(() => f.view.onClose());
  await f.view.setState({ file: f.file.path }, {});
  events.ready();
  await tick();
  const before = f.calls.slice();
  const html = f.contentEl.innerHTML;
  const status = f.contentEl.querySelector('.arbor-watch-status');
  const message = status.textContent;
  fail = true;
  const observation = f.view.playbackObservation();
  assert.equal(observation.ready, false);
  assert.equal(observation.seconds, undefined);
  assert.deepEqual(
    errors,
    [],
    'the real wrapper must not call the View error callback while observing',
  );
  assert.equal(normalQueries, 0, 'read-only observation never uses the normal reporting getter');
  assert.equal(sdkQueries, 1);
  assert.equal(f.contentEl.innerHTML, html);
  assert.deepEqual(f.calls, before);
  fail = false;
  assert.equal(f.view.playbackObservation().seconds, 13);
  assert.equal(normalQueries, 0);
  f.document.querySelector('.view-actions [aria-label="Done"]').click();
  await tick();
  await tick();
  assert.equal(
    status.textContent,
    message,
    'an ordinary render must not resurrect a playerMessage from the failed observation',
  );
  assert.deepEqual(errors, []);
  fail = true;
  const queriesBeforeReporting = normalQueries;
  assert.equal(wrapped.currentTime(), undefined);
  assert.equal(normalQueries, queriesBeforeReporting + 1);
  assert.equal(errors.length, 1);
  assert.match(status.textContent, /Could not read playback progress.*Composed SDK read failed/u);
  const feedback = status.textContent;
  fail = false;
  assert.equal(f.view.playbackObservation().seconds, 13);
  assert.equal(
    status.textContent,
    feedback,
    'a passive query must not clear ordinary playback feedback either',
  );
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
});

test('playback observation is absent before a current document, during close and after close, and does not load a player', async () => {
  const f = activeCueFixture({ active: false });
  assert.equal(f.view.playbackObservation(), undefined);
  await f.view.onOpen();
  assert.equal(f.view.playbackObservation(), undefined);
  const read = f.services.read;
  let release;
  f.services.read = async (file) => {
    const doc = await read(file);
    await new Promise((resolve) => {
      release = resolve;
    });
    return doc;
  };
  const pending = f.view.setState({ file: f.file.path }, {});
  await tick();
  assert.equal(f.view.playbackObservation(), undefined);
  release();
  await pending;
  const observation = f.view.playbackObservation();
  assert.equal(observation.ready, false);
  assert.equal(observation.seconds, undefined);
  assert.equal(observation.activeCueSeconds, 10);
  assert.equal(
    f.calls.some((call) => call[0] === 'player' || call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  const closing = f.view.onClose();
  assert.equal(f.view.playbackObservation(), undefined);
  await closing;
  assert.equal(f.view.playbackObservation(), undefined);
});

test('actual transcript projection renders numeric entities as clean inert prose without showing time metadata', async () => {
  const f = setup({ active: false });
  const snapshot =
    '0:17 · Rock&#39;s beat&#44; notes&#46; &#91;plain&#93; &lt;img src=x onerror=alert(1)&gt;\n';
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot,
    segments: transcriptParagraphs(snapshot),
  });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const prose = f.transcript.querySelectorAll('.arbor-watch-text');
  assert.equal(prose.length, 1);
  assert.equal(prose[0].textContent, "Rock's beat, notes. [plain] <img src=x onerror=alert(1)>");
  assert.doesNotMatch(f.transcript.textContent, /&#(?:44|46|39|91|93);|0:17/u);
  assert.equal(
    f.transcript.querySelector('img, script, [onerror]'),
    null,
    'decoded text is never interpreted as HTML',
  );
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('active cue follows initial saved time and actual ticks with exactly one current paragraph', async () => {
  const f = activeCueFixture();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assertActiveCue(f, 1);
  for (const [seconds, index] of [
    [1, undefined],
    [4, 0],
    [9, 0],
    [10, 1],
    [19, 1],
    [20, 3],
    [30, 3],
  ]) {
    f.callbacks.time(seconds);
    assertActiveCue(f, index);
  }
  assert.equal(
    f.calls.some((call) => call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('active cue updates immediately for prose inspection and Return without writing or focusing', async () => {
  const f = activeCueFixture();
  const focus = f.document.createElement('button');
  f.document.body.append(focus);
  focus.focus();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const paragraphs = f.transcript.querySelectorAll('.arbor-watch-paragraph');
  paragraphs[0].click();
  assertActiveCue(f, 0);
  f.document.querySelector('.view-actions [aria-label="Return to saved position"]').click();
  assertActiveCue(f, 1);
  paragraphs[3].dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );
  assertActiveCue(f, 3);
  assert.equal(f.document.activeElement, focus);
  assert.equal(
    f.calls.some((call) => call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

function transcriptGeometry(f) {
  f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 100 });
  for (const paragraph of f.transcript.querySelectorAll('.arbor-watch-paragraph'))
    paragraph.getBoundingClientRect = () => {
      const top = Number(paragraph.dataset.index) * 200 - f.transcript.scrollTop;
      return { top, bottom: top + 80 };
    };
}

for (const [name, paragraphTop, height, initialScroll, expectedScroll] of [
  ['already visible near the bottom', 70, 20, 0, 30],
  ['below the viewport', 600, 80, 0, 590],
  ['above the viewport', 200, 80, 580, 190],
  ['already centered', 200, 80, 190, 190],
  ['oversized and below', 250, 300, 0, 350],
  ['at the top scroll boundary', 0, 20, 0, 0],
]) {
  test(`playback centers a paragraph ${name} in the transcript viewport below the pinned video and stays stable`, async () => {
    const f = setup();
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    const paragraph = f.transcript.querySelector('.arbor-watch-paragraph');
    const prose = paragraph.querySelector('.arbor-watch-text').firstChild;
    const focus = f.document.activeElement;
    f.transcript.getBoundingClientRect = () => ({ top: 120, bottom: 220 });
    f.transcript.scrollTop = initialScroll;
    paragraph.getBoundingClientRect = () => {
      const top = 120 + paragraphTop - f.transcript.scrollTop;
      return { top, bottom: top + height };
    };
    const positions = [];
    for (let tick = 0; tick < 5; tick++) {
      f.callbacks.state('playing');
      positions.push(f.transcript.scrollTop);
    }
    assert.deepEqual(positions, Array(5).fill(expectedScroll));
    assert.equal(f.contentEl.scrollTop, 0, 'centering cannot scroll the pinned player container');
    assert.equal(paragraph.querySelector('.arbor-watch-text').firstChild, prose);
    assert.equal(f.document.activeElement, focus);
    assert.equal(
      f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
      false,
    );
    await f.view.onClose();
  });
}

test('manual scroll pauses only viewport following until Return to playback jumps to actual time without seeking or saving', async () => {
  const f = activeCueFixture();
  let current = 12;
  const player = f.services.player;
  f.services.player = (...args) => ({ ...player(...args), currentTime: () => current });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  transcriptGeometry(f);
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  assert.equal(button.hidden, true);
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.scrollTop = 30;
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(button.hidden, false);
  current = 23;
  f.callbacks.time(current);
  f.callbacks.state('playing');
  assertActiveCue(f, 3);
  assert.equal(f.transcript.scrollTop, 30);
  const node = f.transcript.querySelector('.arbor-watch-text').firstChild;
  const range = f.document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, 5);
  f.document.getSelection().addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  f.document.getSelection().removeAllRanges();
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  assert.equal(f.transcript.scrollTop, 30, 'clearing a quote cannot cancel manual browsing pause');
  f.transcript.querySelector('.arbor-watch-paragraph').click();
  const seeks = f.calls.filter((call) => call[0] === 'seek').length;
  button.click();
  assert.equal(button.hidden, true);
  assertActiveCue(f, 3);
  assert.equal(f.transcript.scrollTop, 590);
  assert.equal(f.calls.filter((call) => call[0] === 'seek').length, seeks);
  assert.equal(
    f.calls.some((call) => call[0] === 'save'),
    false,
  );
  assert.equal(
    f.document.querySelector('.view-actions [aria-label="Return to saved position"]').hidden,
    false,
    'viewport return does not adopt or end inspection',
  );
  current = 12;
  f.callbacks.time(current);
  assert.equal(f.transcript.scrollTop, 190);
  await f.view.onClose();
});

for (const intent of ['keyboard', 'touch', 'scrollbar']) {
  test(`${intent} intent pauses follow only after transcript scrolling, and new files reset the owned return control`, async () => {
    const f = activeCueFixture();
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    transcriptGeometry(f);
    const button = f.contentEl.querySelector('.arbor-watch-return-playback');
    if (intent === 'keyboard')
      f.transcript.dispatchEvent(
        new f.document.defaultView.KeyboardEvent('keydown', { key: 'PageDown' }),
      );
    else if (intent === 'touch')
      f.transcript.dispatchEvent(new f.document.defaultView.Event('touchmove'));
    else
      f.transcript.dispatchEvent(
        new f.document.defaultView.MouseEvent('pointerdown', { button: 0 }),
      );
    assert.equal(button.hidden, true);
    f.transcript.scrollTop = 15;
    f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
    assert.equal(button.hidden, false);
    const old = f.callbacks;
    f.callbacks.time(20);
    assertActiveCue(f, 3);
    assert.equal(f.transcript.scrollTop, 15);
    const second = new TFile('Other.md');
    f.files.set(second.path, second);
    await f.view.setState({ file: second.path }, {});
    const replacement = f.contentEl.querySelector('.arbor-watch-return-playback');
    assert.equal(button.isConnected, false);
    assert.equal(replacement.hidden, true);
    assert.equal(
      f.transcript.scrollTop,
      0,
      'new sources never inherit the previous paused viewport',
    );
    old.time(100);
    assertActiveCue(f, 1);
    await f.view.onClose();
    assert.equal(replacement.isConnected, false);
  });
}

for (const shiftKey of [false, true]) {
  test(`${shiftKey ? 'Shift+Tab' : 'Tab'} focus scrolling pauses follow until explicit Return without seeking or saving`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = activeCueFixture();
    const player = f.services.player;
    f.services.player = (...args) => ({ ...player(...args), currentTime: () => 20 });
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    transcriptGeometry(f);
    f.callbacks.time(5);
    f.transcript.querySelector('.arbor-watch-paragraph').dispatchEvent(
      new f.document.defaultView.KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
      }),
    );
    const button = f.contentEl.querySelector('.arbor-watch-return-playback');
    assert.equal(button.hidden, true, 'intent alone cannot pause follow');
    f.transcript.scrollTop = 100; // Model native keyboard-focus scrolling, not an application focus call.
    f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
    assert.equal(button.hidden, false);
    f.callbacks.time(20);
    assert.equal(f.transcript.scrollTop, 100);
    assertActiveCue(f, 3);
    assert.equal(button.hidden, false);
    button.click();
    assert.equal(button.hidden, true);
    assert.equal(f.transcript.scrollTop, 590);
    assert.equal(
      f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
      false,
    );
    await f.view.onClose();
  });
}

test('Tab intent without actual scrolling, including inline controls, never pauses following', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = activeCueFixture();
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  transcriptGeometry(f);
  f.callbacks.time(5);
  const paragraph = f.transcript.querySelector('.arbor-watch-paragraph');
  const inline = paragraph
    .createSpan({ cls: 'arbor-note-pills' })
    .createEl('button', { text: 'Edit clipping' });
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  for (const target of [paragraph, inline]) {
    for (const shiftKey of [false, true]) {
      target.dispatchEvent(
        new f.document.defaultView.KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey,
          bubbles: true,
        }),
      );
      f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll')); // Unchanged viewport.
      f.callbacks.time(5);
      assert.equal(f.transcript.scrollTop, 0);
      assert.equal(button.hidden, true);
    }
  }
  f.callbacks.time(20);
  assert.equal(
    f.transcript.scrollTop,
    590,
    'intent with no focus-scroll delta never suppresses later follow',
  );
  assert.equal(button.hidden, true);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

for (const quote of [false, true]) {
  test(`a playback tick before the queued manual scroll event preserves browsing and its ${quote ? 'quoted' : 'collapsed'} Range`, async () => {
    const f = activeCueFixture();
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    transcriptGeometry(f);
    const node = f.transcript.querySelector('.arbor-watch-text').firstChild;
    const range = f.document.createRange();
    range.setStart(node, 2);
    range.setEnd(node, quote ? 6 : 2);
    const selection = f.document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const button = f.contentEl.querySelector('.arbor-watch-return-playback');
    f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
    f.transcript.scrollTop = 100; // Browser scrolling has happened; its event is still queued.
    f.callbacks.time(5);
    assert.equal(f.transcript.scrollTop, 100);
    assert.equal(
      button.hidden,
      false,
      'pending manual movement pauses synchronously before follow can overwrite it',
    );
    assertActiveCue(f, 0);
    f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
    f.callbacks.state('playing');
    assert.equal(f.transcript.scrollTop, 100);
    assert.equal(button.hidden, false);
    assert.equal(selection.getRangeAt(0), range);
    assert.equal(range.startContainer, node);
    assert.equal(range.startOffset, 2);
    assert.equal(range.endOffset, quote ? 6 : 2);
    assert.equal(
      f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
      false,
    );
    await f.view.onClose();
  });
}

test('a delayed programmatic scroll event after fresh wheel intent does not falsely pause browsing', async () => {
  const f = activeCueFixture();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  transcriptGeometry(f);
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  f.callbacks.time(20);
  assert.equal(f.transcript.scrollTop, 590);
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll')); // Delayed event from the own follow scroll.
  assert.equal(button.hidden, true);
  f.callbacks.time(10);
  assert.equal(f.transcript.scrollTop, 190);
  assert.equal(button.hidden, true);
  await f.view.onClose();
});

test('plain unsynchronized transcript browsing has no floating Return, invented active cue, seek or write', async () => {
  const f = setup({ active: false });
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    hasTranscript: true,
    segments: [{ text: 'Plain imported transcript prose.', lineStart: 1, lineEnd: 1 }],
  });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  assert.equal(
    f.transcript.querySelector('.arbor-watch-text').textContent,
    'Plain imported transcript prose.',
  );
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.scrollTop = 20;
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(f.contentEl.querySelector('.arbor-watch-return-playback').hidden, true);
  assertActiveCue(f, undefined);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('browsing before the first timed cue stays paused as real cues appear or disappear', async () => {
  const f = activeCueFixture();
  const read = f.services.read;
  f.services.read = async (file) => ({ ...(await read(file)), seconds: 0 });
  let current = 0;
  const player = f.services.player;
  f.services.player = (...args) => ({ ...player(...args), currentTime: () => current });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  transcriptGeometry(f);
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.scrollTop = 50;
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(button.hidden, true);
  for (const [seconds, active, hidden] of [
    [1, undefined, true],
    [4, 0, false],
    [1, undefined, true],
    [10, 1, false],
  ]) {
    current = seconds;
    f.callbacks.time(seconds);
    assertActiveCue(f, active);
    assert.equal(button.hidden, hidden);
    assert.equal(
      f.transcript.scrollTop,
      50,
      'a newly available cue cannot undo the earlier browsing pause',
    );
  }
  button.click();
  assert.equal(button.hidden, true);
  assert.equal(f.transcript.scrollTop, 190);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('saved or inspected real cues still support viewport Return without an online player', async () => {
  const f = activeCueFixture({ active: false });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  transcriptGeometry(f);
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.scrollTop = 15;
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(button.hidden, false);
  f.transcript.querySelectorAll('.arbor-watch-paragraph')[3].click();
  assertActiveCue(f, 3);
  button.click();
  assert.equal(button.hidden, true);
  assert.equal(f.transcript.scrollTop, 590);
  assert.equal(
    f.calls.some((call) => call[0] === 'player' || call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('programmatic follow and out-of-scope input never expose the return-to-playback control', async () => {
  const f = activeCueFixture();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  transcriptGeometry(f);
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  f.contentEl.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.contentEl.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'PageDown' }),
  );
  f.callbacks.time(20);
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(button.hidden, true);
  assert.equal(f.transcript.scrollTop, 590);
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.callbacks.time(10);
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(
    button.hidden,
    true,
    'a follow scroll consumes stale manual intent rather than becoming a user pause',
  );
  await f.view.onClose();
});

test('explicit viewport Return clears only a transcript-owned quote and preserves unrelated document selection', async () => {
  const f = activeCueFixture();
  const player = f.services.player;
  f.services.player = (...args) => ({ ...player(...args), currentTime: () => 20 });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  transcriptGeometry(f);
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  const pause = () => {
    f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
    f.transcript.scrollTop = 10;
    f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  };
  const select = (node) => {
    const range = f.document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, 5);
    f.document.getSelection().removeAllRanges();
    f.document.getSelection().addRange(range);
    return range;
  };
  pause();
  select(f.transcript.querySelector('.arbor-watch-text').firstChild);
  const down = new f.document.defaultView.MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
  });
  button.dispatchEvent(down);
  assert.equal(down.defaultPrevented, true);
  button.click();
  assert.equal(f.document.getSelection().isCollapsed, true);
  assert.equal(f.transcript.scrollTop, 590);
  const outside = f.document.createElement('span');
  outside.textContent = 'Other document quote';
  f.document.body.append(outside);
  pause();
  const range = select(outside.firstChild);
  button.click();
  assert.equal(f.document.getSelection().getRangeAt(0), range);
  assert.equal(f.document.getSelection().toString(), 'Other');
  assert.equal(f.transcript.scrollTop, 590);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('active cue updates preserve decorated nodes, exact selection, and focus while following is frozen', async () => {
  const f = activeCueFixture();
  let mounts = 0,
    disposals = 0;
  f.services.decorateClippings = (_file, _snapshot, paragraphs) => {
    mounts++;
    const cleanups = paragraphs.map(({ element }) =>
      decorateClippingParagraph(
        element,
        [
          {
            paragraphText: element.textContent,
            textFrom: 0,
            textTo: 5,
            paths: ['Clip.md'],
            pillPaths: ['Clip.md'],
          },
        ],
        () => {},
        {
          note: () => ({ path: 'Clip.md', name: 'Clip', type: 'clipping', relationships: [] }),
          open() {},
          edit() {},
        },
      ),
    );
    return () => {
      disposals++;
      cleanups.forEach((cleanup) => cleanup());
    };
  };
  const focus = f.document.createElement('button');
  f.document.body.append(focus);
  focus.focus();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  transcriptGeometry(f);
  const spans = [...f.transcript.querySelectorAll('.arbor-watch-text')];
  const children = spans.map((span) => [...span.childNodes]);
  const selected = spans[0].querySelector('.arbor-clipped').firstChild;
  const range = f.document.createRange();
  range.setStart(selected, 1);
  range.setEnd(selected, 4);
  f.document.getSelection().removeAllRanges();
  f.document.getSelection().addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  spans[0].dispatchEvent(
    new f.document.defaultView.MouseEvent('pointerdown', { button: 0, bubbles: true }),
  );
  const old = f.callbacks;
  for (const [time, expected] of [
    [4, 0],
    [10, 1],
    [20, 3],
    [21, 3],
  ]) {
    f.callbacks.time(time);
    assertActiveCue(f, expected);
    assert.equal(f.transcript.scrollTop, 0);
  }
  assert.equal(f.document.getSelection().getRangeAt(0), range);
  assert.equal(range.startContainer, selected);
  assert.equal(range.startOffset, 1);
  assert.equal(range.endContainer, selected);
  assert.equal(range.endOffset, 4);
  assert.equal(f.document.getSelection().toString(), 'irs');
  assert.equal(f.document.activeElement, focus);
  assert.equal(mounts, 1);
  assert.equal(disposals, 0);
  for (const [index, span] of spans.entries())
    assert.deepEqual([...span.childNodes], children[index]);
  assert.equal(
    f.calls.some((call) => call[0] === 'save'),
    false,
  );
  await f.view.onClose();
  old.time(1);
  old.state('playing');
  assertActiveCue(f, 3);
});

test('active emphasis and floating Return use theme paint without layout or padding changes', async () => {
  const f = activeCueFixture();
  const style = f.document.createElement('style');
  style.textContent = css;
  f.document.head.append(style);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  transcriptGeometry(f);
  const paragraph = f.transcript.querySelectorAll('.arbor-watch-paragraph')[3];
  const button = f.contentEl.querySelector('.arbor-watch-return-playback');
  const computed = (element) => f.document.defaultView.getComputedStyle(element);
  const metrics = () => {
    const value = computed(paragraph);
    return [
      'margin',
      'padding',
      'borderWidth',
      'fontSize',
      'fontWeight',
      'lineHeight',
      'opacity',
      'transform',
    ].map((name) => value[name]);
  };
  const before = metrics(),
    padding = computed(f.transcript).paddingBottom;
  assert.equal(padding, '0px', 'viewport-relative endpoint spacers replace fixed bottom padding');
  f.callbacks.time(20);
  assert.deepEqual(metrics(), before);
  const emphasis = [...style.sheet.cssRules].find(
    (rule) => rule.selectorText === '.arbor-watch-paragraph.is-active',
  ).style;
  assert.equal(emphasis.getPropertyValue('background-color'), 'var(--background-modifier-hover)');
  assert.equal(
    emphasis.length,
    1,
    'active emphasis is background-only, without accent, frame or rounding',
  );
  assert.equal(emphasis.getPropertyValue('box-shadow'), '');
  assert.equal(emphasis.getPropertyValue('border-radius'), '');
  const pointerFocus = [...style.sheet.cssRules].find(
    (rule) => rule.selectorText === '.arbor-watch-timed:focus',
  ).style;
  assert.equal(pointerFocus.getPropertyValue('outline-style'), 'none');
  assert.equal(pointerFocus.getPropertyValue('box-shadow'), 'none');
  const keyboardFocus = [...style.sheet.cssRules].find(
    (rule) => rule.selectorText === '.arbor-watch-timed:focus-visible > .arbor-watch-text',
  ).style;
  assert.equal(keyboardFocus.getPropertyValue('text-decoration-line'), 'underline');
  assert.equal(keyboardFocus.getPropertyValue('text-decoration-style'), 'dotted');
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.scrollTop = 15;
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(button.hidden, false);
  assert.equal(button.parentElement, f.contentEl);
  assert.equal(computed(f.contentEl).position, 'relative');
  assert.equal(computed(button).position, 'absolute');
  assert.equal(computed(f.transcript).paddingBottom, padding);
  assert.deepEqual(metrics(), before);
  await f.view.onClose();
});

test('bookmark restoration scroll is programmatic and never pauses following', async () => {
  const f = activeCueFixture();
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    bookmark: '0:10 · Middle paragraph.',
  });
  f.document.defaultView.HTMLElement.prototype.getBoundingClientRect = function () {
    const top = this.classList.contains('arbor-watch-paragraph')
      ? Number(this.dataset.index) * 200
      : 0;
    return { top, bottom: top + (this.classList.contains('arbor-watch-paragraph') ? 80 : 100) };
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assert.equal(f.transcript.scrollTop, 180);
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  assert.equal(f.contentEl.querySelector('.arbor-watch-return-playback').hidden, true);
  assertActiveCue(f, 1);
  await f.view.onClose();
});

test('scoped header displays the human title with a no-op base and changes neither another pane nor unchanged title text', async () => {
  const f = setup();
  const header = f.view.containerEl.querySelector('.view-header-title');
  const other = f.document.querySelector('#other-pane .view-header-title');
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  assert.equal(header.textContent, 'A video');
  assert.equal(f.view.getDisplayText(), 'A video');
  assert.equal(other.textContent, 'Other pane');
  const titleNode = header.firstChild;
  const prose = f.transcript.querySelector('.arbor-watch-text');
  f.callbacks.time(18);
  f.callbacks.state('paused');
  await tick();
  assert.equal(header.firstChild, titleNode);
  assert.equal(
    f.transcript.querySelector('.arbor-watch-text'),
    prose,
    'progress does not rerender the body',
  );
  f.document.querySelector('.view-actions [aria-label="Done"]').click();
  await tick();
  await tick();
  assert.equal(header.firstChild, titleNode, 'render does not rewrite unchanged header text');
  assert.equal(other.textContent, 'Other pane');
  await f.view.onClose();
});

test('no-op base leaves delayed header updates to the scoped current read, never stale or closed reads', async () => {
  const f = setup({ active: false });
  const header = f.view.containerEl.querySelector('.view-header-title');
  const otherHeader = f.document.querySelector('#other-pane .view-header-title');
  const otherFile = new TFile('Other.md');
  f.files.set(otherFile.path, otherFile);
  const read = f.services.read;
  let finishOld;
  f.services.read = async (file) => {
    const doc = {
      ...(await read(file)),
      title: file === f.file ? 'Older human title' : 'Newest human title',
    };
    if (file === f.file)
      await new Promise((resolve) => {
        finishOld = resolve;
      });
    return doc;
  };
  await f.view.onOpen();
  const oldRead = f.view.setState({ file: f.file.path }, {});
  await tick();
  assert.equal(header.textContent, 'Watch');
  await f.view.setState({ file: otherFile.path }, {});
  assert.equal(header.textContent, 'Newest human title');
  finishOld();
  await oldRead;
  assert.equal(header.textContent, 'Newest human title');
  let finishClosed;
  f.services.read = async (file) => {
    const doc = await read(file);
    await new Promise((resolve) => {
      finishClosed = resolve;
    });
    return { ...doc, title: 'Closed human title' };
  };
  const closedRead = f.view.setState({ file: f.file.path }, {});
  await tick();
  await f.view.onClose();
  finishClosed();
  await closedRead;
  assert.equal(header.textContent, 'Newest human title');
  assert.equal(otherHeader.textContent, 'Other pane');
});

for (const failure of ['missing file', 'read error']) {
  test(`scoped header returns to fallback after ${failure} with a no-op base`, async () => {
    const f = setup({ active: false });
    const header = f.view.containerEl.querySelector('.view-header-title');
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    assert.equal(header.textContent, 'A video');
    if (failure === 'read error')
      f.services.read = async () => {
        throw new Error('Read unavailable');
      };
    await f.view.setState({ file: failure === 'missing file' ? 'Missing.md' : f.file.path }, {});
    assert.equal(header.textContent, 'Watch');
    assert.match(f.contentEl.querySelector('[role="alert"]').textContent, /unavailable/iu);
    assert.equal(
      f.document.querySelector('#other-pane .view-header-title').textContent,
      'Other pane',
    );
    await f.view.onClose();
  });
}

test('public base setState receives the loaded title and stale or closed reads cannot publish headers', async (t) => {
  const base = BaseItemView.prototype.setState;
  const titles = [];
  BaseItemView.prototype.setState = async function () {
    titles.push(this.getDisplayText());
  };
  t.after(() => {
    BaseItemView.prototype.setState = base;
  });
  const f = setup({ active: false });
  const other = new TFile('Other.md');
  f.files.set(other.path, other);
  const read = f.services.read;
  let finishOld;
  f.services.read = async (file) => {
    const doc = { ...(await read(file)), title: file === f.file ? 'Older title' : 'Newest title' };
    if (file === f.file)
      await new Promise((resolve) => {
        finishOld = resolve;
      });
    return doc;
  };
  await f.view.onOpen();
  const older = f.view.setState({ file: f.file.path }, {});
  await tick();
  assert.deepEqual(titles, [], 'the fallback Watch title must not reach the host while reading');
  await f.view.setState({ file: other.path }, {});
  assert.deepEqual(titles, ['Newest title']);
  finishOld();
  await older;
  assert.deepEqual(titles, ['Newest title']);
  let finishClosed;
  f.services.read = async (file) => {
    const doc = await read(file);
    await new Promise((resolve) => {
      finishClosed = resolve;
    });
    return { ...doc, title: 'Closed title' };
  };
  const closingRead = f.view.setState({ file: f.file.path }, {});
  await tick();
  await f.view.onClose();
  finishClosed();
  await closingRead;
  assert.deepEqual(titles, ['Newest title']);
});

for (const unavailable of ['missing file', 'read error']) {
  test(`public base setState observes the fallback title after ${unavailable} renders`, async (t) => {
    const base = BaseItemView.prototype.setState;
    const observations = [];
    BaseItemView.prototype.setState = async function () {
      observations.push({
        title: this.getDisplayText(),
        error: this.contentEl.querySelector('[role="alert"]')?.textContent,
      });
    };
    t.after(() => {
      BaseItemView.prototype.setState = base;
    });
    const f = setup({ active: false });
    if (unavailable === 'read error')
      f.services.read = async () => {
        throw new Error('Read unavailable');
      };
    await f.view.onOpen();
    await f.view.setState(
      { file: unavailable === 'missing file' ? 'Missing.md' : f.file.path },
      {},
    );
    assert.equal(observations.length, 1);
    assert.equal(observations[0].title, 'Watch');
    assert.match(observations[0].error, /unavailable/iu);
    await f.view.onClose();
  });
}

test('active Watch automatically loads at saved progress with native queue-style actions and no Back button', async () => {
  const f = setup({ active: true });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assert.equal(watchViewType, 'arbor-youtube-watch');
  assert.equal(
    f.contentEl.querySelector('.arbor-watch-text').textContent,
    'Transcript words here.',
  );
  assert.equal(f.calls.filter((c) => c[0] === 'player').length, 1);
  assert.ok(f.document.querySelector('.view-actions [aria-label="Done"]'));
  assert.ok(f.document.querySelector('.view-actions [aria-label="Open Markdown"]'));
  assert.ok(f.document.querySelector('.view-actions [aria-label="Open in YouTube"]'));
  assert.doesNotMatch(
    f.contentEl.textContent,
    /Back to Watch list|Load video|Hide player|Follow:|Inspecting|Saved playback/u,
  );
  assert.equal(f.contentEl.querySelector('.arbor-watch-controls'), null);
  assert.equal(f.contentEl.querySelector('.arbor-watch-inspection'), null);
  assert.equal(f.contentEl.querySelector('.arbor-watch-seek'), null);
  assert.equal(f.contentEl.querySelector('.arbor-watch-transcript button'), null);
  assert.equal(f.contentEl.querySelector('.arbor-watch-player').hidden, false);
  assert.equal(f.document.querySelector('.view-actions [aria-label="Keep clipping"]').hidden, true);
  assert.equal(
    f.document.querySelector('.view-actions [aria-label="Continue from here"]').hidden,
    true,
  );
  await tick();
  assert.equal(f.calls.find((c) => c[0] === 'load')[1], 12);
  await f.view.onClose();
});
test('video stays outside the independent flex transcript scroller', async () => {
  const f = setup({ active: true });
  const style = f.document.createElement('style');
  style.textContent = css;
  f.document.head.append(style);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const player = f.contentEl.querySelector('.arbor-watch-player');
  const transcript = f.contentEl.querySelector('.arbor-watch-transcript');
  const computed = (el) => f.document.defaultView.getComputedStyle(el);
  assert.equal(player.parentElement, f.contentEl);
  assert.equal(transcript.parentElement, f.contentEl);
  assert.equal(transcript.contains(player), false);
  assert.equal(computed(f.contentEl).display, 'flex');
  assert.equal(computed(f.contentEl).flexDirection, 'column');
  assert.equal(computed(f.contentEl).overflow, 'hidden');
  assert.equal(computed(transcript).minHeight, '0px');
  assert.equal(computed(transcript).overflow, 'auto');
  assert.equal(computed(player).maxHeight, '45%');
  assert.equal(computed(player).aspectRatio, '16 / 9');
  await f.view.onClose();
});

test('transcript prose is the accessible seek target for pointer clicks and Enter', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const passage = f.contentEl.querySelector('.arbor-watch-paragraph');
  assert.equal(
    passage.getAttribute('role'),
    null,
    'paragraph semantics do not nest links around native clipped links',
  );
  assert.equal(passage.tabIndex, 0);
  assert.equal(
    passage.getAttribute('aria-label'),
    null,
    'visible prose supplies the accessible name',
  );
  assert.equal(passage.querySelector('.arbor-watch-text').childNodes.length, 1);
  passage.click();
  assert.deepEqual(f.calls.filter((call) => call[0] === 'seek').at(-1), ['seek', 4]);
  f.document.querySelector('.view-actions [aria-label="Return to saved position"]').click();
  passage.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );
  assert.deepEqual(f.calls.filter((call) => call[0] === 'seek').at(-1), ['seek', 4]);
  assert.equal(
    f.calls.some((call) => call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('selection dragging never seeks, suspends follow, and clearing the quote resumes follow automatically', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const passage = f.contentEl.querySelector('.arbor-watch-paragraph');
  f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 100 });
  passage.getBoundingClientRect = () => ({ top: 100, bottom: 120 });
  const pointer = (type, x = 0) =>
    new f.document.defaultView.MouseEvent(type, { button: 0, clientX: x, bubbles: true });
  passage.dispatchEvent(pointer('pointerdown'));
  f.callbacks.time(5);
  assert.equal(f.transcript.scrollTop, 0, 'even a collapsed range is protected during a drag');
  const node = passage.querySelector('.arbor-watch-text').firstChild;
  const range = f.document.createRange();
  range.setStart(node, 2);
  range.setEnd(node, 10);
  f.document.getSelection().addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  f.document.dispatchEvent(pointer('pointermove', 30));
  f.document.dispatchEvent(pointer('pointerup', 30));
  const clip = f.document.querySelector('.view-actions [aria-label="Keep clipping"]');
  assert.equal(clip.hidden, false);
  assert.equal(clip.disabled, false);
  passage.click();
  passage.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );
  f.callbacks.time(6);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek'),
    false,
  );
  assert.equal(f.transcript.scrollTop, 0);
  f.document.getSelection().removeAllRanges();
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  assert.equal(clip.hidden, true);
  assert.equal(clip.disabled, true);
  assert.equal(f.transcript.scrollTop, 60, 'clearing a quote resumes follow without a toggle');
  passage.click();
  assert.equal(
    f.calls.some((call) => call[0] === 'seek'),
    false,
    'the trailing drag click is still suppressed',
  );
  passage.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );
  assert.deepEqual(f.calls.filter((call) => call[0] === 'seek').at(-1), ['seek', 4]);
  await f.view.onClose();
});

for (const action of ['clear', 'change']) {
  test(`Keep clipping rereads DOM selection on invocation after an undelivered ${action} event`, async () => {
    const f = setup();
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    const node = f.contentEl.querySelector('.arbor-watch-text').firstChild;
    const range = f.document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, 5);
    const selection = f.document.getSelection();
    selection.addRange(range);
    f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
    const clip = f.document.querySelector('.view-actions [aria-label="Keep clipping"]');
    assert.equal(clip.hidden, false);
    selection.removeAllRanges();
    if (action === 'change') {
      const changed = f.document.createRange();
      changed.setStart(node, 11);
      changed.setEnd(node, 16);
      selection.addRange(changed);
    }
    // Deliberately do not dispatch selectionchange before invoking the header action.
    clip.click();
    await tick();
    const captures = f.calls.filter((call) => call[0] === 'clip');
    if (action === 'clear') {
      assert.equal(captures.length, 0);
      assert.equal(clip.hidden, true);
    } else {
      assert.deepEqual(
        captures.map((call) => call[3]),
        [[{ index: 0, from: 11, to: 16 }]],
      );
    }
    await f.view.onClose();
  });
}

test('saved chapter headings render between original transcript paragraphs without seek controls or source writes', async (t) => {
  const f = setup();
  t.after(() => f.view.onClose());
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    headings: [
      { text: 'Opening chapter', level: 3, lineStart: 2, lineEnd: 2 },
      { text: '0:45 is a chapter label', level: 4, lineStart: 6, lineEnd: 6 },
    ],
    segments: [
      { text: 'First passage.', seconds: 4, sourceIndex: 3, lineStart: 4, lineEnd: 4 },
      { text: 'Second passage.', seconds: 8, sourceIndex: 5, lineStart: 8, lineEnd: 8 },
    ],
  });
  let decorated;
  f.services.decorateClippings = (_file, _snapshot, paragraphs) => {
    decorated = paragraphs;
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const blocks = [...f.transcript.children];
  assert.deepEqual(
    blocks.map((element) => element.tagName),
    ['H3', 'P', 'H4', 'P'],
  );
  assert.deepEqual(
    blocks
      .filter((element) => element.matches('.arbor-watch-heading'))
      .map((element) => element.textContent),
    ['Opening chapter', '0:45 is a chapter label'],
  );
  assert.deepEqual(
    decorated.map(({ lineStart, lineEnd }) => [lineStart, lineEnd]),
    [
      [4, 4],
      [8, 8],
    ],
  );
  for (const heading of f.transcript.querySelectorAll('.arbor-watch-heading')) {
    assert.equal(heading.hasAttribute('data-index'), false);
    assert.equal(heading.hasAttribute('tabindex'), false);
    assert.equal(heading.querySelector('a, button, [role="button"]'), null);
    heading.click();
    heading.dispatchEvent(
      new f.document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
  }
  assert.equal(
    f.calls.some(([action]) => action === 'seek' || action === 'save'),
    false,
  );
  const paragraphs = f.transcript.querySelectorAll('.arbor-watch-paragraph');
  assert.deepEqual(
    [...paragraphs].map((element) => element.dataset.index),
    ['0', '1'],
  );
  paragraphs[1].click();
  assert.deepEqual(
    f.calls.filter(([action]) => action === 'seek'),
    [['seek', 8]],
  );
});

test('a saved chapter heading without caption prose remains visible beside empty-transcript recovery', async (t) => {
  const f = setup();
  t.after(() => f.view.onClose());
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    hasTranscript: true,
    headings: [{ text: 'Unfilled chapter', level: 3, lineStart: 2, lineEnd: 2 }],
    segments: [],
  });
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  assert.equal(
    f.transcript.querySelector('h3.arbor-watch-heading')?.textContent,
    'Unfilled chapter',
  );
  assert.match(f.transcript.textContent, /empty.*Open Markdown/);
  assert.equal(f.transcript.querySelector('[data-index]'), null);
  assert.equal(
    f.calls.some(([action]) => action === 'seek' || action === 'save'),
    false,
  );
});

test('unsupported source gaps never enable clipping or poison later valid clipping and progress', async () => {
  const f = setup();
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    segments: [
      { text: 'First passage.', seconds: 4, sourceIndex: 3, lineStart: 1, lineEnd: 1 },
      { text: 'Second passage.', seconds: 8, sourceIndex: 5, lineStart: 5, lineEnd: 5 },
    ],
  });
  f.services.canClip = (_snapshot, parts) => parts.length === 1;
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const spans = f.transcript.querySelectorAll('.arbor-watch-text');
  const range = f.document.createRange();
  range.setStart(spans[0].firstChild, 0);
  range.setEnd(spans[1].firstChild, 6);
  const selection = f.document.getSelection();
  selection.addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  const clip = f.document.querySelector('.view-actions [aria-label="Keep clipping"]');
  assert.equal(clip.hidden, true);
  assert.equal(clip.disabled, true);
  Notice.messages.length = 0;
  f.view.keepClipping();
  await tick();
  assert.equal(
    f.calls.some((call) => call[0] === 'clip'),
    false,
  );
  assert.match(Notice.messages.at(-1), /select.*prose|select.*passage/iu);
  assert.equal(f.contentEl.querySelector('[role="alert"]'), null);
  selection.removeAllRanges();
  range.setEnd(spans[0].firstChild, 5);
  selection.addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  assert.equal(clip.hidden, false);
  assert.equal(clip.disabled, false);
  f.view.keepClipping();
  await tick();
  await tick();
  assert.deepEqual(f.calls.find((call) => call[0] === 'clip')[3], [{ index: 3, from: 0, to: 5 }]);
  f.callbacks.time(18);
  f.callbacks.state('paused');
  await tick();
  assert.equal(f.calls.filter((call) => call[0] === 'save').length, 1);
  await f.view.onClose();
});

test('shared clipping decorations retain UTF-16 source offsets across split prose and inline note pills', async () => {
  const f = setup();
  const text = 'A 😀 bold words end.';
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    segments: [{ text, seconds: 4, sourceIndex: 7, lineStart: 12, lineEnd: 14 }],
  });
  let mounted;
  f.services.decorateClippings = (file, snapshot, paragraphs) => {
    mounted = { file, snapshot, paragraphs };
    return decorateClippingParagraph(
      paragraphs[0].element,
      [
        {
          paragraphText: text,
          textFrom: 2,
          textTo: 9,
          paths: ['Clippings/One.md'],
          pillPaths: ['Clippings/One.md'],
        },
      ],
      () => {},
      {
        note: () => ({
          path: 'Clippings/One.md',
          name: 'One',
          type: 'clipping',
          relationships: [],
        }),
        open() {},
        edit() {},
      },
    );
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assert.equal(mounted.file, f.file);
  assert.equal(mounted.snapshot, 'source-Video.md');
  assert.deepEqual(
    mounted.paragraphs.map(({ lineStart, lineEnd }) => ({ lineStart, lineEnd })),
    [{ lineStart: 12, lineEnd: 14 }],
  );
  const span = f.transcript.querySelector('.arbor-watch-text');
  assert.ok(span.querySelector('.arbor-clipped'));
  assert.ok(span.querySelector('.arbor-note-pills button'));
  const mark = span.querySelector('.arbor-clipped');
  const after = span.lastChild;
  const range = f.document.createRange();
  range.setStart(mark.firstChild, 0);
  range.setEnd(after, 6);
  f.document.getSelection().addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  assert.equal(
    f.document.querySelector('.view-actions [aria-label="Keep clipping"]').hidden,
    false,
  );
  f.view.keepClipping();
  await tick();
  await tick();
  assert.deepEqual(f.calls.find((call) => call[0] === 'clip')[3], [{ index: 7, from: 2, to: 15 }]);
  await f.view.onClose();
});

test('shared clipping marks and note-pill actions open native controls without also seeking or inflating pills', async () => {
  const f = setup();
  const opened = [],
    edited = [];
  const style = f.document.createElement('style');
  style.textContent = css;
  f.document.head.append(style);
  f.services.decorateClippings = (_file, _snapshot, paragraphs) =>
    decorateClippingParagraph(
      paragraphs[0].element,
      [
        {
          paragraphText: 'Transcript words here.',
          textFrom: 0,
          textTo: 10,
          paths: ['Clip.md'],
          pillPaths: ['Clip.md'],
        },
      ],
      (paths) => opened.push(paths),
      {
        note: () => ({ path: 'Clip.md', name: 'Clip', type: 'clipping', relationships: [] }),
        open() {},
        edit: (path) => edited.push(path),
      },
    );
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const mark = f.transcript.querySelector('.arbor-clipped');
  const pill = f.transcript.querySelector('.arbor-note-pills button');
  mark.click();
  mark.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );
  pill.click();
  assert.deepEqual(opened, [['Clip.md'], ['Clip.md']]);
  assert.deepEqual(edited, ['Clip.md']);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek'),
    false,
  );
  assert.notEqual(f.document.defaultView.getComputedStyle(pill).minHeight, '44px');
  const text = f.transcript.querySelector('.arbor-watch-text');
  for (const tag of ['a', 'button', 'input']) {
    const control = f.document.createElement(tag);
    control.textContent = 'Generated control';
    text.append(control);
    control.click();
    control.dispatchEvent(
      new f.document.defaultView.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
  }
  assert.equal(
    f.calls.some((call) => call[0] === 'seek'),
    false,
  );
  await f.view.onClose();
});

test('decoration disposal precedes rebuild/close while metadata-only progress preserves the decorated DOM and selection', async () => {
  const f = setup();
  const mounts = [],
    disposed = [];
  f.services.decorateClippings = (file, snapshot, paragraphs) => {
    mounts.push({ file, snapshot, paragraphs });
    return () => disposed.push(paragraphs.every(({ element }) => element.isConnected));
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const original = f.transcript.querySelector('.arbor-watch-text');
  const range = f.document.createRange();
  range.setStart(original.firstChild, 2);
  range.setEnd(original.firstChild, 8);
  f.document.getSelection().addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  f.callbacks.time(18);
  f.callbacks.state('paused');
  await tick();
  assert.equal(mounts.length, 1);
  assert.deepEqual(disposed, []);
  assert.equal(f.transcript.querySelector('.arbor-watch-text'), original);
  assert.equal(f.document.getSelection().toString(), 'anscri');
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot: 'externally changed source',
  });
  await f.view.refreshIfChanged();
  assert.equal(mounts.length, 2);
  assert.equal(mounts[1].snapshot, 'externally changed source');
  assert.deepEqual(disposed, [true]);
  await f.view.onClose();
  assert.deepEqual(disposed, [true, true]);
});

for (const endpoint of ['span', 'paragraph', 'paragraph boundary']) {
  test(`decorated selection supports ${endpoint} element endpoints and excludes generated pill prose`, async () => {
    const f = setup();
    f.services.decorateClippings = (_file, _snapshot, paragraphs) => {
      const span = paragraphs[0].element;
      const node = span.firstChild;
      const after = node.splitText(11);
      const mark = f.document.createElement('span');
      mark.className = 'arbor-clipped';
      node.replaceWith(mark);
      mark.append(node);
      const pills = f.document.createElement('span');
      pills.className = 'arbor-note-pills';
      pills.textContent = 'Generated pill words';
      after.before(pills);
      return () => {};
    };
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    const span = f.transcript.querySelector('.arbor-watch-text');
    const paragraph = span.parentElement;
    const range = f.document.createRange();
    if (endpoint === 'span') range.selectNodeContents(span);
    else if (endpoint === 'paragraph') range.selectNodeContents(paragraph);
    else {
      range.setStart(f.transcript, 0);
      range.setEnd(f.transcript, 1);
    }
    f.document.getSelection().addRange(range);
    f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
    f.view.keepClipping();
    await tick();
    await tick();
    assert.deepEqual(f.calls.find((call) => call[0] === 'clip')[3], [
      { index: 0, from: 0, to: 22 },
    ]);
    await f.view.onClose();
  });
}

for (const invalid of ['pill endpoint', 'control endpoint', 'altered prose']) {
  test(`invalid decorated ${invalid} is rejected before native source validation or writes`, async () => {
    const f = setup();
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    const span = f.transcript.querySelector('.arbor-watch-text');
    let start = span.firstChild;
    if (invalid === 'altered prose') start.data = 'Altered unsaved prose';
    else {
      const control = f.document.createElement(invalid === 'pill endpoint' ? 'span' : 'button');
      if (invalid === 'pill endpoint') control.className = 'arbor-note-pills';
      control.textContent = 'Generated control';
      span.append(control);
      start = control.firstChild;
    }
    let validations = 0;
    f.services.canClip = () => {
      validations++;
      return true;
    };
    const range = f.document.createRange();
    range.setStart(start, 0);
    range.setEnd(start, 5);
    f.document.getSelection().addRange(range);
    f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
    assert.equal(
      f.document.querySelector('.view-actions [aria-label="Keep clipping"]').hidden,
      true,
    );
    f.view.keepClipping();
    await tick();
    assert.equal(validations, 0);
    assert.equal(
      f.calls.some((call) => call[0] === 'clip'),
      false,
    );
    assert.equal(f.contentEl.querySelector('[role="alert"]'), null);
    await f.view.onClose();
  });
}

test('native external action opens the safe inspected YouTube URL without a content control', async () => {
  const f = setup();
  const opened = [];
  f.document.defaultView.open = (...args) => opened.push(args);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  f.document.querySelector('.view-actions [aria-label="Open in YouTube"]').click();
  assert.deepEqual(opened, [
    ['https://www.youtube.com/watch?v=abcdefghijk&t=4', '_blank', 'noopener,noreferrer'],
  ]);
  assert.equal(f.contentEl.querySelector('a'), null);
  await f.view.onClose();
});

for (const [bookmark, expectedScroll] of [
  ['0:08 · Repeated words.', 120],
  ['0:08 Repeated words.', 120],
  ['Repeated words.', 0],
  ['Unique legacy words.', 220],
]) {
  test(`bookmark restore supports old/plain and canonical prefixes without displaying time: ${bookmark}`, async () => {
    const f = setup({ active: false });
    const read = f.services.read;
    f.services.read = async (file) => ({
      ...(await read(file)),
      bookmark,
      segments: [
        { text: 'Repeated words.', seconds: 4, lineStart: 1, lineEnd: 1 },
        { text: 'Repeated words.', seconds: 8, lineStart: 2, lineEnd: 2 },
        { text: 'Unique legacy words.', seconds: 12, lineStart: 3, lineEnd: 3 },
      ],
    });
    f.document.defaultView.HTMLElement.prototype.getBoundingClientRect = function () {
      const top = this.classList.contains('arbor-watch-paragraph')
        ? 100 * Number(this.dataset.index) + 100
        : 0;
      return { top, bottom: top + (this.classList.contains('arbor-watch-paragraph') ? 20 : 100) };
    };
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    assert.equal(f.transcript.scrollTop, expectedScroll);
    assert.doesNotMatch(f.transcript.textContent, /0:04|0:08|0:12/u);
    await f.view.onClose();
  });
}

for (const bookmark of ['Transcript words here.', '0:04 · Transcript words here.']) {
  test(`classification and relationship pill changes never alter canonical bookmark prose or restore: ${bookmark}`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = setup({ active: false });
    const read = f.services.read;
    f.services.read = async (file) => ({
      ...(await read(file)),
      bookmark,
      segments: [
        { text: 'Transcript words here.', seconds: 4, lineStart: 1, lineEnd: 1 },
        { text: 'Other source prose.', seconds: 8, lineStart: 2, lineEnd: 2 },
      ],
    });
    f.services.decorateClippings = (_file, _snapshot, paragraphs) => {
      for (const { element } of paragraphs) {
        const pills = f.document.createElement('span');
        pills.className = 'arbor-note-pills';
        const type = f.document.createElement('button');
        type.textContent = 'clipping';
        const relationship = f.document.createElement('a');
        relationship.textContent = 'topic Transcript words here.';
        pills.append(type, relationship);
        element.append(pills);
      }
      return () => {};
    };
    f.document.defaultView.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('arbor-watch-paragraph')) {
        const top = Number(this.dataset.index) * 200 + 100;
        return { top, bottom: top + 20 };
      }
      if (this.classList.contains('arbor-watch-text')) return { top: 10, bottom: 20 };
      return { top: 0, bottom: 100 };
    };
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    assert.equal(
      f.transcript.scrollTop,
      20,
      'source prose matches uniquely despite another paragraph’s matching pill label',
    );
    const captureBookmark = async () => {
      f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
      f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
      t.mock.timers.tick(401);
      await tick();
    };
    await captureBookmark();
    for (const pill of f.transcript.querySelectorAll('.arbor-note-pills button'))
      pill.textContent = 'person';
    for (const relation of f.transcript.querySelectorAll('.arbor-note-pills a'))
      relation.textContent = 'project Changed relationship';
    await captureBookmark();
    assert.deepEqual(
      f.calls.filter((call) => call[0] === 'save').map((call) => call[3]),
      [
        { bookmark: '0:04 · Transcript words here.' },
        { bookmark: '0:04 · Transcript words here.' },
      ],
    );
    await f.view.onClose();
  });
}

test('routine playback writes remain silent and cannot replace a player error', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.callbacks.error('Embedding unavailable.');
  f.callbacks.time(18);
  f.callbacks.state('paused');
  await tick();
  assert.match(f.contentEl.querySelector('[role="alert"]').textContent, /Embedding unavailable/u);
  assert.doesNotMatch(f.contentEl.textContent, /Saved playback|Inspecting|Follow:/u);
  await f.view.onClose();
});

test('inspection does not persist and Return restores the last saved position', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  assert.equal(
    f.calls.some((c) => c[0] === 'save'),
    false,
  );
  [...f.document.querySelectorAll('button')]
    .find((b) => b.textContent === 'Return to saved position')
    .click();
  assert.equal(f.calls.filter((c) => c[0] === 'seek').at(-1)[1], 12);
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  [...f.document.querySelectorAll('button')]
    .find((b) => b.textContent === 'Continue from here')
    .click();
  await tick();
  assert.deepEqual(f.calls.find((c) => c[0] === 'save')[3], { playback_seconds: 4 });
  await f.view.onClose();
});
test('progress uses a throttle and stale callbacks cannot mutate after a file switch', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  f.callbacks.time(15);
  f.callbacks.time(18);
  const oldCallbacks = f.callbacks;
  assert.equal(f.calls.filter((c) => c[0] === 'save').length, 0);
  const second = new TFile('Other.md');
  f.files.set(second.path, second);
  await f.view.setState({ file: second.path }, {});
  const saves = f.calls.filter((c) => c[0] === 'save');
  assert.equal(saves.length, 1);
  assert.equal(saves[0][1], 'Video.md');
  oldCallbacks.time(40);
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'save').length, 1);
  await f.view.onClose();
});
test('unsupported playlists remain explained and unavailable states retain navigation', async () => {
  const f = setup();
  f.services.read = async () => ({
    snapshot: 'x',
    title: 'List',
    destination: { kind: 'playlist', url: 'https://youtube.com/playlist?list=abc', seconds: 0 },
    segments: [],
  });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assert.match(f.contentEl.textContent, /not a single seekable video/u);
  assert.equal(
    [...f.document.querySelectorAll('button')].some((b) => b.textContent === 'Load video'),
    false,
  );
  await f.view.setState({ file: 'gone.md' }, {});
  assert.match(f.contentEl.textContent, /unavailable/u);
  assert.doesNotMatch(f.contentEl.textContent, /Back to Watch list/u);
  assert.ok(f.document.querySelector('.view-actions [aria-label="Open Markdown"]'));
  await f.view.onClose();
});
test('offline playback preserves prose and retries once when an online event restores connectivity', async () => {
  const f = setup();
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', {
    value: false,
    configurable: true,
  });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assert.equal(
    f.calls.some((c) => c[0] === 'player'),
    false,
  );
  assert.match(f.contentEl.textContent, /offline/u);
  assert.equal(
    f.contentEl.querySelector('.arbor-watch-text').textContent,
    'Transcript words here.',
  );
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', {
    value: true,
    configurable: true,
  });
  f.document.defaultView.dispatchEvent(new f.document.defaultView.Event('online'));
  await tick();
  f.document.defaultView.dispatchEvent(new f.document.defaultView.Event('online'));
  assert.equal(f.calls.filter((call) => call[0] === 'player').length, 1);
  assert.equal(f.calls.find((call) => call[0] === 'load')[1], 12);
  assert.doesNotMatch(f.contentEl.textContent, /offline/u);
  await f.view.onClose();
});
test('Keep clipping sends exact DOM range, preserves player across refresh, and blocks unsafe failure retries', async () => {
  Notice.messages.length = 0;
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  const playerBox = f.contentEl.querySelector('.arbor-watch-player');
  const text = f.contentEl.querySelector('.arbor-watch-text').firstChild;
  const range = f.document.createRange();
  range.setStart(text, 11);
  range.setEnd(text, 16);
  const selection = f.document.defaultView.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  const clip = [...f.document.querySelectorAll('button')].find(
    (b) => b.textContent === 'Keep clipping',
  );
  assert.equal(clip.disabled, false);
  const down = new f.document.defaultView.MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
  });
  clip.dispatchEvent(down);
  assert.equal(down.defaultPrevented, true);
  clip.click();
  await tick();
  await tick();
  assert.deepEqual(f.calls.find((c) => c[0] === 'clip')[3], [{ index: 0, from: 11, to: 16 }]);
  assert.deepEqual(Notice.messages, ['Clipped.']);
  assert.doesNotMatch(f.contentEl.textContent, /Clipped\./u);
  assert.equal(f.contentEl.querySelector('.arbor-watch-player'), playerBox);
  assert.equal(
    f.calls.some((c) => c[0] === 'destroy'),
    false,
  );
  assert.equal(
    [...f.document.querySelectorAll('button')].find((b) => b.textContent === 'Keep clipping')
      .disabled,
    true,
  );
  await f.view.onClose();

  const failed = setup();
  failed.services.clip = async () => {
    throw new Error('clip rejected');
  };
  await failed.view.onOpen();
  await failed.view.setState({ file: 'Video.md' }, {});
  const failedText = failed.contentEl.querySelector('.arbor-watch-text').firstChild;
  const failedRange = failed.document.createRange();
  failedRange.setStart(failedText, 0);
  failedRange.setEnd(failedText, 5);
  failed.document.defaultView.getSelection().addRange(failedRange);
  failed.document.dispatchEvent(new failed.document.defaultView.Event('selectionchange'));
  [...failed.document.querySelectorAll('button')]
    .find((b) => b.textContent === 'Keep clipping')
    .click();
  await tick();
  await tick();
  assert.match(failed.contentEl.querySelector('[role="alert"]').textContent, /clip rejected/u);
  assert.equal(
    [...failed.document.querySelectorAll('button')].find((b) => b.textContent === 'Keep clipping')
      .disabled,
    true,
  );
  await failed.view.onClose();
});
for (const [name, paragraphTop, initialScroll, expectedScroll] of [
  ['already spanning the viewport', 0, 0, 100],
  ['spanning both viewport edges', 150, 200, 250],
  ['partly below the viewport', 80, 0, 180],
  ['partly above the viewport', 120, 400, 220],
  ['entirely below the viewport', 250, 0, 350],
  ['entirely above the viewport', 0, 500, 100],
]) {
  test(`follow remains stable on repeated ticks for an oversized paragraph ${name}`, async () => {
    const f = setup();
    await f.view.onOpen();
    await f.view.setState({ file: 'Video.md' }, {});
    f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 100 });
    f.transcript.scrollTop = initialScroll;
    f.contentEl.querySelector('.arbor-watch-paragraph').getBoundingClientRect = () => {
      const top = paragraphTop - f.transcript.scrollTop;
      return { top, bottom: top + 300 };
    };
    const positions = [];
    for (let tick = 0; tick < 5; tick++) {
      f.callbacks.state('playing');
      positions.push(f.transcript.scrollTop);
    }
    assert.deepEqual(positions, Array(5).fill(expectedScroll));
    assert.equal(f.contentEl.scrollTop, 0, 'the video container never scrolls');
    await f.view.onClose();
  });
}

test('wheel intent without actual scrolling keeps follow active and transcript bookmarks remain a separate write', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 100 });
  f.contentEl.querySelector('.arbor-watch-paragraph').getBoundingClientRect = () => ({
    top: 100,
    bottom: 120,
  });
  f.callbacks.state('playing');
  assert.equal(f.transcript.scrollTop, 60);
  f.transcript.scrollTop = 0;
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll')); // Establish the viewport before new input.
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.callbacks.time(5);
  assert.equal(f.transcript.scrollTop, 60, 'wheel intent alone does not pause follow');
  assert.equal(f.contentEl.scrollTop, 0, 'follow only scrolls the transcript');
  f.contentEl.querySelector('.arbor-watch-text').getBoundingClientRect = () => ({
    top: 10,
    bottom: 20,
  });
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  await new Promise((resolve) => setTimeout(resolve, 430));
  await tick();
  assert.deepEqual(f.calls.find((c) => c[0] === 'save')[3], {
    bookmark: '0:04 · Transcript words here.',
  });
  assert.equal(
    f.calls.some((c) => c[0] === 'save' && 'playback_seconds' in c[3]),
    false,
  );
  await f.view.onClose();
});
test('older asynchronous source read cannot replace the newest file; closing during load ignores callbacks', async () => {
  const f = setup({ active: false });
  const older = new TFile('Older.md'),
    newer = new TFile('Newer.md');
  f.files.set(older.path, older);
  f.files.set(newer.path, newer);
  let release;
  const normalRead = f.services.read;
  f.services.read = async (file) => {
    if (file.path === older.path)
      return new Promise((resolve) => {
        release = () =>
          resolve({
            snapshot: 'older',
            title: 'Older',
            destination: {
              kind: 'video',
              url: 'https://youtube.com/watch?v=abcdefghijk',
              videoId: 'abcdefghijk',
              seconds: 0,
            },
            segments: [],
          });
      });
    return { ...(await normalRead(file)), title: 'Newer' };
  };
  await f.view.onOpen();
  const oldRead = f.view.setState({ file: older.path }, {});
  await tick();
  await f.view.setState({ file: newer.path }, {});
  release();
  await oldRead;
  assert.equal(f.view.getDisplayText(), 'Newer');

  let finishLoad;
  f.services.player = () => ({
    load: () =>
      new Promise((resolve) => {
        finishLoad = resolve;
      }),
    seek() {},
    pause() {},
    currentTime() {
      return 0;
    },
    observeTime() {
      return 0;
    },
    destroy() {
      f.calls.push(['destroy']);
    },
  });
  f.activate();
  await tick();
  const closing = f.view.onClose();
  finishLoad();
  await closing;
  await tick();
  assert.ok(f.calls.some((c) => c[0] === 'destroy'));
});
test('save conflict exposes Reload source and successful reload clears it', async () => {
  const f = setup();
  let fail = true;
  f.services.save = async () => {
    if (fail) throw new Error('stale snapshot');
    return 'fresh';
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  [...f.document.querySelectorAll('button')]
    .find((b) => b.textContent === 'Continue from here')
    .click();
  await tick();
  await tick();
  assert.match(f.contentEl.querySelector('[role="alert"]').textContent, /stale snapshot/u);
  fail = false;
  [...f.document.querySelectorAll('button')].find((b) => b.textContent === 'Reload source').click();
  await tick();
  assert.equal(f.contentEl.querySelector('[role="alert"]'), null);
  assert.equal(f.calls.filter((c) => c[0] === 'read').length, 2);
  await f.view.onClose();
});
test('pending and in-flight autosaves cannot end timestamp inspection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = setup();
  const button = (label) =>
    [...f.document.querySelectorAll('button')].find((b) => b.textContent === label);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  f.callbacks.time(120);
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  t.mock.timers.tick(5001);
  await tick();
  assert.equal(
    f.calls.some((c) => c[0] === 'save'),
    false,
  );
  button('Return to saved position').click();
  let release;
  const save = f.services.save;
  f.services.save = async (...args) => {
    await new Promise((resolve) => (release = resolve));
    return save(...args);
  };
  f.callbacks.time(125);
  t.mock.timers.tick(5001);
  await tick();
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  release();
  await tick();
  await tick();
  assert.ok(button('Continue from here'));
  f.callbacks.time(6);
  f.callbacks.state('paused');
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'save').length, 1);
  f.services.save = save;
  button('Continue from here').click();
  await tick();
  assert.deepEqual(f.calls.filter((c) => c[0] === 'save').at(-1)[3], { playback_seconds: 6 });
  await f.view.onClose();
});
test('Reload source destroys the previous video and ignores its late callbacks', async () => {
  const f = setup();
  const button = (label) =>
    [...f.document.querySelectorAll('button')].find((b) => b.textContent === label);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  const old = f.callbacks;
  f.services.save = async () => {
    throw new Error('Source changed');
  };
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  button('Continue from here').click();
  await tick();
  await tick();
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot: 'new video',
    destination: {
      kind: 'video',
      videoId: 'M7lc1UVf-VE',
      url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      seconds: 0,
    },
  });
  button('Reload source').click();
  await tick();
  await tick();
  assert.ok(f.calls.some((c) => c[0] === 'destroy'));
  assert.ok(f.contentEl.querySelector('.arbor-watch-player'));
  let writes = 0;
  f.services.save = async () => {
    writes++;
    return 'new';
  };
  old.time(900);
  old.state('paused');
  await tick();
  assert.equal(writes, 0);
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'player').at(-1)[1], 'M7lc1UVf-VE');
  await f.view.onClose();
});
test('navigation flushes a bookmark against an in-flight progress write confirmed for the old file', async () => {
  const f = setup({ active: true });
  const save = f.services.save;
  let release,
    first = true;
  f.services.save = async (...args) => {
    if (first) {
      first = false;
      await new Promise((resolve) => {
        release = resolve;
      });
    }
    return save(...args);
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.callbacks.time(18);
  f.callbacks.state('paused');
  await tick();
  f.contentEl.querySelector('.arbor-watch-text').getBoundingClientRect = () => ({
    top: 10,
    bottom: 20,
  });
  f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 600 });
  f.transcript.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'PageDown' }),
  );
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  const next = new TFile('Other.md');
  f.files.set(next.path, next);
  const navigation = f.view.setState({ file: next.path }, {});
  release();
  await navigation;
  const saves = f.calls.filter((call) => call[0] === 'save');
  assert.equal(saves[1][1], 'Video.md');
  assert.equal(saves[1][2], 'saved');
  assert.equal(saves[1][3].bookmark, '0:04 · Transcript words here.');
  await f.view.onClose();
});

for (const delivered of [true, false]) {
  test(`clipping completion preserves browsing during its pending save when the scroll event is ${delivered ? 'already delivered' : 'still queued'}`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = activeCueFixture();
    const player = f.services.player;
    f.services.player = (...args) => ({ ...player(...args), currentTime: () => 23 });
    let finish;
    const clip = f.services.clip;
    f.services.clip = async (...args) => {
      await new Promise((resolve) => {
        finish = resolve;
      });
      return clip(...args);
    };
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    transcriptGeometry(f);
    const node = f.transcript.querySelector('.arbor-watch-text').firstChild;
    const range = f.document.createRange();
    range.setStart(node, 2);
    range.setEnd(node, 6);
    const selection = f.document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
    f.view.keepClipping();
    await tick();
    assert.equal(typeof finish, 'function');
    assert.equal(f.transcript.scrollTop, 0);
    f.callbacks.time(23);
    assertActiveCue(f, 3);
    f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
    f.transcript.scrollTop = 100;
    if (delivered) f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
    assert.equal(selection.getRangeAt(0), range);
    assert.equal(range.startContainer, node);
    assert.equal(range.startOffset, 2);
    assert.equal(range.endOffset, 6);
    assert.equal(selection.toString(), 'rst ');
    finish();
    await tick();
    await tick();
    assert.equal(
      f.transcript.scrollTop,
      100,
      'capture completion must restore the viewport at completion, not capture start',
    );
    assert.equal(f.contentEl.querySelector('.arbor-watch-return-playback').hidden, false);
    assertActiveCue(f, 3);
    if (!delivered) f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
    f.callbacks.time(24);
    assert.equal(
      f.transcript.scrollTop,
      100,
      'the next playback tick cannot undo pending manual browsing',
    );
    assert.equal(f.contentEl.querySelector('.arbor-watch-return-playback').hidden, false);
    assertActiveCue(f, 3);
    assert.deepEqual(f.calls.find((call) => call[0] === 'clip')[3], [{ index: 0, from: 2, to: 6 }]);
    assert.equal(f.calls.filter((call) => call[0] === 'clip').length, 1);
    assert.equal(
      f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
      false,
    );
    await f.view.onClose();
  });
}

for (const delivered of [true, false]) {
  test(`paused full render after pending-player background cancellation preserves the current point (${delivered ? 'delivered' : 'queued'} scroll event)`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = activeCueFixture();
    const read = f.services.read;
    f.services.read = async (file) => ({
      ...(await read(file)),
      bookmark: '0:20 · Final paragraph.',
    });
    f.document.defaultView.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('arbor-watch-paragraph')) {
        const top =
          Number(this.dataset.index) * 200 - this.closest('.arbor-watch-transcript').scrollTop;
        return { top, bottom: top + 80 };
      }
      return { top: 0, bottom: this.classList.contains('arbor-watch-transcript') ? 100 : 0 };
    };
    let finishLoading;
    const player = f.services.player;
    f.services.player = (...args) => ({
      ...player(...args),
      load: () =>
        new Promise((resolve) => {
          finishLoading = resolve;
        }),
    });
    await f.view.onOpen();
    await f.view.setState({ file: f.file.path }, {});
    assert.equal(
      f.transcript.scrollTop,
      580,
      'the initial saved bookmark has its normal restore behavior',
    );
    const original = f.transcript;
    const finishOld = finishLoading;
    original.dispatchEvent(new f.document.defaultView.Event('wheel'));
    original.scrollTop = 100;
    if (delivered) original.dispatchEvent(new f.document.defaultView.Event('scroll'));
    f.deactivate(); // Cancelling the pending player rebuilds the full same-source view.
    assert.notEqual(f.transcript, original);
    assert.equal(original.isConnected, false);
    assert.equal(
      f.transcript.scrollTop,
      100,
      'neither the full render nor its saved bookmark can overwrite browsing',
    );
    assert.equal(f.contentEl.querySelector('.arbor-watch-return-playback').hidden, false);
    if (!delivered) f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
    finishOld();
    await tick();
    f.activate();
    await tick();
    f.callbacks.time(23);
    assert.equal(f.transcript.scrollTop, 100);
    assertActiveCue(f, 3);
    assert.equal(
      f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
      false,
    );
    finishLoading();
    await tick();
    await f.view.onClose();
  });
}

test('paused fast Done render preserves pending manual browsing despite native empty reflow and a saved bookmark', async () => {
  const f = activeCueFixture();
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    bookmark: '0:20 · Final paragraph.',
  });
  f.document.defaultView.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.classList.contains('arbor-watch-paragraph')) {
      const top =
        Number(this.dataset.index) * 200 - this.closest('.arbor-watch-transcript').scrollTop;
      return { top, bottom: top + 80 };
    }
    return { top: 0, bottom: this.classList.contains('arbor-watch-transcript') ? 100 : 0 };
  };
  await f.view.onOpen();
  await f.view.setState({ file: f.file.path }, {});
  const transcript = f.transcript;
  const player = f.contentEl.querySelector('.arbor-watch-player');
  const empty = transcript.empty;
  transcript.empty = function () {
    empty.call(this);
    this.scrollTop = 0; // Model the browser reflow that jsdom cannot perform when prose is removed.
  };
  transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  transcript.scrollTop = 100; // Its scroll event remains queued until after render.
  f.document.querySelector('.view-actions [aria-label="Done"]').click();
  await tick();
  await tick();
  assert.equal(f.transcript, transcript);
  assert.equal(f.contentEl.querySelector('.arbor-watch-player'), player);
  assert.equal(f.transcript.scrollTop, 100);
  assert.equal(f.contentEl.querySelector('.arbor-watch-return-playback').hidden, false);
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  f.callbacks.time(23);
  assert.equal(f.transcript.scrollTop, 100);
  assertActiveCue(f, 3);
  assert.equal(
    f.calls.some((call) => call[0] === 'seek' || call[0] === 'save'),
    false,
  );
  await f.view.onClose();
});

test('queued bookmark writes use the confirmed clipping snapshot', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  const node = f.contentEl.querySelector('.arbor-watch-text').firstChild;
  const range = f.document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, 10);
  f.document.getSelection().addRange(range);
  f.contentEl
    .querySelector('.arbor-watch-transcript')
    .dispatchEvent(new f.document.defaultView.Event('mouseup'));
  let release;
  const clip = f.services.clip;
  f.services.clip = async (...args) => {
    await new Promise((resolve) => (release = resolve));
    return clip(...args);
  };
  [...f.document.querySelectorAll('button')].find((b) => b.textContent === 'Keep clipping').click();
  await tick();
  f.contentEl.querySelector('.arbor-watch-text').getBoundingClientRect = () => ({
    top: 10,
    bottom: 20,
  });
  f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 600 });
  f.transcript.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  const closing = f.view.onClose();
  release();
  await closing;
  assert.equal(f.calls.find((c) => c[0] === 'save')[2], 'clipped');
});
test('closing immediately after a keyboard scroll flushes the pending transcript bookmark', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.contentEl.querySelector('.arbor-watch-text').getBoundingClientRect = () => ({
    top: 10,
    bottom: 20,
  });
  f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 600 });
  f.transcript.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
  );
  f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
  await f.view.onClose();
  assert.deepEqual(
    f.calls.filter((c) => c[0] === 'save').map((c) => c[3]),
    [{ bookmark: '0:04 · Transcript words here.' }],
  );
});
test('following playback never captures a transcript bookmark after earlier pointer interaction', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.transcript.getBoundingClientRect = () => ({ top: 0, bottom: 100 });
  f.contentEl.querySelector('.arbor-watch-paragraph').getBoundingClientRect = () => ({
    top: 100,
    bottom: 120,
  });
  f.contentEl.querySelector('.arbor-watch-text').getBoundingClientRect = () => ({
    top: 10,
    bottom: 20,
  });
  f.transcript.dispatchEvent(
    new f.document.defaultView.MouseEvent('pointerdown', { button: 0, bubbles: true }),
  );
  f.document.dispatchEvent(new f.document.defaultView.MouseEvent('pointerup', { button: 0 }));
  let scroll = 0;
  Object.defineProperty(f.transcript, 'scrollTop', {
    get: () => scroll,
    set(value) {
      scroll = value;
      f.transcript.dispatchEvent(new f.document.defaultView.Event('scroll'));
    },
  });
  f.callbacks.state('playing');
  await new Promise((resolve) => setTimeout(resolve, 430));
  assert.equal(
    f.calls.some((c) => c[0] === 'save' && 'bookmark' in c[3]),
    false,
  );
  assert.equal(scroll, 60);
  await f.view.onClose();
});
test('background restored videos wait for activation and start only once', async () => {
  const f = setup({ active: false });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assert.equal(
    f.calls.some((c) => c[0] === 'player'),
    false,
  );
  f.activate();
  await tick();
  f.activate();
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'player').length, 1);
  await f.view.onClose();
});
test('leaving a Watch tab pauses playback and cancels pending autoplay until reactivation', async () => {
  const ready = setup({ active: true });
  await ready.view.onOpen();
  await ready.view.setState({ file: 'Video.md' }, {});
  await tick();
  ready.deactivate();
  assert.ok(ready.calls.some((c) => c[0] === 'pause'));
  await ready.view.onClose();

  const f = setup({ active: true });
  const factory = f.services.player;
  let finish;
  f.services.player = (...args) => ({
    ...factory(...args),
    load: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.deactivate();
  assert.equal(f.calls.filter((c) => c[0] === 'destroy').length, 1);
  finish();
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'player').length, 1);
  f.activate();
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'player').length, 2);
  finish();
  await tick();
  await f.view.onClose();
});

test('missing captions are automatically fetched and saved without replacing the live player', async () => {
  const f = setup({ active: true });
  let saved = false;
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot: saved ? 'caption snapshot' : 'source-Video.md',
    hasTranscript: saved,
    segments: saved ? [{ text: 'Real caption words.', lineStart: 4, lineEnd: 4, seconds: 12 }] : [],
  });
  f.services.fetchTranscript = async (file) => {
    f.calls.push(['fetch', file.path]);
    return { markdown: '0:12 · Real caption words.', videoId: 'abcdefghijk' };
  };
  f.services.saveTranscript = async (file, snapshot, markdown) => {
    f.calls.push(['transcript-save', file.path, snapshot, markdown]);
    saved = true;
    return 'caption snapshot';
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.callbacks.error('Device blocked automatic playback.');
  await tick();
  await tick();
  assert.equal(f.contentEl.querySelector('.arbor-watch-text').textContent, 'Real caption words.');
  assert.match(
    f.contentEl.querySelector('.arbor-watch-status').textContent,
    /blocked automatic playback/u,
  );
  assert.equal(f.calls.filter((c) => c[0] === 'player').length, 1);
  assert.equal(f.calls.filter((c) => c[0] === 'fetch').length, 1);
  assert.equal(f.calls.find((c) => c[0] === 'transcript-save')[2], 'source-Video.md');
  f.activate();
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'fetch').length, 1);
  await f.view.onClose();
});
test('blocked captions show a paste fallback and import through guarded saving', async () => {
  const f = setup({ active: true });
  let imported = false;
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot: imported ? 'import snapshot' : 'source-Video.md',
    hasTranscript: imported,
    segments: imported ? [{ text: 'Pasted transcript.', lineStart: 4, lineEnd: 4 }] : [],
  });
  f.services.fetchTranscript = async () => {
    throw new Error('Public captions unavailable.');
  };
  f.services.pasteTranscript = async () => 'Pasted transcript.';
  f.services.parseTranscript = (text) => ({ markdown: text });
  f.services.saveTranscript = async () => {
    imported = true;
    return 'import snapshot';
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  assert.match(
    f.contentEl.querySelector('.arbor-watch-transcript').textContent,
    /Public captions unavailable/u,
  );
  [...f.document.querySelectorAll('button')]
    .find((b) => b.textContent === 'Paste transcript')
    .click();
  await tick();
  await tick();
  assert.equal(f.contentEl.querySelector('.arbor-watch-text').textContent, 'Pasted transcript.');
  assert.equal(f.calls.filter((c) => c[0] === 'player').length, 1);
  await f.view.onClose();
});
test('malformed paste leaves recovery actions enabled and a corrected paste can succeed', async () => {
  const f = setup({ active: true });
  let saved = false;
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot: saved ? 'pasted' : 'source-Video.md',
    hasTranscript: saved,
    segments: saved ? [{ text: 'Corrected transcript.', lineStart: 4, lineEnd: 4 }] : [],
  });
  f.services.fetchTranscript = async () => {
    throw new Error('Captions unavailable.');
  };
  const inputs = ['bad', 'Corrected transcript.'];
  f.services.pasteTranscript = async () => inputs.shift();
  f.services.parseTranscript = (text) => {
    if (text === 'bad') throw new Error('Invalid subtitle cue.');
    return { markdown: text };
  };
  f.services.saveTranscript = async () => {
    saved = true;
    return 'pasted';
  };
  const button = (label) =>
    [...f.document.querySelectorAll('button')].find((b) => b.textContent === label);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  button('Paste transcript').click();
  await tick();
  assert.match(f.contentEl.textContent, /Invalid subtitle cue/u);
  assert.equal(button('Get transcript').disabled, false);
  assert.equal(button('Paste transcript').disabled, false);
  button('Paste transcript').click();
  await tick();
  await tick();
  assert.equal(
    f.contentEl.querySelector('.arbor-watch-text')?.textContent,
    'Corrected transcript.',
  );
  await f.view.onClose();
});

test('native Done cannot rebind fetched captions to a different video source', async () => {
  const f = setup({ active: true });
  const read = f.services.read;
  let version = 1,
    saved = false,
    finishOld;
  const appends = [];
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot: saved ? 'new-saved' : 'v' + version,
    hasTranscript: saved,
    segments: saved ? [{ text: 'New captions.', lineStart: 4, lineEnd: 4, seconds: 0 }] : [],
    destination: {
      kind: 'video',
      url: 'https://youtube.com/watch?v=' + (version === 1 ? 'abcdefghijk' : '12345678901'),
      videoId: version === 1 ? 'abcdefghijk' : '12345678901',
      seconds: 0,
    },
  });
  f.services.fetchTranscript = () =>
    version === 1
      ? new Promise((resolve) => {
          finishOld = resolve;
        })
      : Promise.resolve({ markdown: '0:00 · New captions.', videoId: '12345678901' });
  f.services.saveTranscript = async (_file, snapshot, markdown, videoId) => {
    appends.push({ snapshot, markdown, videoId });
    saved = true;
    return 'new-saved';
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  version = 2;
  f.document.querySelector('.view-actions [aria-label="Done"]').click();
  await tick();
  await tick();
  finishOld({ markdown: '0:00 · Old captions.', videoId: 'abcdefghijk' });
  await tick();
  await tick();
  assert.deepEqual(appends, [
    { snapshot: 'v2', markdown: '0:00 · New captions.', videoId: '12345678901' },
  ]);
  assert.equal(f.calls.filter((call) => call[0] === 'player').at(-1)[1], '12345678901');
  await f.view.onClose();
});

test('missing playback schema never poisons a slow transcript append or attempts progress writes', async () => {
  const f = setup({ active: true });
  let saved = false,
    finishFetch;
  const read = f.services.read;
  f.services.read = async (file) => ({
    ...(await read(file)),
    playbackSupported: false,
    snapshot: saved ? 'captions' : 'source-Video.md',
    hasTranscript: saved,
    segments: saved ? [{ text: 'Caption survives.', lineStart: 4, lineEnd: 4, seconds: 12 }] : [],
  });
  f.services.fetchTranscript = () =>
    new Promise((resolve) => {
      finishFetch = resolve;
    });
  f.services.save = async () => {
    f.calls.push(['invalid-progress']);
    throw new Error('Missing Number schema');
  };
  f.services.saveTranscript = async () => {
    saved = true;
    return 'captions';
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  f.callbacks.time(18);
  f.callbacks.state('paused');
  await tick();
  finishFetch({ markdown: '0:12 · Caption survives.', videoId: 'abcdefghijk' });
  await tick();
  await tick();
  assert.equal(
    f.calls.some((c) => c[0] === 'invalid-progress'),
    false,
  );
  assert.equal(f.contentEl.querySelector('.arbor-watch-text')?.textContent, 'Caption survives.');
  assert.match(f.contentEl.textContent, /playback_seconds.*Number/u);
  await f.view.onClose();
});

test('closing while progress is flushing cannot start a late transcript append', async () => {
  const f = setup({ active: true });
  const read = f.services.read;
  f.services.read = async (file) => ({ ...(await read(file)), hasTranscript: false, segments: [] });
  let finishFetch,
    finishSave,
    appends = 0;
  f.services.fetchTranscript = () =>
    new Promise((resolve) => {
      finishFetch = resolve;
    });
  f.services.save = () =>
    new Promise((resolve) => {
      finishSave = () => resolve('saved');
    });
  f.services.saveTranscript = async () => {
    appends++;
    return 'captions';
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  f.callbacks.time(18);
  const closing = f.view.onClose();
  await tick();
  assert.ok(
    f.calls.some((call) => call[0] === 'destroy'),
    'closing must destroy before the blocked write settles',
  );
  assert.ok(f.calls.some((call) => call[0] === 'pause'));
  finishFetch({ markdown: '0:12 · Too late.', videoId: 'abcdefghijk' });
  await tick();
  finishSave();
  await closing;
  await tick();
  assert.equal(appends, 0);
});

test('refreshing a changed video cancels its old caption result and retrieves the new video', async () => {
  const f = setup({ active: true });
  const read = f.services.read;
  let version = 1,
    saved = false,
    finishOld;
  const appends = [];
  f.services.read = async (file) => ({
    ...(await read(file)),
    snapshot: saved ? 'saved-new' : 'version-' + version,
    destination: {
      kind: 'video',
      url: 'https://youtube.com/watch?v=' + (version === 1 ? 'abcdefghijk' : '12345678901'),
      videoId: version === 1 ? 'abcdefghijk' : '12345678901',
      seconds: 0,
    },
    hasTranscript: saved,
    segments: saved ? [{ text: 'New video captions.', lineStart: 4, lineEnd: 4, seconds: 1 }] : [],
  });
  f.services.fetchTranscript = () =>
    version === 1
      ? new Promise((resolve) => {
          finishOld = resolve;
        })
      : Promise.resolve({ markdown: '0:01 · New video captions.', videoId: '12345678901' });
  f.services.saveTranscript = async (_file, _snapshot, markdown) => {
    appends.push(markdown);
    saved = true;
    return 'saved-new';
  };
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  version = 2;
  await f.view.refreshIfChanged();
  await tick();
  await tick();
  finishOld({ markdown: '0:01 · Old video captions.', videoId: 'abcdefghijk' });
  await tick();
  await tick();
  assert.deepEqual(appends, ['0:01 · New video captions.']);
  assert.equal(f.contentEl.querySelector('.arbor-watch-text')?.textContent, 'New video captions.');
  await f.view.onClose();
});

test('native Open Markdown flushes before navigation; close destroys player', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  await tick();
  f.callbacks.time(25);
  f.document.querySelector('.view-actions [aria-label="Open Markdown"]').click();
  await tick();
  assert.ok(
    f.calls.findIndex((c) => c[0] === 'save') < f.calls.findIndex((c) => c[0] === 'markdown'),
  );
  await f.view.onClose();
  assert.ok(f.calls.some((c) => c[0] === 'destroy'));
});
