import test from 'node:test';
import assert from 'node:assert/strict';
import {
  youtubeDestination,
  youtubeFromProperties,
  youtubeTimeUrl,
} from '../src/platform/youtube.ts';

const id = 'dQw4w9WgXcQ';

test('recognizes supported video URL forms and emits canonical URLs', () => {
  for (const input of [
    `https://youtube.com/watch?v=${id}`,
    `https://m.youtube.com/shorts/${id}`,
    `https://music.youtube.com/live/${id}`,
    `https://youtube-nocookie.com/embed/${id}`,
    `https://youtu.be/${id}`,
    `https://www.youtu.be/${id}`,
  ]) {
    assert.deepEqual(youtubeDestination(input), {
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${id}`,
      videoId: id,
      seconds: 0,
    });
  }
});

test('rejects hostile hosts, credentials, protocols, and non-string inputs', () => {
  for (const input of [
    `https://youtube.com.evil.test/watch?v=${id}`,
    `https://notyoutube.com/watch?v=${id}`,
    `https://youtube.com@evil.test/watch?v=${id}`,
    `https://user:pass@youtube.com/watch?v=${id}`,
    `javascript:https://youtube.com/watch?v=${id}`,
    `https://example.com/watch?v=${id}`,
    null,
  ])
    assert.equal(youtubeDestination(input), undefined, String(input));
});

test('keeps unsupported YouTube pages as other and safely recognizes playlist context', () => {
  assert.equal(youtubeDestination('https://www.youtube.com/@channel').kind, 'other');
  assert.equal(youtubeDestination('https://youtube.com/watch?v=bad').kind, 'other');
  assert.deepEqual(youtubeDestination('https://youtube.com/playlist?list=PLabc'), {
    kind: 'playlist',
    url: 'https://www.youtube.com/playlist?list=PLabc',
    playlistId: 'PLabc',
    seconds: 0,
  });
  assert.deepEqual(
    youtubeDestination(`https://youtube.com/watch?v=${id}&list=PLabc`).playlistId,
    'PLabc',
  );
});

test('parses time values and creates safe timestamp URLs', () => {
  for (const [query, seconds] of [
    ['t=1h2m3s', 3723],
    ['start=42', 42],
    ['time_continue=17', 17],
    ['#t=2m3s', 123],
  ]) {
    assert.equal(youtubeDestination(`https://youtube.com/watch?v=${id}&${query}`).seconds, seconds);
  }
  const destination = youtubeDestination(`https://youtu.be/${id}`);
  assert.equal(youtubeTimeUrl(destination, 3723.9), `https://www.youtube.com/watch?v=${id}&t=3723`);
  assert.equal(
    youtubeTimeUrl(destination, 604_801),
    `https://www.youtube.com/watch?v=${id}&t=604800`,
  );
  assert.equal(youtubeDestination(`https://youtube.com/watch?v=${id}&t=604801`).seconds, 0);
  const playlist = youtubeDestination('https://youtube.com/playlist?list=PLabc');
  assert.equal(youtubeTimeUrl(playlist, 12), playlist.url);
  assert.equal(
    youtubeDestination(`https://youtube.com/watch?v=${id}%3Cscript%3E`).videoId,
    undefined,
  );
});

test('unwraps safe YouTube attribution and redirect links only', () => {
  assert.equal(
    youtubeDestination(
      `https://youtube.com/attribution_link?u=${encodeURIComponent(`/watch?v=${id}`)}`,
    ).videoId,
    id,
  );
  assert.equal(
    youtubeDestination(
      `https://youtube.com/redirect?q=${encodeURIComponent(`https://youtube.com/watch?v=${id}`)}`,
    ).videoId,
    id,
  );
  assert.equal(
    youtubeDestination('https://youtube.com/redirect?q=https%3A%2F%2Fevil.test%2F').kind,
    'other',
  );
});

test('property routing prefers a valid YouTube URL and only falls back when URL is blank', () => {
  assert.equal(
    youtubeFromProperties({ url: `https://youtube.com/watch?v=${id}`, source: 'article' }).videoId,
    id,
  );
  assert.equal(
    youtubeFromProperties({
      url: 'https://example.com/story',
      source: `https://youtube.com/watch?v=${id}`,
    }),
    undefined,
  );
  assert.equal(
    youtubeFromProperties({ url: ' ', source: `https://youtube.com/watch?v=${id}` }).videoId,
    id,
  );
  assert.equal(youtubeFromProperties({ source: `https://youtube.com/watch?v=${id}` }).videoId, id);
});
