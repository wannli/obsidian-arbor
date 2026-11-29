import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from 'yaml';
import { saveArticleUrl } from '../src/capture/url.ts';

function fixture() {
  const files = new Map();
  const root = { path: '' };
  const app = {
    workspace: { getActiveFile: () => ({ path: 'Reading.md' }) },
    fileManager: { getNewFileParent: () => root },
    vault: {
      getMarkdownFiles: () => [...files.values()],
      getAbstractFileByPath: (path) => (path === '' ? root : files.get(path)),
      read: async (file) => file.content,
      create: async (path, content) => {
        if (files.has(path)) throw new Error('occupied');
        const file = { path, content };
        files.set(path, file);
        return file;
      },
    },
  };
  const options = {
    bindingProperty: 'kind',
    articleClass: 'essay',
    isArticle: async (file) => parse(file.content.split('---')[1])?.kind === 'essay',
    verifyBinding: async () => {},
  };
  return { app, files, options };
}

function add(files, path, url, extra = '') {
  const file = {
    path,
    content: `---\nkind: essay\nurl: ${url}\nreading: later\n---\nAuthored text${extra}`,
  };
  files.set(path, file);
  return file;
}

test('saving a URL creates an automatically named pending Inbox article without networking', async () => {
  const { app, options } = fixture();
  const result = await saveArticleUrl(
    app,
    ' https://EXAMPLE.org:443/some-article#section ',
    options,
  );
  assert.equal(result.outcome, 'created');
  assert.equal(result.file.path, 'example.org - some-article.md');
  assert.equal(
    await app.vault.read(result.file),
    '---\nkind: essay\nurl: https://example.org/some-article\nreading: inbox\nextraction: pending\n---\n',
  );
});

test('an existing normalized match keeps its body, reading state and filename', async () => {
  const { app, files, options } = fixture();
  const file = add(files, 'Old name.md', 'https://example.org/article#old');
  const before = file.content;
  const result = await saveArticleUrl(app, 'https://EXAMPLE.org:443/article#new', options);
  assert.equal(result.outcome, 'existing');
  assert.equal(result.file, file);
  assert.equal(await app.vault.read(file), before);
  assert.equal(files.size, 1);
});

test('multiple URL matches are a conflict rather than permission to choose or create', async () => {
  const { app, files, options } = fixture();
  add(files, 'One.md', 'https://example.org/article');
  add(files, 'Two.md', 'https://example.org/article');
  const result = await saveArticleUrl(app, 'https://example.org/article', options);
  assert.equal(result.outcome, 'conflict');
  assert.deepEqual(
    result.files.map((file) => file.path),
    ['One.md', 'Two.md'],
  );
  assert.equal(files.size, 2);
});

test('query distinctions and occupied filenames use suffixes without overwriting', async () => {
  const { app, files, options } = fixture();
  const occupied = add(files, 'example.org - article.md', 'https://example.org/article?a=1');
  const before = occupied.content;
  const result = await saveArticleUrl(app, 'https://example.org/article?a=2', options);
  assert.equal(result.file.path, 'example.org - article 2.md');
  assert.equal(occupied.content, before);
  assert.match(result.file.content, /url: https:\/\/example.org\/article\?a=2/);
});

test('simultaneous local saves of one URL create only one article', async () => {
  const { app, files, options } = fixture();
  const results = await Promise.all([
    saveArticleUrl(app, 'https://example.org/article', options),
    saveArticleUrl(app, 'https://example.org/article', options),
  ]);
  assert.deepEqual(
    results.map((result) => result.outcome),
    ['created', 'existing'],
  );
  assert.equal(files.size, 1);
});

test('unsupported URLs and credential-bearing URLs create nothing', async () => {
  const { app, files, options } = fixture();
  for (const url of [
    'not a url',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:secret@example.org',
  ])
    await assert.rejects(saveArticleUrl(app, url, options));
  assert.equal(files.size, 0);
});

test('unknown membership or unreadable candidates block a possibly duplicate save', async () => {
  const { app, files, options } = fixture();
  add(files, 'Old.md', 'https://example.org/article');
  await assert.rejects(
    saveArticleUrl(app, 'https://example.org/article', {
      ...options,
      isArticle: async () => {
        throw new Error('index unavailable');
      },
    }),
    /index unavailable/,
  );
  app.vault.read = async () => {
    throw new Error('read failed');
  };
  await assert.rejects(saveArticleUrl(app, 'https://example.org/article', options), /read failed/);
  assert.equal(files.size, 1);
});

test('failed recognition keeps the saved placeholder and reports uncertainty', async () => {
  const { app, files, options } = fixture();
  const result = await saveArticleUrl(app, 'https://example.org/article', {
    ...options,
    verifyBinding: async () => {
      throw new Error('not indexed');
    },
  });
  assert.equal(result.outcome, 'unconfirmed');
  assert.match(result.message, /not indexed/);
  assert.match(await app.vault.read(result.file), /extraction: pending/);
  assert.equal(files.size, 1);
});

test('unsafe URL paths and reserved filenames produce portable bounded names', async () => {
  const { app, options } = fixture();
  const reserved = await saveArticleUrl(app, 'https://con/', options);
  assert.equal(reserved.file.path, 'Saved - con.md');
  const unsafe = await saveArticleUrl(
    app,
    `https://example.org/${'%3F%3A%2F'.repeat(100)}`,
    options,
  );
  assert.ok(unsafe.file.path.length <= 123);
  assert.doesNotMatch(unsafe.file.path, /[<>:"/\\\\|?*]/);
});

test('changed configuration blocks creation even in an empty vault', async () => {
  const { app, files, options } = fixture();
  await assert.rejects(
    saveArticleUrl(app, 'https://example.org/article', {
      ...options,
      checkConfiguration: () => {
        throw new Error('configuration changed');
      },
    }),
    /configuration changed/,
  );
  assert.equal(files.size, 0);
});

test('an uncertain create failure is not retried or rolled back', async () => {
  const { app, files, options } = fixture();
  const create = app.vault.create;
  app.vault.create = async (...args) => {
    await create(...args);
    throw new Error('write acknowledgement lost');
  };
  await assert.rejects(
    saveArticleUrl(app, 'https://example.org/article', options),
    /acknowledgement lost/,
  );
  assert.equal(files.size, 1);
});

test('creation follows Obsidian placement and tracks a mover rename during recognition', async () => {
  const { app, files, options } = fixture();
  const folder = { path: 'Notes' };
  const lookup = app.vault.getAbstractFileByPath;
  app.vault.getAbstractFileByPath = (path) => (path === 'Notes' ? folder : lookup(path));
  app.fileManager.getNewFileParent = () => folder;
  const result = await saveArticleUrl(app, 'https://example.org/article', {
    ...options,
    verifyBinding: async (file) => {
      files.delete(file.path);
      file.path = 'Moved/article.md';
      files.set(file.path, file);
    },
  });
  assert.equal(result.outcome, 'created');
  assert.equal(result.file.path, 'Moved/article.md');
  assert.equal(files.size, 1);
});
