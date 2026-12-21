import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueueSession, followingPaths } from '../src/states/session.ts';
import { articleTimestamp, compareArticles } from '../src/platform/article-order.ts';
const entry = (path, state = 'inbox') => ({ path, title: path, state });

test('snapshot ignores new arrivals, preserves order and skips missing/reclassified neighbours', () => {
  const session = new QueueSession();
  session.start(
    'inbox',
    ['a', 'b', 'c', 'd'].map((p) => entry(p)),
    'b',
  );
  const live = [entry('new'), entry('d'), entry('b'), entry('c', 'done')];
  assert.deepEqual(session.context('b', live), { queue: 'inbox', paths: ['b', 'd'], index: 0 });
  assert.deepEqual(followingPaths(session.context('b', live), 1), ['d']);
  session.start('inbox', live, 'd');
  assert.deepEqual(session.context('d', live).paths, ['b', 'd']);
});

test('direct entry falls back to canonical order; leaving the snapshot invalidates it', () => {
  const session = new QueueSession();
  const entries = ['a', 'b', 'c'].map((p) => entry(p));
  assert.deepEqual(session.context('b', entries), {
    queue: 'inbox',
    paths: ['a', 'b', 'c'],
    index: 1,
  });
  session.start('inbox', entries, 'b');
  assert.equal(session.context('unknown', entries), undefined);
  assert.deepEqual(session.context('b', [entry('new'), ...entries]).paths, ['new', 'a', 'b', 'c']);
  assert.deepEqual(followingPaths(session.context('a', entries), -1), []);
  assert.deepEqual(followingPaths(session.context('c', entries), 1), []);
  assert.deepEqual(followingPaths(session.context('c', entries), -1), ['b', 'a']);
});

test('published dates, filename fallback, invalid calendar dates and deterministic ties share one comparator', () => {
  assert.equal(articleTimestamp('260229 Bad.md', '2026-02-30'), 0);
  assert.equal(articleTimestamp('261130 Name.md', 'bad'), Date.parse('2026-11-30'));
  assert.equal(
    articleTimestamp('file.md', '2026-12-01T12:00:00Z'),
    Date.parse('2026-12-01T12:00:00Z'),
  );
  const values = [
    { path: 'z.md', title: 'Same' },
    { path: 'a.md', title: 'Same' },
    { path: '261130 Fall.md', title: 'Old' },
    { path: 'new.md', title: 'Newest', published: '2026-12-01' },
  ];
  assert.deepEqual(
    values.sort(compareArticles).map((v) => v.path),
    ['new.md', '261130 Fall.md', 'a.md', 'z.md'],
  );
});

test('opening a filtered edition replaces an overlapping unfiltered snapshot', () => {
  const session = new QueueSession();
  const rows = ['a', 'b', 'c'].map((p) => entry(p));
  session.start('inbox', rows, 'a');
  session.start('inbox', [rows[0], rows[2]], 'a', 'edition');
  assert.deepEqual(session.context('a', rows).paths, ['a', 'c']);
  session.start('inbox', rows, 'a');
  assert.deepEqual(session.context('a', rows).paths, ['a', 'b', 'c']);
});
