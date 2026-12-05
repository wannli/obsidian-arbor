import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture, TFile } from './support/queue-host.mjs';
const host = new URL('./support/queue-host.mjs', import.meta.url).href;
const { WatchView, watchViewType } = await bundleTest(
  "export {WatchView,watchViewType} from './src/watch/view.ts';",
  { obsidian: `export {ItemView,TFile} from '${host}';` },
);
const tick = () => new Promise((resolve) => setImmediate(resolve));
function setup() {
  const document = documentFixture();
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
        pause() {},
        currentTime() {
          return 8;
        },
        destroy() {
          calls.push(['destroy']);
        },
      };
    },
  };
  return {
    document,
    contentEl,
    file,
    files,
    calls,
    services,
    get callbacks() {
      return callbacks;
    },
    view: new WatchView(leaf, services),
  };
}
test('Watch detail loads by path, displays selectable transcript and does not autoplay', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  assert.equal(watchViewType, 'arbor-youtube-watch');
  assert.equal(
    f.contentEl.querySelector('.arbor-watch-text').textContent,
    'Transcript words here.',
  );
  assert.equal(
    f.calls.some((c) => c[0] === 'player'),
    false,
  );
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
  await tick();
  assert.equal(f.calls.find((c) => c[0] === 'load')[1], 12);
  assert.equal(
    [...f.contentEl.querySelectorAll('button')].some((b) => b.textContent === 'Hide player'),
    true,
  );
  await f.view.onClose();
});
test('inspection does not persist and Return restores the last saved position', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
  await tick();
  f.contentEl.querySelector('.arbor-watch-seek').click();
  assert.equal(
    f.calls.some((c) => c[0] === 'save'),
    false,
  );
  [...f.contentEl.querySelectorAll('button')]
    .find((b) => b.textContent === 'Return to saved position')
    .click();
  assert.equal(f.calls.filter((c) => c[0] === 'seek').at(-1)[1], 12);
  f.contentEl.querySelector('.arbor-watch-seek').click();
  [...f.contentEl.querySelectorAll('button')]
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
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
  await tick();
  f.callbacks.time(15);
  f.callbacks.time(18);
  assert.equal(f.calls.filter((c) => c[0] === 'save').length, 0);
  const second = new TFile('Other.md');
  f.files.set(second.path, second);
  await f.view.setState({ file: second.path }, {});
  const saves = f.calls.filter((c) => c[0] === 'save');
  assert.equal(saves.length, 1);
  assert.equal(saves[0][1], 'Video.md');
  f.callbacks.time(40);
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
    [...f.contentEl.querySelectorAll('button')].some((b) => b.textContent === 'Load video'),
    false,
  );
  await f.view.setState({ file: 'gone.md' }, {});
  assert.match(f.contentEl.textContent, /unavailable/u);
  assert.ok(
    [...f.contentEl.querySelectorAll('button')].some((b) => b.textContent === 'Back to Watch list'),
  );
  await f.view.onClose();
});
test('offline Load does not create a player and preserves transcript text', async () => {
  const f = setup();
  Object.defineProperty(f.document.defaultView.navigator, 'onLine', { value: false });
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
  assert.equal(
    f.calls.some((c) => c[0] === 'player'),
    false,
  );
  assert.match(f.contentEl.textContent, /offline/u);
  assert.equal(
    f.contentEl.querySelector('.arbor-watch-text').textContent,
    'Transcript words here.',
  );
  await f.view.onClose();
});
test('Keep clipping sends exact DOM range, preserves player across refresh, and leaves failed selection usable', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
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
  const clip = [...f.contentEl.querySelectorAll('button')].find(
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
  assert.equal(f.contentEl.querySelector('.arbor-watch-player'), playerBox);
  assert.equal(
    f.calls.some((c) => c[0] === 'destroy'),
    false,
  );
  assert.equal(
    [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Keep clipping')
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
  [...failed.contentEl.querySelectorAll('button')]
    .find((b) => b.textContent === 'Keep clipping')
    .click();
  await tick();
  await tick();
  assert.match(failed.contentEl.querySelector('[role="alert"]').textContent, /clip rejected/u);
  assert.equal(
    [...failed.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Keep clipping')
      .disabled,
    false,
  );
  await failed.view.onClose();
});
test('follow tracks playback ticks, manual scroll disables follow, and bookmark is a separate write', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  let scrolls = 0;
  f.contentEl.querySelector('.arbor-watch-paragraph').scrollIntoView = () => scrolls++;
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Follow: off').click();
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
  await tick();
  f.callbacks.state('playing');
  assert.equal(scrolls, 1);
  f.callbacks.time(5);
  assert.equal(scrolls, 2);
  const transcript = f.contentEl.querySelector('.arbor-watch-transcript');
  f.contentEl.dispatchEvent(new f.document.defaultView.Event('wheel'));
  assert.equal(
    [...f.contentEl.querySelectorAll('button')]
      .find((b) => b.textContent.startsWith('Follow:'))
      .getAttribute('aria-pressed'),
    'false',
  );
  f.callbacks.state('playing');
  assert.equal(scrolls, 2);
  const text = f.contentEl.querySelector('.arbor-watch-text');
  text.getBoundingClientRect = () => ({ top: 10, bottom: 20 });
  f.contentEl.getBoundingClientRect = () => ({ top: 0, bottom: 600 });
  f.contentEl.dispatchEvent(new f.document.defaultView.Event('scroll'));
  await new Promise((resolve) => setTimeout(resolve, 430));
  await tick();
  assert.deepEqual(f.calls.find((c) => c[0] === 'save')[3], { bookmark: 'Transcript words here.' });
  assert.equal(
    f.calls.some((c) => c[0] === 'save' && 'playback_seconds' in c[3]),
    false,
  );
  await f.view.onClose();
});
test('older asynchronous source read cannot replace the newest file; closing during load ignores callbacks', async () => {
  const f = setup();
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
  assert.equal(f.contentEl.querySelector('h1').textContent, 'Newer');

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
    destroy() {
      f.calls.push(['destroy']);
    },
  });
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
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
  f.contentEl.querySelector('.arbor-watch-seek').click();
  [...f.contentEl.querySelectorAll('button')]
    .find((b) => b.textContent === 'Continue from here')
    .click();
  await tick();
  await tick();
  assert.match(f.contentEl.querySelector('[role="alert"]').textContent, /stale snapshot/u);
  fail = false;
  [...f.contentEl.querySelectorAll('button')]
    .find((b) => b.textContent === 'Reload source')
    .click();
  await tick();
  assert.equal(f.contentEl.querySelector('[role="alert"]'), null);
  assert.equal(f.calls.filter((c) => c[0] === 'read').length, 2);
  await f.view.onClose();
});
test('pending and in-flight autosaves cannot end timestamp inspection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = setup();
  const button = (label) =>
    [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === label);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  button('Load video').click();
  await tick();
  f.callbacks.time(120);
  f.contentEl.querySelector('.arbor-watch-seek').click();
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
  f.contentEl.querySelector('.arbor-watch-seek').click();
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
    [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === label);
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  button('Load video').click();
  await tick();
  const old = f.callbacks;
  f.services.save = async () => {
    throw new Error('Source changed');
  };
  f.contentEl.querySelector('.arbor-watch-seek').click();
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
  assert.ok(button('Load video'));
  let writes = 0;
  f.services.save = async () => {
    writes++;
    return 'new';
  };
  old.time(900);
  old.state('paused');
  await tick();
  assert.equal(writes, 0);
  button('Load video').click();
  await tick();
  assert.equal(f.calls.filter((c) => c[0] === 'player').at(-1)[1], 'M7lc1UVf-VE');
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
  [...f.contentEl.querySelectorAll('button')]
    .find((b) => b.textContent === 'Keep clipping')
    .click();
  await tick();
  f.contentEl.querySelector('.arbor-watch-text').getBoundingClientRect = () => ({
    top: 10,
    bottom: 20,
  });
  f.contentEl.getBoundingClientRect = () => ({ top: 0, bottom: 600 });
  f.contentEl.dispatchEvent(new f.document.defaultView.Event('wheel'));
  f.contentEl.dispatchEvent(new f.document.defaultView.Event('scroll'));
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
  f.contentEl.getBoundingClientRect = () => ({ top: 0, bottom: 600 });
  f.contentEl.dispatchEvent(
    new f.document.defaultView.KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
  );
  f.contentEl.dispatchEvent(new f.document.defaultView.Event('scroll'));
  await f.view.onClose();
  assert.deepEqual(
    f.calls.filter((c) => c[0] === 'save').map((c) => c[3]),
    [{ bookmark: 'Transcript words here.' }],
  );
});
test('following playback never captures a transcript bookmark after earlier pointer interaction', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  f.contentEl.querySelector('.arbor-watch-text').getBoundingClientRect = () => ({
    top: 10,
    bottom: 20,
  });
  f.contentEl.getBoundingClientRect = () => ({ top: 0, bottom: 600 });
  f.contentEl.dispatchEvent(new f.document.defaultView.Event('pointerdown'));
  f.contentEl.querySelector('.arbor-watch-paragraph').scrollIntoView = () =>
    f.contentEl.dispatchEvent(new f.document.defaultView.Event('scroll'));
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Follow: off').click();
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
  await tick();
  f.callbacks.state('playing');
  await new Promise((resolve) => setTimeout(resolve, 430));
  assert.equal(
    f.calls.some((c) => c[0] === 'save' && 'bookmark' in c[3]),
    false,
  );
  await f.view.onClose();
});
test('Open Markdown and Back flush before navigation; close destroys player', async () => {
  const f = setup();
  await f.view.onOpen();
  await f.view.setState({ file: 'Video.md' }, {});
  [...f.contentEl.querySelectorAll('button')].find((b) => b.textContent === 'Load video').click();
  await tick();
  f.callbacks.time(25);
  [...f.contentEl.querySelectorAll('button')]
    .find((b) => b.textContent === 'Open Markdown')
    .click();
  await tick();
  assert.ok(
    f.calls.findIndex((c) => c[0] === 'save') < f.calls.findIndex((c) => c[0] === 'markdown'),
  );
  await f.view.onClose();
  assert.ok(f.calls.some((c) => c[0] === 'destroy'));
});
