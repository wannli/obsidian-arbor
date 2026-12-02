import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const {
  keepClipping,
  editorClipping,
  previewClipping,
  previewClippingPassage,
  clippingParagraphs,
  clippingName,
  plainClipping,
} = await bundleTest(
  `export * from './src/marking/clipping.ts'; export * from './src/marking/selection.ts';`,
  {
    platform: 'browser',
  },
);

const snapshot =
  '---\nkind: article\nunknown: keep\n---\n\nBefore **rich words** and [a link](https://example.org).\n\nPersonal writing.\n';
const full = () => {
  const paragraph = clippingParagraphs(snapshot)[0];
  return editorClipping(snapshot, paragraph.from, paragraph.from + paragraph.content.length);
};
function fixture(overrides = {}) {
  const source = { path: 'Sources/Article.md', content: snapshot };
  const files = new Map();
  const calls = [];
  const store = {
    source,
    check() {},
    read: async (file) => file.content,
    processSource: async (update) => {
      source.content = update(source.content);
      calls.push('anchor');
    },
    origin: (id, path) => {
      calls.push(`origin:${path}`);
      return `[[Sources/Article#^${id}]]`;
    },
    retainSource: async () => calls.push('retain'),
    destinationPath: (name) => `Notes/${name}.md`,
    occupied: (path) => files.has(path),
    create: async (path, content) => {
      assert.ok(!files.has(path));
      const file = { path, content };
      files.set(path, file);
      calls.push('create');
      return file;
    },
    verify: async () => {
      calls.push('verify');
    },
    complete: async () => {
      calls.push('complete');
      return true;
    },
    ...overrides,
  };
  return {
    source,
    files,
    calls,
    store,
    save: (selection = full()) =>
      keepClipping(
        selection,
        { property: 'kind', className: 'clipping' },
        store,
        () => 'arbor-test',
      ),
  };
}

test('editor clipping preserves complete rich Markdown, YAML exclusion and unrelated paragraphs', async () => {
  const f = fixture();
  const result = await f.save();
  assert.equal(result.outcome, 'complete');
  assert.equal(result.sourceAnchored, true);
  assert.equal(f.source.content, snapshot.replace('example.org).', 'example.org). ^arbor-test'));
  assert.match(result.file.content, /kind: clipping/);
  assert.match(result.file.content, /origin:.*Sources\/Article#\^arbor-test/);
  assert.match(
    result.file.content,
    /> Before \*\*rich words\*\* and \[a link\]\(https:\/\/example.org\)\./,
  );
  assert.deepEqual(f.calls, [
    'anchor',
    'retain',
    `origin:${result.file.path}`,
    'create',
    'verify',
    'complete',
    'verify',
  ]);
});

test('plain selections from unsupported blocks create a clipping with an article origin without editing the source', async () => {
  for (const source of ['# A heading\n', '- A list item\n', '| Col |\n| --- |\n| Cell |\n']) {
    const selection = plainClipping(source, 'Selected **text**');
    const f = fixture({
      origin: (id) => {
        assert.equal(id, '');
        return '[[Sources/Article]]';
      },
    });
    f.source.content = source;
    const result = await f.save(selection);
    assert.equal(result.outcome, 'complete');
    assert.equal(result.sourceAnchored, false);
    assert.equal(f.source.content, source);
    assert.match(result.file.content, /origin:.*Sources\/Article/);
    assert.match(result.file.content, /> Selected \\\*\\\*text\\\*\\\*/);
    assert.ok(!f.calls.includes('anchor'));
  }
});

test('preview offsets distinguish identical words and preserve partial emphasis and links', () => {
  const source = 'Echo **same words** then same words and [site](https://example.org).\n';
  const rendered = 'Echo same words then same words and site.';
  let selection = previewClipping(
    source,
    0,
    0,
    rendered,
    rendered.indexOf('words'),
    rendered.indexOf('words') + 5,
  );
  assert.equal(selection.markdown, '**words**');
  selection = previewClipping(
    source,
    0,
    0,
    rendered,
    rendered.lastIndexOf('same'),
    rendered.lastIndexOf('words') + 5,
  );
  assert.equal(selection.markdown, 'same words');
  selection = previewClipping(
    source,
    0,
    0,
    rendered,
    rendered.indexOf('site'),
    rendered.indexOf('site') + 4,
  );
  assert.equal(selection.markdown, '[site](https://example.org)');
});

test('preview validates whole section, line provenance and exact rendered paragraph; equal sections do not guess', () => {
  assert.throws(
    () => previewClipping('Same words.\n\nSame words.\n', 0, 2, 'Same words.', 0, 4),
    /uniquely/,
  );
  assert.equal(
    previewClipping('Same words.\n\nSame words.\n', 2, 2, 'Same words.', 0, 4).markdown,
    'Same',
  );
  assert.throws(
    () => previewClipping('Actual words.\n', 0, 0, 'Generated words.', 0, 4),
    /uniquely/,
  );
  assert.throws(() => previewClipping('Actual words.\n', 1, 1, 'Actual words.', 0, 4), /uniquely/);
});

test('unsupported or ambiguous selections fail before writes', () => {
  const from = snapshot.indexOf('rich');
  assert.throws(() => editorClipping(snapshot, from, from + 4), /complete Markdown/);
  assert.throws(() => editorClipping(snapshot, 0, 3), /ordinary prose/);
  assert.throws(
    () =>
      editorClipping(
        snapshot + '\n# A heading\n',
        snapshot.indexOf('Before'),
        snapshot.length + 13,
      ),
    /ordinary prose/,
  );
  for (const source of [
    'A ![[embed]] here.',
    'A <span>generated</span> word.',
    'A [local](Other.md) link.',
    'A %%hidden%% word.',
    '- A list item.',
  ]) {
    assert.throws(() => editorClipping(source, 0, source.length));
  }
});

test('editor paragraph boundary whitespace is excluded without accepting another block or invalid offsets', () => {
  for (const ending of ['\n', '\r\n\r\n', '\n\n', '  \n\n']) {
    const source = `A **complete paragraph**.${ending}Next paragraph.`;
    const selection = editorClipping(source, 0, source.indexOf('Next'));
    assert.equal(selection.markdown, 'A **complete paragraph**.');
    assert.equal(selection.text, 'A complete paragraph.');
    if (/(?:\r?\n){2}/u.test(ending))
      assert.equal(
        editorClipping(source, 0, source.length).markdown,
        `A **complete paragraph**.${ending.startsWith('  ') ? '  ' : ''}\n\nNext paragraph.`,
      );
  }
  assert.throws(() => editorClipping('  \n', 0, 3), /Select a passage/);
  for (const [from, to] of [
    [-1, 5],
    [0, 99],
    [0.5, 5],
    [0, NaN],
  ])
    assert.throws(() => editorClipping('A paragraph.', from, to), /Select a passage/);
});

test('multi-paragraph editor capture preserves partial boundaries, formatting and paragraph breaks with one origin', async () => {
  const source =
    'Ignored **first words**. ^first\n\nMiddle &amp; `code` paragraph. ^middle\n\nLast [web link](https://example.org) ignored.\n';
  const selection = editorClipping(source, source.indexOf('**first'), source.indexOf(' ignored.'));
  assert.equal(
    selection.markdown,
    '**first words**.\n\nMiddle &amp; `code` paragraph.\n\nLast [web link](https://example.org)',
  );
  assert.equal(selection.text, 'first words.\n\nMiddle & code paragraph.\n\nLast web link');
  const f = fixture();
  f.source.content = source;
  const result = await f.save(selection);
  assert.equal(result.outcome, 'complete');
  assert.equal(f.source.content, source);
  assert.match(result.file.content, /origin:.*#\^first/);
  assert.ok(
    result.file.content.endsWith(
      selection.markdown
        .split('\n')
        .map((line) => '> ' + line)
        .join('\n') + '\n',
    ),
  );
  assert.doesNotMatch(result.file.content, /\^middle|\^first.*\n>/);
});

test('multi-paragraph capture anchors only its first paragraph and preserves CRLF source bytes', async () => {
  const source = 'First paragraph.\r\n\r\nSecond **paragraph**.\r\n';
  const selection = editorClipping(source, 0, source.length);
  const f = fixture();
  f.source.content = source;
  const result = await f.save(selection);
  assert.equal(result.outcome, 'complete');
  assert.equal(
    f.source.content,
    source.replace('First paragraph.', 'First paragraph. ^arbor-test'),
  );
  assert.equal(selection.markdown, 'First paragraph.\n\nSecond **paragraph**.');
  assert.match(result.file.content, /> First paragraph\.\n> \n> Second \*\*paragraph\*\*\./);
});

test('multi-paragraph preview maps each native paragraph and ignores only anchor-rendering boundary whitespace', () => {
  const source =
    'Before **rich words**. ^first\n\nA middle paragraph.\n\nLast [web link](https://example.org) after.\n';
  const selection = previewClippingPassage(source, [
    { lineStart: 0, lineEnd: 0, rendered: 'Before rich words. ', from: 7, to: 19 },
    { lineStart: 2, lineEnd: 2, rendered: 'A middle paragraph.', from: 0, to: 19 },
    { lineStart: 4, lineEnd: 4, rendered: 'Last web link after.', from: 0, to: 13 },
  ]);
  assert.equal(
    selection.markdown,
    '**rich words**.\n\nA middle paragraph.\n\nLast [web link](https://example.org)',
  );
  assert.equal(selection.paragraphFrom, 0);
  assert.equal(selection.paragraphTo, source.indexOf('\n'));
});

test('multi-paragraph passages never skip blocks, omit intermediate words or cut native IDs', () => {
  for (const block of [
    '# Heading',
    '- List item',
    '> A quotation',
    '---',
    '```\ncode\n```',
    '![[embed]]',
  ]) {
    const source = 'First paragraph.\n\n' + block + '\n\nLast paragraph.';
    assert.throws(() => editorClipping(source, 0, source.length), /ordinary prose|unsupported/);
  }
  const source = 'First paragraph.\n\nMiddle paragraph.\n\nLast paragraph.';
  assert.throws(
    () =>
      previewClippingPassage(source, [
        { lineStart: 0, lineEnd: 0, rendered: 'First paragraph.', from: 0, to: 5 },
        { lineStart: 2, lineEnd: 2, rendered: 'Middle paragraph.', from: 0, to: 17 },
      ]),
    /continuous/,
  );
  assert.throws(
    () =>
      previewClippingPassage(source, [
        { lineStart: 0, lineEnd: 0, rendered: 'First paragraph.', from: 0, to: 16 },
        { lineStart: 4, lineEnd: 4, rendered: 'Last paragraph.', from: 0, to: 15 },
      ]),
    /continuous/,
  );
  assert.throws(() => editorClipping('First paragraph. ^existing', 0, 20), /ordinary prose/);
});

test('existing block IDs are reused; duplicate or generated colliding IDs are rejected before writes', async () => {
  const source = 'A passage. ^existing\n';
  const selection = editorClipping(source, 0, 10);
  const f = fixture();
  f.source.content = source;
  const result = await f.save(selection);
  assert.equal(result.outcome, 'complete');
  assert.equal(f.source.content, source);
  assert.match(result.file.content, /#\^existing/);
  const duplicate = 'A passage. ^existing\n\nAnother. ^existing\n';
  const g = fixture();
  g.source.content = duplicate;
  await assert.rejects(g.save(editorClipping(duplicate, 0, 10)), /duplicated/);
  assert.equal(g.files.size, 0);
  assert.deepEqual(g.calls, []);
});

test('occupied names suffix without overwriting; origin is generated relative to the final destination', async () => {
  const f = fixture();
  const name = clippingName(full().text);
  f.files.set(`Notes/${name}.md`, { content: 'Personal writing' });
  const result = await f.save();
  assert.equal(result.file.path, `Notes/${name} 2.md`);
  assert.equal(f.files.get(`Notes/${name}.md`).content, 'Personal writing');
  assert.ok(f.calls.includes(`origin:Notes/${name} 2.md`));
});

test('stale source is not overwritten and no destination is created', async () => {
  const f = fixture();
  f.source.content += 'Concurrent writing.';
  const result = await f.save();
  assert.equal(result.outcome, 'uncertain');
  assert.equal(result.sourceAnchored, false);
  assert.match(f.source.content, /Concurrent writing/);
  assert.equal(f.files.size, 0);
});

test('closing completion retains the note, quotation, provenance and values without synthetic metadata', async () => {
  const f = fixture({
    complete: async (file) => {
      file.content += '\nSaved personal writing.\n';
      return false;
    },
  });
  const result = await f.save();
  assert.equal(result.outcome, 'incomplete');
  assert.match(result.file.content, /Saved personal writing/);
  assert.doesNotMatch(result.file.content, /incomplete:/);
  assert.equal(f.files.size, 1);
});

test('Automatic Note Mover identity is followed before verification and completion', async () => {
  const f = fixture({
    create: async (path, content) => ({ path: `Moved/${path.split('/').at(-1)}`, content }),
    verify: async (file) => assert.match(file.path, /^Moved\//),
    complete: async (file) => {
      assert.match(file.path, /^Moved\//);
      return true;
    },
  });
  assert.equal((await f.save()).outcome, 'complete');
});

test('anchor, retention, creation, verification, readback and completion failures preserve successful writes without retries', async () => {
  for (const phase of ['processSource', 'retainSource', 'create', 'verify', 'complete']) {
    let count = 0;
    const f = fixture({
      [phase]: async () => {
        count++;
        throw new Error(`${phase} failed`);
      },
    });
    const result = await f.save();
    assert.equal(result.outcome, 'uncertain', phase);
    assert.equal(count, 1);
    if (['verify', 'complete'].includes(phase)) assert.equal(f.files.size, 1);
    if (phase !== 'processSource') assert.match(f.source.content, /\^arbor-test/);
    assert.match(result.message, /writes were kept/);
  }
  const f = fixture({
    read: async (file) => (file === f.source ? file.content : 'Concurrent edit'),
  });
  const result = await f.save();
  assert.equal(result.outcome, 'uncertain');
  assert.equal(f.files.size, 1);
  assert.ok(!f.calls.includes('verify'));
});

test('create-then-reject uncertainty is not retried or cleaned up', async () => {
  const f = fixture({
    create: async (path, content) => {
      f.files.set(path, { path, content });
      throw new Error('Provider disconnected after write');
    },
  });
  const result = await f.save();
  assert.equal(result.outcome, 'uncertain');
  assert.equal(result.file, undefined);
  assert.equal(f.files.size, 1);
  assert.match(result.message, /Inspect/);
});

test('names remove unsafe filename characters and are bounded', () => {
  assert.equal(clippingName('/// [] #^ : * ?'), 'Clipping');
  assert.ok(clippingName('a'.repeat(200)).length <= 80);
});
