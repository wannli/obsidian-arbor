import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const { captionFetch, setRequest } = await bundleTest(
  "export {captionFetch} from './src/watch/http.ts'; export {setRequest} from 'obsidian';",
  {
    obsidian: `let handler; export function setRequest(value) {handler=value;} export function requestUrl(options) {return handler(options);}`,
  },
);

test('caption transport carries Defuddle GET and JSON POST through native HTTP without browser credentials', async () => {
  const calls = [];
  setRequest(async (options) => {
    calls.push(options);
    return { status: 200, text: '{"ok":true}', headers: { 'content-type': 'application/json' } };
  });
  const response = await captionFetch(
    'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Defuddle-test' },
      body: '{"videoId":"abcdefghijk"}',
    },
  );
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body, '{"videoId":"abcdefghijk"}');
  assert.equal(calls[0].headers['user-agent'], 'Defuddle-test');
  assert.equal(calls[0].throw, false);
  assert.equal(calls[0].headers.cookie, undefined);
  await captionFetch('https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].body, undefined);
});

test('caption transport preserves rate-limit failures instead of treating them as successful content', async () => {
  setRequest(async () => ({ status: 429, text: 'blocked', headers: { 'retry-after': '60' } }));
  const response = await captionFetch('https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(response.ok, false);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '60');
});

test('caption transport refuses credentials and non-YouTube destinations before native HTTP', async () => {
  let calls = 0;
  setRequest(async () => {
    calls++;
    throw new Error('should not request');
  });
  for (const [url, init] of [
    ['https://evil.test/', {}],
    ['http://www.youtube.com/watch?v=abcdefghijk', {}],
    ['https://youtube.com.evil.test/', {}],
    ['https://www.youtube.com/watch?v=abcdefghijk', { headers: { Cookie: 'private' } }],
    ['https://www.youtube.com/watch?v=abcdefghijk', { headers: { Authorization: 'private' } }],
  ])
    await assert.rejects(captionFetch(url, init));
  assert.equal(calls, 0);
});

test('caption transport ignores late native responses after cancellation and skips pre-cancelled requests', async () => {
  let finish;
  let calls = 0;
  setRequest(() => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    captionFetch('https://www.youtube.com/watch?v=abcdefghijk', { signal: abort.signal }),
  );
  assert.equal(calls, 0);
  const active = new AbortController();
  const pending = captionFetch('https://www.youtube.com/watch?v=abcdefghijk', {
    signal: active.signal,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  active.abort();
  finish({ status: 200, text: 'late', headers: {} });
  await assert.rejects(pending);
});
