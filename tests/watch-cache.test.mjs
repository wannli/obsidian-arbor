import test from 'node:test';
import assert from 'node:assert/strict';
import { WatchCacheCoordinator } from '../src/watch/cache.ts';

const active = (path, url, state) => ({ path, url, ...(state ? { state } : {}) });
const url = (id) => `https://youtu.be/${id}`;
const id1 = 'CUNVluN4aXo';
const id2 = 'abcdefghijk';

function setup(t, overrides = {}) {
  const controller = new AbortController();
  const state = { entries: [], ready: true, present: new Set(), calls: [], reports: [] };
  const coordinator = new WatchCacheCoordinator({
    entries: async () => state.entries,
    ready: async () => state.ready,
    present: async (id) => state.present.has(id),
    ensure: async (id, current, signal) => {
      state.calls.push(['ensure', id, await current(), signal.aborted]);
      state.present.add(id);
    },
    remove: async (id, current, signal) => {
      state.calls.push(['remove', id, await current(), signal.aborted]);
      state.present.delete(id);
    },
    report: (error) => state.reports.push(error),
    signal: controller.signal,
    retryMs: 30,
    ...overrides,
  });
  t.after(() => {
    coordinator.dispose();
    controller.abort();
  });
  return { state, coordinator, controller };
}

test('an explicit request retries a failed wanted video immediately without bypassing readiness', async (t) => {
  let attempts = 0;
  const f = setup(t, {
    retryMs: 60_000,
    ensure: async (id, current) => {
      attempts++;
      if (attempts === 1) throw Error('Temporary provider failure');
      if (await current()) f.state.present.add(id);
    },
  });
  f.state.entries = [active('Video.md', url(id1), 'later')];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(attempts, 1, 'ordinary metadata requests respect backoff');
  f.state.ready = false;
  f.coordinator.request({ retryFailed: true });
  await f.coordinator.whenIdle();
  assert.equal(attempts, 1, 'manual retry does not bypass readiness');
  f.state.ready = true;
  f.coordinator.request({ retryFailed: true });
  await f.coordinator.whenIdle();
  assert.equal(attempts, 2);
  assert.ok(f.state.present.has(id1));
});

test('groups duplicate references and preserves a shared cache until every reference is Done', async (t) => {
  const f = setup(t);
  f.state.entries = [
    active('a.md', url(id1), 'done'),
    active('b.md', url(id1), 'later'),
    active('c.md', url(id2), 'done'),
  ];
  f.state.present.add(id2);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(
    f.state.calls.map(([operation, id]) => [operation, id]),
    [
      ['ensure', id1],
      ['remove', id2],
    ],
  );
});

test('serializes distinct downloads even when requests arrive during a job', async (t) => {
  let release;
  let inFlight = 0;
  let maximum = 0;
  const f = setup(t, {
    ensure: async (id, current) => {
      inFlight++;
      maximum = Math.max(maximum, inFlight);
      await new Promise((resolve) => (release = resolve));
      if (await current()) f.state.present.add(id);
      inFlight--;
    },
  });
  f.state.entries = [active('a.md', url(id1)), active('b.md', url(id2))];
  f.coordinator.request();
  await new Promise((resolve) => setImmediate(resolve));
  f.coordinator.request();
  release();
  await new Promise((resolve) => setImmediate(resolve));
  release();
  await f.coordinator.whenIdle();
  assert.equal(maximum, 1);
  assert.deepEqual([...f.state.present].sort(), [id1, id2].sort());
});

test('fresh authorization blocks a pending publication after reference state changes', async (t) => {
  let release;
  const f = setup(t, {
    ensure: async (id, current) => {
      await new Promise((resolve) => (release = resolve));
      if (await current()) f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await new Promise((resolve) => setImmediate(resolve));
  f.state.entries = [active('a.md', url(id1), 'done')];
  release();
  await f.coordinator.whenIdle();
  assert.equal(f.state.present.has(id1), false);
  assert.deepEqual(f.state.calls, []);
});

test('rechecks readiness after the fresh inventory before ensure or remove authorization', async (t) => {
  for (const done of [false, true]) {
    let reads = 0;
    const f = setup(t, {
      entries: async () => {
        reads++;
        if (reads === 2) f.state.ready = false;
        return f.state.entries;
      },
    });
    f.state.entries = [active('a.md', url(id1), done ? 'done' : undefined)];
    if (done) f.state.present.add(id1);
    f.coordinator.request();
    await f.coordinator.whenIdle();
    assert.deepEqual(f.state.calls, []);
    assert.equal(f.state.present.has(id1), done);
  }
});

test('never evicts an ID absent from the inventory', async (t) => {
  const f = setup(t);
  f.state.present.add(id1);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.state.present.has(id1), true);
});

test('readiness and unload suppress work; unload invalidates pending jobs', async (t) => {
  let release;
  const f = setup(t, {
    ensure: async (id, current, signal) => {
      await new Promise((resolve) => (release = resolve));
      if (!signal.aborted && (await current())) f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.state.ready = false;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(f.state.calls, []);
  f.state.ready = true;
  f.coordinator.request();
  await new Promise((resolve) => setImmediate(resolve));
  f.controller.abort();
  release();
  await f.coordinator.whenIdle();
  assert.equal(f.state.present.has(id1), false);
});

test('one failed ID backs off independently while other wanted IDs proceed', async (t) => {
  const attempts = [];
  const f = setup(t, {
    ensure: async (id) => {
      attempts.push(id);
      if (id === id1) throw new Error('unavailable');
      f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1)), active('b.md', url(id2))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(attempts, [id1, id2]);
  assert.equal(f.state.present.has(id2), true);
  assert.equal(f.state.reports.length, 1);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(attempts, [id1, id2]);
});

test('prunes a failed ID when it leaves inventory and does not spin at expired backoff', async (t) => {
  let attempts = 0;
  let entriesReads = 0;
  const f = setup(t, {
    entries: async () => {
      entriesReads++;
      return f.state.entries;
    },
    ensure: async () => {
      attempts++;
      throw new Error('unavailable');
    },
    retryMs: 25,
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(attempts, 1);
  f.state.entries = [];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  const readsAfterPrune = entriesReads;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(attempts, 1);
  assert.equal(entriesReads, readsAfterPrune, 'expired retry must not trigger a zero-delay loop');
  assert.equal(
    f.state.calls.some(([operation]) => operation === 'remove'),
    false,
  );
});

test('coalesces requests and backs off after a failure', async (t) => {
  let attempts = 0;
  const f = setup(t, {
    ensure: async () => {
      attempts++;
      if (attempts === 1) throw new Error('offline');
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.request();
  f.coordinator.request();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(attempts, 1);
  assert.equal(f.state.reports.length, 1);
  await new Promise((resolve) => setTimeout(resolve, 40));
  await f.coordinator.whenIdle();
  assert.equal(attempts, 2);
});
