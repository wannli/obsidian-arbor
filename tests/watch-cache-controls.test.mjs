import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture, ItemView, TFile, Menu } from './support/queue-host.mjs';

const support = new URL('./support/queue-host.mjs', import.meta.url).href;
const { QueueView, ReadingQueues } = await bundleTest(
  "export {QueueView} from './src/states/view.ts'; export {ReadingQueues} from './src/states/states.ts';",
  { obsidian: `export * from '${support}';`, external: ['file:*'] },
);

test('Watch cache stages and failures are visible, but synced cached metadata never proves a local attachment', async () => {
  const document = documentFixture();
  const contentEl = document.querySelector('#content');
  document.defaultView.HTMLElement.prototype.scrollIntoView = function () {};
  const listeners = new Map();
  const app = {
    scope: {},
    vault: {
      on: (name, callback) => {
        listeners.set(name, callback);
        return {};
      },
    },
    metadataCache: { on: () => ({}) },
    workspace: {
      rootSplit: {},
      activeLeaf: null,
      getMostRecentLeaf: () => ({ view: {} }),
      on: () => ({}),
      requestSaveLayout() {},
    },
  };
  const notes = ['queued', 'downloading', 'encoding', 'failed', 'cached', 'not_cached'].map(
    (status, i) => ({
      path: `${i}.md`,
      values: {
        url: `https://youtu.be/abcdefghij${i}`,
        title: status,
        video_cache_status: status,
        video_cache_error: status === 'failed' ? 'Provider requires sign-in.' : undefined,
      },
    }),
  );
  const queues = new ReadingQueues({ articles: async () => notes });
  const requested = [];
  const watchPort = {
    open: async () => assert.fail('Cache must not navigate'),
    activePath: () => undefined,
    cached: () => false,
    cache: async (path) => {
      requested.push(path);
    },
  };
  const view = new QueueView(
    { app, contentEl },
    queues,
    { open: async () => assert.fail('Cache must not navigate') },
    watchPort,
  );
  await view.setState({ queue: 'watch' }, {});
  await view.onOpen();
  await view.refresh();
  const row = (path) => contentEl.querySelector(`[data-article-path="${path}"]`);
  const meta = (path) => row(path).querySelector('.arbor-queue-meta')?.textContent;
  assert.equal(meta('0.md'), 'Cache queued');
  assert.equal(meta('1.md'), 'Downloading');
  assert.equal(meta('2.md'), 'Encoding');
  assert.equal(meta('3.md'), 'Cache failed');
  assert.equal(
    row('3.md').querySelector('.arbor-queue-meta').getAttribute('title'),
    'Provider requires sign-in.',
  );
  assert.equal(meta('4.md'), 'Awaiting video sync');
  assert.equal(meta('5.md'), undefined);
  const actions = row('1.md').querySelectorAll('button');
  actions[actions.length - 1].click();
  const item = Menu.latest.items.find((item) => item.title === 'Cache video');
  assert.ok(item);
  await item.click();
  assert.deepEqual(requested, ['1.md']);
  watchPort.cached = () => true;
  await view.refresh();
  assert.equal(meta('4.md'), 'Cached');
  await view.onClose();
});
