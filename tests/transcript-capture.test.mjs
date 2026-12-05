import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const { createTranscriptCapture, TFile } = await bundleTest(
  "export { createTranscriptCapture } from './src/marking/transcript-capture.ts'; export { TFile } from 'obsidian';",
  {
    obsidian: `export {TFile, parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)}; export class Modal { constructor() { this.contentEl = { empty() {} }; } setTitle() {} open() {} close() {} } export class Setting { constructor() {} }`,
  },
);

const original = '---\ntitle: Lecture\nkind: article\n---\n\n**0:31** · A **useful** thought.\n';
const quote = '0:31 · A useful thought.';
const sourcePath = 'Lecture.md';

function fixture({ dirty = false, schema = true, rejectCreate = false, stale = false } = {}) {
  const source = new TFile(sourcePath);
  source.extension = 'md';
  let bytes = original;
  let writes = 0;
  const files = new Map([[sourcePath, source]]);
  const editors = dirty ? [{ getValue: () => 'unsaved transcript' }] : [];
  const values = new Map();
  const classes = new Map([[sourcePath, 'article']]);
  let creates = 0;
  const api = {
    version: '1.1',
    async getSchema(name) {
      return schema && name === 'clipping' ? { name, fields: [] } : null;
    },
    async explain(path) {
      return { fileClasses: [classes.get(path)].filter(Boolean) };
    },
    async getFields() {
      return [];
    },
    async getValue(path, name) {
      return values.get(`${path}:${name}`);
    },
    async allowedValues() {
      return [];
    },
    async fileCandidates() {
      return [];
    },
    async setValue(path, name, value) {
      values.set(`${path}:${name}`, value);
      return { ok: true };
    },
  };
  if (!schema) delete api.getSchema;
  const plugin = {
    settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' },
    api,
    app: {
      workspace: {
        iterateAllLeaves(cb) {
          for (const editor of editors)
            cb({
              view: {
                file: source,
                editor,
                getViewType: () => 'markdown',
                getMode: () => 'source',
              },
            });
        },
      },
      vault: {
        getAbstractFileByPath(path) {
          return files.get(path) ?? (path === 'Clippings' ? folder : null);
        },
        async read(file) {
          return file === source ? bytes : file.content;
        },
        async process(file, update) {
          writes++;
          bytes = update(bytes);
          if (stale) bytes += '\nconcurrent';
        },
        async create(path, content) {
          creates++;
          if (rejectCreate) throw new Error('destination rejected');
          const file = new TFile(path);
          file.extension = 'md';
          file.content = content;
          files.set(path, file);
          classes.set(path, 'clipping');
          return file;
        },
      },
      fileManager: {
        getNewFileParent() {
          return folder;
        },
        generateMarkdownLink(_file, _dest, subpath) {
          return `[[Lecture${subpath}]]`;
        },
      },
      metadataCache: {
        getFirstLinkpathDest(path) {
          return path === 'Lecture' ? source : null;
        },
      },
    },
  };
  const folder = { path: 'Clippings' };
  const controller = new AbortController();
  const capture = createTranscriptCapture(
    plugin,
    () => plugin,
    () => 'clipping',
    () => 'article',
    async () => {},
    controller.signal,
  );
  const run = (snapshot = original) =>
    capture(source, snapshot, [{ index: 0, from: 0, to: quote.length }], {
      label: '0:31',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=31',
    });
  return {
    run,
    source,
    files,
    controller,
    original: () => bytes,
    writes: () => writes,
    creates: () => creates,
  };
}

test('saves formatted transcript quote with native origin and timestamp as ordinary Markdown', async () => {
  const f = fixture();
  const result = await f.run();
  assert.match(f.original(), /\*\*0:31\*\* · A \*\*useful\*\* thought\. \^arbor-[a-z0-9]+/);
  assert.equal(f.original().replace(/ \^arbor-[a-z0-9]+(?=\n)/, ''), original);
  assert.equal(f.writes(), 1);
  assert.match(result.message, /Clipping saved/);
  const clipping = [...f.files.values()].find((file) => file !== f.source);
  assert.match(clipping.content, /origin: "\[\[Lecture#\^arbor-/);
  assert.match(clipping.content, /> \*\*0:31\*\* · A \*\*useful\*\* thought\./);
  assert.match(
    clipping.content,
    /> \[0:31\]\(https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&t=31\)/,
  );
  assert.doesNotMatch(clipping.content, /highlight|marking|<mark/i);
});

test('refuses stale snapshots, missing field provider, and dirty source editors before writes', async () => {
  for (const options of [{ stale: true }, { schema: false }, { dirty: true }]) {
    const f = fixture(options);
    await assert.rejects(f.run(options.stale ? original + ' changed' : original));
    assert.equal(f.writes(), 0);
    assert.equal(f.creates(), 0);
  }
});

test('a rejected destination create is not blindly retried', async () => {
  const f = fixture({ rejectCreate: true });
  await assert.rejects(f.run(), /uncertain|destination rejected/i);
  await assert.rejects(f.run(), /already attempted/i);
  assert.equal(f.creates(), 1);
});
