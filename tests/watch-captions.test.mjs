import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { marked } from 'marked';

const window = new JSDOM('', { url: 'https://www.youtube.com/' }).window;
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
// Any accidental un-injected library request must fail, never reach YouTube.
globalThis.fetch = async () => {
  throw new Error('Unexpected global fetch');
};
const { createCaptionLoader, parsePastedTranscript } = await import('../src/watch/captions.ts');

const VIDEO = 'oXqDllZfe5g';
const OTHER = 'M7lc1UVf-VE';
function player(
  id = VIDEO,
  baseUrl = `https://www.youtube.com/api/timedtext?v=${id}&lang=en&fmt=srv3`,
) {
  return {
    playabilityStatus: { status: 'OK' },
    videoDetails: { videoId: id, isPrivate: false },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [{ baseUrl, languageCode: 'en', name: { simpleText: 'English' } }],
      },
    },
  };
}
function watch(data = player(), extra = '') {
  return `<html lang="en"><head><title>A video</title></head><body><script>var ytInitialPlayerResponse = ${JSON.stringify(data)};</script>${extra}</body></html>`;
}
const XML =
  '<transcript><text start="12" dur="2">Hello world.</text><text start="65.4" dur="2">Next line.</text></transcript>';
function transport({ page = watch(), captions = XML, api = player() } = {}) {
  const calls = [];
  return {
    calls,
    fetch: async (input, init = {}) => {
      const url = new URL(String(input));
      calls.push({ url: url.toString(), init });
      if (url.pathname === '/watch')
        return new Response(page, { headers: { 'Content-Type': 'text/html' } });
      if (url.pathname === '/api/timedtext')
        return new Response(captions, { headers: { 'Content-Type': 'text/xml' } });
      return Response.json(url.pathname.endsWith('/player') ? api : {});
    },
  };
}

test('real Defuddle async extractor reads inert inline metadata and timedtext via injected fetch', async () => {
  const remote = transport({
    page: watch(player(), '<script>globalThis.captionAttack = true</script>'),
  });
  assert.deepEqual(await createCaptionLoader(remote).load(VIDEO), {
    markdown: '0:12 · Hello world&#46;\n\n1:05 · Next line&#46;',
    language: 'en',
  });
  assert.equal(globalThis.captionAttack, undefined);
  assert.equal(remote.calls[0].url, `https://www.youtube.com/watch?v=${VIDEO}&hl=en`);
  assert.ok(
    remote.calls.some(
      ({ url, init }) => new URL(url).pathname.endsWith('/player') && init.method === 'POST',
    ),
  );
  assert.ok(remote.calls.some(({ url }) => new URL(url).pathname === '/api/timedtext'));
  for (const { init } of remote.calls) {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
  }
});

// Excerpt copied from the supplied successful CLI result's variables.transcript.
// Keep this self-contained: /tmp captures are not required to run the repository tests.
const CAPTURED = `### Intro

**0:00** · We are on the eve of the singularity.

**0:02** · All right, everybody. It's showtime.

**0:05** · Sam Altman.
**0:05** · Sam Altman.

**0:24** · How do we stop the big labs [music] from cracking encryption until they give us some nice new protocols?

### Why AI is forcing new encryption

**1:17** · Thank you.
**1:18** · So OpenAI just joined seven other companies in calling for a faster shift to post-quantum encryption. Why now and what do you want people to take away from that statement?

**46:13** · Thank you. Yeah, thank you.
**46:14** · Yeah.`;

test('imports actual Defuddle transcript format, preserving chapters, repeated starts and rows without blank lines', () => {
  const { markdown } = parsePastedTranscript(CAPTURED);
  assert.match(markdown, /^Intro\n\n0:00 · We are on the eve of the singularity&#46;/);
  assert.equal((markdown.match(/^0:05 · Sam Altman&#46;$/gm) ?? []).length, 2);
  assert.match(markdown, /0:24 · How do we stop the big labs &#91;music&#93;/);
  assert.match(markdown, /\n\nWhy AI is forcing new encryption\n\n1:17 · Thank you&#46;/);
  assert.match(markdown, /46:14 · Yeah&#46;$/);
  assert.equal((markdown.match(/^\d+:\d\d ·/gm) ?? []).length, 9);
  assert.doesNotMatch(markdown, /\*\*|^#/m);
});

test('real Defuddle may use normal iOS-to-Android fallback when an ordinary playable response lacks tracks', async () => {
  const remote = transport({ page: watch({}), api: player() });
  const clients = [];
  const loader = createCaptionLoader({
    fetch: async (input, init) => {
      if (new URL(String(input)).pathname.endsWith('/player')) {
        const client = JSON.parse(init.body).context.client.clientName;
        clients.push(client);
        if (client === 'IOS') return Response.json({ playabilityStatus: { status: 'OK' } });
      }
      return remote.fetch(input, init);
    },
  });
  assert.equal(
    (await loader.load(VIDEO)).markdown,
    '0:12 · Hello world&#46;\n\n1:05 · Next line&#46;',
  );
  assert.deepEqual(clients, ['IOS', 'ANDROID']);
});

test('description, extracted article content and title are never substituted for a missing transcript', async () => {
  const description = 'A description is not a transcript. '.repeat(30);
  const page = `<html lang="en"><head><title>Only metadata</title><meta property="og:url" content="https://www.youtube.com/watch?v=${VIDEO}"><meta property="og:description" content="${description}"></head><body><article>${description}</article></body></html>`;
  const remote = transport({ page, api: {} });
  const loader = createCaptionLoader(remote);
  await assert.rejects(loader.load(VIDEO), /No real transcript/);
  const count = remote.calls.length;
  await assert.rejects(loader.load(VIDEO), /No real transcript/);
  assert.equal(remote.calls.length, count);
  assert.ok(count <= 8);
});

test('real Defuddle chapter and XML-caption prose cannot create active HTML, Markdown or Obsidian constructs', async () => {
  const prose =
    '<script>alert(1)</script> [[note]] ![[secret]] [click](javascript:alert(1)) ```dataview #tag $$math$$ %%hidden%% &lt;img&gt; https://evil.test';
  const escaped = prose.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const remote = transport({
    captions: `<transcript><text start="12" dur="3">${escaped}</text></transcript>`,
  });
  const result = await createCaptionLoader(remote).load(VIDEO);
  for (const markdown of [
    result.markdown,
    parsePastedTranscript(`### [[chapter]]\n**0:12** · ${prose}`).markdown,
    parsePastedTranscript(prose).markdown,
  ]) {
    assert.doesNotMatch(markdown, /\[\[|```|<script|javascript:|https:\/\//);
    const tokens = marked.lexer(markdown).filter((token) => token.type !== 'space');
    assert.ok(tokens.every((token) => token.type === 'paragraph'));
    const doc = new JSDOM(marked.parse(markdown)).window.document;
    assert.equal(doc.querySelector('script,img,a,pre,code,h1,h2,blockquote,hr'), null);
    assert.match(doc.body.textContent, /\[\[note\]\]/);
  }
});

test('a playable video about CAPTCHAs is not mistaken for a verification response', async () => {
  const page = watch(
    player(),
    '<p>We explain unusual traffic from your computer network and not a robot CAPTCHAs.</p>',
  ).replace('<title>A video</title>', '<title>How CAPTCHAs work - YouTube</title>');
  assert.match(
    (await createCaptionLoader(transport({ page })).load(VIDEO)).markdown,
    /Hello world/,
  );
});

test('local paste retains VTT/SRT/copied times and does not invent times for plain paragraphs', () => {
  const expected = { markdown: '0:12 · Hello world\n\n1:05 · Next line' };
  assert.deepEqual(
    parsePastedTranscript(
      'WEBVTT\nLanguage: en\n\nNOTE metadata\nnot prose\n\nSTYLE\n::cue { color: red }\n\nintro\n00:12.000 --> 00:14.400 align:start\nHello\nworld\n\n00:01:05.400 --> 00:01:06.400\nNext line',
    ),
    expected,
  );
  assert.deepEqual(
    parsePastedTranscript(
      '\uFEFF1\r\n00:00:12,000 --> 00:00:14,400\r\nHello world\r\n\r\n2\r\n00:01:05,400 --> 00:01:06,400\r\nNext line',
    ),
    expected,
  );
  assert.deepEqual(parsePastedTranscript('0:12\nHello\nworld\n1:05 · Next line'), expected);
  assert.deepEqual(parsePastedTranscript('First paragraph\ncontinued\n\nSecond paragraph'), {
    markdown: 'First paragraph continued\n\nSecond paragraph',
  });
});

test('HTTP and structured verification gates stop the library pipeline, cache failures and pause automatic new IDs', async () => {
  for (const [status, body] of [
    [429, '<html>Google unusual traffic CAPTCHA</html>'],
    [403, 'Forbidden'],
    [
      200,
      watch({
        playabilityStatus: {
          status: 'LOGIN_REQUIRED',
          reason: 'Sign in to confirm you’re not a bot',
        },
      }),
    ],
    [
      200,
      '<html><form id="captcha-form">unusual traffic from your computer network; not a robot</form></html>',
    ],
    [
      200,
      '<html><title>Before you continue to YouTube</title><h1>Before you continue to YouTube</h1></html>',
    ],
  ]) {
    let calls = 0;
    const loader = createCaptionLoader({
      fetch: async () => {
        calls++;
        return new Response(body, { status });
      },
    });
    await assert.rejects(loader.load(VIDEO), /verification|rate-limited/);
    await assert.rejects(loader.load(VIDEO));
    await assert.rejects(loader.load(OTHER), /paused/);
    assert.equal(calls, 1);
    await assert.rejects(loader.load(VIDEO, { retry: true }));
    assert.equal(calls, 2);
    await assert.rejects(loader.load(VIDEO, { retry: true }), /retry limit/);
    assert.equal(calls, 2);
  }
});

test('a player challenge swallowed by Defuddle still fails the load and prevents Android/WEB/timedtext followups', async () => {
  const clients = [];
  const calls = [];
  const loader = createCaptionLoader({
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      calls.push(path);
      if (path === '/watch') return new Response(watch({}));
      if (path.endsWith('/player')) {
        clients.push(JSON.parse(init.body).context.client.clientName);
        return Response.json({
          playabilityStatus: {
            status: 'LOGIN_REQUIRED',
            reason: 'Sign in to confirm you’re not a bot',
          },
        });
      }
      return Response.json({});
    },
  });
  await assert.rejects(loader.load(VIDEO), /verification/);
  await new Promise(setImmediate);
  assert.deepEqual(clients, ['IOS']);
  assert.ok(!calls.includes('/api/timedtext'));
  const count = calls.length;
  await assert.rejects(loader.load(OTHER), /paused/);
  assert.equal(calls.length, count);
});

test('a gate in one video prevents followups from another already-pending automatic load', async () => {
  const page = Promise.withResolvers();
  const calls = [];
  const loader = createCaptionLoader({
    fetch: async (input) => {
      const url = new URL(String(input));
      calls.push(url.toString());
      if (url.pathname === '/watch' && url.searchParams.get('v') === OTHER) return page.promise;
      if (url.pathname === '/watch') return new Response('Rate limited', { status: 429 });
      return Response.json({});
    },
  });
  const second = assert.rejects(loader.load(OTHER), /paused|verification/);
  await new Promise(setImmediate);
  await assert.rejects(loader.load(VIDEO), /rate-limited/);
  page.resolve(new Response(watch(player(OTHER))));
  await second;
  assert.equal(calls.length, 2);
});

test('explicit retry replaces only a settled failure; in-flight and successful work stay shared', async () => {
  const page = Promise.withResolvers();
  const remote = transport();
  let watchCalls = 0;
  let fail = true;
  const loader = createCaptionLoader({
    fetch: async (input, init) => {
      if (new URL(String(input)).pathname === '/watch') {
        watchCalls++;
        if (fail) return new Response('', { status: 500 });
        return page.promise;
      }
      return remote.fetch(input, init);
    },
  });
  await assert.rejects(loader.load(VIDEO), /HTTP 500/);
  fail = false;
  await assert.rejects(loader.load(VIDEO), /HTTP 500/);
  assert.equal(watchCalls, 1);
  const first = loader.load(VIDEO, { retry: true });
  const concurrent = loader.load(VIDEO, { retry: true });
  await new Promise(setImmediate);
  assert.equal(watchCalls, 2);
  page.resolve(new Response(watch()));
  assert.deepEqual(await first, await concurrent);
  await loader.load(VIDEO, { retry: true });
  assert.equal(watchCalls, 2);
});

test('an abort or a late native watch response never starts Defuddle followup requests', async () => {
  for (const immediate of [true, false]) {
    const controller = new AbortController();
    const page = Promise.withResolvers();
    let calls = 0;
    const loader = createCaptionLoader({
      signal: controller.signal,
      fetch: async () => {
        calls++;
        return page.promise;
      },
    });
    const pending = loader.load(VIDEO);
    if (!immediate) await new Promise(setImmediate);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    page.resolve(new Response(watch()));
    await new Promise(setImmediate);
    await assert.rejects(loader.load(VIDEO, { retry: true }), { name: 'AbortError' });
    assert.equal(calls, immediate ? 0 : 1);
  }
});

test('one twelve-second extraction deadline also counts unresolved native requests against the three-slot cap', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const pages = [];
  let calls = 0;
  const loader = createCaptionLoader({
    fetch: async () => {
      calls++;
      const page = Promise.withResolvers();
      pages.push(page);
      return page.promise;
    },
  });
  const failures = [VIDEO, OTHER, 'jNQXAC9IVRw'].map((id) =>
    assert.rejects(loader.load(id), /timed out/),
  );
  await new Promise(setImmediate);
  assert.equal(calls, 3);
  t.mock.timers.tick(12_001);
  await Promise.all(failures);
  await assert.rejects(loader.load('UF8uR6Z6KLc'), /still in flight/);
  assert.equal(calls, 3);
  pages.forEach((page) => page.resolve(new Response(watch())));
  await new Promise(setImmediate);
  assert.equal(calls, 3);
});

test('the extraction deadline is not restarted after watch fetch and late player data cannot fetch captions', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const page = Promise.withResolvers();
  const api = Promise.withResolvers();
  const calls = [];
  const loader = createCaptionLoader({
    fetch: async (input) => {
      const path = new URL(String(input)).pathname;
      calls.push(path);
      if (path === '/watch') return page.promise;
      if (path.endsWith('/player')) return api.promise;
      return Response.json({});
    },
  });
  const pending = assert.rejects(loader.load(VIDEO), /timed out/);
  await new Promise(setImmediate);
  t.mock.timers.tick(11_000);
  page.resolve(new Response(watch({})));
  await new Promise(setImmediate);
  assert.ok(calls.includes('/youtubei/v1/player'));
  t.mock.timers.tick(1001);
  await pending;
  const count = calls.length;
  api.resolve(Response.json(player()));
  await new Promise(setImmediate);
  assert.equal(calls.length, count);
});

test('YouTube IDs and library-discovered URLs cannot escape the allowed public routes', async () => {
  const remote = transport();
  const loader = createCaptionLoader(remote);
  for (const id of [
    '',
    VIDEO + '\n',
    'https://evil.test',
    '../' + VIDEO,
    'x'.repeat(12),
    null,
    12345678901,
  ])
    await assert.rejects(loader.load(id), /Invalid YouTube video ID/);
  assert.equal(remote.calls.length, 0);
  for (const baseUrl of [
    `http://www.youtube.com/api/timedtext?v=${VIDEO}`,
    `https://www.youtube.com.evil.test/api/timedtext?v=${VIDEO}`,
    `https://user@www.youtube.com/api/timedtext?v=${VIDEO}`,
    `https://www.youtube.com:444/api/timedtext?v=${VIDEO}`,
    `https://www.youtube.com/arbitrary?v=${VIDEO}`,
    `https://www.youtube.com/api/timedtext?v=${OTHER}`,
    `https://www.youtube.com/api/timedtext?v=${VIDEO}&v=${OTHER}`,
    `https://www.youtube.com/api/timedtext?v=${VIDEO}&pot=token`,
  ]) {
    const data = player(VIDEO, baseUrl);
    const service = transport({ page: watch(data), api: data });
    await assert.rejects(createCaptionLoader(service).load(VIDEO));
    assert.ok(service.calls.every(({ url }) => new URL(url).hostname === 'www.youtube.com'));
    assert.ok(!service.calls.some(({ url }) => new URL(url).pathname === '/api/timedtext'));
  }
});

test('redirects and body budgets terminate extraction before the library can fall back', async () => {
  for (const response of [
    new Response('', { status: 302, headers: { Location: 'https://evil.test' } }),
    new Response('', { headers: { 'Content-Length': String(5 * 1024 * 1024 + 1) } }),
    new Response('😀'.repeat(1_400_000)),
  ]) {
    let calls = 0;
    const loader = createCaptionLoader({
      fetch: async () => {
        calls++;
        return response;
      },
    });
    await assert.rejects(loader.load(VIDEO), /redirect|size limit/);
    assert.equal(calls, 1);
  }
});

test('sessions bound distinct video attempts and native request totals even after cached failures', async () => {
  let calls = 0;
  const loader = createCaptionLoader({
    fetch: async () => {
      calls++;
      return new Response('', { status: 500 });
    },
  });
  for (let i = 0; i < 32; i++)
    await assert.rejects(loader.load(`abcdefgh${String(i).padStart(3, '0')}`));
  await assert.rejects(loader.load(VIDEO), /session limit/);
  assert.equal(calls, 32);
});

test('real Defuddle fallback attempts cannot exceed the one-hundred-twenty-eight native-request session budget', async () => {
  let calls = 0;
  const loader = createCaptionLoader({
    fetch: async (input) => {
      calls++;
      return new URL(String(input)).pathname === '/watch'
        ? new Response(watch({}))
        : Response.json({});
    },
  });
  for (let i = 0; i < 32; i++) {
    const id = `abcdefgh${String(i).padStart(3, '0')}`;
    await assert.rejects(loader.load(id));
    await assert.rejects(loader.load(id, { retry: true }));
  }
  assert.equal(calls, 128);
});

test('local import rejects malformed, excessive and reversed cue times without synthesizing a partial transcript', () => {
  for (const text of [
    '',
    ' \n\t ',
    'x'.repeat(2 * 1024 * 1024 + 1),
    'x'.repeat(8193),
    'WEBVTT\n\nnot a cue',
    'WEBVTT\n\n00:12.000 --> 00:11.000\nBackwards',
    '00:99.000 --> 00:99.999\nInvalid',
    '168:00:01,000 --> 168:00:02,000\nToo late',
    '1:99 invalid',
    '1:05 later\n0:12 earlier',
    '**0:99** · Invalid',
    '**1:05** · Later\n**0:12** · Earlier',
    '**168:00:01** · Too late',
    '**0:12** · ',
    'Preface\n**0:12** · Ambiguous',
    Array(250).fill('.'.repeat(1000)).join('\n\n'),
  ])
    assert.throws(() => parsePastedTranscript(text));
});
