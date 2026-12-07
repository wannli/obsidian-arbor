import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WatchPlayer } from '../src/watch/player.ts';

const id = 'dQw4w9WgXcQ';
function harness({ getCurrentTime = () => 13 } = {}) {
  const dom = new JSDOM('<!doctype html><div id="player"></div>', { url: 'https://obsidian.md/' });
  const container = dom.window.document.querySelector('#player');
  const calls = {
    times: [],
    states: [],
    errors: [],
    interval: undefined,
    destroyed: 0,
    seeks: [],
    paused: 0,
  };
  let handlers;
  const factory = (_element, _videoId, events, startSeconds) => {
    calls.startSeconds = startSeconds;
    handlers = events;
    return {
      getCurrentTime,
      seekTo: (...args) => calls.seeks.push(args),
      pauseVideo: () => calls.paused++,
      destroy: () => calls.destroyed++,
    };
  };
  const player = new WatchPlayer(
    container,
    id,
    {
      time: (value) => calls.times.push(value),
      state: (value) => calls.states.push(value),
      error: (value) => calls.errors.push(value),
    },
    {
      factory,
      setInterval: (fn, ms) => {
        calls.interval = { fn, ms };
        return 1;
      },
      clearInterval: () => {
        calls.interval = undefined;
      },
    },
  );
  return {
    dom,
    player,
    calls,
    ready: () => handlers.ready(),
    state: (value) => handlers.state(value),
  };
}

// Public YT.Player can exist before its playback controls have been installed.
function partialHarness({ seekError = false, destroyError = false, seekState, onReady } = {}) {
  const dom = new JSDOM('<div id="player"></div>', { url: 'https://obsidian.md/' });
  const container = dom.window.document.querySelector('#player');
  const calls = { times: [], states: [], errors: [], seeks: [], paused: 0, destroyed: 0, plays: 0 };
  let events;
  const instance = {
    destroy() {
      calls.destroyed++;
      if (destroyError) throw new Error('partial teardown failed');
    },
  };
  const player = new WatchPlayer(
    container,
    id,
    {
      time: (time) => calls.times.push(time),
      state: (state) => {
        calls.states.push(state);
        if (state === 'ready') onReady?.(player);
      },
      error: (error) => calls.errors.push(error),
    },
    {
      timeoutMs: 100,
      factory: (mount, _videoId, handlers, startSeconds) => {
        calls.startSeconds = startSeconds;
        events = handlers;
        mount.replaceWith(dom.window.document.createElement('iframe'));
        return instance;
      },
      setInterval: (fn) => {
        calls.tick = fn;
        return 1;
      },
      clearInterval: () => {
        calls.tick = undefined;
      },
    },
  );
  const ready = () => {
    Object.assign(instance, {
      getCurrentTime: () => 13,
      pauseVideo: () => calls.paused++,
      seekTo: (...args) => {
        calls.seeks.push(args);
        if (seekState !== undefined) events.state(seekState);
        if (seekError) throw new Error('explicit seek failed');
      },
      playVideo: () => calls.plays++,
    });
    events.ready();
  };
  return {
    dom,
    container,
    player,
    calls,
    ready,
    state: (state) => events.state(state),
    error: (code) => events.error(code),
  };
}

test('partial public players cannot be paused or queried before onReady and initial start adds no seek', async () => {
  const h = partialHarness();
  try {
    const pending = h.player.load(22);
    assert.doesNotThrow(() => h.player.pause());
    assert.equal(h.player.currentTime(), undefined);
    h.state(1);
    h.state(2);
    assert.deepEqual(h.calls.errors, []);
    assert.deepEqual(h.calls.states, []);
    assert.deepEqual(h.calls.times, []);
    assert.equal(h.calls.tick, undefined);
    h.ready();
    await pending;
    assert.equal(h.calls.startSeconds, 22);
    assert.deepEqual(h.calls.seeks, []);
    assert.equal(h.calls.plays, 0);
    h.player.pause();
    assert.equal(h.calls.paused, 1);
    assert.equal(h.player.currentTime(), 13);
  } finally {
    h.player.destroy();
    h.dom.window.close();
  }
});

test('replays observed early playing after readiness and starts actual progress without another state event', async () => {
  const h = partialHarness();
  try {
    const pending = h.player.load(22);
    h.state(1);
    assert.deepEqual(h.calls.states, []);
    assert.deepEqual(h.calls.times, []);
    assert.equal(h.calls.tick, undefined);
    h.ready();
    await pending;
    assert.deepEqual(h.calls.states, ['ready', 'playing']);
    assert.equal(typeof h.calls.tick, 'function');
    h.calls.tick();
    assert.deepEqual(h.calls.times, [13]);
    assert.deepEqual(h.calls.errors, []);
    assert.deepEqual(h.calls.seeks, []);
    assert.equal(h.calls.plays, 0);
  } finally {
    h.player.destroy();
    h.dom.window.close();
  }
});

test('latest early paused, ended, or unknown state replaces earlier playing without starting polling', async () => {
  for (const [state, expected] of [
    [2, 'paused'],
    [0, 'ended'],
    [3, undefined],
    [-1, undefined],
  ]) {
    const h = partialHarness();
    try {
      const pending = h.player.load(22);
      h.state(1);
      h.state(state);
      assert.equal(h.calls.tick, undefined);
      h.ready();
      await pending;
      assert.deepEqual(h.calls.states, expected ? ['ready', expected] : ['ready']);
      assert.equal(h.calls.tick, undefined);
      assert.deepEqual(h.calls.seeks, []);
      assert.equal(h.calls.plays, 0);
      assert.deepEqual(h.calls.errors, []);
    } finally {
      h.player.destroy();
      h.dom.window.close();
    }
  }
});

test('ready callback destruction or explicit pause wins over older queued playing', async () => {
  for (const action of ['destroy', 'pause']) {
    const h = partialHarness({ onReady: (player) => player[action]() });
    try {
      const pending = h.player.load(22);
      h.state(1);
      h.ready();
      await pending;
      assert.deepEqual(h.calls.states, ['ready']);
      assert.equal(h.calls.tick, undefined);
      assert.equal(h.calls.destroyed, action === 'destroy' ? 1 : 0);
      assert.equal(h.calls.paused, action === 'pause' ? 1 : 0);
      assert.deepEqual(h.calls.seeks, []);
      assert.equal(h.calls.plays, 0);
    } finally {
      h.player.destroy();
      h.dom.window.close();
    }
  }
});

test('synchronous state from a deferred explicit seek replaces the older pre-ready state', async () => {
  for (const [oldState, seekState, expected] of [
    [2, 1, 'playing'],
    [1, 2, 'paused'],
  ]) {
    const h = partialHarness({ seekState });
    try {
      const pending = h.player.load(22);
      h.state(oldState);
      h.player.seek(5);
      h.ready();
      await pending;
      assert.deepEqual(h.calls.states, ['ready', expected]);
      assert.equal(typeof h.calls.tick, seekState === 1 ? 'function' : 'undefined');
      assert.deepEqual(h.calls.seeks, [[5, true]]);
      assert.equal(h.calls.plays, 0);
    } finally {
      h.player.destroy();
      h.dom.window.close();
    }
  }
});

test('retains only the latest valid explicit pre-ready seek, including intent before load', async () => {
  const h = partialHarness();
  try {
    h.player.seek(2);
    const pending = h.player.load(22);
    assert.doesNotThrow(() => h.player.seek(12));
    h.player.seek(26.5);
    h.player.seek(NaN);
    h.player.seek(Infinity);
    assert.deepEqual(h.calls.seeks, []);
    h.ready();
    await pending;
    h.ready();
    await h.player.load(40);
    assert.equal(h.calls.startSeconds, 22);
    assert.deepEqual(h.calls.seeks, [[26.5, true]]);
    assert.equal(h.calls.plays, 0);
    h.player.seek(8);
    assert.deepEqual(h.calls.seeks, [
      [26.5, true],
      [8, true],
    ]);
  } finally {
    h.player.destroy();
    h.dom.window.close();
  }
});

test('bounds deferred explicit seeks and retains zero as a real request', async () => {
  for (const [requested, expected] of [
    [-3, 0],
    [604801, 604800],
    [0, 0],
  ]) {
    const h = partialHarness();
    try {
      const pending = h.player.load(22);
      assert.doesNotThrow(() => h.player.seek(requested));
      h.ready();
      await pending;
      assert.deepEqual(h.calls.seeks, [[expected, true]]);
      assert.equal(h.calls.plays, 0);
    } finally {
      h.player.destroy();
      h.dom.window.close();
    }
  }
});

test('destroying a partial player clears explicit intent, removes its iframe once, and silences late events', async () => {
  const h = partialHarness();
  try {
    const pending = h.player.load(22);
    assert.doesNotThrow(() => h.player.seek(12));
    assert.doesNotThrow(() => h.player.pause());
    h.state(1);
    h.player.destroy();
    h.player.destroy();
    await assert.rejects(pending, /destroyed before it became ready/);
    h.ready();
    h.state(1);
    h.state(2);
    h.error(101);
    h.player.seek(30);
    h.player.pause();
    assert.equal(h.player.currentTime(), undefined);
    assert.equal(h.calls.destroyed, 1);
    assert.equal(h.container.childElementCount, 0);
    assert.deepEqual(h.calls.seeks, []);
    assert.deepEqual(h.calls.states, []);
    assert.deepEqual(h.calls.times, []);
    assert.deepEqual(h.calls.errors, []);
  } finally {
    h.player.destroy();
    h.dom.window.close();
  }
});

test('pre-ready failure clears the queued seek and ignores cancelled-instance late callbacks', async () => {
  const h = partialHarness();
  try {
    const pending = h.player.load(22);
    assert.doesNotThrow(() => h.player.seek(12));
    h.state(1);
    h.error(101);
    await assert.rejects(pending, /player error 101/);
    h.ready();
    h.state(1);
    h.error(2);
    assert.deepEqual(h.calls.seeks, []);
    assert.deepEqual(h.calls.states, []);
    assert.equal(h.calls.errors.length, 1);
    assert.equal(h.calls.destroyed, 1);
    assert.equal(h.container.childElementCount, 0);
  } finally {
    h.player.destroy();
    h.dom.window.close();
  }
});

test(
  'failed deferred seek rejects readiness instead of stranding the load promise',
  { timeout: 500 },
  async () => {
    const h = partialHarness({ seekError: true });
    try {
      const pending = h.player.load(22);
      assert.doesNotThrow(() => h.player.seek(12));
      const rejected = assert.rejects(pending, /explicit seek failed/);
      assert.doesNotThrow(h.ready);
      await rejected;
      h.ready();
      h.state(1);
      h.error(2);
      assert.deepEqual(h.calls.seeks, [[12, true]]);
      assert.equal(h.calls.errors.length, 1);
      assert.equal(h.calls.destroyed, 1);
      assert.deepEqual(h.calls.states, []);
      assert.equal(h.container.childElementCount, 0);
    } finally {
      h.player.destroy();
      h.dom.window.close();
    }
  },
);

test(
  'a throwing partial teardown cannot strand cancellation or retain the owned iframe',
  { timeout: 500 },
  async () => {
    const h = partialHarness({ destroyError: true });
    try {
      const pending = h.player.load(22);
      assert.doesNotThrow(() => h.player.destroy());
      await assert.rejects(pending, /destroyed before it became ready/);
      h.ready();
      h.player.destroy();
      assert.equal(h.calls.destroyed, 1);
      assert.equal(h.container.childElementCount, 0);
      assert.deepEqual(h.calls.errors, []);
    } finally {
      h.player.destroy();
      h.dom.window.close();
    }
  },
);

test('default clocks are bound to the owning browser window', async () => {
  const dom = new JSDOM('<div></div>');
  const win = dom.window,
    used = [];
  for (const name of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']) {
    const native = globalThis[name];
    win[name] = function (...args) {
      assert.equal(this, win, `${name} lost its Window receiver`);
      used.push(name);
      return native(...args);
    };
  }
  let events;
  const player = new WatchPlayer(
    win.document.querySelector('div'),
    id,
    { time() {}, state() {}, error() {} },
    {
      factory: (_mount, _id, handlers) => {
        events = handlers;
        return { getCurrentTime: () => 1, seekTo() {}, pauseVideo() {}, destroy() {} };
      },
    },
  );
  const loading = player.load(0);
  events.ready();
  await loading;
  events.state(1);
  events.state(2);
  player.destroy();
  for (const name of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'])
    assert.ok(used.includes(name), `${name} did not use its owning window`);
  dom.window.close();
});
test('loads lazily through the injected public boundary; seeks and polls only while playing', async () => {
  const h = harness();
  assert.equal(h.calls.states.length, 0);
  const pending = h.player.load(22);
  h.ready();
  await pending;
  assert.equal(h.calls.startSeconds, 22);
  assert.deepEqual(h.calls.seeks, [], 'initial resume uses start, not a second seek command');
  await h.player.load(30);
  assert.deepEqual(h.calls.seeks, [], 'repeated Load is also non-playing and idempotent');
  assert.deepEqual(h.calls.states, ['ready']);
  h.state(1);
  assert.deepEqual(h.calls.states, ['ready', 'playing']);
  assert.equal(h.calls.interval.ms, 2000);
  h.calls.interval.fn();
  assert.deepEqual(h.calls.times, [13]);
  h.state(2);
  assert.deepEqual(h.calls.states, ['ready', 'playing', 'paused']);
  assert.equal(h.calls.interval, undefined);
  assert.deepEqual(h.calls.times, [13, 13]);
  h.player.seek(5);
  h.player.pause();
  assert.deepEqual(h.calls.seeks.at(-1), [5, true]);
  assert.equal(h.calls.paused, 1);
  assert.equal(h.player.currentTime(), 13);
  h.dom.window.close();
});

test('observeTime is passive on SDK failure while currentTime retains error feedback and lifecycle guards', async () => {
  let reads = 0;
  const h = harness({
    getCurrentTime: () => {
      reads++;
      throw new Error('SDK getter failed');
    },
  });
  try {
    assert.equal(h.player.observeTime(), undefined);
    const pending = h.player.load(0);
    assert.equal(h.player.observeTime(), undefined);
    assert.equal(reads, 0, 'pre-ready observation must not touch even an installed SDK getter');
    assert.deepEqual(h.calls.errors, []);
    h.ready();
    await pending;
    assert.equal(h.player.observeTime(), undefined);
    assert.equal(reads, 1);
    assert.deepEqual(h.calls.errors, []);
    assert.equal(h.player.currentTime(), undefined);
    assert.equal(reads, 2);
    assert.match(h.calls.errors[0], /Could not read playback progress: SDK getter failed/);
    h.state(1);
    const polling = h.calls.interval;
    assert.ok(polling);
    assert.equal(h.player.observeTime(), undefined);
    assert.equal(reads, 3);
    assert.equal(h.calls.errors.length, 1, 'passive reads must not emit another error');
    assert.deepEqual(h.calls.states, ['ready', 'playing']);
    assert.deepEqual(h.calls.times, []);
    assert.equal(h.calls.interval, polling, 'passive failure must not stop or replace polling');
    assert.deepEqual(h.calls.seeks, []);
    assert.equal(h.calls.paused, 0);
    h.player.destroy();
    assert.equal(h.player.observeTime(), undefined);
    assert.equal(reads, 3, 'destroyed observation must not touch the SDK getter');
    assert.equal(h.calls.errors.length, 1);
  } finally {
    h.player.destroy();
    h.dom.window.close();
  }
});

test('observeTime preserves zero and fractional finite SDK values without notifications or controls', async () => {
  let value = 0;
  const h = harness({ getCurrentTime: () => value });
  try {
    const pending = h.player.load(0);
    h.ready();
    await pending;
    for (const [time, expected] of [
      [0, 0],
      [23.75, 23.75],
      [-0.5, -0.5],
      [NaN, undefined],
      [Infinity, undefined],
      [-Infinity, undefined],
    ]) {
      value = time;
      assert.equal(h.player.observeTime(), expected);
    }
    assert.deepEqual(h.calls.errors, []);
    assert.deepEqual(h.calls.times, []);
    assert.deepEqual(h.calls.states, ['ready']);
    assert.equal(h.calls.interval, undefined);
    assert.deepEqual(h.calls.seeks, []);
    assert.equal(h.calls.paused, 0);
  } finally {
    h.player.destroy();
    h.dom.window.close();
  }
});

test('reports progress getter failures and stops polling instead of throwing from the timer', async () => {
  const dom = new JSDOM('<div></div>', { url: 'https://obsidian.md/' });
  const calls = { errors: [], cleared: 0, tick: undefined };
  let events;
  const player = new WatchPlayer(
    dom.window.document.querySelector('div'),
    id,
    { time() {}, state() {}, error: (message) => calls.errors.push(message) },
    {
      factory: (_element, _videoId, handlers) => {
        events = handlers;
        return {
          getCurrentTime() {
            throw new Error('disposed');
          },
          seekTo() {},
          pauseVideo() {},
          destroy() {},
        };
      },
      setInterval: (fn) => {
        calls.tick = fn;
        return 1;
      },
      clearInterval: () => calls.cleared++,
    },
  );
  const pending = player.load(0);
  events.ready();
  await pending;
  events.state(1);
  assert.doesNotThrow(() => calls.tick());
  assert.equal(calls.cleared, 1);
  assert.match(calls.errors[0], /Could not read playback progress: disposed/u);
  player.destroy();
  dom.window.close();
});

test('reports ended and player errors, and destroy silences callbacks and destroys player', async () => {
  const h = harness();
  const pending = h.player.load(0);
  h.ready();
  await pending;
  h.state(1);
  h.state(0);
  assert.equal(h.calls.states.at(-1), 'ended');
  h.player.destroy();
  h.state(1);
  assert.equal(h.calls.destroyed, 1);
  assert.equal(h.calls.states.at(-1), 'ended');
  assert.equal(h.player.currentTime(), undefined);
  h.dom.window.close();
});

test('rejects when the embed never becomes ready and destroys the partial player', async () => {
  const dom = new JSDOM('<div></div>', { url: 'https://obsidian.md/' });
  const calls = { errors: [], destroyed: 0 };
  const player = new WatchPlayer(
    dom.window.document.querySelector('div'),
    id,
    { time() {}, state() {}, error: (message) => calls.errors.push(message) },
    {
      timeoutMs: 10,
      factory: () => ({
        getCurrentTime: () => 0,
        seekTo() {},
        pauseVideo() {},
        destroy() {
          calls.destroyed++;
        },
      }),
    },
  );
  await assert.rejects(player.load(0), /did not become ready/u);
  assert.equal(calls.destroyed, 1);
  assert.equal(calls.errors.length, 1);
  assert.match(calls.errors[0], /youtube-nocookie.com/u);
  dom.window.close();
});

test('an iframe error before readiness rejects load and destroys the partial player', async () => {
  const dom = new JSDOM('<div></div>', { url: 'https://obsidian.md/' });
  const calls = { errors: [], destroyed: 0 };
  let events;
  const player = new WatchPlayer(
    dom.window.document.querySelector('div'),
    id,
    { time() {}, state() {}, error: (message) => calls.errors.push(message) },
    {
      timeoutMs: 1000,
      factory: (_element, _videoId, handlers) => {
        events = handlers;
        return {
          getCurrentTime: () => 0,
          seekTo() {},
          pauseVideo() {},
          destroy() {
            calls.destroyed++;
          },
        };
      },
    },
  );
  const pending = player.load(0);
  events.error(101);
  await assert.rejects(pending, /player error 101/u);
  assert.equal(calls.destroyed, 1);
  assert.equal(calls.errors.length, 1);
  dom.window.close();
});

test('destroying while readiness is pending rejects load, destroys once, and silences late events', async () => {
  const dom = new JSDOM('<div></div>', { url: 'https://obsidian.md/' });
  const calls = { states: [], errors: [], destroyed: 0 };
  let events;
  const player = new WatchPlayer(
    dom.window.document.querySelector('div'),
    id,
    {
      time() {},
      state: (state) => calls.states.push(state),
      error: (message) => calls.errors.push(message),
    },
    {
      timeoutMs: 1000,
      factory: (_element, _videoId, handlers) => {
        events = handlers;
        return {
          getCurrentTime: () => 0,
          seekTo() {},
          pauseVideo() {},
          destroy() {
            calls.destroyed++;
          },
        };
      },
    },
  );
  const pending = player.load(0);
  player.destroy();
  await assert.rejects(pending, /destroyed before it became ready/u);
  events.ready();
  events.error(2);
  events.state(1);
  assert.equal(calls.destroyed, 1);
  assert.deepEqual(calls.states, []);
  assert.deepEqual(calls.errors, []);
  dom.window.close();
});

test('keeps the supplied container stable when the player factory replaces its mount with an iframe', async () => {
  const dom = new JSDOM('<section id="outer"></section>', { url: 'https://obsidian.md/' });
  const outer = dom.window.document.querySelector('#outer');
  let mount;
  const player = new WatchPlayer(
    outer,
    id,
    { time() {}, state() {}, error() {} },
    {
      factory: (element, _videoId, events) => {
        mount = element;
        const iframe = element.ownerDocument.createElement('iframe');
        element.replaceWith(iframe);
        events.ready();
        return { getCurrentTime: () => 0, seekTo() {}, pauseVideo() {}, destroy() {} };
      },
    },
  );
  await player.load(0);
  assert.equal(outer.isConnected, true);
  assert.notEqual(mount, outer);
  const iframe = outer.querySelector('iframe');
  assert.ok(iframe);
  assert.equal(iframe.title, 'YouTube video player');
  assert.equal(iframe.allowFullscreen, true);
  assert.match(iframe.allow, /encrypted-media/u);
  assert.equal(iframe.style.width, '100%');
  player.destroy();
  assert.equal(outer.isConnected, true);
  assert.equal(outer.childElementCount, 0);
  dom.window.close();
});

test('uses the privacy-enhanced host and only passes a real HTTP(S) origin', async () => {
  const dom = new JSDOM('<div></div>', { url: 'https://obsidian.md/path' });
  let options;
  dom.window.YT = {
    Player: class {
      constructor(_element, config) {
        options = config;
        config.events.onReady();
      }
      getCurrentTime() {
        return 0;
      }
      seekTo() {}
      pauseVideo() {}
      destroy() {}
    },
  };
  const player = new WatchPlayer(dom.window.document.querySelector('div'), id, {
    time() {},
    state() {},
    error() {},
  });
  await player.load(4);
  assert.equal(options.host, 'https://www.youtube-nocookie.com');
  assert.deepEqual(options.playerVars, {
    origin: 'https://obsidian.md',
    playsinline: 1,
    autoplay: 1,
    start: 4,
  });
  assert.equal(options.videoId, id);
  player.destroy();
  dom.window.close();
});

test('cleans up a failed owned API script and restores the prior ready handler for retry', async () => {
  const dom = new JSDOM('<head></head><div></div>', { url: 'https://obsidian.md/' });
  let previousCalls = 0;
  const previous = () => previousCalls++;
  dom.window.onYouTubeIframeAPIReady = previous;
  const append = dom.window.document.head.append.bind(dom.window.document.head);
  let attempts = 0;
  dom.window.document.head.append = (...nodes) => {
    attempts++;
    append(...nodes);
    nodes[0].dispatchEvent(new dom.window.Event('error'));
  };
  const player = new WatchPlayer(
    dom.window.document.querySelector('div'),
    id,
    {
      time() {},
      state() {},
      error() {},
    },
    { timeoutMs: 100 },
  );
  await assert.rejects(player.load(0), /Could not load YouTube's player API/u);
  assert.equal(
    dom.window.document.querySelector('script[src="https://www.youtube.com/iframe_api"]'),
    null,
  );
  assert.equal(dom.window.onYouTubeIframeAPIReady, previous);
  await assert.rejects(player.load(0), /Could not load YouTube's player API/u);
  assert.equal(attempts, 2);
  assert.equal(previousCalls, 0);
  assert.equal(dom.window.onYouTubeIframeAPIReady, previous);
  dom.window.close();
});

test('attempts playback from native app:// origins without fabricating an origin', async () => {
  const dom = new JSDOM('<div></div>', { url: 'app://obsidian.md/' });
  let options;
  dom.window.YT = {
    Player: class {
      constructor(_element, config) {
        options = config;
        config.events.onReady();
      }
      getCurrentTime() {
        return 0;
      }
      seekTo() {}
      pauseVideo() {}
      destroy() {}
    },
  };
  const player = new WatchPlayer(dom.window.document.querySelector('div'), id, {
    time() {},
    state() {},
    error() {},
  });
  await player.load(0);
  assert.equal(options.host, 'https://www.youtube-nocookie.com');
  assert.deepEqual(options.playerVars, { playsinline: 1, autoplay: 1, start: 0 });
  player.destroy();
  dom.window.close();
});

test('rejects unsafe video IDs before creating an embed', async () => {
  const dom = new JSDOM('<div></div>');
  const errors = [];
  const player = new WatchPlayer(
    dom.window.document.querySelector('div'),
    'bad<script>',
    {
      time() {},
      state() {},
      error: (message) => errors.push(message),
    },
    {
      factory: () => {
        throw new Error('must not construct');
      },
    },
  );
  await assert.rejects(player.load(0), /Invalid YouTube video ID/);
  assert.match(errors[0], /11 safe characters/);
  dom.window.close();
});
