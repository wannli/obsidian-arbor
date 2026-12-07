import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const {
  keepClipping,
  transcriptClipping,
  transcriptParagraphs,
  ClippingHighlightIndex,
  clippingHighlights,
} = await bundleTest(
  `
  export {keepClipping} from './src/marking/clipping.ts';
  export {transcriptClipping, transcriptParagraphs} from './src/marking/transcript-selection.ts';
  export {ClippingHighlightIndex} from './src/marking/highlights/index.ts';
  export {clippingHighlights} from './src/marking/highlights/derive.ts';
`,
  {
    obsidian: `export {parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};`,
  },
);

const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
function fixture() {
  const source = {
    path: 'Source.md',
    extension: 'md',
    content: `---\nurl: ${url}\n---\n\n**0:31** · First **prose**. ^arbor-a\n\n**0:45** · Second &amp; prose.\n`,
  };
  const clipping = { path: 'Clippings/One.md', extension: 'md', content: '', basename: 'One' };
  const files = new Map([
    [source.path, source],
    [clipping.path, clipping],
  ]);
  const read = async (file) => file.content;
  const app = {
    vault: { getFileByPath: (path) => files.get(path), read },
    metadataCache: { getFirstLinkpathDest: (path) => (path === 'Source' ? source : null) },
  };
  const provider = {
    settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' },
    api: {
      version: '1.1',
      getSchema: async () => ({ fields: [] }),
      listNotes: async () => [{ path: clipping.path }],
      explain: async () => ({ fileClasses: ['clipping'], fields: [] }),
    },
  };
  const index = new ClippingHighlightIndex(
    app,
    () => provider,
    () => 'clipping',
    new AbortController().signal,
  );
  let creates = 0;
  let processes = 0;
  const store = {
    source,
    check() {},
    read,
    processSource: async (update) => {
      processes++;
      source.content = update(source.content);
    },
    origin: () => '[[Source#^arbor-a]]',
    retainSource: async () => {},
    destinationPath: () => clipping.path,
    occupied: () => false,
    create: async (_path, content) => {
      creates++;
      clipping.content = content;
      return clipping;
    },
    verify: async () => {},
    complete: async () => true,
  };
  return { source, clipping, index, store, counts: () => ({ creates, processes }) };
}

test('one shared core create produces prose-only quotation and the same native-derived multi-paragraph ranges', async () => {
  const f = fixture();
  const before = f.source.content;
  const paragraphs = transcriptParagraphs(before);
  const selection = transcriptClipping(
    before,
    paragraphs.map((p, index) => ({ index, from: 0, to: p.text.length })),
  );
  const result = await keepClipping(
    selection,
    { property: 'kind', className: 'clipping' },
    f.store,
    () => 'unused',
    { footer: `[0:31](${url}&t=31)` },
  );
  assert.equal(result.outcome, 'complete');
  assert.equal(f.source.content, before);
  assert.deepEqual(f.counts(), { creates: 1, processes: 1 });
  assert.match(f.clipping.content, /> First \*\*prose\*\*\.\n> \n> Second & prose\.\n\n\[0:31\]/);
  const saved = f.clipping.content;
  await f.index.refresh();
  const references = f.index.forSource(f.source.path);
  assert.equal(references.length, 1);
  assert.equal(references[0].quotation, 'First prose.\n\nSecond & prose.');
  assert.equal(references[0].legacyTimeLink, undefined);
  const ranges = clippingHighlights(f.source.content, references);
  assert.equal(ranges.length, 2);
  assert.deepEqual(
    ranges.map((r) => r.paragraphText.slice(r.textFrom, r.textTo)),
    ['First prose.', 'Second & prose.'],
  );
  assert.deepEqual(
    ranges.map((r) => before.slice(r.from, r.to)),
    ['First **prose**.', 'Second &amp; prose.'],
  );
  assert.equal(f.clipping.content, saved);
  assert.deepEqual(f.counts(), { creates: 1, processes: 1 });
});

test('reverse index retains legacy context without rewriting or source-independent exclusion', async () => {
  const f = fixture();
  f.clipping.content = `---\nkind: clipping\norigin: "[[Source#^arbor-a]]"\n---\n\n> First **prose**.\n>\n> Second & prose.\n>\n> [0:31](${url}&t=31)\n\nPersonal writing.\n`;
  const saved = f.clipping.content;
  await f.index.refresh();
  const references = f.index.forSource(f.source.path);
  assert.equal(references[0].quotation, 'First prose.\n\nSecond & prose.\n\n0:31');
  assert.deepEqual(references[0].legacyTimeLink, { videoId: 'dQw4w9WgXcQ', seconds: 31 });
  assert.equal(clippingHighlights(f.source.content, references).length, 2);
  assert.deepEqual(
    clippingHighlights(
      f.source.content.replace(url, 'https://www.youtube.com/watch?v=M7lc1UVf-VE'),
      references,
    ),
    [],
  );
  f.clipping.content = saved.replace('&t=31)', '&t=32)');
  await f.index.refresh();
  assert.equal(f.index.forSource(f.source.path)[0].legacyTimeLink, undefined);
  assert.deepEqual(clippingHighlights(f.source.content, f.index.forSource(f.source.path)), []);
  assert.deepEqual(f.counts(), { creates: 0, processes: 0 });
});
