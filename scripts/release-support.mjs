import { readFile, writeFile } from 'node:fs/promises';
import { parseConventionalCommits } from 'release-please/build/src/commit.js';
import { Version } from 'release-please/build/src/version.js';
import { DefaultVersioningStrategy } from 'release-please/build/src/versioning-strategies/default.js';
import { DefaultChangelogNotes } from 'release-please/build/src/changelog-notes/default.js';

export const assets = ['main.js', 'manifest.json', 'styles.css'];
export const numericVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const releaseSource = (message) =>
  message.match(/^Arbor-Release-Source: ([a-f0-9]{40})$/m)?.[1];

export function nextVersion(previous, commits) {
  if (!previous) return '0.1.0';
  if (!numericVersion.test(previous)) throw new Error('Invalid previous version');
  const parsed = parseConventionalCommits(commits);
  return new DefaultVersioningStrategy({ bumpMinorPreMajor: true })
    .bump(Version.parse(previous), parsed)
    .toString();
}

export async function stableNotes(version, previous, commits, repository, source) {
  const [owner, name] = repository.split('/');
  const notes = await new DefaultChangelogNotes().buildNotes(parseConventionalCommits(commits), {
    owner,
    repository: name,
    version,
    currentTag: version,
    previousTag: previous,
    targetBranch: 'main',
    changelogSections: [
      { type: 'feat', section: 'Added' },
      { type: 'fix', section: 'Fixed' },
      { type: 'perf', section: 'Improved' },
      { type: 'refactor', section: 'Refactored' },
    ],
  });
  return `${notes.trim()}\n\nSource: https://github.com/${repository}/commit/${source}\n`;
}

export async function stampMetadata(root, version) {
  if (!numericVersion.test(version)) throw new Error('Invalid release version');
  for (const name of ['package.json', 'package-lock.json', 'manifest.json']) {
    const path = new URL(name, root);
    const data = JSON.parse(await readFile(path, 'utf8'));
    data.version = version;
    if (name === 'package-lock.json') data.packages[''].version = version;
    await writeFile(path, `${JSON.stringify(data, null, 2)}\n`);
  }
  const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));
  const path = new URL('versions.json', root);
  const versions = JSON.parse(await readFile(path, 'utf8'));
  versions[version] = manifest.minAppVersion;
  await writeFile(path, `${JSON.stringify(versions, null, 2)}\n`);
}

export async function validateMetadata(root, tag) {
  const load = async (name) => JSON.parse(await readFile(new URL(name, root), 'utf8'));
  const [pkg, lock, manifest, versions] = await Promise.all(
    ['package.json', 'package-lock.json', 'manifest.json', 'versions.json'].map(load),
  );
  if (!numericVersion.test(manifest.version)) throw new Error('Manifest needs numeric X.Y.Z');
  if ([pkg.version, lock.version, lock.packages[''].version].some((v) => v !== manifest.version)) {
    throw new Error('Package, lockfile and manifest versions differ');
  }
  if (versions[manifest.version] !== manifest.minAppVersion) {
    throw new Error('versions.json does not match minimum Obsidian version');
  }
  if (tag && tag !== manifest.version) throw new Error('Tag differs from manifest version');
}
