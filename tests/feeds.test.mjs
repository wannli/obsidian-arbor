import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bundleTest } from './support/bundle.mjs';
import { parse } from 'yaml';

const dom = new JSDOM('', { url: 'https://example.org/' });
globalThis.document = dom.window.document;
globalThis.DOMParser = dom.window.DOMParser;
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
function fixture() {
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
        .map((f) => ({ path: f.path }));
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
    vault: {
      getAbstractFileByPath: (path) => files.get(path) ?? null,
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
      async process(file, update) {
        file.content = update(file.content);
      },
    },
  };
  let network = 0;
  const host = new FeedHost(
    app,
    () => plugin,
    () => 'article',
    async () => {
      network++;
      return { status: 200, text: rss };
    },
    new AbortController().signal,
  );
  return { app, host, files, api, calls, network: () => network };
}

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
  assert.deepEqual(report.conflicts, ['https://example.org/feed']);
});

test('failed content save keeps created note and reports uncertainty, without duplicate in the same refresh', async () => {
  const f = fixture();
  await f.host.add('https://example.org/feed');
  const original = f.app.vault.process;
  f.app.vault.process = async (file, update) => {
    if (file.content.includes('url: https://example.org/one')) throw new Error('disk unavailable');
    return original(file, update);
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
  assert.deepEqual(result.conflicts, ['https://example.org/one']);
  assert.equal(result.imported, 1);
  assert.equal(
    f.files.get('A.md').content,
    '---\nkind: article\nurl: https://example.org/one\n---\nAuthored content',
  );
});
