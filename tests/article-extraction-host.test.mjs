import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardedNoteStore } from '../src/platform/note/guarded-store.ts';

function fixture() {
  const file = { path: 'Inbox/new.md', extension: 'md' };
  const index = new Map([[file.path, file]]);
  const state = {
    bytes: 'original',
    writes: 0,
    leaves: [],
    beforeProcess: null,
    afterProcess: null,
  };
  const app = {
    vault: {
      getAbstractFileByPath: (path) => index.get(path),
      async read() {
        return state.bytes;
      },
      async process(target, update) {
        assert.equal(target, file);
        state.beforeProcess?.();
        const next = update(state.bytes);
        state.bytes = next;
        state.writes++;
        state.afterProcess?.();
        return next;
      },
    },
    workspace: {
      iterateAllLeaves(fn) {
        state.leaves.forEach(fn);
      },
    },
  };
  return { file, index, state, store: guardedNoteStore(app, file, { editorPolicy: 'forbid' }) };
}

test('compares inside Vault.process and reads back saved bytes', async () => {
  const { state, store } = fixture();
  assert.equal(await store.read(), 'original');
  assert.equal(await store.replaceIfUnchanged('original', 'article'), true);
  assert.equal(await store.read(), 'article');
  assert.equal(state.writes, 1);
  assert.equal(await store.replaceIfUnchanged('original', 'lost update'), false);
  assert.equal(state.bytes, 'article');
  assert.equal(state.writes, 1);
});

test('follows the same file object after a mover renames it', async () => {
  const { file, index, state, store } = fixture();
  index.delete(file.path);
  file.path = 'Moved/new.md';
  index.set(file.path, file);
  assert.equal(await store.replaceIfUnchanged('original', 'article'), true);
  assert.equal(state.bytes, 'article');
});

test('rejects replacement or deletion rather than writing a different file at the old path', async () => {
  const { file, index, state, store } = fixture();
  index.set(file.path, { path: file.path, extension: 'md' });
  assert.equal(await store.replaceIfUnchanged('original', 'article'), false);
  await assert.rejects(store.read(), /unavailable/);
  assert.equal(state.writes, 0);
});

test('rejects a concurrent edit inside the atomic callback', async () => {
  const { state, store } = fixture();
  state.beforeProcess = () => {
    state.bytes = 'user edit';
  };
  assert.equal(await store.replaceIfUnchanged('original', 'article'), false);
  assert.equal(state.bytes, 'user edit');
  assert.equal(state.writes, 0);
});

test('refuses open source editors and permits read-only Markdown panes', async () => {
  const { file, state, store } = fixture();
  const view = { file, getViewType: () => 'markdown', getMode: () => 'source' };
  state.leaves.push({ view });
  assert.equal(await store.replaceIfUnchanged('original', 'article'), false);
  await assert.rejects(store.read(), /source editor/);
  assert.equal(state.writes, 0);
  view.getMode = () => 'preview';
  assert.equal(await store.replaceIfUnchanged('original', 'article'), true);
});

test('an uncertain process failure is not transformed into a safe conflict', async () => {
  const { state, store } = fixture();
  state.afterProcess = () => {
    throw new Error('disconnected');
  };
  await assert.rejects(store.replaceIfUnchanged('original', 'article'), /disconnected/);
  assert.equal(state.bytes, 'article');
});
