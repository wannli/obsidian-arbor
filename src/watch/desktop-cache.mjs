import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  link,
  open,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { localVideoPath, MAX_LOCAL_VIDEO_BYTES } from './local-video.ts';

const DEFAULT_BUDGET = MAX_LOCAL_VIDEO_BYTES;
const ledgerName = '.arbor-watch-cache.json';
const hashFile = (path) =>
  new Promise((resolveHash, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
const exists = async (path) => {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
};
const isDirectory = (stat) => stat?.isDirectory() && !stat.isSymbolicLink();
const sameFile = (a, b) =>
  a &&
  b &&
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.isFile() &&
  b.isFile() &&
  !a.isSymbolicLink() &&
  !b.isSymbolicLink();
const sameFingerprintStat = (a, b) =>
  sameFile(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const sameDirectory = (a, b) =>
  a &&
  b &&
  a.isDirectory() &&
  b.isDirectory() &&
  !a.isSymbolicLink() &&
  !b.isSymbolicLink() &&
  a.dev === b.dev &&
  a.ino === b.ino;
async function pinDirectories(root, attachments, folder) {
  const [rootPath, attachmentsPath, folderPath] = await Promise.all([
    realpath(root),
    realpath(attachments),
    realpath(folder),
  ]);
  if (rootPath !== root || attachmentsPath !== attachments || folderPath !== folder)
    throw new Error('Cache ancestry is symlinked or moved; preserving files.');
  const [rootStat, attachmentsStat, folderStat] = await Promise.all([
    lstat(root),
    lstat(attachments),
    lstat(folder),
  ]);
  if (!isDirectory(rootStat) || !isDirectory(attachmentsStat) || !isDirectory(folderStat))
    throw new Error('Cache ancestry is not composed of real directories; preserving files.');
  return { rootStat, attachmentsStat, folderStat };
}
async function ancestryIsPinned(root, attachments, folder, pinned) {
  try {
    const now = await pinDirectories(root, attachments, folder);
    return (
      sameDirectory(now.rootStat, pinned.rootStat) &&
      sameDirectory(now.attachmentsStat, pinned.attachmentsStat) &&
      sameDirectory(now.folderStat, pinned.folderStat)
    );
  } catch {
    return false;
  }
}

function executablePath(toolPath) {
  const separator = process.platform === 'win32' ? ';' : ':';
  const common =
    process.platform === 'darwin'
      ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
      : ['/usr/local/bin', '/usr/bin', '/bin'];
  return [...(toolPath ? [toolPath] : []), ...common, process.env.PATH ?? ''].join(separator);
}
function runTool(command, args, signal, toolPath) {
  if (signal?.aborted)
    return Promise.reject(signal.reason ?? new Error('Cache operation cancelled.'));
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, PATH: executablePath(toolPath), YTDLP_NO_CONFIG: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    let stdout = '',
      stderr = '',
      bytes = 0,
      settled = false,
      terminationTimer,
      timeoutTimer;
    const terminate = () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      try {
        process.platform === 'win32' ? child.kill('SIGTERM') : process.kill(-child.pid, 'SIGTERM');
      } catch {}
      terminationTimer = setTimeout(() => {
        try {
          process.platform === 'win32'
            ? child.kill('SIGKILL')
            : process.kill(-child.pid, 'SIGKILL');
        } catch {}
      }, 1500);
    };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      clearTimeout(terminationTimer);
      signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolveRun(value);
    };
    const abort = () => terminate();
    const collect = (stream, destination) =>
      stream.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > 2_000_000) {
          stderr = 'Tool output exceeded the 2 MB limit.';
          terminate();
          return;
        }
        if (destination === 'stdout') stdout += chunk.toString();
        else stderr += chunk.toString();
      });
    collect(child.stdout, 'stdout');
    collect(child.stderr, 'stderr');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    timeoutTimer = setTimeout(() => {
      stderr = `${command} exceeded the 30-minute timeout.`;
      terminate();
    }, 30 * 60_000);
    child.once('error', (error) => finish(error));
    child.once('close', (code, killedBy) => {
      if (signal?.aborted) finish(signal.reason ?? new Error('Cache operation cancelled.'));
      else if (
        code !== 0 ||
        stderr === 'Tool output exceeded the 2 MB limit.' ||
        stderr.includes('30-minute timeout.')
      )
        finish(
          new Error(
            `${command} failed${killedBy ? ` (${killedBy})` : ''}: ${stderr.trim() || `exit ${code}`}`,
          ),
        );
      else finish(undefined, stdout);
    });
  });
}

async function validate(path, execute, signal, toolPath, maxBytes = DEFAULT_BUDGET) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > maxBytes)
    throw new Error(
      `Video is unsafe, empty, or exceeds the ${Math.floor(maxBytes / 1e6)} MB file budget.`,
    );
  const raw = await execute(
    'ffprobe',
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path],
    signal,
    toolPath,
  );
  const data = JSON.parse(raw);
  const videos = data.streams?.filter((s) => s.codec_type === 'video') ?? [];
  const audio = data.streams?.filter((s) => s.codec_type === 'audio') ?? [];
  if (
    videos.length !== 1 ||
    videos[0].codec_name !== 'h264' ||
    videos[0].pix_fmt !== 'yuv420p' ||
    audio.some((s) => s.codec_name !== 'aac') ||
    !Number.isFinite(Number(data.format?.duration)) ||
    Number(data.format.duration) <= 0 ||
    !data.format?.format_name?.split(',').includes('mp4')
  )
    throw new Error('Expected a nonempty H.264/yuv420p MP4 with AAC audio (when present).');
  return stat;
}

async function readLedger(path) {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error('Cache ownership ledger is not a regular file.');
    const value = JSON.parse(await readFile(path, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Cache ownership ledger has an unsupported shape; preserving it.');
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}
async function restoreQuarantine(quarantine, target, safe) {
  if (!(await safe())) return false;
  try {
    await link(quarantine, target);
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
  if (!(await safe())) return false;
  await rm(quarantine);
  return true;
}
async function writeLedger(path, ledger, safe, signal) {
  const parent = dirname(path);
  const temp = join(
    parent,
    `.arbor-ledger-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  if (!(await safe())) throw new Error('Cache ancestry changed; ownership ledger was not written.');
  if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
  const handle = await open(temp, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify(ledger));
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    if (!(await safe()))
      throw new Error('Cache ancestry changed; ownership ledger was not written.');
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    await rename(temp, path);
  } catch (error) {
    if (await safe()) await rm(temp, { force: true });
    throw error;
  }
}

async function cacheCore(
  { url, videoId, vault, maxMb = 190 },
  execute = runTool,
  signal,
  toolPath,
  current = async () => true,
  phase,
) {
  if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
  if (!Number.isInteger(maxMb) || maxMb < 1 || maxMb * 1_000_000 > DEFAULT_BUDGET)
    throw new Error('max-mb must be an integer between 1 and 190 (decimal MB).');
  const root = resolve(vault);
  if ((await realpath(root)) !== root) throw new Error('Symlinked vault paths are not supported.');
  const rootStat = await lstat(root);
  if (!isDirectory(rootStat)) throw new Error('Vault root must be a real directory.');
  const configStat = await lstat(join(root, '.obsidian'));
  if (!isDirectory(configStat)) throw new Error('Vault .obsidian must be a real directory.');
  const relative = localVideoPath(videoId);
  const target = join(root, relative);
  const attachments = dirname(dirname(target));
  await mkdir(attachments).catch((e) => {
    if (e.code !== 'EEXIST') throw e;
  });
  const attachmentStat = await lstat(attachments);
  if (!isDirectory(attachmentStat)) throw new Error(`Not a real directory: ${attachments}`);
  const parent = dirname(target);
  await mkdir(parent).catch((e) => {
    if (e.code !== 'EEXIST') throw e;
  });
  const pinned = await pinDirectories(root, attachments, parent);
  const existing = await exists(target);
  if (existing) {
    const stat = await validate(target, execute, signal, toolPath, maxMb * 1e6);
    if (!(await ancestryIsPinned(root, attachments, parent, pinned)))
      throw new Error('Cache ancestry changed; existing attachment is preserved.');
    return { path: relative, bytes: stat.size, existing: true, stat, pinned };
  }
  const temporary = await mkdtemp(join(parent, '.download-'));
  const temporaryOwner = await lstat(temporary);
  const notifyPhase = async (status) => {
    if (!phase) return;
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    if (!(await current())) throw new Error('Cache request is no longer current.');
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    await phase(status);
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    if (!(await current())) throw new Error('Cache request is no longer current.');
    if (
      !(await ancestryIsPinned(root, attachments, parent, pinned)) ||
      !sameDirectory(temporaryOwner, await lstat(temporary))
    )
      throw new Error('Cache staging ancestry changed; no tool was started.');
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
  };
  try {
    await notifyPhase('downloading');
    await execute(
      'yt-dlp',
      [
        '--ignore-config',
        '--no-cache-dir',
        '--no-playlist',
        '--no-part',
        '--no-progress',
        '--match-filter',
        '!is_live',
        '--max-filesize',
        String(maxMb * 1_000_000),
        '-f',
        'bv*[height<=720]+ba/b[height<=720]',
        '--merge-output-format',
        'mkv',
        '-o',
        join(temporary, 'source.%(ext)s'),
        '--',
        url ?? `https://www.youtube.com/watch?v=${videoId}`,
      ],
      signal,
      toolPath,
    );
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    const inputs = (await readdir(temporary)).filter((name) =>
      /^source\.(mp4|mkv|webm)$/u.test(name),
    );
    if (inputs.length !== 1) throw new Error('No single complete downloaded video was produced.');
    const output = join(temporary, 'ready.mp4');
    await notifyPhase('encoding');
    await execute(
      'ffmpeg',
      [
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
      ],
      signal,
      toolPath,
    );
    const stat = await validate(output, execute, signal, toolPath, maxMb * 1e6);
    const publishedSha256 = await hashFile(output);
    const afterOutputHash = await lstat(output);
    if (!sameFingerprintStat(stat, afterOutputHash))
      throw new Error('The staged video changed during ownership verification.');
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    if (!(await current()))
      throw new Error('Cache request is no longer current; video was not published.');
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    if (!(await ancestryIsPinned(root, attachments, parent, pinned)))
      throw new Error('The attachment ancestry changed; do not publish the video.');
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    await link(output, target);
    return {
      path: relative,
      bytes: stat.size,
      existing: false,
      stat: await lstat(target),
      sha256: publishedSha256,
      pinned,
    };
  } finally {
    const now = await exists(temporary);
    if (
      now &&
      temporaryOwner.dev === now.dev &&
      temporaryOwner.ino === now.ino &&
      now.isDirectory() &&
      !now.isSymbolicLink() &&
      (await ancestryIsPinned(root, attachments, parent, pinned))
    )
      await rm(temporary, { recursive: true });
  }
}

export function createDesktopVideoCache(vaultRoot, options = {}) {
  const toolPath = options.toolPath ?? process.env.ARBOR_WATCH_TOOL_PATH;
  const execute = (command, args, signal) => runTool(command, args, signal, toolPath);
  const root = resolve(vaultRoot);
  const verified = new Map();
  const locations = (id) => {
    const path = localVideoPath(id);
    const target = join(root, path);
    return {
      path,
      target,
      folder: dirname(target),
      ledgerPath: join(dirname(dirname(target)), ledgerName),
    };
  };
  async function present(id) {
    const { target, ledgerPath, folder } = locations(id);
    const attachments = dirname(dirname(target));
    try {
      const pinned = await pinDirectories(root, attachments, folder);
      const stat = await lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > DEFAULT_BUDGET)
        return false;
      const expected = (await readLedger(ledgerPath))[id];
      if (
        !expected ||
        expected.size !== stat.size ||
        expected.dev !== String(stat.dev) ||
        expected.ino !== String(stat.ino)
      ) {
        verified.delete(id);
        return false;
      }
      const cached = verified.get(id);
      if (
        cached &&
        cached.sha256 === expected.sha256 &&
        cached.size === expected.size &&
        sameFingerprintStat(stat, cached.stat) &&
        (await ancestryIsPinned(root, attachments, folder, pinned))
      )
        return true;
      const fingerprint = await hashFile(target);
      const latest = await lstat(target);
      if (
        !sameFingerprintStat(stat, latest) ||
        latest.size !== stat.size ||
        fingerprint !== expected.sha256 ||
        !(await ancestryIsPinned(root, attachments, folder, pinned))
      ) {
        verified.delete(id);
        return false;
      }
      verified.set(id, { sha256: fingerprint, size: latest.size, stat: latest });
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      if (/ancestry|directory|symlink/iu.test(error.message)) return false;
      throw error;
    }
  }
  async function ensure(id, current, signal, phase) {
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    if (!(await current())) return;
    const result = await cacheCore(
      { videoId: id, vault: root },
      execute,
      signal,
      toolPath,
      current,
      phase,
    );
    if (signal?.aborted) throw signal.reason ?? new Error('Cache operation cancelled.');
    if (!(await current())) return;
    const { target, ledgerPath } = locations(id);
    const stat = await lstat(target);
    if (
      (result.existing && !sameFingerprintStat(result.stat, stat)) ||
      (!result.existing && (!sameFile(result.stat, stat) || result.stat.size !== stat.size))
    )
      return;
    const sha256 = await hashFile(target);
    const afterHash = await lstat(target);
    if (!sameFingerprintStat(stat, afterHash)) return;
    if (signal?.aborted || !(await current())) return;
    const pinned = result.pinned;
    const attachments = dirname(dirname(target));
    const folder = dirname(target);
    const safe = () => ancestryIsPinned(root, attachments, folder, pinned);
    if (!(await safe())) return;
    const ledger = await readLedger(ledgerPath);
    if (signal?.aborted || !(await current()) || !(await safe())) return;
    const prior = ledger[id];
    if (!result.existing && result.sha256 !== sha256)
      throw new Error('Newly published video changed before ownership recording; preserving it.');
    if (
      result.existing &&
      prior &&
      (prior.sha256 !== sha256 ||
        prior.size !== afterHash.size ||
        prior.dev !== String(afterHash.dev) ||
        prior.ino !== String(afterHash.ino))
    )
      throw new Error('Existing attachment no longer matches its ownership record; preserving it.');
    const fingerprint = {
      sha256,
      size: afterHash.size,
      dev: String(afterHash.dev),
      ino: String(afterHash.ino),
    };
    ledger[id] = fingerprint;
    await writeLedger(ledgerPath, ledger, safe, signal);
    if (await safe()) verified.set(id, { ...fingerprint, stat: afterHash });
  }
  async function remove(id, current, signal) {
    const { target, folder, ledgerPath } = locations(id);
    const attachments = dirname(dirname(target));
    let pinned;
    try {
      pinned = await pinDirectories(root, attachments, folder);
    } catch {
      return;
    }
    const safe = () => ancestryIsPinned(root, attachments, folder, pinned);
    if (signal?.aborted || !(await current()) || !(await safe())) return;
    const ledger = await readLedger(ledgerPath);
    const expected = ledger[id];
    if (!expected || signal?.aborted || !(await current()) || !(await safe())) return;
    const initial = await exists(target);
    if (!initial || !initial.isFile() || initial.isSymbolicLink()) return;
    const fingerprint = { sha256: await hashFile(target), size: initial.size };
    const afterHash = await exists(target);
    if (
      !sameFingerprintStat(initial, afterHash) ||
      fingerprint.sha256 !== expected.sha256 ||
      fingerprint.size !== expected.size ||
      expected.dev !== String(initial.dev) ||
      expected.ino !== String(initial.ino) ||
      signal?.aborted ||
      !(await current()) ||
      !(await safe())
    )
      return;
    const check = await exists(target);
    if (
      !sameFingerprintStat(initial, check) ||
      signal?.aborted ||
      !(await current()) ||
      !(await safe())
    )
      return;
    const quarantine = join(
      folder,
      `.remove-${id}-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    );
    if (signal?.aborted) return;
    await rename(target, quarantine);
    try {
      const moved = await lstat(quarantine);
      const movedFingerprint = { sha256: await hashFile(quarantine), size: moved.size };
      const contentMatches =
        sameFile(initial, moved) &&
        movedFingerprint.sha256 === expected.sha256 &&
        movedFingerprint.size === expected.size;
      if (signal?.aborted || !(await current()) || !(await safe()) || !contentMatches) {
        await restoreQuarantine(quarantine, target, safe);
        return;
      }
      if (!(await safe()) || signal?.aborted) return;
      const beforeRemove = await exists(quarantine);
      if (!sameFingerprintStat(moved, beforeRemove)) {
        if (beforeRemove?.isFile() && !beforeRemove.isSymbolicLink())
          await restoreQuarantine(quarantine, target, safe);
        return;
      }
      await rm(quarantine);
      verified.delete(id);
      if (!(await safe())) return;
      const latest = await readLedger(ledgerPath);
      if (
        latest[id]?.sha256 === expected.sha256 &&
        latest[id]?.size === expected.size &&
        latest[id]?.dev === expected.dev &&
        latest[id]?.ino === expected.ino
      ) {
        delete latest[id];
        await writeLedger(ledgerPath, latest, safe);
      }
    } catch (error) {
      await restoreQuarantine(quarantine, target, safe).catch(() => {});
      throw error;
    }
  }
  return Object.freeze({ present, ensure, remove });
}

// Shared with the public CLI to preserve its existing API and injected runner tests.
export async function cacheWatchVideo(
  { url, vault, maxMb = 190 },
  execute = async (command, args) =>
    runTool(command, args, undefined, process.env.ARBOR_WATCH_TOOL_PATH),
) {
  const { youtubeDestination } = await import('../platform/youtube.ts');
  const destination = youtubeDestination(url);
  if (destination?.kind !== 'video' || !destination.videoId)
    throw new Error('Supply one supported YouTube video URL, not a playlist or channel.');
  if (typeof vault !== 'string' || !vault.trim()) throw new Error('Supply the vault directory.');
  const result = await cacheCore(
    {
      url: `https://www.youtube.com/watch?v=${destination.videoId}`,
      videoId: destination.videoId,
      vault,
      maxMb,
    },
    execute,
    undefined,
    process.env.ARBOR_WATCH_TOOL_PATH,
  );
  return { path: result.path, bytes: result.bytes, existing: result.existing };
}
