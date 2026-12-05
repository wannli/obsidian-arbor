import test from 'node:test';
import assert from 'node:assert/strict';
import { createWatchMetadata, isGenericYouTubeTitle } from '../src/watch/metadata.ts';

const video = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const response = {
  status: 200,
  body: JSON.stringify({ title: 'A meaningful video title', author_name: 'Private creator' }),
};
function fixture(overrides = {}) {
  const saved = [];
  let reads = 0;
  let current = { snapshot: 'snapshot', title: 'youtube.com', url: video };
  const service = createWatchMetadata({
    get: async () => response,
    read: async () => {
      reads++;
      return current;
    },
    saveTitle: async (...args) => saved.push(args),
    signal: new AbortController().signal,
    ...overrides,
  });
  return {
    service,
    saved,
    setCurrent: (value) => {
      current = value;
    },
    reads: () => reads,
  };
}

test('recognizes generic YouTube host titles but preserves meaningful titles', () => {
  for (const title of [
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com (2)',
    '250101 music.youtube.com',
    '261026 www.youtube.com 2',
    'www.youtube.com - watch',
    '261026 www.youtube.com - shorts 2',
    'www.youtube.com - playlist',
    'YouTube - Watch',
  ])
    assert.equal(isGenericYouTubeTitle(title), true, title);
  assert.equal(isGenericYouTubeTitle('Pocock video: YouTube - Watch'), false);
  assert.equal(isGenericYouTubeTitle('A meaningful title'), false);
});

test('looks up oEmbed title and persists only field title', async () => {
  const calls = [];
  const f = fixture({
    get: async (url, accept) => {
      calls.push([url, accept]);
      return response;
    },
  });
  assert.equal(
    await f.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
    'A meaningful video title',
  );
  assert.equal(f.saved.length, 1);
  assert.deepEqual(f.saved[0], ['a.md', 'snapshot', 'A meaningful video title']);
  assert.match(calls[0][0], /^https:\/\/www\.youtube\.com\/oembed\?/);
  assert.equal(calls[0][1], 'application/json');
});

test('preserves meaningful display title and rechecks latest saved metadata before writing', async () => {
  const f = fixture();
  assert.equal(
    await f.service.title({ path: 'a.md', title: 'Pocock video: YouTube - Watch', url: video }),
    undefined,
  );
  assert.equal(f.reads(), 0);
  const changed = fixture();
  changed.setCurrent({ snapshot: 'new snapshot', title: 'A human title', url: video });
  assert.equal(
    await changed.service.title({ path: 'b.md', title: 'youtube.com', url: video }),
    undefined,
  );
  assert.equal(changed.saved.length, 0);
});

test('rejects bad, oversized and source-changed responses safely', async () => {
  for (const bad of [
    { status: 500, body: '{}' },
    { status: 200, body: 'not json' },
    { status: 200, body: JSON.stringify({ title: '<script>unsafe</script>' }) },
    { status: 200, body: JSON.stringify({ title: 'x'.repeat(513) }) },
    { status: 200, body: ' '.repeat(128 * 1024 + 1) },
  ]) {
    const f = fixture({ get: async () => bad });
    assert.equal(
      await f.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
      undefined,
    );
    assert.equal(f.saved.length, 0);
  }
  const f = fixture({
    read: async () => ({
      snapshot: 'snapshot',
      title: 'youtube.com',
      url: 'https://youtube.com/watch?v=aaaaaaaaaaa',
    }),
  });
  assert.equal(
    await f.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
    undefined,
  );
  assert.equal(f.saved.length, 0);
});

test('shares duplicate lookups but persists per note and caches the title', async () => {
  let requests = 0;
  const f = fixture({
    get: async () => {
      requests++;
      await Promise.resolve();
      return response;
    },
  });
  const [one, two] = await Promise.all([
    f.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
    f.service.title({ path: 'b.md', title: 'youtu.be', url: video }),
  ]);
  assert.equal(one, response && 'A meaningful video title');
  assert.equal(two, 'A meaningful video title');
  assert.equal(requests, 1);
  assert.equal(f.saved.length, 2);
});

test('caches failures for the session and never repeats an uncertain persistence write', async () => {
  let requests = 0;
  const failedLookup = fixture({
    get: async () => {
      requests++;
      throw new Error('offline');
    },
  });
  assert.equal(
    await failedLookup.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
    undefined,
  );
  assert.equal(
    await failedLookup.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
    undefined,
  );
  assert.equal(requests, 1);

  let saves = 0;
  const uncertain = fixture({
    saveTitle: async () => {
      saves++;
      throw new Error('write uncertain');
    },
  });
  await assert.rejects(
    uncertain.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
    /write uncertain/,
  );
  assert.equal(
    await uncertain.service.title({ path: 'a.md', title: 'youtube.com', url: video }),
    undefined,
  );
  assert.equal(saves, 1);
});

test('does not start a native request after cancellation and bounds in-flight requests', async () => {
  const controller = new AbortController();
  let calls = 0;
  const resolvers = [];
  const f = fixture({
    signal: controller.signal,
    timeoutMs: 10,
    get: () => {
      calls++;
      return new Promise((resolve) => resolvers.push(resolve));
    },
  });
  const urls = ['dQw4w9WgXcQ', 'aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'];
  const requests = urls.slice(0, 3).map((id, index) =>
    f.service.title({
      path: `${index}.md`,
      title: 'youtube.com',
      url: `https://youtube.com/watch?v=${id}`,
    }),
  );
  assert.equal(
    await f.service.title({
      path: 'full.md',
      title: 'youtube.com',
      url: `https://youtube.com/watch?v=${urls[3]}`,
    }),
    undefined,
  );
  assert.equal(calls, 3);
  await Promise.all(requests);
  assert.equal(
    await f.service.title({
      path: 'still-full.md',
      title: 'youtube.com',
      url: `https://youtube.com/watch?v=${urls[3]}`,
    }),
    undefined,
  );
  assert.equal(calls, 3);
  resolvers[0]({ status: 200, body: response.body });
  await new Promise((resolve) => setImmediate(resolve));
  const freed = f.service.title({
    path: 'freed.md',
    title: 'youtube.com',
    url: `https://youtube.com/watch?v=${urls[3]}`,
  });
  assert.equal(calls, 4);
  controller.abort();
  assert.equal(await freed, undefined);
  assert.equal(
    await f.service.title({
      path: 'aborted.md',
      title: 'youtube.com',
      url: 'https://youtube.com/watch?v=eeeeeeeeeee',
    }),
    undefined,
  );
  assert.equal(calls, 4);
  for (const resolve of resolvers) resolve({ status: 200, body: response.body });
});
