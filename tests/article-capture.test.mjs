import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const window = new JSDOM('', { url: 'https://example.org/' }).window;
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
const { captureNewArticle } = await import('../src/article-capture.ts');
const url = 'https://example.org/article';
const get = async () => ({ status: 200, headers: { 'content-type': 'text/html' },
  text: `<title>A useful article</title><article><h1>A useful article</h1><p>${'International law helps people cooperate across borders. '.repeat(7)}</p></article>` });
function fixture() {
  const root = { path: '' };
  const files = new Map([['', root]]);
  const app = {
    fileManager: { getNewFileParent(source, name) {
      assert.equal(source, 'Earlier.md');
      assert.equal(name, 'New article.md');
      return root;
    } },
    workspace: { getActiveFile: () => ({ path: 'Earlier.md' }), iterateAllLeaves() {} },
    vault: {
      getAbstractFileByPath: (path) => files.get(path),
      async create(path, content) {
        if (files.has(path)) throw new Error('Occupied');
        const file = { path, extension: 'md', content };
        files.set(path, file);
        return file;
      },
      async read(file) { return file.content; },
      async process(file, update) { file.content = update(file.content); return file.content; },
    },
  };
  return { app, files };
}
const input = { url, filename: 'New article', bindingProperty: 'kind', articleClass: 'article' };
const verify = async () => {};

test('native capture creates only one new placeholder then saves extracted body and complete status', async () => {
  const { app, files } = fixture();
  const { file, result } = await captureNewArticle(app, input, get, verify);
  assert.equal(file.path, 'New article.md');
  assert.equal(result.outcome, 'complete');
  assert.match(file.content, /kind: article\nurl: https:\/\/example.org\/article\nreading: inbox\nextraction: complete\n/);
  assert.match(file.content, /International law/);
  assert.equal(files.size, 2);
  await assert.rejects(captureNewArticle(app, input, get, verify), /occupied/);
  assert.equal(files.size, 2);
});

test('capture binds the configured article role without changing reading state', async () => {
  const { app } = fixture();
  const { file, result } = await captureNewArticle(app, { ...input, articleClass: 'essay' }, get, verify);
  assert.equal(result.outcome, 'complete');
  assert.match(file.content, /kind: essay\n/);
  assert.match(file.content, /reading: inbox\n/);
});

test('a moved file retains its identity during extraction', async () => {
  const { app, files } = fixture();
  const result = await captureNewArticle(app, input, async () => {
    const file = files.get('New article.md');
    files.delete(file.path);
    file.path = 'Moved/New article.md';
    files.set(file.path, file);
    return get();
  }, verify);
  assert.equal(result.file.path, 'Moved/New article.md');
  assert.equal(result.result.outcome, 'complete');
});

test('source-editor opening during retrieval blocks writes and keeps pending placeholder', async () => {
  const { app, files } = fixture();
  let sourceView;
  app.workspace.iterateAllLeaves = (callback) => { if (sourceView) callback({ view: sourceView }); };
  const { file, result } = await captureNewArticle(app, input, async () => {
    sourceView = { getViewType: () => 'markdown', getMode: () => 'source', file: files.get('New article.md') };
    return get();
  }, verify);
  assert.equal(result.outcome, 'conflict');
  assert.match(file.content, /extraction: pending/);
  assert.doesNotMatch(file.content, /International law/);
});

test('unrecognised Fileclass binding keeps a pending note without fetching', async () => {
  const { app, files } = fixture();
  let fetched = false;
  await assert.rejects(captureNewArticle(app, input, async () => { fetched = true; return get(); },
    async () => { throw new Error('not recognized'); }), /Created New article.md.*no extraction ran/);
  assert.equal(fetched, false);
  assert.match(files.get('New article.md').content, /extraction: pending/);
});

test('invalid filename and alias are rejected before creating anything', async () => {
  const { app, files } = fixture();
  for (const filename of ['../private', 'sub/name', '.hidden', 'New article.md'])
    await assert.rejects(captureNewArticle(app, { ...input, filename }, get, verify), /note name/);
  await assert.rejects(captureNewArticle(app, { ...input, bindingProperty: 'reading' }, get, verify), /conflicts/);
  assert.equal(files.size, 1);
});
