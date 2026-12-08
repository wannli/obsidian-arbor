import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { bundleTest } from './support/bundle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
test('the actual CJS mobile cache adapter never requires Node or starts desktop work', async () => {
  const result = await build({
    stdin: {
      contents: "export {registerWatchVideoCache} from './src/watch/cache-host.ts'",
      resolveDir: root,
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    external: ['obsidian', 'node:*'],
  });
  const requires = [];
  const module = { exports: {} };
  const require = (name) => {
    requires.push(name);
    if (name === 'obsidian') return { Platform: { isDesktopApp: false } };
    throw Error(`Mobile must not require ${name}`);
  };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(
    require,
    module,
    module.exports,
  );
  const resultCache = await module.exports.registerWatchVideoCache(
    {},
    async () => {
      throw Error('Mobile inventory must not run');
    },
    new AbortController().signal,
  );
  assert.equal(resultCache, undefined);
  assert.deepEqual([...new Set(requires)], ['obsidian']);
});

test('desktop host reconciles on layout/metadata/online/poll and aborts when unloaded', async () => {
  const { registerWatchVideoCache, calls } = await bundleTest(
    "export {registerWatchVideoCache} from './src/watch/cache-host.ts'; export {calls} from './src/watch/desktop-cache.mjs';",
    {
      obsidian: `export const Platform = {isDesktopApp: true}; export {TFile} from '${new URL('./support/queue-host.mjs', import.meta.url).href}'; export {Notice} from '${new URL('./support/obsidian.mjs', import.meta.url).href}';`,
      configure(builder) {
        builder.onResolve({ filter: /desktop-cache\.mjs$/ }, () => ({
          path: 'cache-port',
          namespace: 'fake-port',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'fake-port' }, () => ({
          contents: `
        export const calls=[]; const present=new Set();
        export function createDesktopVideoCache(root) { calls.push(['root',root]); return {
          present: async id => present.has(id),
          ensure: async (id,current,signal) => { if(signal.aborted || !await current())throw Error('stale');calls.push(['ensure',id]);present.add(id); },
          remove: async (id,current,signal) => { if(signal.aborted || !await current())throw Error('stale');calls.push(['remove',id]);present.delete(id); }
        }; }
      `,
        }));
      },
    },
  );
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const events = new Map();
  let layout, poll, online, cleanup, command;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setInterval(fn, ms) {
        assert.equal(ms, 30_000);
        poll = fn;
        return 1;
      },
    },
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  const signal = new AbortController();
  let state = 'inbox';
  const app = {
    internalPlugins: { plugins: { sync: { enabled: false } } },
    vault: {
      adapter: { getBasePath: () => '/synthetic/vault' },
      on(name, callback) {
        events.set(name, callback);
        return {};
      },
    },
    metadataCache: {
      on(name, callback) {
        events.set('metadata:' + name, callback);
        return {};
      },
    },
    workspace: {
      onLayoutReady(callback) {
        layout = callback;
      },
    },
  };
  const plugin = {
    app,
    addCommand(value) {
      command = value;
    },
    register(fn) {
      cleanup = fn;
    },
    registerEvent() {},
    registerDomEvent(_window, name, fn) {
      assert.equal(name, 'online');
      online = fn;
    },
    registerInterval(id) {
      assert.equal(id, 1);
    },
  };
  try {
    const coordinator = await registerWatchVideoCache(
      plugin,
      async () => [{ path: 'Video.md', url: 'https://youtu.be/CUNVluN4aXo', state }],
      signal.signal,
    );
    layout();
    await coordinator.whenIdle();
    assert.deepEqual(calls, [
      ['root', '/synthetic/vault'],
      ['ensure', 'CUNVluN4aXo'],
    ]);
    state = 'done';
    events.get('metadata:changed')();
    await coordinator.whenIdle();
    assert.deepEqual(calls.at(-1), ['remove', 'CUNVluN4aXo']);
    state = 'inbox';
    assert.equal(command.id, 'cache-watch-videos');
    assert.equal(command.name, 'Cache all Watch videos');
    const beforeManual = calls.length;
    assert.equal(command.checkCallback(true), true);
    await coordinator.whenIdle();
    assert.equal(calls.length, beforeManual, 'palette availability check does not start work');
    assert.equal(command.checkCallback(false), true);
    await coordinator.whenIdle();
    online();
    await coordinator.whenIdle();
    assert.deepEqual(calls.at(-1), ['ensure', 'CUNVluN4aXo']);
    const length = calls.length;
    poll();
    await coordinator.whenIdle();
    assert.equal(calls.length, length, 'unchanged present media does not download again');
    signal.abort();
    cleanup();
    assert.equal(command.checkCallback(false), false, 'unloaded command cannot request work');
    state = 'done';
    events.get('modify')();
    poll();
    await coordinator.whenIdle();
    assert.equal(calls.length, length, 'unloaded host cannot delete or start new work');
  } finally {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else delete globalThis.window;
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else delete globalThis.navigator;
  }
});
