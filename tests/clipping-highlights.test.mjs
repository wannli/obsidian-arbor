import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { JSDOM } from 'jsdom';

const {
  clippingHighlights,
  clippingQuotation,
  clippingSnapshot,
  clippingSegments,
  projectClippingText,
  decorateClippingParagraph,
} = await bundleTest(
  `export * from './src/marking/highlights/derive.ts'; export * from './src/marking/selection.ts'; export * from './src/marking/highlights/preview.ts';`,
  {
    platform: 'browser',
  },
);
const reference = (quotation = 'rich words', blockId = 'arbor-a', path = 'Clippings/One.md') => ({
  quotation,
  blockId,
  path,
});
const source =
  '---\nkind: article\n---\n\nBefore **rich words** after. ^arbor-a\n\nBefore rich words after. ^arbor-b\n';

test('derived ranges use paragraph provenance, not the first equal text in the source', () => {
  const second = clippingHighlights(source, [reference('rich words', 'arbor-b')])[0];
  assert.equal(second.from, source.lastIndexOf('rich words'));
  assert.equal(second.to, second.from + 'rich words'.length);
  assert.deepEqual(second.paths, ['Clippings/One.md']);
  assert.equal(source.slice(second.from, second.to), 'rich words');
});

test('rich text, entities, astral characters and escaped source bytes map without markup delimiters', () => {
  const raw = 'A **😀 &amp; bold** then \\*plain\\*.';
  const projected = projectClippingText(raw);
  assert.equal(projected.text, 'A 😀 & bold then *plain*.');
  const snapshot = raw + ' ^arbor-a\n';
  const match = clippingHighlights(snapshot, [reference('😀 & bold')])[0];
  assert.equal(snapshot.slice(match.from, match.to), '😀 &amp; bold');
  const code = 'A `` ` `` here. ^arbor-a\n';
  const codeRange = clippingHighlights(code, [reference('`')])[0];
  assert.equal(codeRange.from, code.indexOf('`', 4));
});

test('CRLF and normalized whitespace retain original editor offsets', () => {
  const snapshot =
    '---\r\nkind: article\r\n---\r\n\r\nEarlier paragraph.\r\n\r\nBefore **rich words**\r\nafter. ^arbor-a\r\n';
  const range = clippingHighlights(snapshot, [reference('rich words after.')])[0];
  assert.equal(range.from, snapshot.indexOf('rich words'));
  assert.equal(snapshot.slice(range.from, range.to), 'rich words**\r\nafter.');
});

test('missing passages, repeated phrases, duplicate IDs and unsupported source content do not guess', () => {
  for (const snapshot of [
    'Missing passage. ^arbor-a\n',
    'rich words rich words ^arbor-a\n',
    'rich words ^arbor-a\n\nrich words ^arbor-a\n',
    'rich words [[Other]] ^arbor-a\n',
    'rich words ^different\n',
  ]) {
    assert.deepEqual(clippingHighlights(snapshot, [reference()]), []);
  }
});

test('snapshot reading ignores personal writing, fenced quotations, later quotations and unsupported quote content', () => {
  assert.equal(
    clippingQuotation('Personal prose.\n\n> **rich words**\n\nMore writing.\n\n> other words\n'),
    'rich words',
  );
  assert.equal(clippingQuotation('```\n> fake\n```\n\n> real quotation\n'), 'real quotation');
  assert.equal(
    clippingQuotation('> paragraph one\n>\n> paragraph two\n'),
    'paragraph one\n\nparagraph two',
  );
  assert.equal(clippingQuotation('> ![[embed]]\n'), undefined);
});

test('multi-paragraph quotations produce a highlight for every paragraph without including block IDs or separators', () => {
  const snapshot =
    'Before **first words**. ^arbor-a\n\nMiddle &amp; words. ^middle\n\nLast `words` after.\n';
  const ranges = clippingHighlights(snapshot, [
    reference('first words.\n\nMiddle & words.\n\nLast words'),
  ]);
  assert.equal(ranges.length, 3);
  assert.deepEqual(
    ranges.map((range) => range.paragraphText.slice(range.textFrom, range.textTo)),
    ['first words.', 'Middle & words.', 'Last words'],
  );
  assert.deepEqual(
    ranges.map((range) => snapshot.slice(range.from, range.to)),
    ['first words**.', 'Middle &amp; words.', 'Last `words'],
  );
  assert.ok(ranges.every((range) => range.paths[0] === 'Clippings/One.md'));
  const together = clippingHighlights(snapshot, [
    reference('first words.\n\nMiddle & words.\n\nLast words'),
    reference('words.', 'middle', 'Two.md'),
  ]);
  assert.equal(together.length, 4);
  assert.deepEqual(
    clippingSegments(together.filter((range) => range.paragraphText === 'Middle & words.')).at(-1)
      .paths,
    ['Clippings/One.md', 'Two.md'],
  );
});

test('multi-paragraph matching requires the complete contiguous quoted sequence and its first paragraph ID', () => {
  const quotation = 'First words.\n\nMiddle words.\n\nLast words';
  const source = 'Before First words. ^arbor-a\n\nMiddle words.\n\nLast words after.\n';
  assert.equal(clippingHighlights(source, [reference(quotation)]).length, 3);
  for (const snapshot of [
    source.replace('Middle words.', 'Changed words.'),
    source.replace('Middle words.\n\n', ''),
    source.replace('^arbor-a', '^other'),
    source.replace('\n\nMiddle', '\n\n# Heading\n\nMiddle'),
    source.replace('First words. ^', 'First words. more ^'),
    source.replace('Last words after.', 'Before Last words after.'),
  ])
    assert.deepEqual(clippingHighlights(snapshot, [reference(quotation)]), [], snapshot);
  assert.equal(clippingQuotation('> first\n>\n> - a list\n'), undefined);
  assert.equal(clippingQuotation('> first\n>\n> # heading\n'), undefined);
});

test('multi-paragraph matching uses boundary context rather than guessing at repeated words', () => {
  const source = 'same same ^arbor-a\n\nsame same\n';
  assert.deepEqual(clippingHighlights(source, [reference('same')]), []);
  const ranges = clippingHighlights(source, [reference('same\n\nsame')]);
  assert.equal(ranges.length, 2);
  assert.equal(ranges[0].textFrom, 5);
  assert.equal(ranges[1].textFrom, 0);
});

test('identical clippings share a target; overlapping quotations retain all eligible choices', () => {
  const matches = clippingHighlights(source, [
    reference(),
    reference('rich words', 'arbor-a', 'Two.md'),
  ]);
  assert.equal(matches.length, 1);
  assert.deepEqual(matches[0].paths, ['Clippings/One.md', 'Two.md']);
  assert.deepEqual(
    clippingSegments([
      { from: 0, to: 5, paths: ['One.md'] },
      { from: 3, to: 8, paths: ['Two.md'] },
    ]),
    [
      { from: 0, to: 3, paths: ['One.md'] },
      { from: 3, to: 5, paths: ['One.md', 'Two.md'] },
      { from: 5, to: 8, paths: ['Two.md'] },
    ],
  );
});

const videoURL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const timedSource = (body, url = videoURL) => `---\nurl: ${url}\n---\n\n${body}`;
const savedReference = (body) => ({
  path: 'Clippings/Video.md',
  blockId: 'arbor-a',
  ...clippingSnapshot(body),
});

test('legacy quoted canonical time links are excluded only after the saved source proves video identity', () => {
  const body = `> A **useful** thought.\n>\n> [0:31](${videoURL}&t=31)\n`;
  assert.equal(clippingQuotation(body), 'A useful thought.\n\n0:31');
  const reference = savedReference(body);
  assert.deepEqual(reference.legacyTimeLink, { videoId: 'dQw4w9WgXcQ', seconds: 31 });
  const snapshot = timedSource('**0:31** · A **useful** thought. ^arbor-a\n');
  const ranges = clippingHighlights(snapshot, [reference]);
  assert.equal(ranges.length, 1);
  assert.equal(
    ranges[0].paragraphText.slice(ranges[0].textFrom, ranges[0].textTo),
    'A useful thought.',
  );
  assert.equal(snapshot.slice(ranges[0].from, ranges[0].to), 'A **useful** thought.');
  for (const source of [
    snapshot.replace(videoURL, 'https://www.youtube.com/watch?v=M7lc1UVf-VE'),
    snapshot.replace(videoURL, 'https://example.org/article'),
    snapshot.replace(
      `url: ${videoURL}`,
      `source: ${videoURL}\nurl: https://example.org/authoritative`,
    ),
    '**0:31** · A **useful** thought. ^arbor-a\n',
  ])
    assert.deepEqual(clippingHighlights(source, [reference]), []);
});

test('source-bound transcript fallback maps omitted prefixes across paragraphs to full native source ranges', () => {
  const snapshot = timedSource(
    '**0&#58;31** &#183; Before **first words**. ^arbor-a\r\n\r\n0:45 — Middle &amp; 👩‍💻 prose. ^middle\r\n\r\n[1:00](https://youtube.com/watch?v=dQw4w9WgXcQ) · Last *words* after.\r\n',
  );
  const quote = 'first words.\n\nMiddle & 👩‍💻 prose.\n\nLast words';
  const ranges = clippingHighlights(snapshot, [reference(quote)]);
  assert.equal(ranges.length, 3);
  assert.deepEqual(
    ranges.map((range) => range.paragraphText.slice(range.textFrom, range.textTo)),
    ['first words.', 'Middle & 👩‍💻 prose.', 'Last words'],
  );
  assert.deepEqual(
    ranges.map((range) => snapshot.slice(range.from, range.to)),
    ['first words**.', 'Middle &amp; 👩‍💻 prose.', 'Last *words'],
  );
  assert.ok(ranges[0].paragraphText.startsWith('0:31 · Before'));
  assert.equal(ranges[0].textFrom, '0:31 · Before '.length);
  assert.deepEqual(
    ranges.map((range) => range.pillPaths),
    [[], [], ['Clippings/One.md']],
  );
  for (const changed of [
    snapshot.replace('Middle &amp;', 'Changed &amp;'),
    snapshot.replace('\r\n\r\n0:45', '\r\n\r\n### Unsupported\r\n\r\n0:45'),
    snapshot.replace(videoURL, 'https://example.org/article'),
  ])
    assert.deepEqual(clippingHighlights(changed, [reference(quote)]), []);
});

test('noncanonical or authored links retain their original quotation words and normal full matching wins', () => {
  for (const link of [
    `[0:31](${videoURL}&t=32)`,
    `[00:31](${videoURL}&t=31)`,
    `[0:31](${videoURL}&t=31&v=M7lc1UVf-VE)`,
    `[0:31](${videoURL}&t=31#fragment)`,
    `[0:31](${videoURL}&t=31#)`,
    `[0:31](${videoURL}&t=%33%31)`,
    `[0:31](${videoURL.replace('v=d', 'v=%64')}&t=31)`,
    `[0:31](${videoURL}&t=31&)`,
    `[0:31](${videoURL}&t=31 "Title")`,
    `See [0:31](${videoURL}&t=31)`,
    '[source](https://example.org/article)',
  ]) {
    const parsed = clippingSnapshot(`> A useful thought.\n>\n> ${link}\n`);
    assert.equal(parsed.legacyTimeLink, undefined);
    assert.ok(parsed.quotation.includes('\n\n'));
  }
  const authored = `> A useful thought.\n>\n> [0:31](${videoURL}&t=31)\n`;
  // This is actual source prose, not metadata: preserve both quoted source paragraphs even on video notes.
  for (const snapshot of [
    'A useful thought. ^arbor-a\n\n0:31\n',
    timedSource('A useful thought. ^arbor-a\n\n0:31\n'),
  ]) {
    const ranges = clippingHighlights(snapshot, [savedReference(authored)]);
    assert.equal(ranges.length, 2);
    assert.equal(ranges[1].paragraphText.slice(ranges[1].textFrom, ranges[1].textTo), '0:31');
  }
});

test('source-bound transcript matching retains repeated-prose ambiguity and complete boundary proof', () => {
  const snapshot = timedSource('0:31 · same same ^arbor-a\n\n0:45 · same same\n');
  assert.deepEqual(clippingHighlights(snapshot, [reference('same')]), []);
  const ranges = clippingHighlights(snapshot, [reference('same\n\nsame')]);
  assert.equal(ranges.length, 2);
  assert.deepEqual(
    ranges.map((r) => r.textFrom),
    [12, 7],
  );
  for (const block of ['### Heading', '- List item', '> A quote', '```\ncode\n```', '[[embed]]']) {
    const changed = snapshot.replace('\n\n0:45', `\n\n${block}\n\n0:45`);
    assert.deepEqual(clippingHighlights(changed, [reference('same\n\nsame')]), []);
  }
});

function preview(html = 'Before <strong>rich words</strong> after.') {
  const dom = new JSDOM(`<div class="markdown-preview-view"><p>${html}</p></div>`);
  const paragraph = dom.window.document.querySelector('p');
  const calls = [];
  const ranges = clippingHighlights(source, [reference()]);
  const decorate = () =>
    decorateClippingParagraph(paragraph, ranges, (paths, newTab) => calls.push({ paths, newTab }));
  return { dom, paragraph, calls, decorate };
}

test('preview decorations preserve inline formatting, exact text and native selection, and clean up', () => {
  const f = preview();
  const before = f.paragraph.textContent;
  const clean = f.decorate();
  const mark = f.paragraph.querySelector('.arbor-clipped');
  assert.equal(mark.textContent, 'rich words');
  assert.equal(mark.closest('strong').tagName, 'STRONG');
  assert.equal(mark.getAttribute('role'), 'link');
  assert.equal(mark.tabIndex, 0);
  mark.dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(f.calls, [{ paths: ['Clippings/One.md'], newTab: false }]);
  mark.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(f.calls.length, 2);
  assert.equal(f.paragraph.textContent, before);
  clean();
  assert.equal(f.paragraph.querySelector('.arbor-clipped'), null);
  assert.equal(f.paragraph.innerHTML, 'Before <strong>rich words</strong> after.');
});

test('preview never interrupts an active text selection or turns a drag into navigation', () => {
  const f = preview();
  const range = f.dom.window.document.createRange();
  range.selectNodeContents(f.paragraph.querySelector('strong'));
  const selection = f.dom.window.document.getSelection();
  selection.addRange(range);
  const clean = f.decorate();
  assert.equal(f.paragraph.querySelector('.arbor-clipped'), null);
  assert.equal(selection.toString(), 'rich words');
  clean();
  selection.removeAllRanges();
  range.selectNodeContents(f.paragraph.parentElement);
  selection.addRange(range);
  f.decorate();
  assert.equal(
    f.paragraph.querySelector('.arbor-clipped'),
    null,
    'a selection enclosing the whole paragraph also defers painting',
  );
  selection.removeAllRanges();
  const remove = f.decorate();
  const mark = f.paragraph.querySelector('.arbor-clipped');
  range.selectNodeContents(mark);
  selection.addRange(range);
  mark.dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true }));
  assert.equal(f.calls.length, 0);
  selection.removeAllRanges();
  remove();
});

test('foreign embeds, generated text and existing source links are not stolen', () => {
  const embedded = preview();
  embedded.paragraph.parentElement.classList.add('internal-embed');
  embedded.decorate();
  assert.equal(embedded.paragraph.querySelector('.arbor-clipped'), null);
  const changed = preview('Before generated rich words after.');
  changed.decorate();
  assert.equal(changed.paragraph.querySelector('.arbor-clipped'), null);
  const linked = preview('Before <a href="#target">rich words</a> after.');
  const clean = linked.decorate();
  const mark = linked.paragraph.querySelector('.arbor-clipped');
  assert.equal(mark.getAttribute('role'), null);
  const event = new linked.dom.window.MouseEvent('click', { bubbles: true, cancelable: true });
  mark.dispatchEvent(event);
  assert.equal(event.defaultPrevented, false);
  assert.equal(linked.calls.length, 0);
  clean();
});

test('overlapping preview spans retain formatting and the right click choices', () => {
  const dom = new JSDOM('<p>one <em>two three</em> four</p>');
  const p = dom.window.document.querySelector('p');
  const snapshot = 'one *two three* four ^arbor-a\n';
  const ranges = clippingHighlights(snapshot, [
    reference('one two'),
    reference('two three', 'arbor-a', 'Two.md'),
  ]);
  const calls = [];
  const clean = decorateClippingParagraph(p, ranges, (paths) => calls.push(paths));
  const overlap = [...p.querySelectorAll('.arbor-clipped')].find(
    (mark) => mark.textContent === 'two',
  );
  overlap.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(calls, [['Clippings/One.md', 'Two.md']]);
  clean();
  assert.equal(p.innerHTML, 'one <em>two three</em> four');
});
