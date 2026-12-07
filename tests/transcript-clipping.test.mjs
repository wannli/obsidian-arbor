import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transcriptPresentation } from '../src/platform/transcript.ts';
import { transcriptPresentation as watchPresentation } from '../src/watch/transcript.ts';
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
    ['A useful thought.', 'Another thought.'],
  );
  assert.deepEqual(
    paragraphs.map((p) => p.seconds),
    [31, 45],
  );
  const selection = transcriptClipping(source, [{ index: 0, from: 2, to: 8 }]);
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
  assert.equal(result.text, 'First thought.\n\nSecond thought.');
  assert.equal(result.markdown, 'First **thought**.\n\nSecond thought.');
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
    { index: 0.5, from: 0, to: 1 },
    { index: 0, from: 0.5, to: 2 },
    { index: 0, from: 0, to: 1.5 },
    { index: 0, from: NaN, to: 1 },
    { index: 0, from: 0, to: Infinity },
    { index: 0, from: -1, to: 2 },
    { index: 0, from: 0, to: 10_000 },
    { index: 0, from: 2, to: 2 },
  ])
    assert.throws(() => transcriptClipping(source, [part]));
});

test('shared presentation slices exactly one proven leading plain timestamp and leaves caption syntax literal', () => {
  assert.equal(watchPresentation, transcriptPresentation);
  for (const [prefix, seconds] of [
    ['0:00 · ', 0],
    [' \t1:02:03 — ', 3723],
    ['02:03 - ', 123],
    ['0:12 ', 12],
    ['0:12·', 12],
  ]) {
    const prose = '**literal** [[not a link]] &lt;tag&gt; 👩‍💻 0:45 · still prose  ';
    assert.deepEqual(transcriptPresentation(prefix + prose), {
      text: prose,
      seconds,
      prefixLength: prefix.length,
    });
  }
  for (const text of [
    'Intro 0:12 · prose',
    '1:60 · invalid',
    '168:00:01 · too late',
    '-1:00 · negative',
    '1:2 · short',
    '0:12abc',
    '**0:12** · literal Markdown',
    '[[0:12]]',
    '  Untimed prose  ',
  ]) {
    assert.deepEqual(transcriptPresentation(text), { text, seconds: undefined, prefixLength: 0 });
  }
});

test('entity-encoded prefixes map visible Markdown, literal brackets, repeated words and emoji to exact source bounds', () => {
  const raw =
    '**0&#58;12** &#183; &#91;&#91;literal&#93;&#93; **echo** then **echo** and 👩‍💻 café. ^first';
  const snapshot = `---\r\ntitle: Saved\r\n---\r\n\r\n## Transcript\r\n\r\n${raw}\r\n`;
  const [paragraph] = transcriptParagraphs(snapshot);
  assert.deepEqual(paragraph, {
    text: '[[literal]] echo then echo and 👩‍💻 café.',
    seconds: 12,
    lineStart: 6,
    lineEnd: 6,
  });
  const whole = transcriptClipping(snapshot, [{ index: 0, from: 0, to: paragraph.text.length }]);
  assert.equal(whole.text, paragraph.text);
  assert.equal(whole.markdown, '\\[\\[literal\\]\\] **echo** then **echo** and 👩‍💻 café.');
  assert.equal(whole.snapshot, snapshot);
  assert.equal(snapshot.slice(whole.paragraphFrom, whole.paragraphTo), raw);
  const second = paragraph.text.lastIndexOf('echo');
  assert.equal(
    transcriptClipping(snapshot, [{ index: 0, from: second, to: second + 4 }]).markdown,
    '**echo**',
  );
  const emoji = paragraph.text.indexOf('👩');
  assert.equal(
    transcriptClipping(snapshot, [{ index: 0, from: emoji, to: emoji + '👩‍💻 café.'.length }])
      .markdown,
    '👩‍💻 café.',
  );
});

test('partial multi-paragraph visible selections cross hidden prefixes but preserve native first-paragraph origin and CRLF', () => {
  const first = '**0:12** · Before **first words**. ^first';
  const snapshot = `## Transcript\r\n\r\n${first}\r\n\r\n0:20 — Middle &amp; prose. ^middle\r\n\r\n[0:30](https://youtube.com/watch?v=x) · Last *words* after. ^last\r\n`;
  const paragraphs = transcriptParagraphs(snapshot);
  assert.deepEqual(
    paragraphs.map((p) => p.seconds),
    [12, 20, 30],
  );
  const selection = transcriptClipping(snapshot, [
    { index: 0, from: paragraphs[0].text.indexOf('first'), to: paragraphs[0].text.length },
    { index: 1, from: 0, to: paragraphs[1].text.length },
    { index: 2, from: 0, to: paragraphs[2].text.indexOf(' after') },
  ]);
  assert.equal(selection.text, 'first words.\n\nMiddle & prose.\n\nLast words');
  assert.equal(selection.markdown, '**first words**.\n\nMiddle & prose.\n\nLast *words*');
  assert.equal(selection.snapshot, snapshot);
  assert.equal(snapshot.slice(selection.paragraphFrom, selection.paragraphTo), first);
  assert.doesNotMatch(selection.markdown, /0:12|0:20|0:30|\^first|\^middle|\^last/);
});

test('standalone native block IDs remain in canonical bounds, not the visible prose or quotation', () => {
  const snapshot = '0:12 · Prose with **formatting**.\r\n^existing\r\n';
  const [paragraph] = transcriptParagraphs(snapshot);
  assert.equal(paragraph.text, 'Prose with formatting.');
  assert.equal(paragraph.lineEnd, 1);
  const selected = transcriptClipping(snapshot, [{ index: 0, from: 0, to: paragraph.text.length }]);
  assert.equal(selected.markdown, 'Prose with **formatting**.');
  assert.equal(
    snapshot.slice(selected.paragraphFrom, selected.paragraphTo),
    '0:12 · Prose with **formatting**.\r\n^existing',
  );
});

test('hidden metadata never permits omitted visible words or noncontinuous paragraph indices', () => {
  const snapshot =
    '0:12 · First paragraph.\n\n0:20 · Middle paragraph.\n\n0:30 · Last paragraph.\n';
  const paragraphs = transcriptParagraphs(snapshot);
  const all = paragraphs.map((p, index) => ({ index, from: 0, to: p.text.length }));
  for (const parts of [
    [{ ...all[0], to: 5 }, all[1]],
    [all[0], { ...all[1], from: 1 }, all[2]],
    [all[0], { ...all[1], to: 6 }, all[2]],
    [all[0], all[2]],
    [all[1], all[0]],
    [all[0], all[0]],
  ])
    assert.throws(() => transcriptClipping(snapshot, parts), /continuous passage/);
});

test('sourceIndex uses only projected paragraphs but unsupported intervening source blocks cannot be skipped', () => {
  for (const block of [
    '### Heading',
    '- List item',
    '> Quotation',
    '```\ncode\n```',
    '![](https://example.org/image.png)',
    '[[unsupported]]',
    '<div>HTML block</div>',
  ]) {
    const snapshot = `![](https://example.org/shell.png)\n\n0:12 · First prose.\n\n${block}\n\n0:20 · Last prose.\n`;
    const paragraphs = transcriptParagraphs(snapshot);
    assert.deepEqual(
      paragraphs.map((p) => p.text),
      ['First prose.', 'Last prose.'],
    );
    assert.equal(
      transcriptClipping(snapshot, [{ index: 1, from: 0, to: paragraphs[1].text.length }]).text,
      'Last prose.',
    );
    assert.throws(
      () =>
        transcriptClipping(
          snapshot,
          paragraphs.map((p, index) => ({ index, from: 0, to: p.text.length })),
        ),
      /continuous passage/,
    );
  }
});
