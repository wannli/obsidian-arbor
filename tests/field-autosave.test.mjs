import assert from 'node:assert/strict';
import { test } from 'node:test';
import { host, settle } from './helpers/typed-note-fixture.mjs';

test('autosave debounces drafts and preserves the latest edit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const field = { value: 'old' },
    writes = [],
    errors = [];
  const saver = new host.FieldAutosave(
    async (field, value) => {
      writes.push(value);
    },
    (error) => errors.push(error),
    () => true,
  );
  t.after(() => saver.cancel());
  saver.schedule(field, 'a');
  saver.schedule(field, 'ab');
  t.mock.timers.tick(299);
  await settle();
  assert.deepEqual(writes, []);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(writes, ['ab']);
  assert.equal(field.value, 'ab');
  assert.deepEqual(errors, []);
});

test('autosave serializes fields and advances the expected snapshot only after confirmation', async (t) => {
  const field = { value: 'old' },
    other = { value: 'other' },
    writes = [];
  let release;
  const saver = new host.FieldAutosave(
    async (field, value) => {
      writes.push([field.value, value]);
      if (value === 'first')
        await new Promise((resolve) => {
          release = resolve;
        });
    },
    (error) => assert.fail(error),
    () => true,
  );
  t.after(() => saver.cancel());
  saver.schedule(field, 'first');
  const first = saver.flush();
  await settle();
  assert.equal(field.value, 'old');
  saver.schedule(field, 'latest');
  saver.schedule(other, 'new other');
  const second = saver.flush();
  await settle();
  assert.deepEqual(writes, [['old', 'first']]);
  release();
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.deepEqual(writes, [
    ['old', 'first'],
    ['first', 'latest'],
    ['other', 'new other'],
  ]);
  assert.equal(field.value, 'latest');
});

test('uncertain autosave stops all later writes without retrying or advancing its snapshot', async (t) => {
  const field = { value: 'old' },
    other = { value: 'other' },
    writes = [],
    errors = [];
  const saver = new host.FieldAutosave(
    async (field, value) => {
      writes.push(value);
      throw Error('Uncertain write');
    },
    (error) => errors.push(error.message),
    () => true,
  );
  t.after(() => saver.cancel());
  saver.schedule(field, 'attempt');
  saver.schedule(other, 'not attempted');
  assert.equal(await saver.flush(), false);
  saver.schedule(field, 'retry');
  assert.equal(await saver.flush(), false);
  assert.deepEqual(writes, ['attempt']);
  assert.deepEqual(errors, ['Uncertain write']);
  assert.equal(field.value, 'old');
});

test('cancelled or inactive autosave does not write pending drafts', async (t) => {
  const field = { value: 'old' },
    writes = [];
  let active = true;
  const saver = new host.FieldAutosave(
    async (field, value) => {
      writes.push(value);
    },
    (error) => assert.fail(error),
    () => active,
  );
  t.after(() => saver.cancel());
  saver.schedule(field, 'cancelled');
  saver.cancel();
  assert.equal(await saver.flush(), true);
  saver.schedule(field, 'aborted');
  active = false;
  assert.equal(await saver.flush(), false);
  assert.deepEqual(writes, []);
});
