import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReadingQueues } from '../src/states/states.ts';

test('watch entries include URL-derived videos with missing state and omit non-video notes', async () => {
  const queues = new ReadingQueues({
    async articles() {
      return [
        {
          path: 'video.md',
          values: {
            url: 'https://youtu.be/dQw4w9WgXcQ?t=90',
            title: 'Video',
            author: 'Creator',
            playback_seconds: 30,
            reading: 'done',
          },
        },
        { path: 'no-state.md', values: { url: 'https://youtube.com/watch?v=abcdefghijk' } },
        {
          path: 'mention.md',
          values: { title: 'YouTube mention', reading: 'inbox', source: 'youtube' },
        },
      ];
    },
    resolve: () => null,
    path: (file) => file.path,
    isArticle: async () => true,
    setState: async () => {},
    read: async () => ({}),
  });
  assert.deepEqual(
    (await queues.list('done')).map((entry) => entry.path),
    ['video.md'],
    'completed videos are available in Archive',
  );
  const watch = await queues.watchEntries();
  assert.deepEqual(
    watch.map(({ path, state }) => [path, state]),
    [
      ['no-state.md', undefined],
      ['video.md', 'done'],
    ],
  );
  assert.equal(watch[1].url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.deepEqual((await queues.entries()).map(({ path }) => path).sort(), [
    'mention.md',
    'video.md',
  ]);
});
