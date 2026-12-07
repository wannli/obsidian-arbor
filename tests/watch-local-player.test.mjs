import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { LocalWatchPlayer } from '../src/watch/local-player.ts';
import { localVideoPath, MAX_LOCAL_VIDEO_BYTES } from '../src/watch/local-video.ts';

function fixture({ rejectPlay = false, onReady } = {}) {
  const dom = new JSDOM('<div id="player"></div>');
  const container = dom.window.document.querySelector('#player');
  const calls = { play: 0, pause: 0, load: 0, states: [], times: [], errors: [] };
  const prototype = dom.window.HTMLMediaElement.prototype;
  prototype.load = () => calls.load++;
  prototype.play = () => {
    calls.play++;
    return rejectPlay ? Promise.reject(Error('gesture')) : Promise.resolve();
  };
  prototype.pause = () => calls.pause++;
  const player = new LocalWatchPlayer(container, 'app://local/cached.mp4', {
    time: (t) => calls.times.push(t),
    state: (s) => {
      calls.states.push(s);
      if (s === 'ready') onReady?.(player);
    },
    error: (e) => calls.errors.push(e),
  });
  return {
    dom,
    container,
    calls,
    player,
    event: (name) => container.querySelector('video').dispatchEvent(new dom.window.Event(name)),
  };
}

test('attachment identity is deterministic, syncable, bounded and cannot traverse paths', () => {
  assert.equal(localVideoPath('CUNVluN4aXo'), 'attachments/arbor-videos/CUNVluN4aXo.mp4');
  assert.equal(MAX_LOCAL_VIDEO_BYTES, 190_000_000);
  for (const id of ['../secret/x', '', 'https://youtube.com', 'abcdefghijk/'])
    assert.throws(() => localVideoPath(id));
});

test('local metadata restores the latest explicit seek, then native time events drive existing callbacks', async () => {
  const f = fixture();
  const pending = f.player.load(12);
  const video = f.container.querySelector('video');
  assert.equal(video.controls, true);
  assert.equal(video.playsInline, true);
  assert.equal(video.src, 'app://local/cached.mp4');
  assert.equal(f.container.querySelector('iframe'), null);
  assert.equal(f.player.observeTime(), undefined);
  f.player.seek(24);
  f.player.seek(NaN);
  f.event('loadedmetadata');
  await pending;
  assert.equal(video.currentTime, 24);
  f.event('timeupdate');
  assert.deepEqual(f.calls.times, [], 'metadata/initial seeking is not watching');
  assert.equal(f.calls.play, 1);
  f.event('playing');
  video.currentTime = 30;
  f.event('timeupdate');
  assert.deepEqual(f.calls.times, [30]);
  assert.equal(f.player.observeTime(), 30);
  assert.deepEqual(f.calls.times, [30], 'observation is passive');
  f.player.seek(40);
  f.event('pause');
  assert.equal(f.calls.states.at(-1), 'paused');
  assert.equal(f.calls.times.at(-1), 40);
  f.player.destroy();
  assert.equal(f.container.childElementCount, 0);
  assert.equal(video.hasAttribute('src'), false);
  assert.equal(f.player.currentTime(), undefined);
  f.player.destroy();
  f.dom.window.close();
});

test('iPhone autoplay rejection keeps native controls and reports a useful Play prompt', async () => {
  const f = fixture({ rejectPlay: true });
  const ready = f.player.load(0);
  f.event('loadedmetadata');
  await ready;
  await Promise.resolve();
  assert.match(f.calls.errors[0], /Tap Play/);
  assert.equal(f.container.querySelector('video').controls, true);
  f.event('playing');
  assert.equal(f.calls.states.at(-1), 'playing');
  f.player.destroy();
  f.dom.window.close();
});

test('readiness callback pause prevents an unsolicited autoplay', async () => {
  const f = fixture({ onReady: (player) => player.pause() });
  const ready = f.player.load(12);
  f.event('loadedmetadata');
  await ready;
  assert.equal(f.calls.play, 0);
  f.player.destroy();
  f.dom.window.close();
});

test('destroy cancels pending metadata and removes all media listeners and source', async () => {
  const f = fixture();
  const pending = f.player.load(12);
  const video = f.container.querySelector('video');
  f.player.destroy();
  await assert.rejects(pending, /closed before/);
  video.dispatchEvent(new f.dom.window.Event('loadedmetadata'));
  video.dispatchEvent(new f.dom.window.Event('playing'));
  assert.deepEqual(f.calls.states, []);
  assert.equal(f.calls.play, 0);
  assert.equal(video.isConnected, false);
  f.dom.window.close();
});

test('missing or unplayable local media fails rather than reporting saved seconds as playback', async () => {
  const f = fixture();
  const pending = f.player.load(123);
  f.event('error');
  await assert.rejects(pending, /finished syncing/);
  assert.equal(f.player.observeTime(), undefined);
  assert.deepEqual(f.calls.times, []);
  f.player.destroy();
  f.dom.window.close();
});

test('quiet observation tolerates a failing media getter and returns no invented time', async () => {
  const f = fixture();
  const ready = f.player.load(0);
  f.event('loadedmetadata');
  await ready;
  Object.defineProperty(f.container.querySelector('video'), 'currentTime', {
    get() {
      throw Error('gone');
    },
  });
  assert.equal(f.player.observeTime(), undefined);
  assert.deepEqual(f.calls.errors, []);
  f.player.destroy();
  f.dom.window.close();
});
