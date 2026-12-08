import assert from 'node:assert/strict';
import test from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { fakeFileclass } from './support/fileclass.mjs';

const support = new URL('./support/queue-host.mjs', import.meta.url).href;
const notice = new URL('./support/obsidian.mjs', import.meta.url).href;
const { registerWatchVideoCache, TFile, calls } = await bundleTest(
  "export {registerWatchVideoCache} from './src/watch/cache-host.ts'; export {TFile} from 'obsidian'; export {calls} from './src/watch/desktop-cache.mjs';",
  {
    obsidian: `export const Platform = {isDesktopApp:true}; export {TFile} from '${support}'; export {Notice} from '${notice}';`,
    configure(builder) {
      builder.onResolve({ filter: /desktop-cache\.mjs$/ }, () => ({
        path: 'cache-port',
        namespace: 'test-cache-port',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'test-cache-port' }, () => ({
        contents: `
        export const calls=[];
        export function createDesktopVideoCache(){let exists=false;return {
          present:async()=>exists,
          ensure:async(id,current,signal,phase)=>{if(signal.aborted||!await current())throw Error('stale');calls.push(id);await phase('downloading');await phase('encoding');if(!await current())throw Error('stale');exists=true;},
          remove:async()=>{exists=false;}
        };}
      `,
      }));
    },
  },
);

test('real host/status writer completes stages despite its own Sync dirtiness and reconciles a later duplicate without redownloading', async () => {
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  let poll;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setInterval(fn) {
        poll = fn;
        return 1;
      },
    },
  });
  const abort = new AbortController();
  const id = 'abcdefghijk';
  const notes = new Map([
    [
      'Video.md',
      {
        file: new TFile('Video.md'),
        bytes: `---\nkind: article\nurl: https://youtu.be/${id}\nreading: later\n---\nExact source text.\n`,
      },
    ],
  ]);
  const sync = {
    initialized: true,
    dataLoaded: true,
    ready: true,
    initial: false,
    dirty: false,
    pause: false,
    syncing: false,
    error: false,
    scanSpecialFiles: false,
    server: { socket: { readyState: 1 }, dataQueue: [] },
  };
  const events = new Map();
  const fields = [
    { name: 'video_cache_status', type: 'Input' },
    { name: 'video_cache_error', type: 'Input' },
  ];
  const fileclass = fakeFileclass({
    version: '1.1',
    explain: async () => ({ fileClasses: ['article'], fields }),
  });
  const stages = [];
  const refreshed = [];
  const app = {
    internalPlugins: { plugins: { sync: { enabled: true, instance: sync } } },
    workspace: { iterateAllLeaves() {}, onLayoutReady() {} },
    metadataCache: {
      on: (name, fn) => {
        events.set(name, fn);
        return {};
      },
    },
    vault: {
      adapter: { getBasePath: () => '/synthetic/vault' },
      getAbstractFileByPath: (path) => notes.get(path)?.file,
      read: async (file) => notes.get(file.path).bytes,
      process: async (file, transform) => {
        const note = notes.get(file.path);
        note.bytes = transform(note.bytes);
        stages.push([file.path, /video_cache_status: "([^"]+)"/.exec(note.bytes)?.[1]]);
        sync.dirty = true;
        setTimeout(() => {
          sync.dirty = false;
        }, 5);
        events.get('changed')?.();
      },
      on: () => ({}),
    },
  };
  const plugin = {
    app,
    addCommand() {},
    register() {},
    registerEvent() {},
    registerDomEvent() {},
    registerInterval() {},
  };
  try {
    const coordinator = await registerWatchVideoCache(
      plugin,
      async () =>
        [...notes.keys()].map((path) => ({ path, url: `https://youtu.be/${id}`, state: 'later' })),
      abort.signal,
      {
        getFileclass: () => fileclass,
        articleClass: () => 'article',
        refreshMetadata: async (file) => {
          refreshed.push(file.path);
        },
      },
    );
    coordinator.requestVideo(id);
    await coordinator.whenIdle();
    assert.deepEqual(
      stages.map(([, stage]) => stage),
      ['queued', 'downloading', 'encoding', 'cached'],
    );
    assert.equal(calls.length, 1);
    assert.equal(refreshed.length, 4);
    assert.ok(notes.get('Video.md').bytes.endsWith('---\nExact source text.\n'));
    poll();
    await coordinator.whenIdle();
    assert.equal(stages.length, 4, 'same status must not generate writes/Sync or a refresh loop');
    notes.set('Duplicate.md', {
      file: new TFile('Duplicate.md'),
      bytes: `---\nkind: article\nurl: https://youtu.be/${id}\nreading: later\n---\nOther exact text.\n`,
    });
    events.get('changed')();
    await coordinator.whenIdle();
    assert.deepEqual(stages.at(-1), ['Duplicate.md', 'cached']);
    assert.equal(stages.length, 5);
    assert.equal(calls.length, 1, 'a new reference adopts the status, not another download');
    assert.ok(notes.get('Duplicate.md').bytes.endsWith('---\nOther exact text.\n'));
  } finally {
    abort.abort();
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else delete globalThis.window;
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else delete globalThis.navigator;
  }
});
