import test from 'node:test';
import assert from 'node:assert/strict';
import { transcriptTime, formatTime } from '../src/watch/transcript.ts';

test('parses paragraph-leading plain, bold, and Markdown-linked timestamps', () => {
  assert.equal(transcriptTime('0:00 · Opening'), 0);
  assert.equal(transcriptTime('**1:23** · A moment'), 83);
  assert.equal(transcriptTime('[02:03](https://youtube.com/watch?v=x) Chapter'), 123);
  assert.equal(transcriptTime('1:02:03 — Chapter'), 3723);
  assert.equal(transcriptTime('Text\n\n  **0:45** · Another paragraph'), 45);
});

test('rejects invalid or over-seven-day timestamp labels', () => {
  for (const label of ['1:60', '60:99', '168:00:01', '-1:00', '1:2', '999999999999:00']) {
    assert.equal(transcriptTime(`${label} · Invalid`), undefined, label);
  }
});

test('does not mistake timestamps buried in unrelated prose for labels', () => {
  assert.equal(transcriptTime('The recording starts at 1:23 after the intro.'), undefined);
  assert.equal(transcriptTime('See [chapter](1:23) for the moment.'), undefined);
});

test('formats seconds as compact elapsed time', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(83), '1:23');
  assert.equal(formatTime(3723), '1:02:03');
});
