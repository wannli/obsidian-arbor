import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
const { FeedCommands, FeedResults, Notice } = await bundleTest(
  `export {FeedCommands} from './src/feeds/commands.ts'; export {FeedResults} from './src/feeds/modals.ts'; export {Notice} from 'obsidian';`,
  {
    obsidian: `export class Notice { static messages=[]; static instances=[]; constructor(message){this.hidden=false;this.setMessage(message);Notice.instances.push(this);} setMessage(message){this.message=message;Notice.messages.push(message);} hide(){this.hidden=true;} }`,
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

test('refresh reports one interruption and returns before full text; background outcomes do not open a modal', async () => {
  Notice.messages.length = 0;
  FeedResults.opened.length = 0;
  let finish;
  const extraction = new Promise((resolve) => {
    finish = resolve;
  });
  const commands = new FeedCommands(
    {},
    {
      async refresh(_only, progress) {
        progress?.(3);
        return {
          imported: 3,
          existing: 2,
          suppressed: 0,
          interrupted: 'Sync is busy',
          conflicts: [],
          failures: [],
          extraction,
        };
      },
    },
  );
  await commands.refreshFeeds();
  assert.ok(
    Notice.messages.some((message) => /interrupted.*3 imported.*Sync is busy/i.test(message)),
  );
  assert.ok(Notice.messages.some((message) => /3 new articles available/.test(message)));
  assert.deepEqual(FeedResults.opened, []);
  finish({ extracted: 1, deferred: 0, skipped: ['Note changed'], failures: ['Page restricted'] });
  await settle();
  assert.ok(
    Notice.messages.some((message) => /1 full texts ready.*1 unavailable.*1 skipped/.test(message)),
  );
  assert.deepEqual(FeedResults.opened, []);
  assert.ok(
    Notice.instances
      .filter((notice) => /Refreshing|Preparing/.test(notice.message))
      .every((notice) => notice.hidden),
  );
});

test('unload hides ongoing progress and prevents late background notices', async () => {
  Notice.messages.length = 0;
  Notice.instances.length = 0;
  let finish;
  const extraction = new Promise((resolve) => {
    finish = resolve;
  });
  const controller = new AbortController();
  const commands = new FeedCommands(
    {},
    {
      async refresh() {
        return { imported: 1, existing: 0, suppressed: 0, conflicts: [], failures: [], extraction };
      },
    },
    controller.signal,
  );
  await commands.refreshFeeds();
  controller.abort();
  const before = Notice.messages.length;
  finish({ extracted: 1, deferred: 0, skipped: [], failures: [] });
  await settle();
  assert.equal(Notice.messages.length, before);
  assert.ok(
    Notice.instances
      .filter((notice) => /Refreshing|Preparing/.test(notice.message))
      .every((notice) => notice.hidden),
  );
});
test('duplicate inspection is manual, not a background notification', async () => {
  Notice.messages.length = 0;
  FeedResults.opened.length = 0;
  const commands = [];
  let reads = 0;
  const feeds = {
    async findDuplicates() {
      reads++;
      return [{ url: 'https://example.org/story', paths: ['Story.md', 'article/Story.md'] }];
    },
  };
  const plugin = { addCommand: (command) => commands.push(command) };
  new FeedCommands({}, feeds).register(plugin);
  await settle();
  assert.equal(reads, 0);
  assert.deepEqual(Notice.messages, []);
  commands.find((command) => command.id === 'review-duplicate-articles').callback();
  await settle();
  assert.equal(reads, 1);
  assert.match(FeedResults.opened[0].conflicts[0], /Story.md\narticle\/Story.md/);
});
