import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classificationBinding,
  classificationConflicts,
  relationshipActions,
  relationshipValue,
  createTypedNote,
} from '../src/marking/typed-notes.ts';

const field = (extra = {}) => ({
  id: 'one',
  name: 'author',
  path: '',
  type: 'File',
  options: { baseFile: 'People.base', viewName: 'People' },
  ...extra,
});

test('equivalent fields compare semantic definitions, not generated IDs or option key order', () => {
  const one = { name: 'Book', schema: { fields: [field()] } };
  const two = {
    name: 'clipping',
    schema: {
      fields: [field({ id: 'two', options: { viewName: 'People', baseFile: 'People.base' } })],
    },
  };
  assert.deepEqual(classificationConflicts([one, two]), []);
  for (const difference of [{ type: 'MultiFile' }, { options: { baseFile: 'Other.base' } }]) {
    const conflicts = classificationConflicts([
      one,
      { ...two, schema: { fields: [field(difference)] } },
    ]);
    assert.match(conflicts[0], /author: Book .* conflicts with clipping/);
  }
  assert.deepEqual(
    classificationConflicts([
      one,
      { ...two, schema: { fields: [field({ path: 'nested', type: 'Number' })] } },
    ]),
    [],
  );
});

test('semantic binding is first, clipping and other explicit classes remain, global baseline is checked', () => {
  assert.deepEqual(classificationBinding(['clipping', 'Other'], 'Book', 'clipping', ''), [
    'Book',
    'clipping',
    'Other',
  ]);
  assert.deepEqual(classificationBinding(['clipping', 'Book'], 'Book', 'clipping', ''), [
    'Book',
    'clipping',
  ]);
  assert.throws(
    () => classificationBinding('clipping', 'Book', 'clipping', 'Global'),
    /Global.*precede/,
  );
  assert.deepEqual(classificationBinding(['Global', 'clipping'], 'Book', 'clipping', 'Global'), [
    'Book',
    'Global',
    'clipping',
  ]);
  assert.throws(() => classificationBinding({ bad: true }, 'Book', 'clipping', ''), /not a name/);
});

test('single relationship requires replacement, list append/remove retains unrelated saved links', () => {
  assert.throws(() => relationshipValue('File', '[[Old]]', '[[New]]', 'add'), /Replace explicitly/);
  assert.equal(relationshipValue('File', '[[Old]]', '[[New]]', 'replace'), '[[New]]');
  assert.equal(relationshipValue('File', '[[Old]]', '[[Old]]', 'remove'), '');
  assert.deepEqual(relationshipValue('MultiFile', ['[[Old]]', '[[Keep]]'], '[[New]]', 'add'), [
    '[[Old]]',
    '[[Keep]]',
    '[[New]]',
  ]);
  assert.deepEqual(relationshipValue('MultiFile', ['[[Old]]', '[[Keep]]'], '[[Old]]', 'remove'), [
    '[[Keep]]',
  ]);
  assert.deepEqual(relationshipValue('MultiFile', ['[[Old]]'], '[[Old]]', 'add'), ['[[Old]]']);
  assert.throws(() => relationshipValue('MultiFile', '[[Old]]', '[[New]]', 'add'), /not supported/);
});

test('one preset list orders actions only; undeclared entries cannot invent fields', () => {
  const fields = ['supports', 'opposes', 'related_to'].map((name) => ({
    name,
    type: 'MultiFile',
    path: '',
    isRoot: true,
  }));
  const actions = relationshipActions(fields, ['opposes', 'supports', 'opposes', 'not_declared']);
  assert.deepEqual(
    actions.foreground.map((f) => f.name),
    ['opposes', 'supports'],
  );
  assert.deepEqual(
    actions.other.map((f) => f.name),
    ['related_to'],
  );
  assert.deepEqual(relationshipActions(fields, []).foreground, fields);
});

function creation({ complete = true, uncertain = false, occupied = false, move = false } = {}) {
  const files = new Map();
  let writes = 0;
  const store = {
    check() {},
    destinationPath: (name) => `Notes/${name}.md`,
    occupied: () => occupied,
    async create(path, content) {
      writes++;
      const file = { path: move ? 'Moved/Name.md' : path, content };
      files.set(file.path, file);
      if (uncertain) throw new Error('Lost acknowledgement');
      return file;
    },
    async read(file) {
      return file.content;
    },
    async verify(file) {
      assert.equal(files.get(file.path), file);
    },
    async complete() {
      return complete;
    },
  };
  return { files, store, writes: () => writes };
}

test('typed creation is create-only, follows moved identity and keeps the saved note on completion cancellation', async () => {
  for (const complete of [true, false]) {
    const f = creation({ complete, move: true });
    const result = await createTypedNote(
      'A Name',
      { property: 'kind', className: 'person' },
      f.store,
    );
    assert.equal(result.outcome, complete ? 'complete' : 'incomplete');
    assert.equal(result.file.path, 'Moved/Name.md');
    assert.equal(result.file.content, '---\nkind: person\n---\n\n');
    assert.equal(f.writes(), 1);
    assert.doesNotMatch(result.file.content, /origin|incomplete/);
  }
  const f = creation({ occupied: true });
  await assert.rejects(
    createTypedNote('Existing', { property: 'kind', className: 'person' }, f.store),
    /occupied/,
  );
  assert.equal(f.writes(), 0);
});

test('uncertain creation retains writes and attempted path without retry or rollback', async () => {
  const f = creation({ uncertain: true });
  const result = await createTypedNote('New', { property: 'kind', className: 'person' }, f.store);
  assert.equal(result.outcome, 'uncertain');
  assert.equal(result.attemptedPath, 'Notes/New.md');
  assert.equal(f.files.size, 1);
  assert.equal(f.writes(), 1);
  assert.match(result.message, /Inspect Notes\/New.md/);
});
