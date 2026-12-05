import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
const { FeedImportSafety, assertSyncSettled } = await bundleTest(
  `export {FeedImportSafety} from './src/feeds/import-safety.ts'; export {assertSyncSettled} from './src/platform/sync.ts';`,
);
function fixture(timing = { settle: 0, timeout: 0, poll: 1 }) {
  const events = new Map(),
    files = [];
  const on = (scope) => (name, callback) => {
    events.set(scope + ':' + name, callback);
    return {};
  };
  const controller = new AbortController();
  const app = {
    internalPlugins: { plugins: {} },
    vault: { on: on('vault'), getMarkdownFiles: () => files },
    metadataCache: { on: on('metadata'), getFileCache: (file) => file.cache },
    workspace: { on: on('workspace') },
  };
  const guard = new FeedImportSafety(app, controller.signal, timing);
  guard.register({ registerEvent() {} });
  return {
    app,
    files,
    guard,
    controller,
    emit: (scope, name, ...args) => events.get(scope + ':' + name)(...args),
  };
}
function healthy() {
  return {
    enabled: true,
    instance: {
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
    },
  };
}
test('unchanged lookups reuse a settled window; index changes require a new one', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const f = fixture({ settle: 300, timeout: 3000, poll: 100 });
  const advanceWindow = async () => {
    for (let i = 0; i < 3; i++) {
      t.mock.timers.tick(100);
      await Promise.resolve();
    }
  };
  const first = f.guard.prepare();
  await advanceWindow();
  (await first)();
  let ready = false;
  const second = f.guard.prepare().then((permit) => {
    ready = true;
    return permit;
  });
  await Promise.resolve();
  assert.equal(ready, true, 'a stable vault must not pay another 300ms per URL');
  (await second)();
  f.emit('workspace', 'fileclass:indexed');
  ready = false;
  const third = f.guard.prepare().then((permit) => {
    ready = true;
    return permit;
  });
  await Promise.resolve();
  assert.equal(ready, false);
  await advanceWindow();
  (await third)();
});

test('local-only vaults and a verified settled Sync provider permit imports', async () => {
  const f = fixture();
  (await f.guard.prepare())();
  f.app.internalPlugins.plugins.sync = healthy();
  (await f.guard.prepare())();
  f.app.internalPlugins.plugins.sync = { enabled: false };
  assert.doesNotThrow(() => assertSyncSettled(f.app));
});
test('busy, failed, paused, uninitialized, disconnected and unknown Sync states fail closed', () => {
  const f = fixture();
  for (const field of ['initial', 'dirty', 'pause', 'syncing', 'error', 'scanSpecialFiles']) {
    const p = healthy();
    p.instance[field] = true;
    f.app.internalPlugins.plugins.sync = p;
    assert.throws(() => assertSyncSettled(f.app), /deferred/);
  }
  for (const field of ['initialized', 'dataLoaded', 'ready']) {
    const p = healthy();
    p.instance[field] = false;
    f.app.internalPlugins.plugins.sync = p;
    assert.throws(() => assertSyncSettled(f.app), /deferred/);
  }
  for (const provider of [
    null,
    true,
    { enabled: true },
    { enabled: true, instance: {} },
    { ...healthy(), enabled: undefined },
  ]) {
    f.app.internalPlugins.plugins.sync = provider;
    assert.throws(() => assertSyncSettled(f.app), /deferred/);
  }
  const p = healthy();
  p.instance.server.socket.readyState = 3;
  f.app.internalPlugins.plugins.sync = p;
  assert.throws(() => assertSyncSettled(f.app), /deferred/);
  p.instance.server.socket.readyState = 1;
  p.instance.server.dataQueue.push({});
  assert.throws(() => assertSyncSettled(f.app), /deferred/);
  delete f.app.internalPlugins;
  assert.throws(() => assertSyncSettled(f.app), /cannot verify/);
});
test('uncached nonempty notes and dirty metadata block negative article lookups', async () => {
  const f = fixture(),
    file = { path: 'Moved.md', extension: 'md', stat: { size: 50 }, cache: undefined };
  f.files.push(file);
  await assert.rejects(f.guard.prepare(), /Moved.md/);
  file.cache = { frontmatter: { type: 'article' } };
  (await f.guard.prepare())();
  f.emit('vault', 'rename', file, 'Old.md');
  await assert.rejects(f.guard.prepare(), /not settled/);
  f.emit('metadata', 'changed', file);
  (await f.guard.prepare())();
});
test('arrival or index changes during lookup revoke the permit, even after metadata catches up', async () => {
  for (const [scope, event] of [
    ['vault', 'create'],
    ['vault', 'modify'],
    ['vault', 'rename'],
    ['vault', 'delete'],
    ['metadata', 'resolved'],
    ['workspace', 'fileclass:indexed'],
  ]) {
    const f = fixture(),
      file = { path: 'Incoming.md', extension: 'md', stat: { size: 5 }, cache: {} };
    const permit = await f.guard.prepare();
    f.emit(scope, event, file);
    if (scope === 'vault' && event !== 'delete') f.emit('metadata', 'changed', file);
    assert.throws(permit, /changed during duplicate lookup/);
  }
});
test('a permit is rechecked against live Sync state immediately before dispatch', async () => {
  const f = fixture();
  f.app.internalPlugins.plugins.sync = healthy();
  const permit = await f.guard.prepare();
  f.app.internalPlugins.plugins.sync.instance.syncing = true;
  assert.throws(permit, /Sync must be connected/);
});
test('transient Sync activity is awaited within a bounded settling window, and unload cancels', async () => {
  const f = fixture({ settle: 3, timeout: 1000, poll: 2 });
  f.app.internalPlugins.plugins.sync = healthy();
  f.app.internalPlugins.plugins.sync.instance.syncing = true;
  setTimeout(() => {
    f.app.internalPlugins.plugins.sync.instance.syncing = false;
  }, 8);
  (await f.guard.prepare())();
  f.controller.abort();
  await assert.rejects(f.guard.prepare(), /cancelled/);
});
