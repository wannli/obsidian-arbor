import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bundleTest } from './support/bundle.mjs';
import { parse } from 'yaml';

const dom = new JSDOM('', { url: 'https://example.org/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.DOMParser = dom.window.DOMParser;
const { PendingArticleExtractor } = await import('../src/capture/pending.ts');
const { FeedHost, feedUrl, parseFeed, recentEntries, safeFeedText, TFile } = await bundleTest(
  "export {FeedHost} from './src/feeds/host.ts'; export {feedUrl,parseFeed,recentEntries,safeFeedText} from './src/feeds/parser.ts'; export {TFile} from 'obsidian';",
  {
    external: ['file:*'],
    configure(builder) {
      builder.onResolve({ filter: /^yaml$/ }, () => ({
        path: new URL('../node_modules/yaml/dist/index.js', import.meta.url).href,
        external: true,
      }));
    },
    obsidian: `import {parse} from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
        export {MarkdownView, parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
        export class TFile { constructor(path, content) { this.path = path; this.content = content; this.extension = 'md'; } }
        export const parseYaml = parse;
        export function getFrontMatterInfo(text) { const match = text.match(/^---\\n([\\s\\S]*?)\\n---(?:\\n|$)/); return {exists: !!match, frontmatter: match?.[1] ?? ''}; }`,
  },
);

const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>News</title>
  <item><title>First</title><link>https://example.org/one#part</link><pubDate>Wed, 25 Nov 2026 12:00:00 GMT</pubDate><description><![CDATA[<p>Hello <b>world</b>.<script>bad()</script></p>]]></description></item>
  <item><title>Repeated</title><link>https://example.org/one</link><pubDate>Wed, 25 Nov 2026 12:00:00 GMT</pubDate></item>
  <item><title>Second</title><link>https://example.org/two</link><description>Second summary</description></item>
</channel></rss>`;
function fixture(
  extractImported,
  xml = rss,
  safety = {
    async prepare() {
      return () => {};
    },
  },
) {
  const rootFolder = { path: '' };
  const files = new Map([['', rootFolder]]);
  const calls = [];
  const api = {
    version: '1.1',
    async listFileClasses() {
      return [{ name: 'feed' }, { name: 'article' }];
    },
    async getSchema(name) {
      return ['feed', 'article'].includes(name) ? { name } : null;
    },
    async listNotes(name) {
      return [...files.values()]
        .filter((f) => f instanceof TFile && parse(f.content.split('---\n')[1])?.kind === name)
        .map((f) => ({ path: f.path, values: { url: parse(f.content.split('---\n')[1]).url } }));
    },
    async explain(path) {
      const file = files.get(path);
      return file ? { fileClasses: [parse(file.content.split('---\n')[1]).kind] } : null;
    },
  };
  const plugin = { api, settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' } };
  const app = {
    fileManager: {
      getNewFileParent() {
        return rootFolder;
      },
    },
    workspace: { iterateAllLeaves() {} },
    metadataCache: {
      getFirstLinkpathDest: (path) => files.get(path) ?? files.get(`${path}.md`) ?? null,
    },
    vault: {
      getAbstractFileByPath: (path) => files.get(path) ?? null,
      getMarkdownFiles: () => [...files.values()].filter((file) => file instanceof TFile),
      async create(path, content) {
        if (files.has(path)) throw new Error('occupied');
        const file = new TFile(path, content);
        files.set(path, file);
        calls.push(['create', path]);
        return file;
      },
      async read(file) {
        return file.content;
      },
      async trash(file) {
        files.delete(file.path);
      },
      async process(file, update) {
        file.content = update(file.content);
      },
    },
  };
  let network = 0;
  const controller = new AbortController();
  const host = new FeedHost(
    app,
    () => plugin,
    () => 'article',
    async () => {
      network++;
      return { status: 200, text: xml };
    },
    controller.signal,
    { isBusy: () => false, moveToDone: async () => true },
    extractImported,
    safety,
  );
  return {
    app,
    host,
    files,
    api,
    plugin,
    calls,
    controller,
    network: () => network,
    setXml: (value) => {
      xml = value;
    },
  };
}

test("refresh extracts only this run's successfully saved new imports, never existing pending notes", async () => {
  const extracted = [];
  const f = fixture(async (file, initial) => {
    assert.equal(file.content, initial);
    assert.match(initial, /extraction: pending/);
    extracted.push(file);
    return { outcome: 'complete' };
  });
  await f.host.add('https://example.org/feed');
  const existing = new TFile(
    'Existing.md',
    '---\nkind: article\nurl: https://example.org/one\nextraction: pending\ntitle: User title\n---\nUser writing.',
  );
  f.files.set(existing.path, existing);
  const before = existing.content;
  const report = await f.host.refresh();
  assert.equal(report.imported, 1);
  assert.equal((await report.extraction).extracted, 1);
  assert.equal(extracted.length, 1);
  assert.equal(existing.content, before);
  await f.host.refresh();
  assert.equal(extracted.length, 1);
});

test('imports finish before full text; overlapping refreshes share a bounded extraction batch', async () => {
  const xml =
    '<rss><channel>' +
    Array.from(
      { length: 5 },
      (_, n) =>
        `<item><title>Article ${n}</title><link>https://example.org/${n}</link><description>Feed summary.</description></item>`,
    ).join('') +
    '</channel></rss>';
  let active = 0,
    maximum = 0,
    count = 0;
  const releases = [];
  const f = fixture(async () => {
    active++;
    count++;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => releases.push(resolve));
    active--;
    return { outcome: 'complete' };
  }, xml);
  await f.host.add('https://example.org/feed');
  let report;
  const refresh = f.host.refresh().then((value) => {
    report = value;
  });
  while (count < 2) await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(report, 'refresh must finish while publisher requests are still pending');
  await refresh;
  assert.equal(report.imported, 5);
  assert.equal(active, 2);
  // Another subscription can import while the first batch is extracting.
  await f.host.add('https://other.org/feed');
  f.setXml(
    '<rss><channel><item><title>Next</title><link>https://other.org/next</link></item></channel></rss>',
  );
  const second = await f.host.refresh();
  assert.equal(second.imported, 1);
  assert.equal(active, 2);
  let finished = false;
  const extraction = Promise.all([report.extraction, second.extraction]).then((value) => {
    finished = true;
    return value;
  });
  while (!finished) {
    releases.splice(0).forEach((resolve) => resolve());
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(maximum, 2);
  assert.equal((await extraction)[0].extracted, 5);
  assert.equal((await extraction)[1].extracted, 1);
});

test('deleting active and queued imports remains available and extraction cannot recreate them', async (t) => {
  let extractor;
  const releases = [];
  const f = fixture(
    (file, initial) => extractor.run(file, initial),
    '<rss><channel>' +
      [0, 1, 2]
        .map((n) => `<item><title>Article ${n}</title><link>https://example.org/${n}</link></item>`)
        .join('') +
      '</channel></rss>',
  );
  t.after(() => f.controller.abort());
  extractor = new PendingArticleExtractor({
    app: f.app,
    getFileclass: () => f.plugin,
    articleClass: () => 'article',
    signal: f.controller.signal,
    online: () => true,
    get: () => new Promise((resolve) => releases.push(resolve)),
  });
  await f.host.add('https://example.org/feed');
  const report = await f.host.refresh();
  while (releases.length < 2) await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await f.host.delete('Article 0.md')).outcome, 'deleted');
  assert.equal((await f.host.delete('Article 2.md')).outcome, 'deleted');
  for (const release of releases)
    release({
      status: 200,
      headers: { 'content-type': 'text/html' },
      text:
        '<article><p>' +
        'Useful publisher prose about reading safely. '.repeat(12) +
        '</p></article>',
    });
  const extraction = await report.extraction;
  assert.equal(extraction.extracted, 1);
  assert.ok(extraction.skipped.some((message) => message.includes('Article 2.md')));
  assert.equal(releases.length, 2, 'the removed queued article must never be requested');
  assert.equal(f.files.has('Article 0.md'), false);
  assert.equal(f.files.has('Article 2.md'), false);
  const again = await f.host.refresh();
  assert.equal(again.imported, 0);
  assert.equal(again.suppressed, 2);
});

test('deferred and failed extraction are distinct reported outcomes and never trigger retries', async () => {
  let attempts = 0;
  const f = fixture(async () =>
    ++attempts === 1
      ? { outcome: 'deferred', reason: 'offline' }
      : { outcome: 'failed', reason: 'Restricted page; feed text kept' },
  );
  await f.host.add('https://example.org/feed');
  const report = await f.host.refresh();
  assert.equal(report.imported, 2);
  const extraction = await report.extraction;
  assert.equal(extraction.extracted, 0);
  assert.equal(extraction.deferred, 1);
  assert.equal(extraction.failures.length, 1);
  assert.match(extraction.failures[0], /Restricted page/);
  assert.deepEqual(report.failures, []);
  await f.host.refresh();
  assert.equal(attempts, 2);
});

test('uncertain creates never enter the automatic extraction batch', async () => {
  let attempts = 0;
  const f = fixture(async () => {
    attempts++;
    return { outcome: 'complete' };
  });
  await f.host.add('https://example.org/feed');
  const create = f.app.vault.create;
  f.app.vault.create = async (...args) => {
    await create(...args);
    throw Error('Saved then rejected');
  };
  const report = await f.host.refresh();
  assert.equal(report.imported, 0);
  assert.equal(attempts, 0);
  assert.ok(report.failures.length);
});

test('interruption after create leaves readable pending text; a fresh host does not duplicate it', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  const create = f.app.vault.create;
  f.app.vault.create = async (...args) => {
    const file = await create(...args);
    f.controller.abort();
    return file;
  };
  await f.host.refresh();
  const saved = f.files.get('First.md');
  assert.match(saved.content, /Hello world/);
  assert.match(saved.content, /extraction: pending/);
  f.app.vault.create = create;
  const restarted = new FeedHost(
    f.app,
    () => f.plugin,
    () => 'article',
    async () => ({ status: 200, text: rss }),
    new AbortController().signal,
    undefined,
    undefined,
    { prepare: async () => () => {} },
  );
  const report = await restarted.refresh();
  assert.equal(report.imported, 1);
  assert.equal(report.existing, 2);
  assert.equal(f.files.get('First.md'), saved);
});

test('unload prevents queued new-import extraction from starting', async () => {
  let attempts = 0;
  const f = fixture(async () => {
    attempts++;
    f.controller.abort();
    return { outcome: 'deferred' };
  });
  await f.host.add('https://example.org/feed');
  const report = await f.host.refresh();
  assert.equal((await report.extraction).deferred, 2);
  assert.equal(attempts, 1);
});

test('the owned-host seam refreshes only an identity-verified subscription', async () => {
  const f = fixture();
  const first = await f.host.add('https://example.org/feed');
  await f.host.add('https://other.example/feed');
  await f.host.refresh(first.file);
  assert.equal(f.network(), 1);
  await assert.rejects(
    f.host.refresh(new TFile(first.file.path, first.file.content)),
    /no longer recognised/,
  );
  assert.equal(f.network(), 1);
});

test('feed refresh through the actual shared extractor saves Defuddle bodies and titles exactly once', async () => {
  let extractor,
    requests = 0;
  const f = fixture((file, initial) => extractor.run(file, initial));
  extractor = new PendingArticleExtractor({
    app: f.app,
    getFileclass: () => f.plugin,
    articleClass: () => 'article',
    signal: f.controller.signal,
    online: () => true,
    get: async () => {
      requests++;
      return {
        status: 200,
        headers: { 'content-type': 'text/html' },
        text:
          '<title>Full publisher title</title><article><h1>Full publisher title</h1><p>' +
          'Substantial extracted publisher prose about reading and knowledge. '.repeat(12) +
          '</p></article>',
      };
    },
  });
  await f.host.add('https://example.org/feed');
  const report = await f.host.refresh();
  const extraction = await report.extraction;
  assert.equal(extraction.extracted, 2);
  assert.deepEqual(extraction.failures, []);
  assert.deepEqual(report.failures, []);
  const articles = [...f.files.values()].filter(
    (file) => file instanceof TFile && parse(file.content.split('---\n')[1])?.kind === 'article',
  );
  assert.equal(articles.length, 2);
  for (const article of articles) {
    const fields = parse(article.content.split('---\n')[1]);
    assert.equal(fields.title, 'Full publisher title');
    assert.equal(fields.extraction, 'complete');
    assert.equal(fields.reading, 'stream');
    assert.match(fields.feed, /\[\[/);
    assert.match(article.content, /Substantial extracted publisher prose/);
  }
  await f.host.refresh();
  assert.equal(requests, 2);
});

test('a challenge response in the full import pipeline leaves literal feed text and title with failed status', async () => {
  let extractor;
  const f = fixture((file, initial) => extractor.run(file, initial));
  extractor = new PendingArticleExtractor({
    app: f.app,
    getFileclass: () => f.plugin,
    articleClass: () => 'article',
    signal: f.controller.signal,
    online: () => true,
    get: async () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      text: "<article><h1>We've detected unusual activity from your computer network</h1><p>To continue, please click the box below to let us know you're not a robot.</p><p>Please make sure your browser supports JavaScript and cookies and that you are not blocking them from loading. Review our Terms of Service and Cookie Policy for more information.</p></article>",
    }),
  });
  await f.host.add('https://example.org/feed');
  const report = await f.host.refresh();
  assert.equal(report.imported, 2);
  const extraction = await report.extraction;
  assert.equal(extraction.extracted, 0);
  assert.equal(extraction.failures.length, 2);
  assert.deepEqual(report.failures, []);
  const articles = [...f.files.values()].filter(
    (file) => file instanceof TFile && parse(file.content.split('---\n')[1])?.kind === 'article',
  );
  for (const article of articles) {
    const fields = parse(article.content.split('---\n')[1]);
    assert.equal(fields.extraction, 'failed');
    assert.ok(['First', 'Second'].includes(fields.title));
    assert.doesNotMatch(article.content, /unusual activity|not a robot/);
  }
  assert.match(articles[0].content, /Hello world/);
  assert.match(articles[1].content, /Second summary/);
});

test('an unready import guard blocks refresh before any feed request or article write', async () => {
  const f = fixture(undefined, rss, {
    async prepare() {
      throw Error('Feed import deferred: Sync is busy.');
    },
  });
  await f.host.add('https://example.org/feed');
  const before = f.calls.length;
  await assert.rejects(f.host.refresh(), /Sync is busy/);
  assert.equal(f.network(), 0);
  assert.equal(f.calls.length, before);
});

test('a shared import blockage stops the run once instead of retrying every entry and feed', async () => {
  let preparations = 0;
  const f = fixture(undefined, rss, {
    async prepare() {
      if (++preparations > 2) throw new Error('Sync is busy');
      return () => {};
    },
  });
  await f.host.add('https://example.org/feed');
  await f.host.add('https://other.org/feed');
  const report = await f.host.refresh();
  assert.equal(report.imported, 1);
  assert.equal(report.interrupted, 'Sync is busy');
  assert.deepEqual(report.failures, []);
  assert.equal(preparations, 3);
  assert.equal(f.network(), 1);
});

test('the negative-lookup permit is checked at the final article create boundary', async () => {
  let checks = 0;
  const f = fixture(undefined, rss, {
    async prepare() {
      return () => {
        checks++;
        throw Error('An incoming Sync change revoked the import permit.');
      };
    },
  });
  await f.host.add('https://example.org/feed');
  const before = f.calls.length;
  const report = await f.host.refresh();
  assert.equal(report.imported, 0);
  assert.equal(checks, 1);
  assert.equal(f.calls.length, before);
  assert.match(report.interrupted, /revoked/);
  assert.deepEqual(report.failures, []);
});

test('moved articles are matched by URL across folders; a stale indexed path is uncertain, not absent', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  await f.host.refresh();
  for (const file of [...f.files.values()].filter(
    (f) => f instanceof TFile && parse(f.content.split('---\n')[1]).kind === 'article',
  )) {
    f.files.delete(file.path);
    file.path = 'article/' + file.path;
    f.files.set(file.path, file);
  }
  const before = f.calls.length;
  assert.equal((await f.host.refresh()).existing, 3);
  assert.equal(f.calls.length, before);
  const list = f.api.listNotes.bind(f.api);
  f.api.listNotes = async (role) =>
    role === 'article'
      ? [{ path: 'Stale original path.md', values: { url: 'https://example.org/one' } }]
      : list(role);
  await assert.rejects(f.host.refresh(), /indexed note moved or disappeared/);
  assert.equal(f.calls.length, before);
});

test('post-Sync duplicate inspection reports both paths without modifying either copy; refresh blocks that URL', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  await f.host.refresh();
  const original = f.files.get('First.md');
  assert.ok(original);
  const duplicate = new TFile('article/First.md', original.content);
  f.files.set(duplicate.path, duplicate);
  const before = f.calls.length,
    bytes = [original.content, duplicate.content];
  assert.deepEqual(await f.host.findDuplicates(), [
    { url: 'https://example.org/one', paths: ['First.md', 'article/First.md'] },
  ]);
  const report = await f.host.refresh();
  assert.deepEqual(report.conflicts, [
    'This article wasn’t imported because notes with its URL already exist: https://example.org/one\nFirst.md\narticle/First.md',
  ]);
  assert.equal(report.imported, 0);
  assert.equal(f.calls.length, before);
  assert.deepEqual([original.content, duplicate.content], bytes);
});

test('RSS/Atom parse is bounded, keeps occurrences, selects before dedup and rejects DTD', () => {
  assert.equal(feedUrl(' HTTPS://example.org:443/one#top '), 'https://example.org/one');
  assert.throws(() => feedUrl('https://user:pass@example.org'), /HTTP/);
  const parsed = parseFeed(rss, 'https://example.org/feed');
  assert.equal(parsed.entries.length, 3);
  assert.equal(recentEntries(parsed, new Date('2026-11-28T12:00:00Z')).length, 3);
  assert.throws(() => parseFeed('<!DOCTYPE rss><rss/>', 'https://example.org'), /DTD/);
  const atom =
    '<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title><entry><title>A</title><link href="/one"/><updated>2026-11-28T12:00:00Z</updated><summary type="text">Hi</summary></entry></feed>';
  assert.equal(
    parseFeed(atom, 'https://example.org/feed').entries[0].url,
    'https://example.org/one',
  );
  const many = {
    entries: Array.from({ length: 21 }, (_, i) => ({
      url: String(i),
      published: '2026-11-28T12:00:00Z',
    })),
  };
  assert.equal(recentEntries(many, new Date('2026-11-28T12:00:00Z')).length, 20);
  assert.equal(
    recentEntries(
      { entries: [{ published: '2026-10-27T12:00:00Z' }] },
      new Date('2026-11-28T12:00:00Z'),
    ).length,
    0,
  );
});

test('publisher content is literal, not runnable Obsidian markup', () => {
  const safe = safeFeedText(
    '<p>hello</p><script>bad()</script><p>[[Link]] {{template}} <% code %> ==mark==</p>',
  );
  assert.doesNotMatch(safe, /bad\(\)|\[\[Link\]\]|<%|\{\{/);
  assert.match(safe, /hello/);
});

test('add is offline and idempotent; explicit refresh imports once, preserves existing and honors suppression', async () => {
  const f = fixture();
  const add = await f.host.add('https://example.org/feed#part');
  assert.equal(add.created, true);
  assert.equal(f.network(), 0);
  assert.equal((await f.host.add('https://example.org/feed')).created, false);
  const report = await f.host.refresh();
  assert.deepEqual([report.imported, report.existing, report.failures.length], [2, 1, 0]);
  assert.equal(f.network(), 1);
  const article = [...f.files.values()].find(
    (file) => file instanceof TFile && file.content.includes('url: https://example.org/one'),
  );
  assert.equal(parse(article.content.split('---\n')[1]).reading, 'stream');
  assert.match(article.content, /Hello world/);
  article.content += '\nPersonal writing';
  const second = await f.host.refresh();
  assert.equal(second.imported, 0);
  assert.match(article.content, /Personal writing/);
  add.file.content = add.file.content.replace('enabled: true', 'enabled: false');
  await f.host.refresh();
  assert.equal(f.network(), 2);
  add.file.content = add.file.content
    .replace('enabled: false', 'enabled: true')
    .replace('enabled: true', 'deleted_urls:\n  - https://example.org/one\nenabled: true');
  assert.equal((await f.host.refresh()).suppressed, 2);
});

test('new feed articles retain feed text, start pending, and link to their subscription', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  const result = await f.host.refresh();
  assert.equal(result.failures.length, 0);
  const articles = [...f.files.values()].filter(
    (file) => file instanceof TFile && parse(file.content.split('---\n')[1])?.kind === 'article',
  );
  assert.equal(articles.length, 2);
  for (const article of articles) {
    const data = parse(article.content.split('---\n')[1]);
    assert.equal(data.extraction, 'pending');
    assert.equal(data.feed, '[[example org.md]]');
    assert.equal(data.reading, 'stream');
  }
  assert.match(articles[0].content, /Hello world/);
  assert.match(articles[1].content, /Second summary/);
  const before = articles.map((file) => file.content);
  await f.host.refresh();
  assert.deepEqual(
    articles.map((file) => file.content),
    before,
  );
});

test('duplicate subscriptions block refresh instead of importing from arbitrary provenance', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  f.files.set(
    'Other.md',
    new TFile('Other.md', '---\nkind: feed\nurl: https://example.org/feed#other\n---\n'),
  );
  const report = await f.host.refresh();
  assert.equal(f.network(), 0);
  assert.equal(report.imported, 0);
  assert.deepEqual(report.conflicts, [
    'Multiple feed subscriptions have this URL: https://example.org/feed',
  ]);
});

test('unconfirmed create keeps the readable note without duplicating it in the same refresh', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  const original = f.app.vault.create;
  f.app.vault.create = async (path, content) => {
    const file = await original(path, content);
    if (content.includes('url: https://example.org/one')) throw new Error('disk unavailable');
    return file;
  };
  const report = await f.host.refresh();
  assert.equal(report.imported, 1);
  assert.equal(report.failures.length, 1);
  assert.match(report.failures[0], /disk unavailable/);
  assert.equal(
    [...f.files.values()].filter(
      (file) => file instanceof TFile && file.content.includes('url: https://example.org/one'),
    ).length,
    1,
  );
});

test('ambiguous existing URLs are reported, never overwritten or picked arbitrarily', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  for (const path of ['A.md', 'B.md'])
    f.files.set(
      path,
      new TFile(path, '---\nkind: article\nurl: https://example.org/one\n---\nAuthored content'),
    );
  const result = await f.host.refresh();
  assert.deepEqual(result.conflicts, [
    'This article wasn’t imported because notes with its URL already exist: https://example.org/one\nA.md\nB.md',
  ]);
  assert.equal(result.imported, 1);
  assert.equal(
    f.files.get('A.md').content,
    '---\nkind: article\nurl: https://example.org/one\n---\nAuthored content',
  );
});
