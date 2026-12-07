import assert from 'node:assert/strict';
import test from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture, TFile } from './support/queue-host.mjs';

const host = new URL('./support/queue-host.mjs', import.meta.url).href;
const { WatchView } = await bundleTest("export { WatchView } from './src/watch/view.ts';", {
  obsidian: `export { ItemView, TFile, Notice } from '${host}';`,
});
const tick = () => new Promise((resolve) => setImmediate(resolve));

// Only the Obsidian host, persistence and native media boundary are doubled.
// WatchView constructs the real LocalWatchPlayer. Media pause changes paused
// synchronously, while its event waits for an explicit media-task delivery.
async function fixture(t) {
  const document = documentFixture(
    '<section id="watch"><div class="view-header-title"></div><div id="content"></div></section>',
  );
  const win = document.defaultView;
  win.HTMLElement.prototype.createSpan = function (options = {}) {
    return this.createEl('span', options);
  };
  const media = win.HTMLMediaElement.prototype;
  const states = new WeakMap();
  const state = (video) => {
    if (!states.has(video)) states.set(video, { paused: true, ended: false, seconds: 0 });
    return states.get(video);
  };
  const calls = { play: 0, pause: 0, load: 0, seek: [], saves: [] };
  const events = [];
  let unreadableState = false;
  const queue = (video, name) => {
    events.push(() => video.dispatchEvent(new win.Event(name)));
  };
  Object.defineProperties(media, {
    paused: {
      configurable: true,
      get() {
        if (unreadableState) throw new Error('Media state is unavailable.');
        return state(this).paused;
      },
    },
    ended: {
      configurable: true,
      get() {
        return state(this).ended;
      },
    },
    duration: {
      configurable: true,
      get() {
        return 300;
      },
    },
    currentTime: {
      configurable: true,
      get() {
        return state(this).seconds;
      },
      set(seconds) {
        calls.seek.push(seconds);
        state(this).seconds = seconds;
      },
    },
  });
  media.load = () => calls.load++;
  media.play = function () {
    calls.play++;
    if (state(this).paused) {
      state(this).paused = false;
      queue(this, 'playing');
    }
    return Promise.resolve();
  };
  media.pause = function () {
    calls.pause++;
    if (!state(this).paused) {
      state(this).paused = true;
      queue(this, 'pause');
    }
  };

  const file = new TFile('Video.md');
  const contentEl = document.querySelector('#content');
  let leafChanged;
  let snapshot = 'original';
  const app = {
    vault: { getAbstractFileByPath: (path) => (path === file.path ? file : null) },
    workspace: {
      activeLeaf: null,
      on(name, callback) {
        assert.equal(name, 'active-leaf-change');
        leafChanged = callback;
        return {};
      },
    },
  };
  const leaf = { app, contentEl };
  app.workspace.activeLeaf = leaf;
  const view = new WatchView(leaf, {
    async read() {
      return {
        snapshot,
        title: 'Cached video',
        destination: {
          kind: 'video',
          videoId: 'abcdefghijk',
          url: 'https://youtube.com/watch?v=abcdefghijk',
          seconds: 0,
        },
        localVideoUrl: 'app://local/cached.mp4',
        seconds: 12,
        segments: [
          { text: 'Earlier transcript passage.', lineStart: 1, lineEnd: 1, seconds: 4 },
          { text: 'Current transcript passage.', lineStart: 2, lineEnd: 2, seconds: 24 },
        ],
      };
    },
    async save(savedFile, previous, patch) {
      assert.equal(savedFile, file);
      assert.equal(previous, snapshot);
      calls.saves.push({ ...patch });
      snapshot = `saved-${calls.saves.length}`;
      return snapshot;
    },
    canClip: () => true,
    async clip() {
      assert.fail('Resuming must not create a clipping.');
    },
    async markdown() {},
    async done() {
      return 'Done.';
    },
  });
  view.containerEl = document.querySelector('#watch');
  t.after(async () => {
    unreadableState = false;
    await view.onClose();
    win.close();
  });
  const deliverMediaEvents = () => {
    while (events.length) events.shift()();
  };
  await view.onOpen();
  await view.setState({ file: file.path }, {});
  const video = contentEl.querySelector('video');
  assert.ok(video, 'Watch uses the actual local player');
  assert.equal(contentEl.querySelector('iframe'), null);
  assert.equal(document.querySelector('script'), null);
  video.dispatchEvent(new win.Event('loadedmetadata'));
  await tick();
  deliverMediaEvents();
  assert.equal(calls.play, 1, 'metadata initiates one fresh autoplay request');
  assert.equal(video.paused, false);
  assert.deepEqual(calls.seek, [12]);
  assert.deepEqual(calls.saves, [], 'metadata restoration is not watching evidence');
  return {
    document,
    contentEl,
    view,
    video,
    calls,
    deliverMediaEvents,
    activate() {
      app.workspace.activeLeaf = leaf;
      leafChanged(leaf);
    },
    deactivate() {
      app.workspace.activeLeaf = null;
      leafChanged(null);
    },
    advance(seconds) {
      state(video).seconds = seconds;
      video.dispatchEvent(new win.Event('timeupdate'));
    },
    unreadable(value) {
      unreadableState = value;
    },
  };
}

test('a native intentional pause before its queued callback is not overridden on Watch return', async (t) => {
  const f = await fixture(t);
  f.video.pause();
  assert.equal(f.video.paused, true, 'the native pause takes effect before its event');
  f.deactivate();
  // The last delivered state is still playing when Watch captures departure.
  f.deliverMediaEvents();
  await tick();
  f.deactivate();
  f.activate();
  f.activate();
  f.deliverMediaEvents();
  assert.equal(f.video.paused, true);
  assert.equal(f.calls.play, 1, 'return must preserve the intentional pause');
  assert.equal(f.calls.load, 1);
  assert.deepEqual(f.calls.seek, [12]);
});

test('a genuinely playing cached video resumes once without reload, seek or lost selection/progress', async (t) => {
  const f = await fixture(t);
  f.advance(26);
  const paragraph = f.contentEl.querySelectorAll('.arbor-watch-paragraph')[1];
  const text = paragraph.querySelector('.arbor-watch-text').firstChild;
  const range = f.document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, 7);
  const selection = f.document.getSelection();
  selection.addRange(range);
  f.document.dispatchEvent(new f.document.defaultView.Event('selectionchange'));
  const clipAction = f.document.querySelector('[aria-label="Keep clipping"]');
  assert.equal(clipAction.hidden, false);

  f.deactivate();
  assert.equal(f.video.paused, true);
  f.deliverMediaEvents();
  await tick();
  f.deactivate();
  f.activate();
  f.activate();
  f.deliverMediaEvents();
  await tick();
  assert.equal(f.calls.play, 2, 'exactly one resume follows the initial autoplay');
  assert.equal(f.video.paused, false);
  assert.equal(f.contentEl.querySelector('video'), f.video);
  assert.equal(f.calls.load, 1, 'return does not reload media');
  assert.deepEqual(f.calls.seek, [12], 'return does not seek to an old saved position');
  assert.equal(f.view.playbackObservation().seconds, 26);
  assert.equal(f.view.playbackObservation().activeCueSeconds, 24);
  assert.equal(f.contentEl.querySelectorAll('.arbor-watch-paragraph')[1], paragraph);
  assert.equal(selection.toString(), 'Current');
  assert.equal(selection.getRangeAt(0).startContainer, text);
  assert.equal(selection.getRangeAt(0).startOffset, 0);
  assert.equal(selection.getRangeAt(0).endContainer, text);
  assert.equal(selection.getRangeAt(0).endOffset, 7);
  assert.equal(clipAction.hidden, false);
  assert.deepEqual(f.calls.saves, [{ playback_seconds: 26 }]);
});

test('background pause and resume retain inspection without adopting it as saved progress', async (t) => {
  const f = await fixture(t);
  f.contentEl.querySelector('.arbor-watch-paragraph').click();
  const continueAction = f.document.querySelector('[aria-label="Continue from here"]');
  assert.equal(continueAction.hidden, false);
  f.deactivate();
  f.deliverMediaEvents();
  await tick();
  f.activate();
  f.deliverMediaEvents();
  await tick();
  assert.equal(f.calls.play, 2);
  assert.equal(f.calls.load, 1);
  assert.deepEqual(f.calls.seek, [12, 4]);
  assert.equal(f.view.playbackObservation().seconds, 4);
  assert.equal(f.view.playbackObservation().activeCueSeconds, 4);
  assert.equal(continueAction.hidden, false, 'resuming does not end inspection');
  assert.deepEqual(f.calls.saves, [], 'inspection is not adopted by background pause/resume');
  f.document.querySelector('[aria-label="Return to saved position"]').click();
  assert.equal(f.view.playbackObservation().seconds, 12);
});

test('an unreadable native playback snapshot does not fall back to a stale playing callback', async (t) => {
  const f = await fixture(t);
  f.unreadable(true);
  assert.doesNotThrow(() => f.deactivate());
  assert.deepEqual(f.calls.saves, [], 'the passive snapshot does not publish progress');
  f.unreadable(false);
  f.deliverMediaEvents();
  await tick();
  f.activate();
  f.activate();
  f.deliverMediaEvents();
  assert.equal(f.calls.play, 1, 'an unknown authoritative state must not authorize resume');
  assert.equal(f.video.paused, true);
  assert.equal(f.calls.load, 1);
  assert.deepEqual(f.calls.seek, [12]);
  assert.equal(f.contentEl.querySelector('.arbor-watch-status').textContent, '');
});
