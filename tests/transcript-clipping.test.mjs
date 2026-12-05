import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
const { transcriptParagraphs, transcriptClipping } = await bundleTest(`
  export { transcriptParagraphs, transcriptClipping } from './src/marking/transcript-selection.ts';
`);
test('image-only saved media shells are not presented as transcript paragraphs', () => {
  assert.deepEqual(
    transcriptParagraphs(
      '---\ntitle: Video\n---\n\n![](https://youtube.com/watch?v=abcdefghijk)\n',
    ),
    [],
  );
});

const source =
  '---\ntitle: Saved talk\n---\n\n## Transcript\n\n**0:31** · A **useful** thought.\n\n**0:45** · Another thought.\n';

test('saved transcript projections retain exact source mapping through formatting and frontmatter', () => {
  const paragraphs = transcriptParagraphs(source);
  assert.deepEqual(
    paragraphs.map((p) => p.text),
    ['0:31 · A useful thought.', '0:45 · Another thought.'],
  );
  const selection = transcriptClipping(source, [{ index: 0, from: 9, to: 15 }]);
  assert.equal(selection.text, 'useful');
  assert.equal(selection.markdown, '**useful**');
  assert.equal(
    source.slice(selection.paragraphFrom, selection.paragraphTo),
    '**0:31** · A **useful** thought.',
  );
});

test('continuous multi-paragraph selections preserve paragraph order and markdown', () => {
  const snapshot = '## Transcript\n\n**0:01** · First **thought**.\n\n**0:02** · Second thought.\n';
  const paragraphs = transcriptParagraphs(snapshot);
  const result = transcriptClipping(
    snapshot,
    paragraphs.map((p, index) => ({ index, from: 0, to: p.text.length })),
  );
  assert.equal(result.text, '0:01 · First thought.\n\n0:02 · Second thought.');
  assert.equal(result.markdown, '**0:01** · First **thought**.\n\n**0:02** · Second thought.');
});

test('selection offsets disambiguate repeated words and preserve Unicode characters', () => {
  const snapshot = '## Transcript\n\n**echo** then **echo** and 👩‍💻 café.\n';
  const [paragraph] = transcriptParagraphs(snapshot);
  const second = paragraph.text.lastIndexOf('echo');
  const repeated = transcriptClipping(snapshot, [{ index: 0, from: second, to: second + 4 }]);
  assert.equal(repeated.markdown, '**echo**');
  const start = paragraph.text.indexOf('café');
  const unicode = transcriptClipping(snapshot, [
    { index: 0, from: start, to: start + 'café'.length },
  ]);
  assert.equal(unicode.text, 'café');
  assert.equal(unicode.markdown, 'café');
});

test('unsupported blocks cannot be skipped and stale/out-of-range bounds are rejected', () => {
  const separated =
    '## Transcript\n\nFirst paragraph.\n\n### Unsupported heading\n\nSecond paragraph.\n';
  assert.throws(
    () =>
      transcriptClipping(separated, [
        { index: 0, from: 0, to: 16 },
        { index: 1, from: 0, to: 17 },
      ]),
    /continuous passage/i,
  );
  for (const part of [
    { index: 9, from: 0, to: 1 },
    { index: 0, from: -1, to: 2 },
    { index: 0, from: 0, to: 10_000 },
    { index: 0, from: 2, to: 2 },
  ])
    assert.throws(() => transcriptClipping(source, [part]));
});
