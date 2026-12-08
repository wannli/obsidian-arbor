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

test('requestVideo retries only the requested failed ID; retry-all still clears every backoff', async (t) => {
  const attempts = [];
  let fail = true;
  const f = setup(t, {
    retryMs: 60_000,
    ensure: async (id) => {
      attempts.push(id);
      if (fail) throw Error('provider unavailable');
      f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1)), active('b.md', url(id2))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  fail = false;
  f.coordinator.requestVideo(id2);
  await f.coordinator.whenIdle();
  assert.deepEqual(attempts, [id1, id2, id2]);
  f.coordinator.request({ retryFailed: true });
  await f.coordinator.whenIdle();
  assert.deepEqual(attempts, [id1, id2, id2, id1]);
});

test('status follows real phases and completion; healthy reconciliation and Done cleanup do not invent phases', async (t) => {
  const statuses = [];
  const f = setup(t, {
    update: async (id, status) => statuses.push([id, status]),
    ensure: async (id, current, _signal, phase) => {
      await phase('downloading');
      assert.equal(await current(), true);
      await phase('encoding');
      assert.equal(await current(), true);
      f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, [
    [id1, 'queued'],
    [id1, 'downloading'],
    [id1, 'encoding'],
    [id1, 'cached'],
  ]);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(
    statuses.slice(4),
    [[id1, 'cached']],
    'a healthy poll only reconciles cached status',
  );
  f.state.entries[0].state = 'done';
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses.at(-1), [id1, 'not_cached']);
});

test('a manual video jumps ahead of pending automatic jobs without duplicating an in-flight job', async (t) => {
  const id3 = 'ZYXwvutsrqp';
  const attempts = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const f = setup(t, {
    ensure: async (id) => {
      attempts.push(id);
      if (id === id1) await gate;
      f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1)), active('b.md', url(id2)), active('c.md', url(id3))];
  f.coordinator.request();
  await new Promise((resolve) => setImmediate(resolve));
  f.coordinator.requestVideo(id1);
  f.coordinator.requestVideo(id3);
  f.coordinator.requestVideo(id3);
  release();
  await f.coordinator.whenIdle();
  assert.deepEqual(attempts, [id1, id3, id2]);
});

test('manual selection never enrolls unknown/invalid IDs or bypasses Done/readiness/unload guards', async (t) => {
  const f = setup(t);
  f.coordinator.requestVideo('not-an-id');
  f.coordinator.requestVideo(id2);
  await f.coordinator.whenIdle();
  assert.deepEqual(f.state.calls, []);
  f.state.entries = [active('a.md', url(id1), 'done')];
  f.coordinator.requestVideo(id1);
  await f.coordinator.whenIdle();
  assert.deepEqual(f.state.calls, []);
  f.state.entries[0].state = 'later';
  f.state.ready = false;
  f.coordinator.requestVideo(id1);
  await f.coordinator.whenIdle();
  assert.deepEqual(f.state.calls, []);
  f.controller.abort();
  f.state.ready = true;
  f.coordinator.requestVideo(id1);
  await f.coordinator.whenIdle();
  assert.deepEqual(f.state.calls, []);
});

for (const loss of ['readiness', 'Done', 'removed', 'unload']) {
  test(`awaited queued status cannot bypass changed authorization: ${loss}`, async (t) => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const statuses = [];
    const f = setup(t, {
      update: async (_id, status) => {
        statuses.push(status);
        await gate;
      },
    });
    f.state.entries = [active('a.md', url(id1))];
    f.coordinator.requestVideo(id1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(statuses, ['queued']);
    if (loss === 'readiness') f.state.ready = false;
    if (loss === 'Done') f.state.entries[0].state = 'done';
    if (loss === 'removed') f.state.entries = [];
    if (loss === 'unload') f.controller.abort();
    release();
    await f.coordinator.whenIdle();
    assert.deepEqual(f.state.calls, []);
    assert.deepEqual(statuses, ['queued']);
    assert.deepEqual(f.state.reports, []);
  });
}

for (const phase of ['downloading', 'encoding']) {
  test(`readiness is rechecked after an awaited ${phase} status callback`, async (t) => {
    const statuses = [];
    const f = setup(t, {
      update: async (_id, status) => {
        statuses.push(status);
        if (status === phase) f.state.ready = false;
      },
      ensure: async (id, _current, _signal, notify) => {
        await notify('downloading');
        await notify('encoding');
        f.state.present.add(id);
      },
    });
    f.state.entries = [active('a.md', url(id1))];
    f.coordinator.request();
    await f.coordinator.whenIdle();
    assert.equal(f.state.present.has(id1), false);
    assert.deepEqual(
      statuses,
      phase === 'downloading' ? ['queued', 'downloading'] : ['queued', 'downloading', 'encoding'],
    );
    assert.deepEqual(f.state.reports, [], 'cancellation is not a media failure');
  });
}

test('a status callback that loses authorization is not memoized as a settled transition', async (t) => {
  const statuses = [];
  const f = setup(t, {
    update: async (_id, status) => {
      statuses.push(status);
      if (statuses.length === 1) f.state.ready = false;
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.state.ready = true;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued', 'queued', 'cached']);
});

test('status persistence errors are reported separately and never fail or retry successful media', async (t) => {
  const writeError = Error('YAML write conflict');
  const statuses = [];
  const f = setup(t, {
    update: async (_id, status) => {
      statuses.push(status);
      throw writeError;
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(f.state.present.has(id1), true);
  assert.deepEqual(statuses, ['queued', 'cached']);
  assert.equal(f.state.reports.length, 2);
  assert.ok(
    f.state.reports.every((error) => /status/.test(error.message) && error.cause === writeError),
  );
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(f.state.calls.filter(([op]) => op === 'ensure').length, 1);
  assert.deepEqual(
    statuses,
    ['queued', 'cached', 'cached'],
    'only the failed terminal persistence is retried',
  );
});

test('real media failure reports failed once with its cause and respects backoff', async (t) => {
  const mediaError = Error('download failed');
  const statuses = [];
  const f = setup(t, {
    retryMs: 60_000,
    update: async (id, status, error) => {
      statuses.push([id, status, error]);
    },
    ensure: async () => {
      throw mediaError;
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(
    statuses.map(([, status]) => status),
    ['queued', 'failed'],
  );
  assert.equal(statuses.at(-1)[2], mediaError);
  assert.deepEqual(f.state.reports, [mediaError]);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(statuses.length, 2);
});

test('a media failure during dirty Sync reconciles failed status after readiness returns without bypassing media backoff', async (t) => {
  const statuses = [];
  let attempts = 0;
  const mediaError = Error('provider failure during reader progress Sync');
  const f = setup(t, {
    retryMs: 60_000,
    update: async (_id, status, error) => {
      statuses.push([status, error]);
    },
    ensure: async (_id, _current, _signal, phase) => {
      attempts++;
      await phase('downloading');
      f.state.ready = false;
      throw mediaError;
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(
    statuses.map(([status]) => status),
    ['queued', 'downloading'],
  );
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(statuses.length, 2, 'dirty Sync cannot authorize status persistence');
  f.state.ready = true;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(
    statuses.map(([status]) => status),
    ['queued', 'downloading', 'failed'],
  );
  assert.equal(statuses.at(-1)[1], mediaError);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(statuses.length, 3, 'settled failure persistence is not repeated');
  assert.equal(attempts, 1, 'status repair never retries the media job');
  assert.deepEqual(f.state.reports, [mediaError]);
});

test('skipped failure persistence remains pending without retrying media or clearing backoff', async (t) => {
  const statuses = [];
  let attempts = 0;
  let skip = true;
  const f = setup(t, {
    retryMs: 60_000,
    ensure: async () => {
      attempts++;
      f.state.ready = false;
      throw Error('provider failed');
    },
    update: async (_id, status) => {
      statuses.push(status);
      return status === 'failed' && skip ? false : undefined;
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.state.ready = true;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued', 'failed']);
  skip = false;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued', 'failed', 'failed']);
  assert.equal(attempts, 1);
  assert.equal(f.state.reports.length, 1, 'a skip is not another media or persistence failure');
});

test('uncertain failure-status persistence is reconciled from fresh adapter state without repeating the actual write', async (t) => {
  let stored;
  let writes = 0;
  let attempts = 0;
  const uncertain = Error('write acknowledgement lost');
  const f = setup(t, {
    retryMs: 60_000,
    ensure: async () => {
      attempts++;
      throw Error('provider failed');
    },
    update: async (_id, status) => {
      if (status !== 'failed' || stored === status) return;
      stored = status;
      writes++;
      throw uncertain;
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(writes, 1, 'the adapter re-inspects the saved state before any replacement');
  assert.equal(attempts, 1);
  assert.equal(f.state.reports.length, 2);
  assert.equal(f.state.reports[1].cause, uncertain);
});

for (const loss of ['Done', 'removed', 'unload']) {
  test(`pending failure persistence is discarded when authorization ends: ${loss}`, async (t) => {
    const statuses = [];
    let attempts = 0;
    const f = setup(t, {
      retryMs: 60_000,
      ensure: async () => {
        attempts++;
        f.state.ready = false;
        throw Error('old provider failure');
      },
      update: async (_id, status) => {
        statuses.push(status);
      },
    });
    f.state.entries = [active('a.md', url(id1))];
    f.coordinator.request();
    await f.coordinator.whenIdle();
    if (loss === 'Done') f.state.entries[0].state = 'done';
    if (loss === 'removed') f.state.entries = [];
    if (loss === 'unload') f.controller.abort();
    f.state.ready = true;
    f.coordinator.request();
    await f.coordinator.whenIdle();
    if (loss === 'Done') {
      f.state.entries[0].state = 'later';
      f.coordinator.request();
      await f.coordinator.whenIdle();
    }
    assert.equal(
      statuses.includes('failed'),
      false,
      'a stale failure must not annotate a former source',
    );
    assert.equal(attempts, 1);
  });
}

test('a healthy attachment arriving during backoff supersedes pending failure status without redownloading', async (t) => {
  const statuses = [];
  let attempts = 0;
  const f = setup(t, {
    retryMs: 60_000,
    ensure: async () => {
      attempts++;
      f.state.ready = false;
      throw Error('provider failed');
    },
    update: async (_id, status) => {
      statuses.push(status);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.state.present.add(id1);
  f.state.ready = true;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued', 'cached']);
  assert.equal(attempts, 1);
});

test('pending failure repair rechecks authorization after its asynchronous presence probe', async (t) => {
  const statuses = [];
  let attempts = 0;
  let invalidate = false;
  const f = setup(t, {
    retryMs: 60_000,
    present: async () => {
      if (invalidate) f.state.entries[0].state = 'done';
      return false;
    },
    ensure: async () => {
      attempts++;
      f.state.ready = false;
      throw Error('provider failed');
    },
    update: async (_id, status) => {
      statuses.push(status);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  invalidate = true;
  f.state.ready = true;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued']);
  assert.equal(attempts, 1);
});

test('an inaccessible cache presence probe never starves later healthy IDs during failure handling or backoff repair', async (t) => {
  const attempts = [];
  const statuses = [];
  let probes = 0;
  let denied = true;
  const f = setup(t, {
    retryMs: 60_000,
    present: async (id) => {
      if (id === id1) {
        probes++;
        if (denied) throw Object.assign(Error('cache file access denied'), { code: 'EACCES' });
      }
      return f.state.present.has(id);
    },
    update: async (id, status) => {
      statuses.push([id, status]);
    },
    ensure: async (id) => {
      attempts.push(id);
      f.state.present.add(id);
    },
  });
  f.state.entries = [active('broken.md', url(id1)), active('healthy.md', url(id2))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(attempts, [id2], 'initial failure reconciliation must not abort the inventory');
  assert.equal(f.state.reports.length, 1, 'the failed ID is reported once, not recursively');
  f.state.present.delete(id2);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(
    attempts,
    [id2, id2],
    'backoff reconciliation must not starve a missing healthy cache or retry the failed ID',
  );
  assert.equal(
    f.state.reports.length,
    1,
    'polls must not repeatedly report the same pending failure',
  );
  assert.ok(probes >= 3, 'both initial and backoff failure-reconciliation paths were exercised');
  assert.equal(f.state.present.has(id2), true);
  denied = false;
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(
    statuses.filter(([id]) => id === id1),
    [[id1, 'failed']],
    'probe errors retain pending failure persistence',
  );
  assert.deepEqual(attempts, [id2, id2], 'repair must preserve the original media backoff');
  assert.equal(f.state.reports.length, 1);
});

test('healthy cached reconciliation repairs later stale YAML while an idempotent writer avoids poll writes', async (t) => {
  let stored = 'downloading';
  let writes = 0;
  const f = setup(t, {
    update: async (_id, status) => {
      if (stored !== status) {
        stored = status;
        writes++;
      }
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.state.present.add(id1);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(writes, 1);
  stored = 'failed';
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(stored, 'cached');
  assert.equal(writes, 2);
  assert.deepEqual(f.state.calls, []);
});

test('not_cached reconciliation repairs new shared Done notes and later stale YAML without repeated removals', async (t) => {
  let stored = 'cached';
  let writes = 0;
  const statuses = [];
  const f = setup(t, {
    update: async (_id, status) => {
      statuses.push(status);
      if (stored !== status) {
        stored = status;
        writes++;
      }
    },
  });
  f.state.entries = [active('a.md', url(id1), 'done')];
  f.state.present.add(id1);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(writes, 1);
  f.state.entries.push(active('duplicate.md', url(id1), 'done'));
  stored = 'cached';
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.equal(stored, 'not_cached');
  assert.equal(writes, 2);
  assert.deepEqual(statuses, ['not_cached', 'not_cached', 'not_cached']);
  assert.equal(f.state.calls.filter(([op]) => op === 'remove').length, 1);
});

test('a skipped queued status is not memoized or reported as an error, and media remains independently authorized', async (t) => {
  const statuses = [];
  let attempts = 0;
  const f = setup(t, {
    update: async (_id, status) => {
      statuses.push(status);
      return false;
    },
    ensure: async (id) => {
      if (++attempts > 1) f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued', 'queued', 'cached']);
  assert.deepEqual(f.state.reports, []);
  assert.equal(f.state.present.has(id1), true);
});

test('a skipped phase status is not memoized across repeated phase notifications', async (t) => {
  const statuses = [];
  const f = setup(t, {
    update: async (_id, status) => {
      statuses.push(status);
      return status === 'downloading' ? false : undefined;
    },
    ensure: async (id, _current, _signal, phase) => {
      await phase('downloading');
      await phase('downloading');
      await phase('encoding');
      f.state.present.add(id);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued', 'downloading', 'downloading', 'encoding', 'cached']);
  assert.deepEqual(f.state.reports, []);
});

test('a healthy existing attachment repairs stale status without imaginary media phases', async (t) => {
  const statuses = [];
  const f = setup(t, {
    update: async (id, status) => {
      statuses.push([id, status]);
    },
  });
  f.state.entries = [active('a.md', url(id1))];
  f.state.present.add(id1);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  f.coordinator.requestVideo(id1);
  await f.coordinator.whenIdle();
  assert.deepEqual(f.state.calls, []);
  assert.deepEqual(statuses, [
    [id1, 'cached'],
    [id1, 'cached'],
  ]);
});

test('an ensure/remove no-op cannot claim a successful media transition', async (t) => {
  const statuses = [];
  const f = setup(t, {
    update: async (_id, status) => {
      statuses.push(status);
    },
    ensure: async () => {},
    remove: async () => {},
  });
  f.state.entries = [active('a.md', url(id1)), active('b.md', url(id2), 'done')];
  f.state.present.add(id2);
  f.coordinator.request();
  await f.coordinator.whenIdle();
  assert.deepEqual(statuses, ['queued']);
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
