import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { Notice } from './support/obsidian.mjs';
const obsidian = new URL('./support/obsidian.mjs', import.meta.url).href;
const { FeedCommands, FeedResults } = await bundleTest(
  `export {FeedCommands} from './src/feeds/commands.ts'; export {FeedResults} from './src/feeds/modals.ts';`,
  {
    obsidian: `export {Notice} from '${obsidian}';`,
    configure(builder) {
      builder.onResolve({ filter: /modals\.ts$/ }, () => ({
        path: 'feed-modals',
        namespace: 'fixture',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
        contents: `export class AddFeedModal{}; export class FeedResults{static opened=[];constructor(app,conflicts,failures){this.report={conflicts,failures};}open(){FeedResults.opened.push(this.report);}}`,
      }));
    },
  },
);
const settle = () => new Promise((resolve) => setImmediate(resolve));
test('post-Sync duplicate notices are debounced, actionable, change-sensitive and cancelled on unload', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  Notice.messages.length = 0;
  FeedResults.opened.length = 0;
  const events = new Map(),
    cleanup = [],
    commands = [];
  const on = (scope) => (name, callback) => {
    events.set(scope + ':' + name, callback);
    return {};
  };
  const app = {
    metadataCache: { on: on('metadata') },
    vault: { on: on('vault') },
    workspace: { on: on('workspace'), onLayoutReady: (callback) => callback() },
  };
  const plugin = {
    registerEvent() {},
    register: (callback) => cleanup.push(callback),
    addCommand: (command) => commands.push(command),
  };
  const duplicate = { url: 'https://example.org/story', paths: ['Story.md', 'article/Story.md'] };
  let groups = [duplicate],
    failure = false,
    reads = 0;
  const feeds = {
    async findDuplicates() {
      reads++;
      if (failure) throw Error('Index changed');
      return groups;
    },
  };
  new FeedCommands(app, feeds).register(plugin);
  const refresh = async () => {
    events.get('metadata:resolved')();
    t.mock.timers.tick(500);
    await settle();
  };
  t.mock.timers.tick(499);
  assert.equal(reads, 0);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(Notice.messages.length, 1);
  assert.match(Notice.messages[0], /duplicated article URLs/);
  await refresh();
  assert.equal(Notice.messages.length, 1);
  failure = true;
  await refresh();
  failure = false;
  await refresh();
  assert.equal(Notice.messages.length, 1, 'Failed audits must not reset a known conflict');
  commands.find((c) => c.id === 'review-duplicate-articles').callback();
  await settle();
  assert.match(FeedResults.opened[0].conflicts[0], /Story.md\narticle\/Story.md/);
  groups = [];
  await refresh();
  groups = [duplicate];
  await refresh();
  assert.equal(Notice.messages.length, 2);
  events.get('vault:rename')();
  const before = reads;
  cleanup.forEach((fn) => fn());
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(reads, before);
});
