import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  realpath,
  writeFile,
  readFile,
  lstat,
  rm,
  readdir,
  utimes,
  rename,
  symlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createDesktopVideoCache } from '../src/watch/desktop-cache.mjs';

const id = 'CUNVluN4aXo';
const relative = `attachments/arbor-videos/${id}.mp4`;
const probe = JSON.stringify({
  streams: [
    { codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p' },
    { codec_type: 'audio', codec_name: 'aac' },
  ],
  format: { duration: '20', format_name: 'mov,mp4,m4a' },
});
async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'arbor-desktop-cache-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.obsidian'));
  const bin = join(root, 'tools');
  await mkdir(bin);
  const scripts = {
    'yt-dlp': `#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\nshift\nprintf download > "$(printf '%s' "$1" | sed 's/%(ext)s/mkv/')"\n`,
    ffmpeg: `#!/bin/sh\nfor out do :; done\nprintf 'fake-mp4-content' > "$out"\n`,
    ffprobe: `#!/bin/sh\nprintf '%s' '${probe}'\n`,
  };
  for (const [name, content] of Object.entries(scripts)) {
    const path = join(bin, name);
    await writeFile(path, content, { mode: 0o755 });
  }
  const cache = createDesktopVideoCache(root, { toolPath: bin });
  return { root, cache, target: join(root, relative) };
}

test('present only recognizes regular, nonempty, in-budget deterministic attachment', async (t) => {
  const f = await fixture(t);
  assert.equal(await f.cache.present(id), false);
  await mkdir(join(f.root, 'attachments/arbor-videos'), { recursive: true });
  await writeFile(f.target, 'valid-size');
  assert.equal(
    await f.cache.present(id),
    false,
    'unledgered/manual attachment is not managed-present',
  );
  await rm(f.target);
  await writeFile(f.target, '');
  assert.equal(await f.cache.present(id), false);
});

test('ensure downloads, verifies, publishes atomically, and records only its successful ownership fingerprint', async (t) => {
  const f = await fixture(t);
  let wanted = true;
  await f.cache.ensure(id, async () => wanted, new AbortController().signal);
  assert.equal(await f.cache.present(id), true);
  const ledger = JSON.parse(
    await readFile(join(f.root, 'attachments', '.arbor-watch-cache.json'), 'utf8'),
  );
  assert.equal(ledger[id].size, (await lstat(f.target)).size);
  assert.match(ledger[id].sha256, /^[a-f0-9]{64}$/);
  const before = await readFile(f.target);
  await f.cache.ensure(id, async () => true, new AbortController().signal);
  assert.deepEqual(
    await readFile(f.target),
    before,
    'compatible target is reused without overwrite',
  );
});

test('ensure awaits downloading/encoding phase notifications before the matching tool and adoption emits neither', async (t) => {
  const f = await fixture(t);
  const order = join(f.root, 'phase-order');
  for (const tool of ['yt-dlp', 'ffmpeg']) {
    const path = join(f.root, 'tools', tool);
    const script = await readFile(path, 'utf8');
    await writeFile(
      path,
      script.replace('#!/bin/sh\n', `#!/bin/sh\nprintf '${tool}\\n' >> '${order}'\n`),
    );
  }
  const phase = async (status) => {
    await writeFile(order, `${status}\n`, { flag: 'a' });
  };
  await f.cache.ensure(id, async () => true, new AbortController().signal, phase);
  assert.equal(await readFile(order, 'utf8'), 'downloading\nyt-dlp\nencoding\nffmpeg\n');
  assert.equal(await f.cache.present(id), true);
  await f.cache.ensure(id, async () => true, new AbortController().signal, phase);
  assert.equal(await readFile(order, 'utf8'), 'downloading\nyt-dlp\nencoding\nffmpeg\n');
});

for (const phase of ['downloading', 'encoding']) {
  for (const loss of ['current', 'abort']) {
    test(`ensure rechecks ${loss} after awaiting ${phase} and cleans only its owned staging`, async (t) => {
      const f = await fixture(t);
      const controller = new AbortController();
      let wanted = true;
      const phases = [];
      const forbiddenTool = phase === 'downloading' ? 'yt-dlp' : 'ffmpeg';
      const marker = join(f.root, 'unexpected-tool');
      const tool = join(f.root, 'tools', forbiddenTool);
      const script = await readFile(tool, 'utf8');
      await writeFile(tool, script.replace('#!/bin/sh\n', `#!/bin/sh\nprintf ran > '${marker}'\n`));
      await assert.rejects(
        f.cache.ensure(
          id,
          async () => wanted,
          controller.signal,
          async (status) => {
            phases.push(status);
            if (status === phase) {
              await new Promise((resolve) => setImmediate(resolve));
              if (loss === 'current') wanted = false;
              else controller.abort(Error('plugin unloaded'));
            }
          },
        ),
        /no longer current|plugin unloaded/,
      );
      assert.deepEqual(
        phases,
        phase === 'downloading' ? ['downloading'] : ['downloading', 'encoding'],
      );
      assert.equal(
        await readFile(marker).catch(() => undefined),
        undefined,
        'the next tool must not start',
      );
      assert.equal(await f.cache.present(id), false);
      assert.deepEqual(await readdir(join(f.root, 'attachments', 'arbor-videos')), []);
    });
  }
}

test('phase callback ancestry replacement cannot start a tool in a moved staging directory', async (t) => {
  const f = await fixture(t);
  const folder = join(f.root, 'attachments', 'arbor-videos');
  const moved = join(f.root, 'moved-videos');
  await assert.rejects(
    f.cache.ensure(
      id,
      async () => true,
      new AbortController().signal,
      async () => {
        await rename(folder, moved);
        await symlink(moved, folder);
      },
    ),
    /ancestry/,
  );
  const entries = await readdir(moved);
  assert.equal(entries.length, 1);
  assert.ok(entries[0].startsWith('.download-'));
  assert.deepEqual(
    await readdir(join(moved, entries[0])),
    [],
    'no tool wrote into the replaced ancestry',
  );
});

test('an existing unrecorded attachment edited in place during ffprobe is not adopted', async (t) => {
  const f = await fixture(t);
  await mkdir(join(f.root, 'attachments', 'arbor-videos'), { recursive: true });
  await writeFile(f.target, 'manual-original!!');
  const replacement = 'manual-edit!!!!!!';
  assert.equal(Buffer.byteLength(replacement), Buffer.byteLength('manual-original!!'));
  await writeFile(
    join(f.root, 'tools', 'ffprobe'),
    `#!/bin/sh\nprintf '%s' '${replacement}' > '${f.target}'\nprintf '%s' '${probe}'\n`,
    { mode: 0o755 },
  );
  await f.cache.ensure(id, async () => true, new AbortController().signal);
  assert.equal(await f.cache.present(id), false);
  assert.equal(await readFile(f.target, 'utf8'), replacement);
  assert.equal(
    await readFile(join(f.root, 'attachments', '.arbor-watch-cache.json'), 'utf8').catch(
      () => undefined,
    ),
    undefined,
    'unstable external file receives no ownership record',
  );
  await f.cache.remove(id, async () => true, new AbortController().signal);
  assert.equal(await readFile(f.target, 'utf8'), replacement);
});

test('a stale ledger record is refreshed only after the old target is absent and a new file is published', async (t) => {
  const f = await fixture(t);
  const signal = new AbortController().signal;
  await f.cache.ensure(id, async () => true, signal);
  const first = JSON.parse(
    await readFile(join(f.root, 'attachments', '.arbor-watch-cache.json'), 'utf8'),
  )[id];
  await rm(f.target);
  assert.equal(await f.cache.present(id), false);
  await f.cache.ensure(id, async () => true, signal);
  assert.equal(await f.cache.present(id), true);
  const refreshed = JSON.parse(
    await readFile(join(f.root, 'attachments', '.arbor-watch-cache.json'), 'utf8'),
  )[id];
  assert.notDeepEqual(refreshed, first);
  await f.cache.remove(id, async () => true, signal);
  assert.equal(await f.cache.present(id), false);
  assert.equal(await lstat(f.target).catch(() => undefined), undefined);
});

test('remove deletes only positively authorized ledger-owned bytes', async (t) => {
  const f = await fixture(t);
  const signal = new AbortController().signal;
  await f.cache.ensure(id, async () => true, signal);
  await f.cache.remove(id, async () => false, signal);
  assert.equal(await f.cache.present(id), true, 'shared/current guard false preserves attachment');
  await f.cache.remove(id, async () => true, signal);
  assert.equal(await f.cache.present(id), false);
});

test('remove preserves files without ownership or whose contents changed', async (t) => {
  const f = await fixture(t);
  const signal = new AbortController().signal;
  await mkdir(join(f.root, 'attachments/arbor-videos'), { recursive: true });
  await writeFile(f.target, 'user file');
  await f.cache.remove(id, async () => true, signal);
  assert.equal(await readFile(f.target, 'utf8'), 'user file', 'no ledger means no deletion');
  await rm(f.target);
  await f.cache.ensure(id, async () => true, signal);
  await writeFile(f.target, 'replaced by another writer');
  await f.cache.remove(id, async () => true, signal);
  assert.equal(await readFile(f.target, 'utf8'), 'replaced by another writer');
});

test('unload cancellation and an already stale wanted guard prevent staging/publication', async (t) => {
  const f = await fixture(t);
  const controller = new AbortController();
  controller.abort(new Error('unloaded'));
  await assert.rejects(
    f.cache.ensure(id, async () => true, controller.signal),
    /unloaded/,
  );
  await f.cache.ensure(id, async () => false, new AbortController().signal);
  assert.equal(await f.cache.present(id), false);
  assert.deepEqual(await readdir(join(f.root, 'attachments')).catch(() => []), []);
});

test('same-size in-place changes invalidate memoized presence and are never removed', async (t) => {
  const f = await fixture(t);
  const signal = new AbortController().signal;
  await f.cache.ensure(id, async () => true, signal);
  assert.equal(await f.cache.present(id), true);
  const before = await lstat(f.target);
  await writeFile(f.target, 'edited-in-place!');
  await utimes(f.target, before.atime, new Date(Date.now() + 5000));
  assert.equal((await lstat(f.target)).size, before.size);
  assert.equal(await f.cache.present(id), false);
  await assert.rejects(
    f.cache.ensure(id, async () => true, signal),
    /ownership record/,
  );
  assert.equal(await readFile(f.target, 'utf8'), 'edited-in-place!');
  await f.cache.remove(id, async () => true, signal);
  assert.equal(await readFile(f.target, 'utf8'), 'edited-in-place!');
});

test('remove revalidates pinned ancestry after its last async guard and never mutates moved attachments', async (t) => {
  const f = await fixture(t);
  const signal = new AbortController().signal;
  await f.cache.ensure(id, async () => true, signal);
  const outside = await realpath(await mkdtemp(join(tmpdir(), 'arbor-cache-outside-')));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const folder = join(f.root, 'attachments', 'arbor-videos');
  const moved = join(outside, 'arbor-videos');
  let checks = 0;
  await f.cache.remove(
    id,
    async () => {
      checks++;
      if (checks === 4) {
        await rename(folder, moved);
        await symlink(moved, folder);
      }
      return true;
    },
    signal,
  );
  assert.equal(await readFile(join(moved, `${id}.mp4`), 'utf8'), 'fake-mp4-content');
  assert.deepEqual(await readdir(moved), [`${id}.mp4`]);
});

test('remove preserves quarantine bytes changed during the final post-hash authorization', async (t) => {
  const f = await fixture(t);
  const signal = new AbortController().signal;
  await f.cache.ensure(id, async () => true, signal);
  assert.equal(await f.cache.present(id), true, 'fixture has current managed ownership');
  const ledgerPath = join(f.root, 'attachments', '.arbor-watch-cache.json');
  const ledgerBefore = await readFile(ledgerPath, 'utf8');
  const expected = JSON.parse(ledgerBefore)[id];
  const initial = await lstat(f.target);
  assert.equal(expected.size, initial.size);
  assert.equal(expected.dev, String(initial.dev));
  assert.equal(expected.ino, String(initial.ino));
  assert.match(expected.sha256, /^[a-f0-9]{64}$/);
  const folder = join(f.root, 'attachments', 'arbor-videos');
  const changed = 'edited-in-place!';
  assert.equal(Buffer.byteLength(changed), initial.size, 'mutation keeps size and inode');
  let checks = 0;
  let mutated = false;
  await f.cache.remove(
    id,
    async () => {
      checks++;
      if (checks === 5) {
        const name = (await readdir(folder)).find((entry) => entry.startsWith(`.remove-${id}-`));
        assert.ok(name, 'final authorization happens after the file entered quarantine');
        const quarantine = join(folder, name);
        await writeFile(quarantine, changed);
        await utimes(quarantine, initial.atime, new Date(Date.now() + 5000));
        mutated = true;
      }
      return true;
    },
    signal,
  );
  assert.equal(mutated, true);
  assert.equal(await readFile(f.target, 'utf8'), changed, 'changed unknown bytes are restored');
  assert.equal(await readFile(ledgerPath, 'utf8'), ledgerBefore, 'ownership record is not removed');
  assert.deepEqual(await readdir(folder), [`${id}.mp4`]);
  assert.equal(await f.cache.present(id), false, 'changed bytes are not treated as managed');
});

test('quarantine restoration never replaces a writer that creates the target concurrently', async (t) => {
  const f = await fixture(t);
  const signal = new AbortController().signal;
  await f.cache.ensure(id, async () => true, signal);
  let checks = 0;
  await f.cache.remove(
    id,
    async () => {
      checks++;
      if (checks === 5) await writeFile(f.target, 'fresh concurrent writer');
      return checks !== 5;
    },
    signal,
  );
  assert.equal(await readFile(f.target, 'utf8'), 'fresh concurrent writer');
  const files = await readdir(join(f.root, 'attachments', 'arbor-videos'));
  const quarantine = files.find((name) => name.startsWith(`.remove-${id}-`));
  assert.ok(quarantine, 'original is preserved in quarantine when atomic restore loses');
  assert.notEqual(
    await readFile(join(f.root, 'attachments', 'arbor-videos', quarantine), 'utf8'),
    'fresh concurrent writer',
  );
});

test('unsupported ownership ledger shape fails closed instead of being replaced', async (t) => {
  const f = await fixture(t);
  await mkdir(join(f.root, 'attachments'), { recursive: true });
  const path = join(f.root, 'attachments', '.arbor-watch-cache.json');
  await writeFile(path, '[]');
  await assert.rejects(
    f.cache.ensure(id, async () => true, new AbortController().signal),
    /unsupported shape/,
  );
  assert.equal(await readFile(path, 'utf8'), '[]');
});

test('abort delivered during the final publish ancestry check prevents publication', async (t) => {
  const f = await fixture(t);
  const controller = new AbortController();
  let checks = 0;
  await assert.rejects(
    f.cache.ensure(
      id,
      async () => {
        checks++;
        if (checks === 2) setImmediate(() => controller.abort(new Error('unloaded')));
        return true;
      },
      controller.signal,
    ),
    /unloaded/,
  );
  assert.equal(await f.cache.present(id), false);
});

test('abort delivered during remove ancestry verification leaves the attachment intact', async (t) => {
  const f = await fixture(t);
  const controller = new AbortController();
  await f.cache.ensure(id, async () => true, new AbortController().signal);
  let checks = 0;
  await f.cache.remove(
    id,
    async () => {
      checks++;
      if (checks === 4) setImmediate(() => controller.abort(new Error('unloaded')));
      return true;
    },
    controller.signal,
  );
  assert.equal(await readFile(f.target, 'utf8'), 'fake-mp4-content');
});

test('aborting a running tool waits for process exit before removing its staging directory', async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.root, 'tools', 'yt-dlp'), '#!/bin/sh\nsleep 10\n', { mode: 0o755 });
  const controller = new AbortController();
  const pending = f.cache.ensure(id, async () => true, controller.signal);
  await new Promise((resolve) => setTimeout(resolve, 100));
  controller.abort(new Error('plugin unloaded'));
  await assert.rejects(pending, /plugin unloaded/);
  assert.equal(await f.cache.present(id), false);
  assert.deepEqual(await readdir(join(f.root, 'attachments', 'arbor-videos')), []);
});
