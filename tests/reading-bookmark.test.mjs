import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookmarkAt, findBookmark, normalizeBookmarkText } from '../src/reading/bookmark.ts';

test('normalizes whitespace and finds the first visible quotation without guessing on a miss', () => {
  const text = normalizeBookmarkText('first\n bold  word\tlast; first bold word last');
  assert.equal(text, 'first bold word last; first bold word last');
  assert.equal(findBookmark(text, ' first\tbold word last '), 0);
  assert.equal(findBookmark(text, 'not present'), undefined);
  assert.equal(findBookmark(text, '  '), undefined);
});

test('chooses a whole-word quotation that distinguishes a repeated opening', () => {
  const text = 'one two three four five one two three four six then a unique end';
  const marker = bookmarkAt(text, 1);
  assert.equal(marker, 'two three four five one');
  assert.equal(findBookmark(text, marker), 4);
});

test('starts at the next word inside a passage, or the current final word', () => {
  assert.equal(bookmarkAt('alpha bravo charlie delta echo', 7), 'charlie delta echo');
  assert.equal(bookmarkAt('alpha bravo', 8), 'bravo');
  assert.equal(bookmarkAt('alpha bravo', 5), 'bravo');
});

test('caps long unbroken text without leaving a dangling surrogate', () => {
  const text = 'a'.repeat(255) + '😀' + 'b'.repeat(20);
  const marker = bookmarkAt(text, 0);
  assert.equal(marker, 'a'.repeat(255));
  assert.equal(marker.length, 255);
  assert.equal(findBookmark(text, marker), 0);
  assert.equal(findBookmark(text, 'x'.repeat(257)), undefined);
});

test('declines invalid offsets and non-normalized input', () => {
  for (const offset of [-1, 1.5, NaN, Infinity, 4]) assert.equal(bookmarkAt('text', offset), '');
  assert.equal(bookmarkAt('two  spaces', 0), '');
  assert.equal(bookmarkAt('', 0), '');
});
