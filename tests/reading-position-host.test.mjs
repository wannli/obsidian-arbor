import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { parse, stringify } from 'yaml';
import { fakeFileclass } from './support/fileclass.mjs';

const { createReadingPosition, TFile } = await bundleTest(
  "export {createReadingPosition} from './src/reading/position-host.ts'; export {TFile} from 'obsidian';",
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

function fixture() {
  const file = new TFile('Article.md');
  let bytes =
    '---\nkind: article\nreading: stream\nextraction: complete\ncustom:\n  nested: [one, two]\n---\nUser **writing**.\r\n';
  let buffer;
  let current;
  let member = true;
  let kind = 'Input';
  let beforeProcess = () => {};
  const controller = new AbortController();
  const api = {
    version: '1.1',
    async explain() {
      return {
        fileClasses: member ? ['article'] : [],
        fields: [
          { name: 'bookmark', type: kind },
          { name: 'dog_ear', type: 'Boolean' },
        ],
      };
    },
    async listNotes() {
      return [{ path: file.path, values: { dog_ear: false } }];
    }, // deliberately stale index
  };
  current = fakeFileclass(api);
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
  const position = createReadingPosition(
    app,
    () => current,
    () => 'article',
    controller.signal,
  );
  return {
    position,
    file,
    app,
    api,
    controller,
    bytes: () => bytes,
    values: () => parse(bytes.split('---\n')[1]),
    setBytes: (value) => {
      bytes = value;
    },
    edit: (value) => {
      buffer = value;
    },
    unclassify: () => {
      member = false;
    },
    changeKind: () => {
      kind = 'Select';
    },
    disable: () => {
      current = null;
    },
    beforeProcess: (fn) => {
      beforeProcess = fn;
    },
  };
}

test('atomic bookmark writes preserve body bytes, unknown properties, state, alias, and extraction', async () => {
  const f = fixture();
  const before = f.bytes();
  await f.position.save(f.file, 'User writing', before);
  assert.deepEqual(f.values(), {
    kind: 'article',
    reading: 'stream',
    extraction: 'complete',
    custom: { nested: ['one', 'two'] },
    bookmark: 'User writing',
  });
  assert.equal(f.bytes().slice(f.bytes().indexOf('User **')), 'User **writing**.\r\n');
  await f.position.enter(f.file);
  assert.equal((await f.position.target()).path, 'Article.md'); // live bytes override stale indexed false
});

test('host handoff clears the old pointer only after saving the new one, preserving the old body and state', async () => {
  const f = fixture();
  const old = new TFile('Previous.md');
  let oldBytes = '---\nkind: article\ndog_ear: true\nreading: later\n---\nPrevious body.\n';
  const vault = { ...f.app.vault };
  f.app.vault.getAbstractFileByPath = (path) =>
    path === old.path ? old : vault.getAbstractFileByPath(path);
  f.app.vault.read = async (file) => (file === old ? oldBytes : vault.read(file));
  const order = [];
  f.app.vault.process = async (file, transform) => {
    order.push(file.path);
    if (file === old) {
      assert.equal(f.values().dog_ear, true);
      oldBytes = transform(oldBytes);
    } else await vault.process(file, transform);
  };
  f.api.listNotes = async () => [
    { path: old.path, values: {} },
    { path: f.file.path, values: {} },
  ];
  await f.position.enter(f.file);
  assert.deepEqual(order, ['Article.md', 'Previous.md']);
  assert.deepEqual(parse(oldBytes.split('---\n')[1]), { kind: 'article', reading: 'later' });
  assert.ok(oldBytes.endsWith('Previous body.\n'));
});

test('dog-ear handoff tolerates temporary Fileclass cache gaps after its own write without replaying writes', async () => {
  for (const gap of [null, { fileClasses: [] }, {}]) {
    const f = fixture();
    const explain = f.api.explain;
    const process = f.app.vault.process;
    let missing = 0;
    let writes = 0;
    f.app.vault.process = async (...args) => {
      writes++;
      await process(...args);
      missing = 2;
    };
    f.api.explain = async (...args) => (missing-- > 0 ? gap : explain(...args));
    await f.position.enter(f.file);
    assert.equal(f.values().dog_ear, true);
    assert.equal(writes, 1);
  }
});

test('persistent nonmembership still fails closed without writing', async () => {
  const f = fixture();
  const before = f.bytes();
  f.unclassify();
  await assert.rejects(f.position.enter(f.file), /no longer recognises/u);
  assert.equal(f.bytes(), before);
});

test('dependency, identity and cancellation changes during membership recovery block writes', async () => {
  for (const change of [
    (f) => f.disable(),
    (f) => f.controller.abort(),
    (f) => {
      f.file.path = 'Moved.md';
    },
    (f) => {
      f.app.vault.getAbstractFileByPath = () => null;
    },
  ]) {
    const f = fixture();
    const before = f.bytes();
    let calls = 0;
    f.api.explain = async () => {
      if (++calls === 2) change(f);
      return null;
    };
    await assert.rejects(f.position.save(f.file, 'saved passage'));
    assert.ok(calls >= 2, 'must exercise recovery before the guard rejects');
    assert.equal(f.bytes(), before);
  }
});

test('recovered membership must use fresh field kinds before saving', async () => {
  const f = fixture();
  const before = f.bytes();
  const explain = f.api.explain;
  let calls = 0;
  f.api.explain = async () => {
    if (++calls === 1) return null;
    f.changeKind();
    return explain();
  };
  await assert.rejects(f.position.save(f.file, 'saved passage'), /declare bookmark as Input/u);
  assert.equal(f.bytes(), before);
});

test('changed snapshots, replaced files, unavailable API, unsupported kinds and reclassification block writes', async () => {
  for (const change of [
    (f) => f.unclassify(),
    (f) => f.disable(),
    (f) => f.changeKind(),
    (f) => {
      f.app.vault.getAbstractFileByPath = () => new TFile(f.file.path);
    },
    (f) => f.controller.abort(),
  ]) {
    const f = fixture();
    const before = f.bytes();
    change(f);
    await assert.rejects(f.position.save(f.file, 'saved passage', before));
    assert.equal(f.bytes(), before);
  }
  const stale = fixture();
  await assert.rejects(
    stale.position.save(stale.file, 'saved passage', 'old bytes'),
    /changed after position capture/u,
  );
});

test('dirty source editors block writes before and inside atomic process; clean buffers synchronize safely', async () => {
  const f = fixture();
  const before = f.bytes();
  f.edit(before + 'unsaved');
  await assert.rejects(f.position.save(f.file, 'saved passage'), /unsaved/u);
  assert.equal(f.bytes(), before);
  f.edit(before);
  await f.position.save(f.file, 'saved passage');
  assert.equal(f.values().bookmark, 'saved passage');
  const racing = fixture();
  const original = racing.bytes();
  racing.beforeProcess(() => racing.edit(original + 'typing'));
  await assert.rejects(racing.position.save(racing.file, 'saved passage'), /changed before/u);
  assert.equal(racing.bytes(), original);
});

test('content, dependency, abort and identity races inside the process do not overwrite data', async () => {
  for (const change of [
    (f) => f.setBytes(f.bytes() + 'external writing'),
    (f) => f.disable(),
    (f) => f.controller.abort(),
    (f) => {
      f.app.vault.getAbstractFileByPath = () => null;
    },
  ]) {
    const f = fixture();
    const before = f.bytes();
    f.beforeProcess(() => change(f));
    await assert.rejects(f.position.save(f.file, 'saved passage'));
    assert.ok(f.bytes() === before || f.bytes() === before + 'external writing');
    assert.equal(f.values().bookmark, undefined);
  }
});

test('moved identities remain usable, while a provider that lies about persistence is unconfirmed', async () => {
  const f = fixture();
  f.file.path = 'Moved.md';
  await f.position.save(f.file, 'saved passage');
  assert.equal(f.values().bookmark, 'saved passage');
  const lying = fixture();
  lying.app.vault.process = async () => {};
  await assert.rejects(
    lying.position.save(lying.file, 'saved passage'),
    /confirmed after the write/u,
  );
});
