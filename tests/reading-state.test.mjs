import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, stringify } from 'yaml';
import { ReadingQueues, readingStates } from '../src/states/states.ts';

function fixture() {
  const file = {
    path: 'Article.md',
    article: true,
    text: '---\nkind: article\nreading: inbox\nextraction: complete\nstatus: feed\ncustom:\n  nested: [one, two]\n---\n# My writing\n\nUnchanged **body**.\n',
  };
  const frontmatter = () => parse(file.text.split('---\n')[1]);
  let writes = 0;
  const environment = {
    articles: async () => [{ path: file.path, values: frontmatter() }],
    resolve: (path) => (path === file.path ? file : null),
    path: (file) => file.path,
    isArticle: async (file) => file.article,
    async setState(file, state) {
      writes++;
      const [, yaml, body] = file.text.split('---\n');
      const values = parse(yaml);
      values.reading = state;
      file.text = `---\n${stringify(values)}---\n${body}`;
    },
    read: async () => frontmatter(),
  };
  return {
    file,
    frontmatter,
    environment,
    queues: new ReadingQueues(environment),
    writes: () => writes,
  };
}

test('every explicit queue-to-queue transition preserves body and unrelated YAML values', async () => {
  for (const from of readingStates)
    for (const to of readingStates) {
      const f = fixture();
      await f.queues.move(f.file.path, from);
      const before = f.frontmatter();
      const body = f.file.text.split('---\n')[2];
      assert.deepEqual(await f.queues.move(f.file.path, to), {
        outcome: 'saved',
        path: 'Article.md',
        state: to,
      });
      assert.deepEqual(f.frontmatter(), { ...before, reading: to });
      assert.equal(f.file.text.split('---\n')[2], body);
      assert.equal(f.file.path, 'Article.md');
      assert.equal((await f.queues.list(to)).length, 1);
      if (from !== to) assert.deepEqual(await f.queues.list(from), []);
    }
});

test('lists use explicit state only, explain titles, and sort deterministically', async () => {
  const f = fixture();
  f.environment.articles = async () => [
    { path: 'Folder/Z.md', values: { reading: 'inbox', title: ' A ' } },
    { path: 'Other/A.md', values: { reading: 'inbox', title: 'A' } },
    { path: 'Fallback.md', values: { reading: 'inbox', title: '' } },
    ...[undefined, null, '', 'unknown', ['inbox'], 'Inbox'].map((reading, i) => ({
      path: `${i}.md`,
      values: { reading, status: 'inbox' },
    })),
  ];
  assert.deepEqual(
    (await f.queues.list('inbox')).map(({ title }) => title),
    ['A', 'A', 'Fallback'],
  );
  assert.deepEqual(
    (await f.queues.list('inbox')).slice(0, 2).map(({ path }) => path),
    ['Folder/Z.md', 'Other/A.md'],
  );
  assert.equal(f.writes(), 0);
});

test('moving a file does not change its queue and in-flight moves follow file identity', async () => {
  const f = fixture();
  f.environment.isArticle = async () => {
    f.file.path = 'Moved/Article.md';
    return true;
  };
  assert.deepEqual(await f.queues.move('Article.md', 'later'), {
    outcome: 'saved',
    path: 'Moved/Article.md',
    state: 'later',
  });
  assert.equal((await f.queues.list('later'))[0].path, 'Moved/Article.md');
});

test('missing files, non-articles, and invalid targets cannot authorize writes', async () => {
  const f = fixture();
  await assert.rejects(f.queues.move('Missing.md', 'done'), /no longer exists/u);
  await assert.rejects(f.queues.move('Article.md', 'archive'), /Unknown/u);
  f.file.article = false;
  await assert.rejects(f.queues.move('Article.md', 'done'), /Fileclass/u);
  assert.equal(f.writes(), 0);
});

test('Watch URL destinations are separate while ordinary YouTube mentions remain articles', async () => {
  const f = fixture();
  f.environment.articles = async () => [
    {
      path: 'video.md',
      values: {
        url: 'https://youtu.be/dQw4w9WgXcQ?t=42',
        title: 'Video',
        author: 'Creator',
        playback_seconds: 35,
        reading: 'done',
      },
    },
    {
      path: 'mention.md',
      values: { title: 'Mention', reading: 'inbox', source: 'YouTube discussion' },
    },
    { path: 'no-state.md', values: { url: 'https://youtube.com/watch?v=dQw4w9WgXcQ' } },
    {
      path: 'channel.md',
      values: { url: 'https://www.youtube.com/@creator', title: 'Creator channel' },
    },
  ];
  assert.deepEqual(
    (await f.queues.entries()).map((entry) => entry.path),
    ['mention.md', 'video.md'],
  );
  assert.deepEqual(
    (await f.queues.watchEntries()).map((entry) => [entry.path, entry.state]),
    [
      ['channel.md', undefined],
      ['no-state.md', undefined],
      ['video.md', 'done'],
    ],
  );
  const watchEntries = await f.queues.watchEntries();
  assert.equal(watchEntries[1].url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(watchEntries[0].url, 'https://www.youtube.com/@creator');
});

test('unknown or absent state stays unqueued until explicitly changed', async () => {
  const f = fixture();
  f.file.text = f.file.text.replace('reading: inbox\n', 'reading: unexpected\n');
  for (const state of readingStates) assert.deepEqual(await f.queues.list(state), []);
  assert.equal((await f.queues.move('Article.md', 'inbox')).outcome, 'saved');
  assert.equal(f.frontmatter().reading, 'inbox');
});

test('write-then-reject is unconfirmed, kept, and never retried or rolled back', async () => {
  const f = fixture();
  const set = f.environment.setState;
  f.environment.setState = async (...args) => {
    await set(...args);
    throw new Error('Synthetic uncertainty');
  };
  const result = await f.queues.move('Article.md', 'done');
  assert.equal(result.outcome, 'unconfirmed');
  assert.match(result.message, /Check the note/u);
  assert.equal(f.frontmatter().reading, 'done');
  assert.equal(f.writes(), 1);
});

test('a rejected or unverifiable write never claims success', async () => {
  const f = fixture();
  f.environment.setState = async () => {};
  assert.equal((await f.queues.move('Article.md', 'done')).outcome, 'unconfirmed');
  f.environment.setState = async () => {
    throw new Error('Schema rejected value');
  };
  assert.match((await f.queues.move('Article.md', 'done')).message, /Schema rejected/u);
  assert.equal(f.frontmatter().reading, 'inbox');
});

test('missing Fileclass is a list error, not an empty queue', async () => {
  const f = fixture();
  f.environment.articles = async () => {
    throw new Error('Enable Fileclass');
  };
  await assert.rejects(f.queues.list('inbox'), /Enable Fileclass/u);
});

test('canonical edition supplies source and EPUB sequence without legacy provenance', async () => {
  const f = fixture();
  f.environment.articles = async () => [
    {
      path: 'Second.md',
      values: {
        title: 'A',
        reading: 'stream',
        published: '2026-12-21',
        articles_edition: 'nrc/2026-12-21',
        articles_sequence: 2,
      },
    },
    {
      path: 'First.md',
      values: {
        title: 'Z',
        reading: 'stream',
        published: '2026-12-21',
        articles_edition: 'nrc/2026-12-21',
        articles_sequence: 1,
      },
    },
  ];
  const entries = await f.queues.entries();
  assert.deepEqual(
    entries.map((e) => e.path),
    ['First.md', 'Second.md'],
  );
  assert.equal(entries[0].sourceId, 'nrc');
  assert.equal(entries[0].editionId, 'nrc/2026-12-21');
});
