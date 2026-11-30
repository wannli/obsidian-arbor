import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReadingPosition, resumeTarget, usableBookmark } from '../src/reading/position.ts';

const note = (path, values = {}) => ({ path, values });

test('resume prefers the sole dog-ear and reports multiple pointers without selecting a winner', () => {
  assert.deepEqual(resumeTarget([]), { outcome: 'empty' });
  assert.deepEqual(resumeTarget([note('a', { dog_ear: true }), note('b', { reading: 'inbox' })]), {
    outcome: 'open',
    path: 'a',
  });
  assert.deepEqual(resumeTarget([note('b', { dog_ear: true }), note('a', { dog_ear: true })]), {
    outcome: 'ambiguous',
    paths: ['a', 'b'],
  });
  assert.deepEqual(resumeTarget([note('a', { dog_ear: 'true', reading: 'stream' })]), {
    outcome: 'empty',
  });
});

test('Inbox fallback orders by valid publication then YYMMDD filename, title and path; never mtime', () => {
  const notes = [
    note('261101 Old.md', { reading: 'inbox' }),
    note('261102 Recent.md', { reading: 'inbox' }),
    note('a.md', { reading: 'inbox', published: '2026-11-03', title: 'Zebra' }),
    note('b.md', { reading: 'inbox', published: '2026-11-03', title: 'Alpha' }),
    note('future.md', { reading: 'later', published: '2027-01-01' }),
  ];
  assert.equal(resumeTarget(notes).path, 'b.md');
  assert.equal(resumeTarget(notes.slice(0, 2)).path, '261102 Recent.md');
  assert.equal(
    resumeTarget([
      note('a', { reading: 'inbox', published: '2026-02-30' }),
      note('b', { reading: 'inbox', published: '2026-02-01' }),
    ]).path,
    'b',
  );
});

function fixture() {
  const a = note('a', { dog_ear: true, reading: 'stream', custom: 'kept' });
  const b = note('b', { reading: 'inbox', bookmark: 'old passage' });
  const writes = [];
  const env = {
    async read(file) {
      return { ...file.values };
    },
    async list() {
      return [a, b];
    },
    resolve(path) {
      return [a, b].find((file) => file.path === path) ?? null;
    },
    async write(file, field, value, bytes) {
      writes.push([file.path, field, value, bytes]);
      file.values[field] = value;
    },
  };
  return { a, b, env, writes, position: new ReadingPosition(env) };
}

test('handoff verifies destination before clearing old pointers; bookmark and state stay independent', async () => {
  const f = fixture();
  await f.position.enter(f.b);
  assert.deepEqual(
    f.writes.map((w) => w.slice(0, 3)),
    [
      ['b', 'dog_ear', true],
      ['a', 'dog_ear', false],
    ],
  );
  assert.equal(f.b.values.bookmark, 'old passage');
  assert.equal(f.a.values.reading, 'stream');
  assert.equal(f.a.values.custom, 'kept');
});

test('rejected and lying destination writers never clear the previous dog-ear', async () => {
  for (const write of [
    async () => {
      throw Error('uncertain');
    },
    async () => {},
  ]) {
    const f = fixture();
    f.env.write = write;
    await assert.rejects(f.position.enter(f.b));
    assert.equal(f.a.values.dog_ear, true);
  }
});

test('unsafe cleanup preserves both pointers and reports the partial handoff', async () => {
  const f = fixture();
  const write = f.env.write;
  f.env.write = async (file, ...args) => {
    if (file === f.a) throw Error('dirty editor');
    await write(file, ...args);
  };
  await assert.rejects(f.position.enter(f.b), /previous pointers.*dirty editor/u);
  assert.equal(f.a.values.dog_ear, true);
  assert.equal(f.b.values.dog_ear, true);
  assert.equal((await f.position.target()).outcome, 'ambiguous');
});

test('local entry ordering, cancellation, and queue recovery after errors', async () => {
  const f = fixture();
  await f.position.enter(f.b, () => false);
  assert.deepEqual(f.writes, []);
  await Promise.all([f.position.enter(f.b), f.position.enter(f.a)]);
  assert.equal((await f.position.target()).path, 'a');
  await assert.rejects(f.position.save(f.a, 'x'.repeat(257)));
  await f.position.save(f.a, '  saved\npassage  ', 'captured bytes');
  assert.equal(await f.position.bookmark(f.a), 'saved passage');
  assert.deepEqual(f.writes.at(-1), ['a', 'bookmark', 'saved passage', 'captured bytes']);
  await f.position.drain();
});

test('invalid and missing anchors do not imply a percentage or a new position', () => {
  for (const value of [undefined, false, 0, {}, '', '  ', 'x'.repeat(257)])
    assert.equal(usableBookmark(value), undefined);
  assert.equal(usableBookmark(' a\n b '), 'a b');
});
