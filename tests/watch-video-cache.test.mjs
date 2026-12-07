import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  realpath,
  readFile,
  writeFile,
  readdir,
  rm,
  symlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cacheWatchVideo } from '../scripts/cache-watch-video.mjs';

const url = 'https://www.youtube.com/watch?v=CUNVluN4aXo';
const relative = 'attachments/arbor-videos/CUNVluN4aXo.mp4';
const validProbe = JSON.stringify({
  streams: [
    { codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p' },
    { codec_type: 'audio', codec_name: 'aac' },
  ],
  format: { duration: '123', format_name: 'mov,mp4,m4a,3gp,3g2,mj2' },
});
async function fixture(t, { outputBytes = 100, probe = validProbe, race = false } = {}) {
  const vault = await realpath(await mkdtemp(join(tmpdir(), 'arbor-cache-test-')));
  t.after(() => rm(vault, { recursive: true, force: true }));
  await mkdir(join(vault, '.obsidian'));
  await writeFile(join(vault, 'Human.md'), '---\nunknown: preserve\n---\nAuthored words.\n');
  const calls = [];
  const run = async (command, args) => {
    calls.push([command, args]);
    if (command === 'yt-dlp') {
      const template = args[args.indexOf('-o') + 1];
      await writeFile(template.replace('%(ext)s', 'mkv'), 'download');
    } else if (command === 'ffmpeg') await writeFile(args.at(-1), Buffer.alloc(outputBytes, 1));
    else if (command === 'ffprobe') {
      if (race) await writeFile(join(vault, relative), 'another writer');
      return probe;
    } else throw Error('Unexpected executable');
    return '';
  };
  return { vault, run, calls };
}

test('desktop cache command publishes only a verified MP4 without touching notes', async (t) => {
  const f = await fixture(t);
  const original = await readFile(join(f.vault, 'Human.md'));
  const result = await cacheWatchVideo({ url, vault: f.vault }, f.run);
  assert.deepEqual(result, { path: relative, bytes: 100, existing: false });
  assert.equal((await readFile(join(f.vault, relative))).length, 100);
  assert.deepEqual(await readFile(join(f.vault, 'Human.md')), original);
  assert.deepEqual(await readdir(join(f.vault, 'attachments/arbor-videos')), ['CUNVluN4aXo.mp4']);
  const download = f.calls.find(([cmd]) => cmd === 'yt-dlp')[1];
  for (const flag of ['--ignore-config', '--no-playlist', '--no-cache-dir'])
    assert.ok(download.includes(flag));
  assert.equal(download.at(-1), url);
  const encode = f.calls.find(([cmd]) => cmd === 'ffmpeg')[1];
  assert.ok(encode.includes('libx264'));
  assert.ok(encode.includes('aac'));
  assert.ok(encode.includes('+faststart'));
  assert.equal(encode.includes('-fs'), false, 'never truncate a video to meet its size budget');
});

test('existing compatible attachment is reused without downloading or overwriting', async (t) => {
  const f = await fixture(t);
  await cacheWatchVideo({ url, vault: f.vault }, f.run);
  f.calls.length = 0;
  const result = await cacheWatchVideo({ url, vault: f.vault }, f.run);
  assert.equal(result.existing, true);
  assert.deepEqual(
    f.calls.map(([cmd]) => cmd),
    ['ffprobe'],
  );
});

test('oversize transcoding output is not published or silently truncated', async (t) => {
  const f = await fixture(t, { outputBytes: 1_000_001 });
  await assert.rejects(cacheWatchVideo({ url, vault: f.vault, maxMb: 1 }, f.run), /exceeds/);
  assert.deepEqual(await readdir(join(f.vault, 'attachments/arbor-videos')), []);
});

test('wrong codec fails closed and removes only owned staging', async (t) => {
  const f = await fixture(t, { probe: validProbe.replace('h264', 'vp9') });
  await assert.rejects(cacheWatchVideo({ url, vault: f.vault }, f.run), /H.264/);
  assert.deepEqual(await readdir(join(f.vault, 'attachments/arbor-videos')), []);
});

test('another writer winning publication cannot be overwritten', async (t) => {
  const f = await fixture(t, { race: true });
  await assert.rejects(cacheWatchVideo({ url, vault: f.vault }, f.run), { code: 'EEXIST' });
  assert.equal(await readFile(join(f.vault, relative), 'utf8'), 'another writer');
  assert.deepEqual(await readdir(join(f.vault, 'attachments/arbor-videos')), ['CUNVluN4aXo.mp4']);
});

test('unsafe URL, playlist, and oversize budget fail before any executable runs', async (t) => {
  const f = await fixture(t);
  for (const options of [
    { url: 'https://example.com/watch?v=CUNVluN4aXo' },
    { url: 'https://youtube.com/playlist?list=abc' },
    { maxMb: 200 },
    { maxMb: NaN },
    { maxMb: -1 },
  ])
    await assert.rejects(cacheWatchVideo({ url, vault: f.vault, ...options }, f.run));
  assert.deepEqual(f.calls, []);
});

test('symlinked attachment directories are never followed', async (t) => {
  const f = await fixture(t);
  const outside = await realpath(await mkdtemp(join(tmpdir(), 'arbor-cache-outside-')));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'Human.mp4'), 'untouched');
  await symlink(outside, join(f.vault, 'attachments'));
  await assert.rejects(cacheWatchVideo({ url, vault: f.vault }, f.run), /real directory/);
  assert.deepEqual(f.calls, []);
  assert.equal(await readFile(join(outside, 'Human.mp4'), 'utf8'), 'untouched');
});
