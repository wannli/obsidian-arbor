import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import {
  pinFileclass,
  readFileclassConfiguration,
  fileclassConfigurationIdentity,
  getFileclassPlugin,
  fileclassMembership,
  fileclassRead,
  waitForFileclassMembership,
} from '../src/platform/fileclass.ts';
import { isArticle } from '../src/reading/article.ts';
import { fakeFileclass } from './support/fileclass.mjs';
import { bundleTest } from './support/bundle.mjs';

const member = { fileClasses: ['article'] };
const pluginWithExplanation = (explain = async () => member) =>
  fakeFileclass({ version: '1.1', explain });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test('one version gate accepts supported v1 versions and only requires requested capabilities', () => {
  for (const version of ['1.0', '1.1', '1.2.3', '1.2.3-preview.1+build']) {
    const plugin = pluginWithExplanation();
    plugin.api.version = version;
    assert.equal(pinFileclass(() => plugin, ['explain']).api, plugin.api);
    assert.throws(() => pinFileclass(() => plugin, ['setValue']), /capabilities/);
  }
  for (const version of [undefined, null, 1, '1', '1.', 'v1.1', '0.9', '2.0', '1.1garbage']) {
    const plugin = pluginWithExplanation();
    plugin.api.version = version;
    assert.throws(() => pinFileclass(() => plugin, ['explain']), /API v1/);
  }
});

test('configuration is safe, read-only and independent of schema-loading capabilities', () => {
  const plugin = pluginWithExplanation();
  plugin.settings = Object.freeze({ classFilesPath: ' Classes/Nested/ ', fileClassAlias: 'kind' });
  assert.deepEqual(
    readFileclassConfiguration(() => plugin),
    { folder: 'Classes/Nested', bindingProperty: 'kind' },
  );
  assert.equal(plugin.settings.classFilesPath, ' Classes/Nested/ ');
  for (const classFilesPath of [
    '',
    '/',
    '/Classes',
    '.obsidian',
    '../Classes',
    'Classes/../Other',
    'Classes//Other',
    'Classes/ hidden',
    'Classes\\Other',
    'C:Classes',
  ]) {
    const unsafe = fakeFileclass({ version: '1.1' }, { classFilesPath });
    assert.throws(() => readFileclassConfiguration(() => unsafe), /folder/);
  }
  for (const fileClassAlias of ['', ' ', '__proto__', 'constructor', 'prototype']) {
    const unsafe = fakeFileclass({ version: '1.1' }, { fileClassAlias });
    assert.throws(() => readFileclassConfiguration(() => unsafe), /binding alias/);
  }
});

test('registry lookup retains receiver and change snapshots never authorize missing APIs', () => {
  const plugin = pluginWithExplanation();
  const registry = {
    getPlugin(id) {
      assert.equal(this, registry);
      assert.equal(id, 'fileclass');
      return plugin;
    },
  };
  assert.equal(getFileclassPlugin({ plugins: registry }), plugin);
  assert.equal(getFileclassPlugin({ plugins: { plugins: { fileclass: plugin } } }), plugin);
  assert.equal(getFileclassPlugin(null), undefined);
  assert.deepEqual(
    fileclassConfigurationIdentity(() => null),
    fileclassConfigurationIdentity(() => null),
  );
  const before = fileclassConfigurationIdentity(() => plugin);
  assert.deepEqual(
    fileclassConfigurationIdentity(() => plugin),
    before,
  );
  plugin.settings.classFilesPath = 'Other';
  assert.notDeepEqual(
    fileclassConfigurationIdentity(() => plugin),
    before,
  );
  const folderChanged = fileclassConfigurationIdentity(() => plugin);
  plugin.api.explain = async () => null;
  assert.notDeepEqual(
    fileclassConfigurationIdentity(() => plugin),
    folderChanged,
  );
});

test('membership explicitly distinguishes authoritative nonmembership from malformed observations', () => {
  assert.equal(fileclassMembership(member, ' article '), 'member');
  assert.equal(fileclassMembership({ fileClasses: ['feed'] }, 'article'), 'nonmember');
  assert.equal(fileclassMembership({ fileClasses: [] }, 'article'), 'nonmember');
  assert.equal(fileclassMembership(null, 'article'), 'nonmember');
  for (const explanation of [
    undefined,
    {},
    { fileClasses: null },
    { fileClasses: 'article' },
    { fileClasses: ['article', 2] },
  ]) {
    assert.equal(fileclassMembership(explanation, 'article'), 'unknown');
  }
});

test('plugin, API, version, method, folder and alias changes invalidate an in-flight read', async () => {
  const mutations = [
    (state) => {
      state.current = pluginWithExplanation();
    },
    (state) => {
      state.plugin.api = { ...state.plugin.api };
    },
    (state) => {
      state.plugin.api.version = '1.2';
    },
    (state) => {
      state.plugin.api.explain = async () => member;
    },
    (state) => {
      state.plugin.settings.classFilesPath = 'Other';
    },
    (state) => {
      state.plugin.settings.fileClassAlias = 'other';
    },
  ];
  for (const mutate of mutations) {
    const pending = deferred();
    const plugin = pluginWithExplanation(() => pending.promise);
    const state = { plugin, current: plugin };
    const session = pinFileclass(() => state.current, ['explain']);
    const read = session.read(() => session.api.explain('Article.md'), 500);
    await Promise.resolve();
    mutate(state);
    pending.resolve(member);
    await assert.rejects(read, /changed/);
    await assert.rejects(
      session.read(() => {
        assert.fail('must not dispatch after invalidation');
      }),
      /changed/,
    );
  }
});

test('bounded observations retain caller budgets and never retry or cancel the underlying work', async () => {
  let calls = 0;
  const pending = deferred();
  await assert.rejects(
    fileclassRead(() => {
      calls++;
      return pending.promise;
    }, 10),
    /timed out/,
  );
  assert.equal(calls, 1);
  pending.resolve(member);
  await pause(10);
  assert.equal(calls, 1);
  assert.equal(
    await fileclassRead(async () => {
      await pause(25);
      return 'ready';
    }, 500),
    'ready',
  );
});

test('aborts prevent dispatch and interrupt hung reads with the Fileclass cancellation diagnostic', async () => {
  const before = new AbortController();
  before.abort();
  await assert.rejects(
    fileclassRead(
      () => {
        assert.fail('aborted inspection dispatched');
      },
      500,
      before.signal,
    ),
    /cancelled/,
  );
  const controller = new AbortController();
  const plugin = pluginWithExplanation(() => new Promise(() => {}));
  const session = pinFileclass(() => plugin, ['explain'], controller.signal);
  const read = session.read(() => session.api.explain('Article.md'), 500);
  controller.abort();
  await assert.rejects(read, /cancelled/);
});

test('per-read cancellation cannot disable the session AbortSignal', async () => {
  const plugin = pluginWithExplanation(() => new Promise(() => {}));
  const sessionAbort = new AbortController(),
    readAbort = new AbortController();
  const session = pinFileclass(() => plugin, ['explain'], sessionAbort.signal);
  const read = session.read(() => session.api.explain('Article.md'), 500, readAbort.signal);
  sessionAbort.abort();
  await assert.rejects(read, /cancelled/);
});

test('routing remains fail-soft for unknown, unsupported or invalidated membership', async () => {
  assert.equal(
    await isArticle(() => pluginWithExplanation(), 'Article.md'),
    false,
    'changing plugin identities fail closed',
  );
  for (const explanation of [
    null,
    {},
    { fileClasses: ['article', false] },
    { fileClasses: ['feed'] },
  ]) {
    const plugin = pluginWithExplanation(async () => explanation);
    assert.equal(await isArticle(() => plugin, 'Article.md'), false);
  }
  const plugin = pluginWithExplanation();
  assert.equal(await isArticle(() => plugin, 'Article.md', ' article '), true);
  plugin.api.version = '2.0';
  assert.equal(await isArticle(() => plugin, 'Article.md'), false);
});

test('recognition retries inspection only; known nonmembership is not retried without caller policy', async () => {
  let calls = 0;
  const plugin = pluginWithExplanation(async () => (++calls === 1 ? {} : member));
  const session = pinFileclass(() => plugin, ['explain']);
  assert.equal(
    await waitForFileclassMembership(session, () => 'Article.md', 'article', {
      milliseconds: 500,
      interval: 1,
    }),
    'member',
  );
  assert.equal(calls, 2);
  plugin.api.explain = async () => {
    calls++;
    return null;
  };
  const nonmember = pinFileclass(() => plugin, ['explain']);
  calls = 0;
  assert.equal(
    await waitForFileclassMembership(nonmember, () => 'Article.md', 'article', {
      milliseconds: 500,
      interval: 1,
    }),
    'nonmember',
  );
  assert.equal(calls, 1);
  calls = 0;
  assert.equal(
    await waitForFileclassMembership(nonmember, () => 'Article.md', 'article', {
      milliseconds: 500,
      interval: 1,
      retryNull: true,
      attempts: 3,
    }),
    'unknown',
  );
  assert.equal(calls, 3);
});

test('recognition respects independent abort signals, per-read budgets and note identity checks', async () => {
  const plugin = pluginWithExplanation(() => new Promise(() => {}));
  const session = pinFileclass(() => plugin, ['explain']);
  const controller = new AbortController();
  const wait = waitForFileclassMembership(session, () => 'Article.md', 'article', {
    milliseconds: 500,
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(wait, /cancelled/);
  await assert.rejects(
    waitForFileclassMembership(session, () => 'Article.md', 'article', {
      milliseconds: 500,
      readMilliseconds: 10,
    }),
    /timed out/,
  );
  let path = 'Article.md';
  plugin.api.explain = async () => {
    path = 'Moved.md';
    return member;
  };
  await assert.rejects(
    waitForFileclassMembership(
      pinFileclass(() => plugin, ['explain']),
      () => path,
      'article',
      {
        milliseconds: 500,
      },
    ),
    /moved/,
  );
});

const recognitionHosts = await bundleTest(
  `
  export { FeedHost } from './src/feeds/host.ts';
  export { clippingFileclass } from './src/marking/fileclass.ts';
  export { registerArticleCapture } from './src/capture/commands.ts';
  export { capturedOptions } from './src/capture/url.ts';
  export { TFile } from 'obsidian';`,
  {
    external: ['file:*'],
    configure(builder) {
      builder.onResolve({ filter: /^yaml$/ }, () => ({
        path: new URL('../node_modules/yaml/dist/index.js', import.meta.url).href,
        external: true,
      }));
      // Capture only the URL-save boundary so the command's actual recognition wrapper
      // can be exercised independently of filename allocation and vault creation.
      builder.onResolve({ filter: /(?:^|\/)url\.ts$/ }, () => ({
        path: 'url-capture',
        namespace: 'capture-fixture',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'capture-fixture' }, () => ({
        contents: `
      export let capturedOptions;
      export const normalizeCaptureUrl = url => url;
      export async function saveArticleUrl(app, url, options) {
        capturedOptions = options;
        return { outcome: 'existing', file: app.testFile };
      }`,
      }));
    },
    obsidian: `import { parse } from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
    export {parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
    export class TFile { constructor(path, content) { this.path = path; this.content = content; this.extension = 'md'; } }
    export class Modal {}
    export class Setting {}
    export class Notice {}
    export const parseYaml = parse;
    export function getFrontMatterInfo(text) { const match = /^---\\n([\\s\\S]*?)\\n---(?:\\n|$)/.exec(text); return { exists: !!match, frontmatter: match?.[1] ?? '' }; }`,
  },
);

const { FeedHost, TFile, clippingFileclass, registerArticleCapture } = recognitionHosts;

function feedFixture(
  get = async () => {
    assert.fail('add must remain offline');
  },
) {
  const root = { path: '' };
  const files = new Map([['', root]]);
  let creates = 0;
  const plugin = fakeFileclass({
    version: '1.1',
    async getSchema(name) {
      return { name, fields: [] };
    },
    async listNotes() {
      return [];
    },
    async explain() {
      return { fileClasses: ['feed'] };
    },
  });
  const controller = new AbortController();
  const app = {
    fileManager: { getNewFileParent: () => root },
    workspace: { iterateAllLeaves() {} },
    vault: {
      getAbstractFileByPath: (path) => files.get(path) ?? null,
      async read(file) {
        return file.content;
      },
      async create(path, content) {
        creates++;
        const file = new TFile(path, content);
        files.set(path, file);
        return file;
      },
    },
  };
  const host = new FeedHost(
    app,
    () => plugin,
    () => ' article ',
    get,
    controller.signal,
    undefined,
    undefined,
    {
      async prepare() {
        return () => {};
      },
    },
  );
  return { plugin, app, host, files, controller, creates: () => creates };
}

async function recognitionFixture(feature, explain) {
  const f = feedFixture();
  const file = new TFile('Saved.md', '');
  f.files.set(file.path, file);
  f.plugin.api.explain = explain;
  Object.assign(f.plugin.api, {
    async getFields() {
      return [];
    },
    async getValue() {},
    async allowedValues() {
      return [];
    },
    async fileCandidates() {
      return [];
    },
    async setValue() {
      assert.fail('recognition must not write');
    },
  });
  const rename = () => {
    f.files.delete(file.path);
    file.path = 'Moved.md';
    f.files.set(file.path, file);
  };
  let verify;
  if (feature === 'clipping') {
    verify = (await clippingFileclass(f.app, () => f.plugin, 'article', f.controller.signal))
      .verify;
  } else if (feature === 'feed') {
    // Exercise the real wrapper; avoid creating a second file just to enter recognition.
    const current = pinFileclass(
      () => f.plugin,
      ['getSchema', 'listNotes', 'explain'],
      f.controller.signal,
    );
    verify = (target) => f.host.verify(current, target, 'article');
  } else {
    const captured = deferred();
    let urlMenu;
    f.app.testFile = file;
    f.app.workspace.on = (_name, listener) => {
      urlMenu = listener;
    };
    const plugin = { app: f.app, addCommand() {}, registerEvent() {} };
    registerArticleCapture(
      plugin,
      () => f.plugin,
      () => 'article',
      captured.resolve,
    );
    let save;
    const item = {
      setTitle() {
        return this;
      },
      setIcon() {
        return this;
      },
      onClick(callback) {
        save = callback;
      },
    };
    urlMenu(
      {
        addItem(callback) {
          callback(item);
        },
      },
      'https://example.org/article',
    );
    save();
    await captured.promise;
    verify = recognitionHosts.capturedOptions.verifyBinding;
  }
  return { ...f, file, rename, verify: () => verify(file) };
}

for (const feature of ['clipping', 'feed', 'capture']) {
  test(`${feature} recognition follows the same file renamed between inspections`, async () => {
    const paths = [];
    let rename;
    const f = await recognitionFixture(feature, async (path) => {
      paths.push(path);
      if (paths.length === 1) {
        // The rename runs in the polling delay, after the first explain completed.
        setTimeout(() => rename(), 0);
        return { fileClasses: [] };
      }
      return member;
    });
    rename = f.rename;
    await f.verify();
    assert.deepEqual(paths, ['Saved.md', 'Moved.md']);
    assert.equal(f.files.get('Moved.md'), f.file);
    assert.equal(f.creates(), 0);
  });

  test(`${feature} recognition rejects a rename while explain is pending`, async () => {
    const started = deferred(),
      pending = deferred();
    const f = await recognitionFixture(feature, () => {
      started.resolve();
      return pending.promise;
    });
    const verify = f.verify();
    await started.promise;
    f.rename();
    pending.resolve(member);
    await assert.rejects(verify, /moved during Fileclass inspection/);
    assert.equal(f.files.get('Moved.md'), f.file, 'the moved note is kept');
    assert.equal(f.creates(), 0);
  });
}

test('feed dedup rejects unknown indexed membership, but excludes authoritative nonmembers', async () => {
  for (const explanation of [{}, { fileClasses: 'feed' }, { fileClasses: ['feed', null] }]) {
    const f = feedFixture();
    f.files.set(
      'Old.md',
      new TFile('Old.md', '---\nkind: feed\nurl: https://example.org/feed\n---\n'),
    );
    f.plugin.api.listNotes = async () => [{ path: 'Old.md', values: {} }];
    f.plugin.api.explain = async () => explanation;
    await assert.rejects(f.host.add('https://example.org/feed'), /unknown/);
    assert.equal(f.creates(), 0);
  }
  const f = feedFixture();
  f.files.set(
    'Old.md',
    new TFile('Old.md', '---\nkind: feed\nurl: https://example.org/feed\n---\n'),
  );
  f.plugin.api.listNotes = async () => [{ path: 'Old.md', values: {} }];
  f.plugin.api.explain = async (path) => (path === 'Old.md' ? null : { fileClasses: ['feed'] });
  assert.equal((await f.host.add('https://example.org/feed')).created, true);
  assert.equal(f.creates(), 1);
});

test('feed add refuses duplicate YAML and unreadable known members instead of creating duplicates', async () => {
  for (const content of [
    '---\nkind: feed\nurl: https://example.org/feed\nurl: https://example.org/other\n---\n',
    '---\nkind: feed\nurl: [unterminated\n---\n',
    '---\n- not a mapping\n---\n',
    'frontmatter was removed while the Fileclass index still lists this note',
  ]) {
    const f = feedFixture();
    f.files.set('Existing.md', new TFile('Existing.md', content));
    f.plugin.api.listNotes = async () => [{ path: 'Existing.md', values: {} }];
    await assert.rejects(f.host.add('https://example.org/feed'), /YAML|inspected safely/);
    assert.equal(f.creates(), 0);
    assert.equal(f.files.get('Existing.md').content, content);
  }
});

test('refresh validates all known subscriptions before fetching or creating any articles', async () => {
  for (const content of [
    '---\nkind: feed\nurl: https://example.org/feed\nurl: https://example.org/other\nenabled: true\n---\n',
    '---\nkind: feed\nurl: https://example.org/feed\nenabled: false\nenabled: true\n---\n',
    '---\nkind: feed\nurl: [unterminated\n---\n',
    'frontmatter disappeared while this note is still a known subscription',
  ]) {
    let fetched = 0;
    const f = feedFixture(async () => {
      fetched++;
      throw new Error('must not fetch');
    });
    const valid = new TFile(
      'Valid.md',
      '---\nkind: feed\nurl: https://example.org/feed\nenabled: true\n---\n',
    );
    const ambiguous = new TFile('Ambiguous.md', content);
    f.files.set(valid.path, valid);
    f.files.set(ambiguous.path, ambiguous);
    // Put the valid subscription first: discovery must finish before any fetch.
    f.plugin.api.listNotes = async (role) =>
      role === 'feed'
        ? [
            { path: valid.path, values: {} },
            { path: ambiguous.path, values: {} },
          ]
        : [];
    await assert.rejects(f.host.refresh(), /YAML|inspected safely/);
    assert.equal(fetched, 0);
    assert.equal(f.creates(), 0);
    assert.equal(ambiguous.content, content);
    // A failed discovery releases the shared operation lock without a retry/write.
    f.files.delete(ambiguous.path);
    f.plugin.api.listNotes = async () => [];
    assert.equal((await f.host.refresh()).imported, 0);
  }
});

test('feed refresh does not create articles when an existing article has ambiguous URL YAML', async (t) => {
  const { JSDOM } = await import('jsdom');
  const previousParser = globalThis.DOMParser;
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  t.after(() => {
    globalThis.DOMParser = previousParser;
    dom.window.close();
  });
  const f = feedFixture(async () => ({
    status: 200,
    text:
      '<rss version="2.0"><channel><title>News</title>' +
      '<item><title>Existing</title><link>https://example.org/one</link></item></channel></rss>',
  }));
  const subscription = new TFile(
    'Feed.md',
    '---\nkind: feed\nurl: https://example.org/feed\nenabled: true\n---\n',
  );
  const article = new TFile(
    'Article.md',
    '---\nkind: article\nurl: https://example.org/one\nurl: https://example.org/other\n---\nPersonal writing',
  );
  const original = article.content;
  f.files.set(subscription.path, subscription);
  f.files.set(article.path, article);
  f.plugin.api.listNotes = async (role) => [
    { path: role === 'feed' ? subscription.path : article.path, values: {} },
  ];
  f.plugin.api.explain = async (path) => ({
    fileClasses: [path === subscription.path ? 'feed' : 'article'],
  });
  const report = await f.host.refresh();
  assert.equal(report.imported, 0);
  assert.equal(f.creates(), 0);
  assert.equal(report.failures.length, 1);
  assert.match(report.failures[0], /duplicate YAML/);
  assert.equal(article.content, original);
});

test('feeds reject unsupported versions and configuration changes before creating', async () => {
  const unsupported = feedFixture();
  unsupported.plugin.api.version = '2.0';
  await assert.rejects(unsupported.host.add('https://example.org/feed'), /API v1/);
  assert.equal(unsupported.creates(), 0);
  const changed = feedFixture();
  changed.plugin.api.getSchema = async (name) => {
    changed.plugin.settings.classFilesPath = 'Other';
    return { name, fields: [] };
  };
  await assert.rejects(changed.host.add('https://example.org/feed'), /changed/);
  assert.equal(changed.creates(), 0);
});

test('feed inspection aborts promptly and recognition failures retain a single saved file', async () => {
  const hung = feedFixture();
  hung.plugin.api.getSchema = () => new Promise(() => {});
  const adding = hung.host.add('https://example.org/feed');
  hung.controller.abort();
  await assert.rejects(adding, /cancelled/);
  assert.equal(hung.creates(), 0);
  const changed = feedFixture();
  changed.plugin.api.explain = async () => {
    changed.plugin.api = { ...changed.plugin.api };
    return { fileClasses: ['feed'] };
  };
  await assert.rejects(changed.host.add('https://example.org/feed'), /changed/);
  assert.equal(changed.creates(), 1);
  assert.equal(changed.files.size, 2, 'created note is neither deleted nor recreated');
});

test('repeated feed occurrences never retry a persisted but unconfirmed create', async (t) => {
  const { JSDOM } = await import('jsdom');
  const previousParser = globalThis.DOMParser;
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  t.after(() => {
    globalThis.DOMParser = previousParser;
    dom.window.close();
  });
  const xml =
    '<rss version="2.0"><channel><title>News</title>' +
    '<item><title>One</title><link>https://example.org/one</link></item>' +
    '<item><title>One repeated</title><link>https://example.org/one</link></item>' +
    '</channel></rss>';
  const f = feedFixture(async () => ({ status: 200, text: xml }));
  const subscription = new TFile(
    'Feed.md',
    '---\nkind: feed\nurl: https://example.org/feed\nenabled: true\n---\n',
  );
  f.files.set(subscription.path, subscription);
  // Index lag deliberately hides newly persisted articles throughout this refresh.
  f.plugin.api.listNotes = async (role) =>
    role === 'feed' ? [{ path: subscription.path, values: {} }] : [];
  const create = f.app.vault.create;
  f.app.vault.create = async (...args) => {
    await create(...args);
    throw new Error('uncertain create');
  };
  const report = await f.host.refresh();
  assert.equal(f.creates(), 1);
  assert.equal(report.imported, 0);
  assert.equal(report.existing, 1);
  assert.equal(report.failures.length, 1);
  assert.match(report.failures[0], /uncertain create/);
});

test('a feed create that persists then rejects is never retried; reserved stems remain portable', async () => {
  const f = feedFixture();
  const create = f.app.vault.create;
  f.app.vault.create = async (...args) => {
    await create(...args);
    throw new Error('uncertain create');
  };
  await assert.rejects(f.host.add('https://example.org/feed'), /uncertain/);
  assert.equal(f.creates(), 1);
  const reserved = feedFixture();
  assert.equal((await reserved.host.add('https://con/feed')).file.path, 'Feed entry con.md');
});
