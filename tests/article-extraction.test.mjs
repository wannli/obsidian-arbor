import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const window = new JSDOM('', { url: 'https://example.org/' }).window;
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
const { extractArticle } = await import('../src/capture/extraction.ts');
const url = 'https://example.org/story';
const prose =
  'International law helps people cooperate and protect shared values across countries. '.repeat(5);
const html = (body) =>
  `<html><head><title>A useful article</title></head><body>${body}</body></html>`;
const response = (body, headers = { 'Content-Type': 'text/html; charset=UTF-8' }) => ({
  status: 200,
  headers,
  text: html(body),
});
const article = `<article><h1>A useful article</h1><p>${prose}</p><p>Final distinctive paragraph.</p></article>`;

// No host HTTP or vault writes: only the injected getter can retrieve content.
test('extracts a real article with Defuddle and absolute safe links', async () => {
  let called = 0;
  const result = await extractArticle(url, async (requested, accept) => {
    called++;
    assert.equal(requested, url);
    assert.equal(accept, 'text/html, application/xhtml+xml');
    return response(
      article.replace(
        'Final distinctive paragraph.',
        'Final distinctive paragraph. <a href="/source#note">Source</a>',
      ),
    );
  });
  assert.equal(called, 1);
  assert.match(result.markdown, /International law helps people cooperate/);
  assert.match(result.markdown, /Final distinctive paragraph/);
  assert.match(result.markdown, /https:\/\/example.org\/source#note/);
  assert.equal(result.title, 'A useful article');
});

test('ordinary code blocks survive extraction without becoming active plugin blocks', async () => {
  const result = await extractArticle(url, async () =>
    response(
      article.replace(
        '</article>',
        '<pre><code class="language-javascript">const count = 3;\nconsole.log(count);</code></pre></article>',
      ),
    ),
  );
  assert.match(result.markdown, /const count = 3;/);
  assert.match(result.markdown, /console.log\(count\);/);
  assert.match(result.markdown, /```\n/);
  assert.doesNotMatch(result.markdown, /```[ \t]*[a-z]/i);
});

test('rejects bad input, status, content type, title-only and restricted pages', async () => {
  const get = async () => response(article);
  for (const invalid of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.org/',
  ])
    await assert.rejects(extractArticle(invalid, get), /HTTP\(S\)/);
  await assert.rejects(
    extractArticle(url, async () => ({ ...response(article), status: 403 })),
    /HTTP 403/,
  );
  await assert.rejects(
    extractArticle(url, async () => response(article, { 'content-type': 'application/pdf' })),
    /HTML article/,
  );
  await assert.rejects(
    extractArticle(url, async () => response('<h1>A useful article</h1>')),
    /Only the page title|No readable article/,
  );
  await assert.rejects(
    extractArticle(url, async () => response(`<article><p>Access denied. ${prose}</p></article>`)),
    /restricted/,
  );
  await assert.rejects(
    extractArticle(url, async () => response('<p>short</p>')),
    /No readable article/,
  );
});

test('rejects the network-activity anti-bot page instead of treating it as article text', async () => {
  await assert.rejects(
    extractArticle(url, async () =>
      response(
        "<article><h1>We've detected unusual activity from your computer network</h1>" +
          "<p>To continue, please click the box below to let us know you're not a robot.</p>" +
          '<h2>Why did this happen?</h2><p>Please make sure your browser supports JavaScript and cookies and that you are not blocking them from loading.</p>' +
          '<p>For more information you can review our Terms of Service and Cookie Policy.</p></article>',
      ),
    ),
    /restricted/,
  );
});

test('ordinary reporting about unusual network activity is not an anti-bot challenge', async () => {
  const result = await extractArticle(url, async () =>
    response(
      article.replace(
        'Final distinctive paragraph.',
        'Researchers observed unusual activity from your computer network. This report explains the findings, rather than asking readers to pass a security check.',
      ),
    ),
  );
  assert.match(result.markdown, /Researchers observed unusual activity/);
});

test('restores only a matching inert streamed boundary, not publisher scripts', async () => {
  const boundary = '<!--$?--><template id="B:0"></template><!--/$-->';
  const segment = `<div hidden id="S:0">${article}</div>`;
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = () => {
    fetches++;
    throw new Error('unexpected fetch');
  };
  try {
    const result = await extractArticle(url, async () =>
      response(`${boundary}${segment}<script>globalThis.attack = true; $RC('B:0','S:0')</script>`),
    );
    assert.match(result.markdown, /Final distinctive paragraph/);
    assert.doesNotMatch(result.markdown, /attack|\$RC/);
    assert.equal(globalThis.attack, undefined);
    assert.equal(fetches, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('does not restore an ambiguous streamed segment', async () => {
  const body = `<!--$?--><template id="B:0"></template><!--/$-->
    <div hidden id="S:0">${article}</div><div id="S:0">duplicate</div>`;
  await assert.rejects(
    extractArticle(url, async () => response(body)),
    /No readable article/,
  );
});

test('does not include hidden, scripted or unsafe content', async () => {
  const result = await extractArticle(url, async () =>
    response(`${article}
    <p hidden>Hidden secret</p><p aria-hidden="true">Aria secret</p>
    <p style="display:none">Style secret</p><script>globalThis.attack = true</script>
    <a href="javascript:alert(1)" onclick="attack()">Unsafe link</a>`),
  );
  assert.doesNotMatch(
    result.markdown,
    /Hidden secret|Aria secret|Style secret|javascript:|onclick|attack/,
  );
  assert.equal(globalThis.attack, undefined);
});

test('fails closed on oversized and active template content', async () => {
  await assert.rejects(
    extractArticle(url, async () => response('x'.repeat(2_000_001))),
    /too large/,
  );
  await assert.rejects(
    extractArticle(url, async () => response(`${article}<p>&lt;% tp.file.title %&gt;</p>`)),
    /safely|template/,
  );
  await assert.rejects(
    extractArticle(url, async () =>
      response(
        article.replace(
          'Final distinctive paragraph.',
          'Final distinctive paragraph. <code>= this.file.name</code>',
        ),
      ),
    ),
    /Dataview/,
  );
  const wiki = await extractArticle(url, async () =>
    response(article.replace('</article>', '<p>[[private note]]</p></article>')),
  );
  assert.match(wiki.markdown, /\\\[\\\[private note\\\]\\\]/);
  for (const text of ['==annotation==', '^article-block'])
    await assert.rejects(
      extractArticle(url, async () =>
        response(article.replace('</article>', `<p>${text}</p></article>`)),
      ),
      /safely/,
      `publisher syntax: ${text}`,
    );
});
