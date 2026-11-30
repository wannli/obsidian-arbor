// CI-only publication entrypoint. Import release-support.mjs for side-effect-free helpers.
import { execFileSync } from 'node:child_process';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assets,
  numericVersion,
  nextVersion,
  releaseSource,
  stableNotes,
  stampMetadata,
  validateMetadata,
} from './release-support.mjs';

const [phase, channel] = process.argv.slice(2);
if (!['prepare', 'publish'].includes(phase) || !['stable', 'preview'].includes(channel)) {
  throw new Error('Usage: node scripts/release.mjs prepare|publish stable|preview');
}
if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('Publication requires GitHub Actions');
const repository = process.env.GITHUB_REPOSITORY;
const root = new URL('../', import.meta.url);
const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: 'utf8', ...options }).trim();
const git = (...args) => run('git', args);
const gh = (...args) => run('gh', args);
const branch = channel === 'stable' ? 'main' : 'dev';
const statePath = join(process.env.RUNNER_TEMP, 'arbor-release.json');
const notesPath = join(process.env.RUNNER_TEMP, 'arbor-release-notes.md');

// Network commands get ephemeral credentials through the environment, never argv or git config.
function networkGit(...args) {
  const auth = Buffer.from(`x-access-token:${process.env.GH_TOKEN}`).toString('base64');
  return run('git', ['-c', 'credential.helper=', ...args], {
    env: {
      ...process.env,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${auth}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
function push(...refs) {
  networkGit('push', '--atomic', 'origin', ...refs);
}
function remoteHead(ref) {
  return networkGit('ls-remote', 'origin', ref).split(/\s/)[0];
}
function release(tag) {
  // Listing also distinguishes a missing release from an authentication/network failure.
  return JSON.parse(gh('api', '--paginate', '--slurp', `repos/${repository}/releases`))
    .flat()
    .find((entry) => entry.tag_name === tag);
}
function readCommits(previous) {
  const range = previous ? `${previous}..HEAD` : 'HEAD';
  return git('log', '--format=%H%x00%B%x00', range)
    .split('\0\n')
    .filter(Boolean)
    .map((entry) => {
      const [sha, message] = entry.trimStart().split('\0');
      return { sha, message };
    });
}

if (phase === 'prepare') {
  networkGit('fetch', 'origin', branch, '--tags', '--force');
  const triggered = process.env.GITHUB_SHA;
  const latest = git('rev-parse', `origin/${branch}`);
  const latestMessage = git('show', '-s', '--format=%B', latest);
  const retrySource = channel === 'stable' ? releaseSource(latestMessage) : undefined;
  if (latest !== triggered && retrySource !== triggered) {
    throw new Error('Branch advanced; refusing to publish an obsolete run. Use the newest run.');
  }
  git('checkout', '--detach', latest);
  const tags = (channel === 'stable' ? git('tag', '--merged', 'HEAD') : git('tag', '--list'))
    .split('\n')
    .filter((tag) => numericVersion.test(tag));
  tags.sort((a, b) => {
    const aa = a.split('.').map(Number),
      bb = b.split('.').map(Number);
    return aa[0] - bb[0] || aa[1] - bb[1] || aa[2] - bb[2];
  });
  const previous = tags.at(-1);
  const source = retrySource || latest;
  let version;
  let notes;
  if (channel === 'stable' && retrySource) {
    version = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8')).version;
    if (previous !== version) throw new Error('Release commit has no matching version tag');
    if (git('rev-parse', `refs/tags/${version}`) !== latest)
      throw new Error('Release tag points elsewhere');
    // Preserve Release Please's original notes on retries.
    notes = await readFile(new URL(`releases/${version}.md`, root), 'utf8');
  } else if (channel === 'stable') {
    const commits = readCommits(previous);
    version = nextVersion(previous, commits);
    notes = await stableNotes(version, previous, commits, repository, source);
    await stampMetadata(root, version);
    const { mkdir } = await import('node:fs/promises');
    await mkdir(new URL('releases/', root), { recursive: true });
    await writeFile(new URL(`releases/${version}.md`, root), notes);
    git(
      'add',
      'package.json',
      'package-lock.json',
      'manifest.json',
      'versions.json',
      `releases/${version}.md`,
    );
    git(
      '-c',
      'user.name=github-actions[bot]',
      '-c',
      'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit',
      '-m',
      `chore(release): ${version}\n\nArbor-Release-Source: ${source}`,
    );
  } else {
    // Preview versions stay numeric for Obsidian; the moving release identifies the build.
    version =
      previous || JSON.parse(await readFile(new URL('manifest.json', root), 'utf8')).version;
    await stampMetadata(root, version);
    notes = `# Development preview\n\nRolling, unreviewed development build. Not the latest stable release.\n\nSource: https://github.com/${repository}/commit/${source}\n\nBuilt: ${new Date().toISOString()}\n\nInstall manually; an unchanged manifest version may not trigger an updater.\n`;
  }
  await validateMetadata(root, version);
  await writeFile(notesPath, notes);
  await writeFile(
    statePath,
    JSON.stringify({ channel, version, source, commit: git('rev-parse', 'HEAD') }),
  );
} else {
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  if (state.channel !== channel) throw new Error('Release channel mismatch');
  const { version, source, commit } = state;
  const tag = channel === 'stable' ? version : 'dev';
  await validateMetadata(root, version);
  const built = JSON.parse(await readFile(new URL('dist/manifest.json', root), 'utf8'));
  if (built.version !== version) throw new Error('Built version mismatch');
  for (const name of assets) {
    if (!(await readFile(new URL(`dist/${name}`, root))).length)
      throw new Error(`Empty asset: ${name}`);
  }
  const head = remoteHead(`refs/heads/${branch}`);
  if (head !== source && !(channel === 'stable' && head === commit)) {
    throw new Error('Branch advanced during checks; refusing to publish stale artifacts');
  }
  let existing = release(tag);
  if (channel === 'stable') {
    const remoteTag = remoteHead(`refs/tags/${tag}`);
    if (remoteTag && remoteTag !== commit) throw new Error('Stable tag already points elsewhere');
    if (existing && !remoteTag) throw new Error('Existing release has no matching remote tag');
    if (remoteTag && existing && !existing.draft) {
      console.log(`Already published: ${tag}; leaving it unchanged.`);
      process.exit(0);
    }
    if (!remoteTag) {
      git('tag', tag, commit);
      push(`${commit}:refs/heads/main`, `refs/tags/${tag}`);
    }
    if (!existing)
      gh(
        'release',
        'create',
        tag,
        '--verify-tag',
        '--draft',
        '--title',
        `v${tag}`,
        '--notes-file',
        notesPath,
      );
  } else {
    // Only the preview is mutable. Hide assets while replacing them.
    if (existing) gh('release', 'edit', tag, '--draft=true');
    push(`+${commit}:refs/tags/dev`);
    if (!existing)
      gh(
        'release',
        'create',
        tag,
        '--verify-tag',
        '--draft',
        '--prerelease',
        '--title',
        'Development preview',
        '--notes-file',
        notesPath,
      );
    gh(
      'release',
      'edit',
      tag,
      '--prerelease',
      '--title',
      'Development preview',
      '--notes-file',
      notesPath,
    );
  }
  const work = await mkdtemp(join(tmpdir(), 'arbor-release-'));
  try {
    const uploaded = JSON.parse(gh('release', 'view', tag, '--json', 'assets')).assets.map(
      (a) => a.name,
    );
    for (const name of assets) {
      if (channel === 'stable' && uploaded.includes(name)) {
        gh('release', 'download', tag, '--pattern', name, '--dir', work);
        const current = await readFile(join(work, name));
        if (!current.equals(await readFile(new URL(`dist/${name}`, root))))
          throw new Error(`Existing ${name} differs; refusing overwrite`);
        await rm(join(work, name));
      } else {
        gh(
          'release',
          'upload',
          tag,
          `dist/${name}`,
          ...(channel === 'preview' ? ['--clobber'] : []),
        );
      }
    }
    gh(
      'release',
      'download',
      tag,
      '--pattern',
      'main.js',
      '--pattern',
      'manifest.json',
      '--pattern',
      'styles.css',
      '--dir',
      work,
    );
    for (const name of assets) {
      if (
        !(await readFile(join(work, name))).equals(await readFile(new URL(`dist/${name}`, root)))
      ) {
        throw new Error(`Uploaded ${name} differs`);
      }
    }
    gh(
      'release',
      'edit',
      tag,
      '--draft=false',
      ...(channel === 'stable' ? ['--latest'] : ['--latest=false']),
    );
    if (process.env.GITHUB_STEP_SUMMARY)
      await appendFile(
        process.env.GITHUB_STEP_SUMMARY,
        `Published https://github.com/${repository}/releases/tag/${tag}\n`,
      );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
