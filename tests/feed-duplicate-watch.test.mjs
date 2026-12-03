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
