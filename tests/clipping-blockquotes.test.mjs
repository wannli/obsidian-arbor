import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { marked } from 'marked';
import { bundleTest } from './support/bundle.mjs';

const {
  collectPreviewClipping,
  editorClipping,
  keepClipping,
  clippingQuotation,
  clippingHighlights,
} = await bundleTest(
  `
export * from './src/marking/preview-selection.ts';
export * from './src/marking/selection.ts';
export * from './src/marking/clipping.ts';
export * from './src/marking/highlights/derive.ts';
`,
  { platform: 'browser' },
);

const source =
  'Howe’s work offers a record of ageing, a sustained circling around death and endings. ‘No more nostalgia./You are a farmer in winter now.’ Yet the prospect of death becomes the occasion for a new beginning:\n\n> The trees billow under a vague grey sky.\n> Nearby and not far away, suffering.\n> And the end of me.\n> But if I know I have everything\n> Then I can begin.\n\nOne thinks of the Japanese tradition of the death poem (jisei), of Bashō composing his last lines, of Masaoka Shiki’s haiku: ‘After I’m dead,/Tell them I was a persimmon eater/Who liked haiku.’ Decades ago, Howe offered her own proleptic testament in O’Clock (1995\n';

function preview(
  snapshot,
  select = (root, range) => range.selectNodeContents(root),
  contextOverrides = {},
  render = marked,
) {
  const dom = new JSDOM('<div id="root">' + render(snapshot) + '</div>');
  const root = dom.window.document.getElementById('root');
  // Native Obsidian hides standalone block IDs; marked alone renders them as prose.
  root.querySelectorAll('p').forEach((paragraph) => {
    if (/^\^[a-zA-Z0-9-]+$/u.test(paragraph.textContent.trim())) paragraph.remove();
  });
  const range = dom.window.document.createRange();
  select(root, range);
  dom.window.getSelection().addRange(range);
  return collectPreviewClipping(root, snapshot, 'Article.md', [
    {
      element: root,
      context: {
        sourcePath: 'Article.md',
        docId: 'test',
        getSectionInfo: () => ({
          text: snapshot,
          lineStart: 0,
          lineEnd: snapshot.split('\n').length - 1,
        }),
        ...contextOverrides,
      },
    },
  ]);
}

async function save(selection) {
  const file = { path: 'Article.md', content: selection.snapshot };
  let clipping;
  const result = await keepClipping(
    selection,
    { property: 'kind', className: 'clipping' },
    {
      source: file,
      check() {},
      read: async (f) => f.content,
      processSource: async (update) => {
        file.content = update(file.content);
      },
      origin: (id) => `[[Article#^${id}]]`,
      retainSource: async () => {},
      destinationPath: (name) => `${name}.md`,
      occupied: () => false,
      create: async (path, content) => (clipping = { path, content }),
      verify: async () => {},
      complete: async () => true,
    },
    () => 'arbor-quote',
  );
  assert.equal(result.outcome, 'complete');
  return { file, clipping };
}

test('Reading view captures prose across a quoted poem, preserves nesting and avoids a spacer before the inner quote', async () => {
  const selection = preview(source);
  assert.equal(selection.articleOnly, undefined);
  assert.ok(selection.markdown.includes('beginning:\n> The trees'));
  assert.ok(selection.markdown.includes('> Then I can begin.\n\nOne thinks'));
  const { file, clipping } = await save(selection);
  assert.ok(clipping.content.includes('beginning:\n> > The trees'));
  const rendered = new JSDOM(marked(clipping.content.split('---\n').at(-1))).window.document;
  assert.equal(rendered.querySelectorAll('blockquote').length, 2);
  const quotation = clippingQuotation(clipping.content.split('---\n').at(-1));
  assert.ok(quotation.includes('Then I can begin.'));
  assert.equal(
    clippingHighlights(file.content, [{ path: clipping.path, blockId: 'arbor-quote', quotation }])
      .length,
    3,
  );
});

const poem = [
  '> But I, too, want to be a poet  ',
  '> to erase from my days  ',
  '> confusion & poverty  ',
  '> fiction & a sharp tongue',
  '> ',
  '> To sing again  ',
  '> with the tones of adolescence  ',
  '> demanding vengeance  ',
  '> against my enemies, with words  ',
  '> clear & austere',
  '> ',
  '> To end this tumultuous quest  ',
  '> for reasonable solutions  ',
  '> to situations mysterious & sore',
  '> ',
  '> To have the height to view  ',
  '> myself as I view others  ',
  '> with lenience & love',
].join('\n');

test('Reading view captures a multi-stanza poem with hard line breaks', async () => {
  const snapshot = `Before. ^arbor-70027cf827e5\n\n${poem}\n\nAfter.\n`;
  const selection = preview(snapshot, (root, range) =>
    range.selectNodeContents(root.querySelector('blockquote')),
  );
  assert.equal(selection.articleOnly, undefined);
  assert.equal(selection.markdown, poem);
  const { file, clipping } = await save(selection);
  assert.ok(file.content.includes('> with lenience & love\n\n^arbor-quote\n\nAfter.'));
  const quotation = clippingQuotation(clipping.content.split('---\n').at(-1));
  assert.equal(
    clippingHighlights(file.content, [{ path: clipping.path, blockId: 'arbor-quote', quotation }])
      .length,
    4,
  );
});

test('partial selections after hard breaks use the same offsets with either native BR serialization', () => {
  const snapshot = '> First line  \n> **second line** after.\n';
  for (const breakHtml of ['<br>', '<br>\n']) {
    const render = (source) => marked(source).replaceAll('<br>', breakHtml);
    const selection = preview(
      snapshot,
      (root, range) => range.selectNodeContents(root.querySelector('strong')),
      {},
      render,
    );
    assert.equal(selection.markdown, '> **second line**');
    assert.equal(selection.text, 'second line');
    assert.equal(preview(snapshot, undefined, {}, render).markdown, snapshot.trimEnd());
  }
});

test('editor poem capture preserves nested quote markers, stanza breaks and source-byte highlight offsets', async () => {
  for (const newline of ['\n', '\r\n']) {
    const snapshot = (poem + '\n').replaceAll('\n', newline);
    const selection = editorClipping(snapshot, 0, snapshot.length);
    assert.equal(selection.articleOnly, undefined);
    assert.equal(selection.markdown, poem);
    const { file, clipping } = await save(selection);
    assert.doesNotMatch(clipping.content, /\\\\>/u);
    const quotation = clippingQuotation(clipping.content.split('---\n').at(-1));
    const ranges = clippingHighlights(file.content, [
      { path: clipping.path, blockId: 'arbor-quote', quotation },
    ]);
    assert.equal(ranges.length, 4);
    assert.ok(
      file.content.slice(ranges[1].from, ranges[1].to).includes(`To sing again  ${newline}> with`),
    );
  }
});

test('partial later stanzas anchor the whole quote and reuse its native ID on recapture', async () => {
  const snapshot = `${poem}\n\nAfter.\n`;
  const selectLast = (root, range) =>
    range.selectNodeContents(root.querySelector('blockquote p:last-child'));
  const selection = preview(snapshot, selectLast);
  assert.equal(selection.markdown, poem.slice(poem.indexOf('> To have')));
  const { file, clipping } = await save(selection);
  assert.ok(file.content.includes('> with lenience & love\n\n^arbor-quote\n\nAfter.'));
  const quotation = clippingQuotation(clipping.content.split('---\n').at(-1));
  assert.equal(
    clippingHighlights(file.content, [{ path: clipping.path, blockId: 'arbor-quote', quotation }])
      .length,
    1,
  );
  const again = await save(preview(file.content, selectLast));
  assert.equal(again.file.content, file.content);
});

test('a native quote ID never disambiguates identical stanzas or allows intervening unsupported blocks', () => {
  const snapshot = '> Same.\n>\n> Same.\n\n^existing\n';
  assert.throws(() => preview(snapshot), /uniquely/);
  assert.deepEqual(
    clippingHighlights(snapshot, [{ path: 'Clip.md', blockId: 'existing', quotation: 'Same.' }]),
    [],
  );
  for (const block of ['> - A list', '> > Nested', '> # Heading', '> ```\n> code\n> ```']) {
    assert.throws(() => preview(`> First.\n>\n${block}\n>\n> Last.\n`));
  }
});

test('editor capture across a blockquote preserves its quotation level', () => {
  assert.equal(editorClipping(source, 0, source.length).markdown, preview(source).markdown);
});

test('quote-only capture anchors the whole native blockquote with a separate block ID line', async () => {
  const selection = preview(source, (root, range) =>
    range.selectNodeContents(root.querySelector('blockquote')),
  );
  const { file, clipping } = await save(selection);
  assert.ok(file.content.includes('> Then I can begin.\n\n^arbor-quote\n\nOne thinks'));
  assert.ok(clipping.content.includes('> > The trees'));
  const quotation = clippingQuotation(clipping.content.split('---\n').at(-1));
  assert.equal(
    clippingHighlights(file.content, [{ path: clipping.path, blockId: 'arbor-quote', quotation }])
      .length,
    1,
  );
  assert.equal(
    preview(file.content, (root, range) =>
      range.selectNodeContents(root.querySelector('blockquote')),
    ).markdown,
    selection.markdown,
  );
});

test('a partial quoted selection retains inline formatting and source provenance', () => {
  const snapshot = '> Before **rich words** after.\n';
  const selection = preview(snapshot, (root, range) =>
    range.selectNodeContents(root.querySelector('strong')),
  );
  assert.equal(selection.markdown, '> **rich words**');
  assert.equal(selection.text, 'rich words');
});

test('blockquote support still refuses unsupported blocks and generated, stale or foreign prose', () => {
  for (const quote of [
    '> A <span>generated</span> word.',
    '> - A list item',
    '> [!note]\n> A callout.',
    '> > A nested quote.',
  ]) {
    assert.throws(() => preview(`Before.\n\n${quote}\n\nAfter.\n`));
  }
  assert.throws(() => preview(source, undefined, { sourcePath: 'Foreign.md' }), /provenance/);
  assert.throws(
    () =>
      preview(source, undefined, {
        getSectionInfo: () => ({ text: source + 'Changed.', lineStart: 0, lineEnd: 99 }),
      }),
    /stale/,
  );
});

test('quote anchors are reused, duplicate IDs are refused, and verified ID gaps do not break a passage', async () => {
  const snapshot = '> A **quoted** paragraph.\n\n^existing\n\nAfter.\n';
  const selection = preview(snapshot);
  const { file, clipping } = await save(selection);
  assert.equal(file.content, snapshot);
  assert.match(clipping.content, /origin:.*#\^existing/);
  const quotation = clippingQuotation(clipping.content.split('---\n').at(-1));
  assert.equal(
    clippingHighlights(snapshot, [{ path: clipping.path, blockId: 'existing', quotation }]).length,
    2,
  );
  await assert.rejects(
    save(
      preview(snapshot + '\nDuplicate. ^existing\n', (root, range) =>
        range.selectNodeContents(root.querySelector('blockquote')),
      ),
    ),
    /duplicated/,
  );
});

test('quoted CRLF offsets preserve the original source bytes and exact highlight bounds', async () => {
  const snapshot = '> Before **rich words**\r\n> and after.\r\n';
  const selection = preview(snapshot);
  assert.equal(selection.markdown, '> Before **rich words**\n> and after.');
  assert.equal(editorClipping(snapshot, 0, snapshot.length).markdown, selection.markdown);
  const { file, clipping } = await save(selection);
  assert.equal(file.content, snapshot.replace('after.', 'after.\r\n\r\n^arbor-quote'));
  const ranges = clippingHighlights(file.content, [
    { path: clipping.path, blockId: 'arbor-quote', quotation: 'rich words and' },
  ]);
  assert.equal(ranges.length, 1);
  assert.equal(file.content.slice(ranges[0].from, ranges[0].to), 'rich words**\r\n> and');
});
