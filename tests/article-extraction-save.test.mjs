import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const window = new JSDOM('', { url: 'https://example.org/' }).window;
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
const { extractIntoNewArticle } = await import('../src/capture/extraction-save.ts');
const url = 'https://example.org/story';
const initial = `---\nkind: article\nurl: ${url}\nreading: inbox\nextraction: pending\ncustom: keep-me\n---\n`;
const prose =
  'International law helps people cooperate and protect shared values across countries. '.repeat(5);
const getter = async () => ({
  status: 200,
  headers: { 'content-type': 'text/html' },
  text: `<html><title>A useful article</title><article><h1>A useful article</h1><p>${prose}</p></article></html>`,
});
function fixture(content = initial) {
  const state = { content, writes: [], reads: 0, onWrite: null, onRead: null };
  const store = {
    async read() {
      state.reads++;
      if (state.onRead) return state.onRead(state);
      return state.content;
    },
    async replaceIfUnchanged(expected, replacement) {
      state.writes.push({ expected, replacement });
      if (state.onWrite) return state.onWrite(state, expected, replacement);
      if (state.content !== expected) return false;
      state.content = replacement;
      return true;
    },
  };
  return {
    state,
    created: { initial, url, bindingProperty: 'kind', articleClass: 'article', store },
  };
}

test('saves body and completion together so interruption cannot leave a half-finished article', async () => {
  const { state, created } = fixture();
  const result = await extractIntoNewArticle(created, getter);
  assert.deepEqual(result, { outcome: 'complete', title: 'A useful article' });
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].expected, initial);
  assert.match(state.writes[0].replacement, /extraction: complete/);
  assert.match(state.writes[0].replacement, /International law helps people/);
  assert.equal(state.writes[0].replacement, state.content);
  assert.match(state.content, /extraction: complete/);
  assert.match(state.content, /reading: inbox\n/);
  assert.match(state.content, /custom: keep-me\n/);
  assert.ok(state.reads >= 2);
});

test('never adopts existing writing, different Fileclass binding, source, or status', async () => {
  for (const changed of [
    initial + '\nMy own writing',
    initial.replace('kind: article', 'kind: clipping'),
    initial.replace(`url: ${url}`, 'url: https://example.org/other'),
    initial.replace('extraction: pending', 'extraction: complete'),
    initial.replace('extraction: pending', 'extraction: pending\nextraction: pending'),
  ]) {
    const { state, created } = fixture(changed);
    created.initial = changed;
    const result = await extractIntoNewArticle(created, getter);
    assert.equal(result.outcome, 'conflict');
    assert.equal(state.content, changed);
    assert.equal(state.writes.length, 0);
  }
});

test('accepts the configured Fileclass role and rejects a role mismatch', async () => {
  const { state, created } = fixture(initial.replace('kind: article', 'kind: essay'));
  created.initial = state.content;
  created.articleClass = 'essay';
  assert.equal((await extractIntoNewArticle(created, getter)).outcome, 'complete');
  assert.match(state.content, /kind: essay/);
  const mismatch = fixture(initial);
  mismatch.created.articleClass = 'essay';
  assert.equal((await extractIntoNewArticle(mismatch.created, getter)).outcome, 'conflict');
  assert.equal(mismatch.state.writes.length, 0);
});

test('does not touch a note changed between creation and the first read', async () => {
  const { state, created } = fixture(initial + '\nSaved by user');
  assert.equal((await extractIntoNewArticle(created, getter)).outcome, 'conflict');
  assert.equal(state.writes.length, 0);
});

test('refuses a race during extraction without replacing the editor content', async () => {
  const { state, created } = fixture();
  const result = await extractIntoNewArticle(created, async () => {
    state.content += '\nEdited while fetching';
    return getter();
  });
  assert.equal(result.outcome, 'conflict');
  assert.equal(state.writes.length, 1);
  assert.match(state.content, /Edited while fetching/);
});

test('an extraction failure writes failed only to an unchanged empty placeholder', async () => {
  const { state, created } = fixture();
  const result = await extractIntoNewArticle(created, async () => {
    throw new Error('HTTP unavailable');
  });
  assert.deepEqual(result, { outcome: 'failed', reason: 'HTTP unavailable' });
  assert.match(state.content, /extraction: failed/);
  assert.doesNotMatch(state.content, /International law/);
  assert.equal(state.writes.length, 1);
});

test('does not report success or retry when saved-result verification fails', async () => {
  const { state, created } = fixture();
  state.onRead = (s) => (s.reads === 2 ? initial : s.content);
  const result = await extractIntoNewArticle(created, getter);
  assert.equal(result.outcome, 'uncertain');
  assert.match(state.content, /extraction: complete/);
  assert.match(state.content, /International law/);
  assert.equal(state.writes.length, 1);
});

test('does not overwrite edits made after the single save', async () => {
  const { state, created } = fixture();
  state.onRead = (s) => {
    if (s.reads === 2) s.content += '\nNew edit';
    return s.content;
  };
  const result = await extractIntoNewArticle(created, getter);
  assert.equal(result.outcome, 'uncertain');
  assert.match(state.content, /extraction: complete/);
  assert.match(state.content, /New edit/);
  assert.equal(state.writes.length, 1);
});

test('does not retry an ambiguous write that may have succeeded', async () => {
  const { state, created } = fixture();
  state.onWrite = (s, expected, replacement) => {
    s.content = replacement;
    throw new Error('adapter disconnected');
  };
  const result = await extractIntoNewArticle(created, getter);
  assert.equal(result.outcome, 'uncertain');
  assert.match(state.content, /extraction: complete/);
  assert.match(state.content, /International law/);
  assert.equal(state.writes.length, 1);
});

test('a save interrupted before persistence leaves the original pending note intact', async () => {
  const { state, created } = fixture();
  state.onWrite = () => {
    throw new Error('app closed before persistence');
  };
  const result = await extractIntoNewArticle(created, getter);
  assert.equal(result.outcome, 'uncertain');
  assert.equal(state.content, initial);
  assert.equal(state.writes.length, 1);
});
