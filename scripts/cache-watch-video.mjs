import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, link } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { youtubeDestination } from '../src/platform/youtube.ts';
import { localVideoPath, MAX_LOCAL_VIDEO_BYTES } from '../src/watch/local-video.ts';

const exec = promisify(execFile);
async function run(command, args) {
  const { stdout } = await exec(command, args, { timeout: 30 * 60_000, maxBuffer: 2_000_000 });
  return stdout;
}
async function exists(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
}
async function directory(path, create = false) {
  if (create)
    await mkdir(path, { recursive: false }).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error(`Not a real directory: ${path}`);
  return stat;
}
const same = (a, b) => a.dev === b.dev && a.ino === b.ino && b.isDirectory() && !b.isSymbolicLink();

/** Desktop-only command. No note edits, login cookies, playlist downloads, or overwrites. */
export async function cacheWatchVideo({ url, vault, maxMb = 190 }, execute = run) {
  const destination = youtubeDestination(url);
  if (destination?.kind !== 'video' || !destination.videoId)
    throw new Error('Supply one supported YouTube video URL, not a playlist or channel.');
  if (!Number.isInteger(maxMb) || maxMb < 1 || maxMb * 1_000_000 > MAX_LOCAL_VIDEO_BYTES)
    throw new Error('max-mb must be an integer between 1 and 190 (decimal MB).');
  if (typeof vault !== 'string' || !vault.trim()) throw new Error('Supply the vault directory.');
  const root = resolve(vault);
  if ((await realpath(root)) !== root) throw new Error('Symlinked vault paths are not supported.');
  await directory(root);
  await directory(join(root, '.obsidian'));
  const relative = localVideoPath(destination.videoId);
  const target = join(root, relative);
  const attachments = dirname(dirname(target));
  await directory(attachments, true);
  const parent = dirname(target);
  const owner = await directory(parent, true);
  const maxBytes = maxMb * 1_000_000;
  const validate = async (path) => {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > maxBytes)
      throw new Error(`Video is unsafe, empty, or exceeds the ${maxMb} MB file budget.`);
    const data = JSON.parse(
      await execute('ffprobe', [
        '-v',
        'error',
        '-show_streams',
        '-show_format',
        '-of',
        'json',
        path,
      ]),
    );
    const videos = data.streams?.filter((stream) => stream.codec_type === 'video') ?? [];
    const audio = data.streams?.filter((stream) => stream.codec_type === 'audio') ?? [];
    if (
      videos.length !== 1 ||
      videos[0].codec_name !== 'h264' ||
      videos[0].pix_fmt !== 'yuv420p' ||
      audio.some((stream) => stream.codec_name !== 'aac') ||
      !Number.isFinite(Number(data.format?.duration)) ||
      Number(data.format.duration) <= 0 ||
      !data.format?.format_name?.split(',').includes('mp4')
    )
      throw new Error('Expected a nonempty H.264/yuv420p MP4 with AAC audio (when present).');
    return stat.size;
  };
  if (await exists(target)) {
    const bytes = await validate(target);
    return { path: relative, bytes, existing: true };
  }
  // Hidden staging files stay out of Sync; only the verified completed MP4 is published.
  const temporary = await mkdtemp(join(parent, '.download-'));
  const temporaryOwner = await lstat(temporary);
  try {
    await execute('yt-dlp', [
      '--ignore-config',
      '--no-cache-dir',
      '--no-playlist',
      '--no-part',
      '--no-progress',
      '--match-filter',
      '!is_live',
      '--max-filesize',
      String(maxBytes),
      '-f',
      'bv*[height<=720]+ba/b[height<=720]',
      '--merge-output-format',
      'mkv',
      '-o',
      join(temporary, 'source.%(ext)s'),
      '--',
      `https://www.youtube.com/watch?v=${destination.videoId}`,
    ]);
    const inputs = (await readdir(temporary)).filter((name) =>
      /^source\.(mp4|mkv|webm)$/u.test(name),
    );
    if (inputs.length !== 1) throw new Error('No single complete downloaded video was produced.');
    const output = join(temporary, 'ready.mp4');
    await execute('ffmpeg', [
      '-nostdin',
      '-v',
      'error',
      '-n',
      '-i',
      join(temporary, inputs[0]),
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-sn',
      '-dn',
      '-vf',
      "scale=-2:'min(720,ih)'",
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-movflags',
      '+faststart',
      output,
    ]);
    const bytes = await validate(output);
    if (!same(owner, await lstat(parent)) || (await realpath(parent)) !== parent)
      throw new Error('The attachment folder changed; do not publish the video.');
    // Same-filesystem hard link is atomic and fails if anything already occupies target.
    await link(output, target);
    return { path: relative, bytes, existing: false };
  } finally {
    if (same(temporaryOwner, await lstat(temporary))) await rm(temporary, { recursive: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({
      options: {
        url: { type: 'string' },
        vault: { type: 'string' },
        'max-mb': { type: 'string', default: '190' },
        help: { type: 'boolean' },
      },
    });
    if (values.help)
      console.log(
        'npm run cache:watch -- --vault /path/to/vault --url YOUTUBE_URL [--max-mb 190]\nRequires yt-dlp, ffmpeg and ffprobe on PATH. Downloads only content you are permitted to save.',
      );
    else
      console.log(
        JSON.stringify(
          await cacheWatchVideo({
            url: values.url,
            vault: values.vault,
            maxMb: Number(values['max-mb']),
          }),
          null,
          2,
        ),
      );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
