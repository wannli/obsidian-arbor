import assert from 'node:assert/strict';
import test from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { fakeFileclass } from './support/fileclass.mjs';

const support = new URL('./support/obsidian.mjs', import.meta.url).href;
const { createWatchCacheStatusWriter, TFile } = await bundleTest(
  "export {createWatchCacheStatusWriter} from './src/watch/cache-status.ts'; export {TFile} from 'obsidian';",
  { obsidian: `export {TFile} from '${support}';` },
);
const id = 'abcdefghijk';
const original = `---\nkind: article\nurl: https://youtu.be/${id}\nreading: later\nplayback_seconds: 12 # authored progress\n---\n## Transcript\n\nExact caption bytes.\n`;

function fixture() {
  const file = new TFile('Video.md');
  const controller = new AbortController();
  const state = {
    bytes: original,
    file,
    writes: 0,
    owned: true,
    className: 'article',
    fields: [
      { name: 'video_cache_status', type: 'Input' },
      { name: 'video_cache_error', type: 'Input' },
    ],
    membership: ['article'],
    leaves: [],
    beforeProcess: undefined,
    afterProcess: undefined,
  };
  const api = {
    version: '1.1',
    async explain() {
      return { fileClasses: state.membership, fields: state.fields };
    },
  };
  const plugin = fakeFileclass(api);
  const app = {
    internalPlugins: { plugins: { sync: { enabled: false } } },
    workspace: {
      iterateAllLeaves(callback) {
        state.leaves.forEach(callback);
      },
    },
    vault: {
      getAbstractFileByPath: (path) => (state.file?.path === path ? state.file : null),
      async read() {
        return state.bytes;
      },
      async process(_file, transform) {
        await state.beforeProcess?.();
        state.bytes = transform(state.bytes);
        state.writes++;
        await state.afterProcess?.();
      },
    },
  };
  const writer = createWatchCacheStatusWriter(
    app,
    () => plugin,
    () => state.className,
    controller.signal,
  );
  return { app, api, plugin, file, controller, state, writer, current: () => state.owned };
}

for (const loss of [
  'ownership',
  'rename',
  'replacement',
  'configuration',
  'plugin method',
  'unload',
  'dirty editor',
  'source bytes',
  'canonical ID',
]) {
  test(`status CAS refuses a late ${loss} change and never retries`, async () => {
    const f = fixture();
    f.state.beforeProcess = () => {
      if (loss === 'ownership') f.state.owned = false;
      if (loss === 'rename') f.file.path = 'Renamed.md';
      if (loss === 'replacement') f.state.file = new TFile('Video.md');
      if (loss === 'configuration') f.state.className = 'other';
      if (loss === 'plugin method')
        f.api.explain = async () => ({ fileClasses: ['article'], fields: f.state.fields });
      if (loss === 'unload') f.controller.abort();
      if (loss === 'dirty editor')
        f.state.leaves.push({
          view: {
            file: f.file,
            getViewType: () => 'markdown',
            getMode: () => 'source',
            editor: { getValue: () => 'unsaved source content' },
          },
        });
      if (loss === 'source bytes') f.state.bytes += 'Concurrent authored body.\n';
      if (loss === 'canonical ID') f.state.bytes = f.state.bytes.replace(id, 'CUNVluN4aXo');
    };
    const result = await f.writer.write(f.file, id, { status: 'encoding' }, f.current);
    assert.equal(result.outcome, 'skipped');
    assert.equal(f.state.writes, 0);
    assert.doesNotMatch(f.state.bytes, /video_cache_status/);
  });
}

for (const reading of ['done', 'later', 'missing', 'unknown']) {
  test(`reading eligibility for operational status versus confirmed cleanup: ${reading}`, async () => {
    const f = fixture();
    f.state.bytes = original.replace(
      'reading: later\n',
      reading === 'missing' ? '' : `reading: ${reading}\n`,
    );
    const queued = await f.writer.write(f.file, id, { status: 'queued' }, f.current);
    assert.equal(queued.outcome, reading === 'done' ? 'skipped' : 'saved');
    const removed = await f.writer.write(f.file, id, { status: 'not_cached' }, f.current);
    assert.equal(removed.outcome, reading === 'done' ? 'saved' : 'skipped');
  });
}

for (const reason of [
  'missing fields',
  'wrong Input type',
  'missing membership',
  'wrong saved binding',
  'wrong ID',
  'nonvideo',
]) {
  test(`non-authorizing source/schema information reports a nonfatal skip: ${reason}`, async () => {
    const f = fixture();
    if (reason === 'missing fields') f.state.fields = [];
    if (reason === 'wrong Input type') f.state.fields[0].type = 'Select';
    if (reason === 'missing membership') f.state.membership = [];
    if (reason === 'wrong saved binding')
      f.state.bytes = original.replace('kind: article', 'kind: other');
    if (reason === 'wrong ID') f.state.bytes = original.replace(id, 'CUNVluN4aXo');
    if (reason === 'nonvideo')
      f.state.bytes = original.replace(
        `https://youtu.be/${id}`,
        'https://youtube.com/playlist?list=example',
      );
    const result = await f.writer.write(
      f.file,
      id,
      { status: 'failed', error: 'provider failed' },
      f.current,
    );
    assert.equal(result.outcome, 'skipped');
    if (reason.includes('fields') || reason.includes('Input'))
      assert.match(result.message, /update.*schema.*Input.*caching can continue/i);
    assert.equal(f.state.writes, 0);
  });
}

test('optional getSchema strengthens configured-schema validation when supplied', async () => {
  const f = fixture();
  const seen = [];
  f.api.getSchema = async (name) => {
    seen.push(name);
    return { name, fields: [] };
  };
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'queued' }, f.current)).outcome,
    'skipped',
  );
  assert.deepEqual(seen, ['article']);
  assert.equal(f.state.writes, 0);
  f.api.getSchema = async (name) => ({ name, fields: f.state.fields });
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'queued' }, f.current)).outcome,
    'saved',
  );
});

test('dirty source editors are rejected; matching clean editors use host propagation without editor rewrites', async () => {
  const f = fixture();
  let dirty = true;
  f.state.leaves.push({
    view: {
      file: f.file,
      getViewType: () => 'markdown',
      getMode: () => 'source',
      editor: { getValue: () => (dirty ? 'unsaved' : f.state.bytes) },
    },
  });
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'queued' }, f.current)).outcome,
    'skipped',
  );
  assert.equal(f.state.writes, 0);
  dirty = false;
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'queued' }, f.current)).outcome,
    'saved',
  );
});

test('uncertain committed-then-rejected writes are not repeated; a fresh identical request observes the committed value', async () => {
  const f = fixture();
  f.state.afterProcess = () => {
    throw new Error('provider committed then rejected');
  };
  const result = await f.writer.write(
    f.file,
    id,
    { status: 'failed', error: 'Unavailable' },
    f.current,
  );
  assert.equal(result.outcome, 'skipped');
  assert.match(result.message, /uncertain.*No retry/i);
  assert.equal(f.state.writes, 1);
  assert.match(f.state.bytes, /video_cache_status: "failed"/);
  f.state.afterProcess = undefined;
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'failed', error: 'Unavailable' }, f.current))
      .outcome,
    'unchanged',
  );
  assert.equal(f.state.writes, 1);
});

test('queued status calls serialize and retain the latest status without poisoning later files', async () => {
  const f = fixture();
  const results = await Promise.all(
    ['queued', 'downloading', 'encoding', 'cached'].map((status) =>
      f.writer.write(f.file, id, { status }, f.current),
    ),
  );
  assert.deepEqual(
    results.map((result) => result.outcome),
    ['saved', 'saved', 'saved', 'saved'],
  );
  assert.match(f.state.bytes, /video_cache_status: "cached"/);
  assert.equal(f.state.writes, 4);
});

test('unavailable videos are not misreported as missing desktop tools', async () => {
  for (const message of [
    'yt-dlp failed: ERROR: Video not found',
    'yt-dlp failed: ERROR: Video unavailable',
    'ERROR: This video is not available',
    'ERROR: Private video',
  ]) {
    const f = fixture();
    assert.equal(
      (await f.writer.write(f.file, id, { status: 'failed', error: new Error(message) })).outcome,
      'saved',
    );
    assert.match(f.state.bytes, /unavailable or restricted/i);
    assert.doesNotMatch(f.state.bytes, /required tool/i);
  }
  const f = fixture();
  await f.writer.write(f.file, id, { status: 'failed', error: new Error('spawn yt-dlp ENOENT') });
  assert.match(f.state.bytes, /required tool/i);
});

test('unknown provider errors become short privacy-safe reasons without URLs, credentials, cookies or private paths', async () => {
  const f = fixture();
  const error = new Error(
    'yt-dlp 403: Sign in to confirm you are not a bot https://private.example/?token=TOPSECRET cookie=SESSION /Users/alice/private-vault/Secret.md',
  );
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'failed', error }, f.current)).outcome,
    'saved',
  );
  assert.match(f.state.bytes, /authentication|sign-in|bot/i);
  assert.doesNotMatch(f.state.bytes, /private\.example|TOPSECRET|SESSION|alice|Secret\.md/);
  assert.equal(
    (
      await f.writer.write(
        f.file,
        id,
        { status: 'failed', error: { token: 'TOPSECRET' } },
        f.current,
      )
    ).outcome,
    'saved',
  );
  assert.doesNotMatch(f.state.bytes, /TOPSECRET|\[object Object\]/);
});

test('source fallback is accepted only when url is blank, never over a competing nonblank url', async () => {
  const f = fixture();
  f.state.bytes = original.replace(
    `url: https://youtu.be/${id}`,
    `url: ''\nsource: https://youtu.be/${id}`,
  );
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'queued' }, f.current)).outcome,
    'saved',
  );
  f.state.bytes = f.state.bytes.replace("url: ''", 'url: https://example.com/');
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'cached' }, f.current)).outcome,
    'skipped',
  );
  assert.equal(f.state.writes, 1);
});

test('offline readiness is rechecked inside the atomic callback and never retried', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let online = true;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      get onLine() {
        return online;
      },
    },
  });
  t.after(() =>
    previous
      ? Object.defineProperty(globalThis, 'navigator', previous)
      : delete globalThis.navigator,
  );
  const f = fixture();
  f.state.beforeProcess = () => {
    online = false;
  };
  const result = await f.writer.write(f.file, id, { status: 'queued' });
  assert.equal(result.outcome, 'skipped');
  assert.match(result.message, /offline/i);
  assert.doesNotMatch(result.message, /uncertain/i);
  assert.equal(f.state.writes, 0);
});

test('one status writer handles duplicate video references independently and skips a reference that became Done', async () => {
  const f = fixture();
  const copy = new TFile('Copy.md');
  let copyBytes = original;
  const find = f.app.vault.getAbstractFileByPath;
  const read = f.app.vault.read;
  const process = f.app.vault.process;
  f.app.vault.getAbstractFileByPath = (path) => (path === copy.path ? copy : find(path));
  f.app.vault.read = (file) => (file === copy ? Promise.resolve(copyBytes) : read(file));
  f.app.vault.process = async (file, transform) => {
    if (file !== copy) return process(file, transform);
    copyBytes = transform(copyBytes);
    f.state.writes++;
  };
  const first = f.writer.write(f.file, id, { status: 'queued' });
  const second = f.writer.write(copy, id, { status: 'queued' });
  assert.deepEqual(
    (await Promise.all([first, second])).map((result) => result.outcome),
    ['saved', 'saved'],
  );
  f.state.bytes = f.state.bytes.replace('reading: later', 'reading: done');
  assert.equal((await f.writer.write(f.file, id, { status: 'cached' })).outcome, 'skipped');
  assert.equal((await f.writer.write(copy, id, { status: 'cached' })).outcome, 'saved');
  assert.match(f.state.bytes, /video_cache_status: "queued"/);
  assert.match(copyBytes, /video_cache_status: "cached"/);
});

function settledSync() {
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

test('Sync readiness changing immediately before the atomic callback prevents any status mutation', async () => {
  const f = fixture();
  f.app.internalPlugins.plugins.sync = settledSync();
  f.state.beforeProcess = () => {
    f.app.internalPlugins.plugins.sync.instance.dirty = true;
  };
  const result = await f.writer.write(f.file, id, { status: 'queued' }, f.current);
  assert.equal(result.outcome, 'skipped');
  assert.equal(f.state.writes, 0);
  assert.equal(f.state.bytes, original);
});

test('a successful status write making Sync dirty does not turn its own readback into an uncertain save', async () => {
  const f = fixture();
  f.app.internalPlugins.plugins.sync = settledSync();
  f.state.afterProcess = () => {
    f.app.internalPlugins.plugins.sync.instance.dirty = true;
    f.app.internalPlugins.plugins.sync.instance.server.dataQueue.push({});
  };
  const result = await f.writer.write(f.file, id, { status: 'queued' }, f.current);
  assert.deepEqual(result, { outcome: 'saved' });
  assert.equal(f.state.writes, 1);
  assert.match(f.state.bytes, /video_cache_status: "queued"/);
});

test('status writes start from latest bytes, preserve progress/comments, and skip identical updates', async () => {
  const f = fixture();
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'queued' }, f.current)).outcome,
    'saved',
  );
  f.state.bytes = f.state.bytes.replace('playback_seconds: 12', 'playback_seconds: 26');
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'downloading' }, f.current)).outcome,
    'saved',
  );
  assert.equal(
    f.state.bytes,
    original
      .replace('playback_seconds: 12', 'playback_seconds: 26')
      .replace('---\n## Transcript', 'video_cache_status: "downloading"\n---\n## Transcript'),
  );
  assert.equal(
    (await f.writer.write(f.file, id, { status: 'downloading' }, f.current)).outcome,
    'unchanged',
  );
  assert.equal(f.state.writes, 2);
});
