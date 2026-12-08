import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from 'yaml';
import { bundleTest } from './support/bundle.mjs';
import { fakeFileclass } from './support/fileclass.mjs';

const { createWatchStore, TFile } = await bundleTest(
  "export {createWatchStore} from './src/watch/store.ts'; export {TFile} from 'obsidian';",
  {
    external: ['file:*'],
    obsidian: `
      export {parse as parseYaml, stringify as stringifyYaml} from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
      export {TFile} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
      export function getFrontMatterInfo(text) {
        const match = text.match(/^---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/);
        return {exists: !!match, frontmatter: match?.[1] ?? '', contentStart: match?.[0].length ?? 0};
      }
    `,
  },
);

function fixture({ playback = 'Number', bookmark = 'Input', titleKind = 'Input' } = {}) {
  const file = new TFile('Video.md');
  let bytes =
    '---\nkind: article\n# keep this note about playback\nplayback_seconds: 0\nbookmark: old\ncustom: yes\n---\nBody\r\n';
  let buffer;
  let member = true;
  let articleClass = 'article';
  let beforeProcess = () => {};
  const controller = new AbortController();
  const api = {
    version: '1.1',
    async explain() {
      return {
        fileClasses: member ? ['article'] : [],
        fields: [
          ...(playback === null ? [] : [{ name: 'playback_seconds', type: playback }]),
          ...(bookmark === null ? [] : [{ name: 'bookmark', type: bookmark }]),
          ...(titleKind === null ? [] : [{ name: 'title', type: titleKind }]),
        ],
      };
    },
  };
  let plugin = fakeFileclass(api);
  const app = {
    workspace: {
      iterateAllLeaves(callback) {
        if (buffer !== undefined)
          callback({
            view: {
              file,
              getViewType: () => 'markdown',
              getMode: () => 'source',
              editor: { getValue: () => buffer },
            },
          });
      },
    },
    vault: {
      getAbstractFileByPath: (path) => (path === file.path ? file : null),
      read: async () => bytes,
      async process(_file, transform) {
        beforeProcess();
        bytes = transform(bytes);
        if (buffer !== undefined) buffer = bytes;
      },
    },
  };
  const store = createWatchStore(
    app,
    () => plugin,
    () => articleClass,
    controller.signal,
  );
  return {
    store,
    file,
    app,
    controller,
    bytes: () => bytes,
    values: () => parse(bytes.split('---\n')[1]),
    setBytes: (x) => (bytes = x),
    edit: (x) => (buffer = x),
    process: (fn) => (beforeProcess = fn),
    setPlugin: (x) => (plugin = x),
    plugin: () => plugin,
    setArticleClass: (x) => (articleClass = x),
    unclassify: () => (member = false),
  };
}

test('transcript append preserves every original byte and needs no playback declaration', async () => {
  const f = fixture({ playback: null });
  const original =
    '\uFEFF---\r\nkind: article # keep\r\nurl: https://youtu.be/M7lc1UVf-VE\r\ntitle: "Human title"\r\ncustom: [one, two]\r\n---\r\nHuman writing without a final newline';
  f.setBytes(original);
  const saved = await f.store.appendTranscript(
    f.file,
    original,
    'M7lc1UVf-VE',
    '**0:00** Hello world.',
  );
  assert.equal(saved, original + '\r\n\r\n## Transcript\r\n\r\n**0:00** Hello world.\r\n');
  assert.equal(f.bytes(), saved);
});

function transcriptFixture(options) {
  const f = fixture(options);
  f.setBytes('---\nkind: article\nurl: https://youtu.be/M7lc1UVf-VE\n---\nHuman writing\n');
  return f;
}

for (const [name, properties, videoId] of [
  ['another video', 'kind: article\nurl: https://youtu.be/abcdefghijk', 'M7lc1UVf-VE'],
  ['a playlist', 'kind: article\nurl: https://youtube.com/playlist?list=PL123', 'M7lc1UVf-VE'],
  ['no source', 'kind: article', 'M7lc1UVf-VE'],
  [
    'non-YouTube url takes precedence',
    'kind: article\nurl: https://example.com\nsource: https://youtu.be/M7lc1UVf-VE',
    'M7lc1UVf-VE',
  ],
  ['short video ID', 'kind: article\nurl: https://youtu.be/M7lc1UVf-VE', 'short'],
  ['nonmember saved binding', 'kind: clipping\nurl: https://youtu.be/M7lc1UVf-VE', 'M7lc1UVf-VE'],
  ['missing binding', 'url: https://youtu.be/M7lc1UVf-VE', 'M7lc1UVf-VE'],
  [
    'duplicate YAML',
    'kind: article\nurl: https://youtu.be/M7lc1UVf-VE\nurl: https://youtu.be/M7lc1UVf-VE',
    'M7lc1UVf-VE',
  ],
]) {
  test(`transcript append refuses ${name} without changing source`, async () => {
    const f = fixture();
    const before = `---\n${properties}\n---\nHuman writing\n`;
    f.setBytes(before);
    await assert.rejects(f.store.appendTranscript(f.file, before, videoId, '**0:00** Hello.'));
    assert.equal(f.bytes(), before);
  });
}

test('transcript append accepts legacy source and configured array membership without altering metadata', async () => {
  const f = fixture({ playback: null });
  const before =
    '---\nkind: [article, custom]\nurl: ""\nsource: https://youtu.be/M7lc1UVf-VE\nplayback_seconds: broken\n---\nHuman notes\n';
  f.setBytes(before);
  const saved = await f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '**0:00** Hello.');
  assert.ok(saved.startsWith(before));
});

for (const body of [
  '## Transcript\n\nHuman transcript',
  '### TRANSCRIPT ###\r\n\r\nHuman transcript',
  'Transcript\n----------\n\nHuman transcript',
  '## **Transcript**\n\nHuman transcript',
  '## Transcript: English\n\nHuman transcript',
  '> ## Transcript\n> Existing caption text.',
  '- A quotation:\n\n  ## Transcript\n\n  Existing caption text.',
  '**0:12** Existing caption text.',
  '0:12 Existing caption text.',
  '[0:12] Existing caption text.',
  '> **0:12** Existing caption text.',
  '[0:12](https://youtu.be/M7lc1UVf-VE?t=12) Existing caption text.',
]) {
  test(`transcript append refuses existing transcript: ${body.split('\n')[0]}`, async () => {
    const f = transcriptFixture();
    const before = f.bytes() + '\n' + body;
    f.setBytes(before);
    await assert.rejects(
      f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '**0:00** New.'),
      /already.*transcript|transcript.*already/iu,
    );
    assert.equal(f.bytes(), before);
  });
}

for (const markdown of [
  '',
  ' \n ',
  null,
  'x'.repeat(1024 * 1024 + 1),
  'é'.repeat(600_000),
  '**0:00** bad\u0000text',
  '```dataviewjs\nalert(1)\n```',
  '~~~dataview\nLIST\n~~~',
  '    active indented code',
  '**0:00** ![[Private note]]',
  '**0:00** [[Private note]]',
  '**0:00** <script>alert(1)</script>',
  '**0:00** ![image](https://evil.test/image)',
  '**0:00** [link](javascript:alert(1))',
  '## Another section',
]) {
  test(`transcript append refuses unsafe/malformed markdown: ${String(markdown).slice(0, 40)}`, async () => {
    const f = transcriptFixture();
    const before = f.bytes();
    await assert.rejects(
      f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', markdown),
      /transcript|markdown/iu,
    );
    assert.equal(f.bytes(), before);
  });
}

test('transcript append accepts escaped caption literals and is duplicate-safe on a fresh snapshot', async () => {
  const f = transcriptFixture();
  const caption = '**0:00** Literal \\[[note\\]\\] and \\<script\\> and \\`code\\`.';
  const saved = await f.store.appendTranscript(f.file, f.bytes(), 'M7lc1UVf-VE', caption);
  assert.ok(saved.endsWith(caption + '\n'));
  await assert.rejects(
    f.store.appendTranscript(f.file, saved, 'M7lc1UVf-VE', caption),
    /already.*transcript|transcript.*already/iu,
  );
  assert.equal(f.bytes(), saved);
});

test('transcript append accepts the literal numeric-entity caption parser output', async () => {
  const f = transcriptFixture();
  const caption = '0:12 · Hello &#91;&#91;note&#93;&#93; &#60;script&#62; &#96;&#96;&#96;dataview.';
  const saved = await f.store.appendTranscript(f.file, f.bytes(), 'M7lc1UVf-VE', caption);
  assert.ok(saved.endsWith(caption + '\n'));
});

for (const body of ['```dataviewjs\n// Unclosed human code', '<!-- Unclosed human comment']) {
  test(`transcript append cannot become part of an unclosed source block: ${body.slice(0, 20)}`, async () => {
    const f = transcriptFixture();
    const before = f.bytes() + body;
    f.setBytes(before);
    await assert.rejects(
      f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '0:12 · Hello.'),
      /block|section/iu,
    );
    assert.equal(f.bytes(), before);
  });
}

test('transcript append refuses dirty editors and stale snapshots without touching human edits', async () => {
  const dirty = transcriptFixture();
  const original = dirty.bytes();
  dirty.edit(original + 'typing');
  await assert.rejects(
    dirty.store.appendTranscript(dirty.file, original, 'M7lc1UVf-VE', '**0:00** New.'),
    /unsaved/u,
  );
  assert.equal(dirty.bytes(), original);
  const stale = transcriptFixture();
  const snapshot = stale.bytes();
  stale.setBytes(snapshot + 'external edits');
  await assert.rejects(
    stale.store.appendTranscript(stale.file, snapshot, 'M7lc1UVf-VE', '**0:00** New.'),
    /changed/u,
  );
  assert.equal(stale.bytes(), snapshot + 'external edits');
});

for (const [name, mutate] of [
  ['body', (f) => f.setBytes(f.bytes() + 'human edit')],
  ['source', (f) => f.setBytes(f.bytes().replace('M7lc1UVf-VE', 'abcdefghijk'))],
  ['binding', (f) => f.setBytes(f.bytes().replace('kind: article', 'kind: clipping'))],
  ['dirty editor', (f) => f.edit(f.bytes() + 'typing')],
  [
    'deleted file',
    (f) => {
      f.app.vault.getAbstractFileByPath = () => null;
    },
  ],
  [
    'replaced file',
    (f) => {
      f.app.vault.getAbstractFileByPath = () => new TFile(f.file.path);
    },
  ],
  [
    'renamed file',
    (f) => {
      f.file.path = 'Renamed.md';
    },
  ],
  ['plugin identity', (f) => f.setPlugin(fakeFileclass({ ...f.plugin().api }))],
  [
    'class folder',
    (f) => {
      f.plugin().settings.classFilesPath = 'Other';
    },
  ],
  [
    'binding alias',
    (f) => {
      f.plugin().settings.fileClassAlias = 'other';
    },
  ],
  [
    'API version',
    (f) => {
      f.plugin().api.version = '1.2';
    },
  ],
  [
    'API method',
    (f) => {
      f.plugin().api.explain = async () => null;
    },
  ],
  ['article role', (f) => f.setArticleClass('other')],
  ['cancelled session', (f) => f.controller.abort()],
]) {
  test(`transcript append blocks a ${name} race inside CAS`, async () => {
    const f = transcriptFixture();
    const before = f.bytes();
    let raced;
    f.process(() => {
      mutate(f);
      raced = f.bytes();
    });
    await assert.rejects(f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '**0:00** New.'));
    assert.equal(f.bytes(), raced);
    assert.ok(!f.bytes().includes('## Transcript'));
  });
}

test('read after a transcript append waits through Fileclass reindexing without repeating the mutation', async () => {
  const f = transcriptFixture();
  const explain = f.plugin().api.explain;
  const process = f.app.vault.process;
  let reindexing = false;
  let inspections = 0;
  let writes = 0;
  f.plugin().api.explain = async (...args) => {
    if (reindexing) {
      inspections++;
      if (inspections === 1) return null;
      if (inspections === 2) return { fileClasses: [], fields: [] };
      if (inspections === 3) return { fileClasses: undefined, fields: [] };
    }
    return explain(...args);
  };
  f.app.vault.process = async (...args) => {
    writes++;
    await process(...args);
    reindexing = true;
  };
  const original = f.bytes();
  const saved = await f.store.appendTranscript(f.file, original, 'M7lc1UVf-VE', '0:12 · Caption.');
  const result = await f.store.read(f.file);
  assert.equal(result.snapshot, saved);
  assert.equal(result.playbackSupported, true);
  assert.ok(result.snapshot.startsWith(original));
  assert.ok(result.snapshot.endsWith('## Transcript\n\n0:12 · Caption.\n'));
  assert.equal(writes, 1);
});

for (const [name, negative] of [
  ['nonmember', { fileClasses: [], fields: [] }],
  ['unknown', { fileClasses: undefined, fields: [] }],
  ['null', null],
]) {
  test(
    `permanent ${name} membership fails within the readiness bound without writing`,
    { timeout: 3000 },
    async () => {
      const f = transcriptFixture();
      const before = f.bytes();
      let inspections = 0;
      let writes = 0;
      f.plugin().api.explain = async () => {
        inspections++;
        return negative;
      };
      f.app.vault.process = async () => {
        writes++;
      };
      const start = performance.now();
      await assert.rejects(f.store.read(f.file), /no longer recognises|timed out/u);
      assert.ok(performance.now() - start < 2500);
      assert.ok(inspections > 1 && inspections <= 25);
      assert.equal(writes, 0);
      assert.equal(f.bytes(), before);
    },
  );
}

for (const [name, mutate] of [
  [
    'deleted file',
    (f) => {
      f.app.vault.getAbstractFileByPath = () => null;
    },
  ],
  [
    'replaced file',
    (f) => {
      f.app.vault.getAbstractFileByPath = () => new TFile(f.file.path);
    },
  ],
  [
    'renamed file',
    (f) => {
      f.file.path = 'Moved.md';
    },
  ],
  ['plugin identity', (f) => f.setPlugin(fakeFileclass({ ...f.plugin().api }))],
  [
    'binding alias',
    (f) => {
      f.plugin().settings.fileClassAlias = 'other';
    },
  ],
  [
    'class folder',
    (f) => {
      f.plugin().settings.classFilesPath = 'Other';
    },
  ],
  ['article role', (f) => f.setArticleClass('other')],
  ['cancellation', (f) => f.controller.abort()],
]) {
  test(`readiness wait blocks ${name} changes without writing`, async () => {
    const f = transcriptFixture();
    const before = f.bytes();
    let inspections = 0;
    let writes = 0;
    f.plugin().api.explain = async () => {
      if (++inspections === 2) mutate(f);
      return { fileClasses: [], fields: [] };
    };
    f.app.vault.process = async () => {
      writes++;
    };
    await assert.rejects(f.store.read(f.file));
    assert.equal(inspections, 2);
    assert.equal(writes, 0);
    assert.equal(f.bytes(), before);
  });
}

for (const [name, mutate] of [
  ['binding', (bytes) => bytes.replace('kind: article', 'kind: clipping')],
  ['source', (bytes) => bytes.replace('M7lc1UVf-VE', 'abcdefghijk')],
]) {
  test(`saved ${name} changes during readiness cannot authorize a transcript append`, async () => {
    const f = transcriptFixture();
    const before = f.bytes();
    const explain = f.plugin().api.explain;
    let inspections = 0;
    let writes = 0;
    f.plugin().api.explain = async (...args) => {
      inspections++;
      if (inspections === 1) return null;
      if (inspections === 2) f.setBytes(mutate(before));
      // Even a stale positive cache entry cannot bypass the exact source CAS.
      return explain(...args);
    };
    f.app.vault.process = async () => {
      writes++;
    };
    await assert.rejects(
      f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '0:12 · Caption.'),
      /changed/u,
    );
    assert.equal(writes, 0);
    assert.equal(f.bytes(), mutate(before));
  });
}

test('recovered membership uses final fresh fields for playback support and required write guards', async () => {
  for (const operation of ['read', 'save']) {
    const f = fixture();
    const before = f.bytes();
    let inspections = 0;
    f.plugin().api.explain = async () => {
      inspections++;
      if (inspections === 1) return null;
      return {
        fileClasses: ['article'],
        fields: [{ name: 'playback_seconds', type: inspections === 2 ? 'Number' : 'Input' }],
      };
    };
    if (operation === 'read') assert.equal((await f.store.read(f.file)).playbackSupported, false);
    else
      await assert.rejects(
        f.store.save(f.file, before, { playback_seconds: 5 }),
        /playback_seconds.*Number/u,
      );
    assert.equal(inspections, 3);
    assert.equal(f.bytes(), before);
  }
});

test('recovered membership still rejects a final fresh negative explanation', async () => {
  const f = fixture();
  let inspections = 0;
  f.plugin().api.explain = async () =>
    ++inspections === 2 ? { fileClasses: ['article'], fields: [] } : null;
  await assert.rejects(f.store.read(f.file), /no longer recognises/u);
  assert.equal(inspections, 3);
});

test('transcript append rechecks authoritative membership before CAS', async () => {
  const f = transcriptFixture();
  const read = f.app.vault.read;
  f.app.vault.read = async () => {
    const bytes = await read();
    f.unclassify();
    return bytes;
  };
  const before = f.bytes();
  await assert.rejects(
    f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '**0:00** New.'),
    /no longer recognises/u,
  );
  assert.equal(f.bytes(), before);
});

test('transcript append verifies readback, never retries a write that threw after saving', async () => {
  const f = transcriptFixture();
  const process = f.app.vault.process;
  let attempts = 0;
  f.app.vault.process = async (...args) => {
    attempts++;
    await process(...args);
    throw new Error('host lost write acknowledgement');
  };
  await assert.rejects(
    f.store.appendTranscript(f.file, f.bytes(), 'M7lc1UVf-VE', '**0:00** New.'),
    /uncertain.*[Ii]nspect|[Ii]nspect.*retry/u,
  );
  assert.equal(attempts, 1);
  assert.ok(f.bytes().endsWith('## Transcript\n\n**0:00** New.\n'));
  const saved = f.bytes();
  await assert.rejects(
    f.store.appendTranscript(f.file, saved, 'M7lc1UVf-VE', '**0:00** New.'),
    /already.*transcript/u,
  );
  assert.equal(attempts, 1);
});

for (const outcome of ['readback mismatch', 'readback failure', 'editor divergence']) {
  test(`transcript append does not retry uncertain ${outcome}`, async () => {
    const f = transcriptFixture();
    const process = f.app.vault.process;
    let attempts = 0;
    f.app.vault.process = async (...args) => {
      attempts++;
      await process(...args);
      if (outcome === 'readback mismatch') f.setBytes(f.bytes() + 'concurrent writing');
      if (outcome === 'readback failure')
        f.app.vault.read = async () => {
          throw new Error('disk unavailable');
        };
      if (outcome === 'editor divergence') f.edit(f.bytes() + 'typing');
    };
    await assert.rejects(
      f.store.appendTranscript(f.file, f.bytes(), 'M7lc1UVf-VE', '**0:00** New.'),
    );
    assert.equal(attempts, 1);
    assert.equal((f.bytes().match(/## Transcript/gu) ?? []).length, 1);
    if (outcome === 'readback mismatch') assert.ok(f.bytes().endsWith('concurrent writing'));
  });
}

test('transcript append permits matching source editors and concurrent appends cannot duplicate a section', async () => {
  const f = transcriptFixture();
  const before = f.bytes();
  f.edit(before);
  const results = await Promise.allSettled([
    f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '**0:00** First.'),
    f.store.appendTranscript(f.file, before, 'M7lc1UVf-VE', '**0:00** Second.'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal((f.bytes().match(/## Transcript/gu) ?? []).length, 1);
  assert.ok(f.bytes().startsWith(before));
});

for (const [playback, supported] of [
  [null, false],
  ['Input', false],
  ['Number', true],
]) {
  test(`read exposes playbackSupported=${supported} for declaration ${playback} from one authoritative inspection`, async () => {
    const f = fixture({ playback });
    const before = f.bytes();
    const explain = f.plugin().api.explain;
    let inspections = 0;
    f.plugin().api.explain = async (...args) => {
      inspections++;
      assert.equal(inspections, 1, 'read must not repeat the authoritative explanation');
      return explain(...args);
    };
    assert.deepEqual(await f.store.read(f.file), {
      snapshot: before,
      seconds: 0,
      bookmark: 'old',
      playbackSupported: supported,
    });
    assert.equal(inspections, 1);
    assert.equal(f.bytes(), before);
  });
}

for (const playback of [null, 'Input']) {
  test(`unsupported playback declaration ${playback} blocks only progress writes, without upgrading metadata or schema`, async () => {
    const f = transcriptFixture({ playback });
    const snapshot = await f.store.read(f.file);
    assert.equal(snapshot.playbackSupported, false);
    const schema = await f.plugin().api.explain(f.file.path);
    await assert.rejects(
      f.store.save(f.file, snapshot.snapshot, { playback_seconds: 5 }),
      /playback_seconds.*Number/u,
    );
    assert.equal(f.bytes(), snapshot.snapshot);
    const bookmarked = await f.store.save(f.file, snapshot.snapshot, {
      bookmark: 'Human quotation',
    });
    assert.equal((await f.store.read(f.file)).bookmark, 'Human quotation');
    assert.equal((await f.store.read(f.file)).playbackSupported, false);
    const appended = await f.store.appendTranscript(
      f.file,
      bookmarked,
      'M7lc1UVf-VE',
      '0:12 · Caption.',
    );
    assert.equal(appended, bookmarked + '\n## Transcript\n\n0:12 · Caption.\n');
    assert.equal((await f.store.read(f.file)).seconds, undefined);
    assert.equal((await f.store.read(f.file)).playbackSupported, false);
    assert.equal('playback_seconds' in f.values(), false);
    assert.deepEqual(await f.plugin().api.explain(f.file.path), schema);
  });
}

for (const playback of [null, 'Input', 'Number']) {
  test(`read still rejects malformed saved playback with declaration ${playback}`, async () => {
    const f = fixture({ playback });
    const before = '---\nkind: article\nplayback_seconds: nope\n---\nHuman writing\n';
    f.setBytes(before);
    await assert.rejects(f.store.read(f.file), /Saved playback_seconds.*finite number/u);
    assert.equal(f.bytes(), before);
  });
}

test('read capability is observational and cannot authorize a later save after schema support disappears', async () => {
  const f = fixture();
  const snapshot = await f.store.read(f.file);
  assert.equal(snapshot.playbackSupported, true);
  f.plugin().api.explain = async () => ({ fileClasses: ['article'], fields: [] });
  await assert.rejects(
    f.store.save(f.file, snapshot.snapshot, { playback_seconds: 5 }),
    /playback_seconds.*Number/u,
  );
  assert.equal(f.bytes(), snapshot.snapshot);
});

test('watch progress save merges only cache-metadata drift into the latest note', async () => {
  const f = fixture();
  const snapshot = f.bytes();
  const current = snapshot.replace(
    'custom: yes',
    'custom: yes\nvideo_cache_status: downloading\nvideo_cache_error: "Temporary failure."',
  );
  f.setBytes(current);
  const saved = await f.store.save(f.file, snapshot, { playback_seconds: 22 });
  const properties = parse(saved.split('---\n')[1]);
  assert.equal(properties.playback_seconds, 22);
  assert.equal(properties.video_cache_status, 'downloading');
  assert.equal(properties.video_cache_error, 'Temporary failure.');
  assert.ok(saved.endsWith('Body\r\n'));
});

test('progress writes reject cache metadata mixed with any foreign note or binding change', async () => {
  for (const changed of [
    (snapshot) => snapshot.replace('Body', 'Changed body'),
    (snapshot) => snapshot.replace('kind: article', 'kind: clipping'),
    (snapshot) => snapshot.replace('custom: yes', 'custom: no'),
  ]) {
    const f = fixture();
    const snapshot = f.bytes();
    f.setBytes(
      changed(snapshot).replace('bookmark: old', 'bookmark: old\nvideo_cache_status: cached'),
    );
    await assert.rejects(
      f.store.save(f.file, snapshot, { playback_seconds: 22 }),
      /changed after watch progress/u,
    );
  }
});

test('transcript append merges cache-only frontmatter drift without rewriting cache metadata', async () => {
  const f = transcriptFixture();
  const snapshot = f.bytes();
  const current = snapshot.replace(
    'kind: article',
    'kind: article\nvideo_cache_status: failed\nvideo_cache_error: "Temporary tool failure."',
  );
  f.setBytes(current);
  const saved = await f.store.appendTranscript(
    f.file,
    snapshot,
    'M7lc1UVf-VE',
    '**0:00** New caption.',
  );
  assert.ok(saved.startsWith(current));
  assert.equal(parse(saved.split('---\n')[1]).video_cache_status, 'failed');
  assert.equal(parse(saved.split('---\n')[1]).video_cache_error, 'Temporary tool failure.');
});

test('transcript append rejects cache metadata mixed with body, binding or unrelated frontmatter edits', async () => {
  for (const changed of [
    (snapshot) => snapshot.replace('Human writing', 'Changed human writing'),
    (snapshot) => snapshot.replace('kind: article', 'kind: clipping'),
    (snapshot) =>
      snapshot.replace(
        'url: https://youtu.be/M7lc1UVf-VE',
        'url: https://youtu.be/M7lc1UVf-VE\ncustom: changed',
      ),
  ]) {
    const f = transcriptFixture();
    const snapshot = f.bytes();
    const foreign = changed(snapshot).replace('---\n', '---\nvideo_cache_status: cached\n');
    f.setBytes(foreign);
    await assert.rejects(
      f.store.appendTranscript(f.file, snapshot, 'M7lc1UVf-VE', '**0:00** New caption.'),
      /changed after transcript capture/u,
    );
    assert.equal(f.bytes(), foreign);
  }
});

test('read permits missing playback, preserves zero, and save changes only requested fields and preserves body', async () => {
  const f = fixture();
  assert.equal((await f.store.read(f.file)).seconds, 0);
  const before = f.bytes();
  const next = await f.store.save(f.file, before, { playback_seconds: 12.9 });
  assert.equal(parse(next.split('---\n')[1]).playback_seconds, 12);
  assert.equal(parse(next.split('---\n')[1]).bookmark, 'old');
  assert.equal(parse(next.split('---\n')[1]).custom, 'yes');
  assert.match(next, /# keep this note about playback/u);
  assert.ok(next.endsWith('Body\r\n'));
  const missing = fixture();
  missing.setBytes('---\nkind: article\n---\nVideo\n');
  assert.equal((await missing.store.read(missing.file)).seconds, undefined);
});

test('reads and saves refuse dirty source editors', async () => {
  const dirty = fixture();
  dirty.edit(dirty.bytes() + 'typing');
  await assert.rejects(dirty.store.read(dirty.file), /unsaved/u);
});

test('save refuses dirty editors, stale snapshots, invalid values and unsupported declarations', async () => {
  const dirty = fixture();
  const original = dirty.bytes();
  dirty.edit(original + 'typing');
  await assert.rejects(dirty.store.save(dirty.file, original, { playback_seconds: 2 }), /unsaved/u);
  const stale = fixture();
  await assert.rejects(stale.store.save(stale.file, 'stale', { playback_seconds: 2 }), /changed/u);
  await assert.rejects(
    fixture().store.save(fixture().file, '', { playback_seconds: -1 }),
    /Invalid/u,
  );
  const noField = fixture({ playback: null });
  await assert.rejects(
    noField.store.save(noField.file, noField.bytes(), { playback_seconds: 3 }),
    /playback_seconds.*Number/u,
  );
  const wrongKind = fixture({ playback: 'Input' });
  await assert.rejects(
    wrongKind.store.save(wrongKind.file, wrongKind.bytes(), { playback_seconds: 3 }),
    /playback_seconds.*Number/u,
  );
});

test('title saves require a bounded meaningful title and preserve playback, bookmark and body', async () => {
  const f = fixture();
  const snapshot = f.bytes();
  const next = await f.store.save(f.file, snapshot, { title: 'A meaningful title' });
  assert.equal(parse(next.split('---\n')[1]).title, 'A meaningful title');
  assert.equal(parse(next.split('---\n')[1]).playback_seconds, 0);
  assert.equal(parse(next.split('---\n')[1]).bookmark, 'old');
  assert.ok(next.endsWith('Body\r\n'));
  for (const title of ['', '  ', 'x'.repeat(513)])
    await assert.rejects(f.store.save(f.file, f.bytes(), { title }), /title.*512|Invalid title/u);
  const missing = fixture({ titleKind: null });
  await assert.rejects(
    missing.store.save(missing.file, missing.bytes(), { title: 'Meaningful' }),
    /title as Input/u,
  );
  const wrongKind = fixture({ titleKind: 'Number' });
  await assert.rejects(
    wrongKind.store.save(wrongKind.file, wrongKind.bytes(), { title: 'Meaningful' }),
    /title as Input/u,
  );
});

test('read rejects malformed saved values; writes fail closed on races and unavailable identity', async () => {
  const invalid = fixture();
  invalid.setBytes('---\nkind: article\nplayback_seconds: nope\n---\n');
  await assert.rejects(invalid.store.read(invalid.file), /playback_seconds/u);
  const race = fixture();
  const original = race.bytes();
  race.process(() => race.setBytes(original + 'external'));
  await assert.rejects(race.store.save(race.file, original, { playback_seconds: 3 }));
  assert.ok(race.bytes().endsWith('external'));
  const gone = fixture();
  gone.unclassify();
  await assert.rejects(gone.store.read(gone.file));
});
