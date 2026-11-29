import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { assertSandboxPath } from './sandbox-paths.mjs';
import { assertDevBranch } from './sandbox-source.mjs';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../', import.meta.url));
const root = join(repository, '.sandbox');
const vault = join(root, 'vault');
const markerPath = join(vault, '.arbor-sandbox.json');
const owner = { purpose: 'arbor-synthetic-vault', repository };
const sha = '9a1d7a981bdf409f31724476c65413703a5ad13e';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--update-plugin')) {
  throw new Error(
    'Only --update-plugin is accepted. The sandbox is fixed inside the Arbor repository; no external vault paths are accepted.',
  );
}

assertDevBranch(repository);

async function stat(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

const safe = (path) => assertSandboxPath(repository, path);

async function directory(path) {
  await safe(path);
  await mkdir(path, { recursive: true });
}

async function createOnly(path, data) {
  await directory(dirname(path));
  await safe(path);
  try {
    await writeFile(path, data, { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST' || !(await stat(path))?.isFile()) throw error;
  }
}

async function assertOwned() {
  await safe(markerPath);
  const marker = JSON.parse(await readFile(markerPath, 'utf8'));
  if (JSON.stringify(marker) !== JSON.stringify(owner))
    throw new Error('Sandbox ownership marker does not match this repository.');
}

const artifacts = new Map(
  await Promise.all(
    ['manifest.json', 'main.js', 'styles.css'].map(async (name) => [
      name,
      await readFile(new URL(`../dist/${name}`, import.meta.url)),
    ]),
  ),
);
await safe(vault);
if (args[0] === '--update-plugin') {
  await assertOwned();
  const backup = join(root, 'backups', `${Date.now()}-arbor`);
  for (const name of artifacts.keys()) {
    const destination = join(vault, '.obsidian/plugins/arbor', name);
    await safe(destination);
    // Older installed builds have no stylesheet. Keep every existing artifact, but allow its first addition.
    if (name === 'styles.css' && !(await stat(destination))) continue;
    await createOnly(join(backup, name), await readFile(destination));
  }
  for (const [name, content] of artifacts) {
    const destination = join(vault, '.obsidian/plugins/arbor', name);
    await safe(destination);
    await writeFile(destination, content);
  }
  console.log(
    `Updated only Arbor plugin artifacts in ${vault}; previous build backed up to ${backup}. Reload Arbor in this sandbox to activate it.`,
  );
  process.exit(0);
}

if (await stat(vault)) {
  if (await stat(markerPath)) await assertOwned();
  else if ((await readdir(vault)).length)
    throw new Error('Refusing a nonempty, unmarked vault. Never adopt a personal vault.');
}
await createOnly(markerPath, `${JSON.stringify(owner, null, 2)}\n`);
await assertOwned();

const hashes = {};
for (const name of ['main.js', 'manifest.json', 'styles.css', 'LICENSE']) {
  const cached = join(root, `vendor/fileclass-${sha}`, name);
  await safe(cached);
  if (!(await stat(cached))) {
    const response = await fetch(
      `https://raw.githubusercontent.com/mdelobelle/fileclass/${sha}/${name}`,
      { signal: AbortSignal.timeout(30_000) },
    );
    if (!response.ok)
      throw new Error(`Fileclass download failed: ${name}: HTTP ${response.status}`);
    await createOnly(cached, Buffer.from(await response.arrayBuffer()));
  }
  const content = await readFile(cached);
  hashes[name] = createHash('sha256').update(content).digest('hex');
  if (name === 'manifest.json') {
    const manifest = JSON.parse(content);
    if (manifest.id !== 'fileclass' || manifest.version !== '0.2.15')
      throw new Error('Unexpected Fileclass artifact identity.');
  }
  await createOnly(join(vault, '.obsidian/plugins/fileclass', name), content);
}
await createOnly(
  join(root, 'fileclass-source.json'),
  `${JSON.stringify({ repository: 'mdelobelle/fileclass', sha, hashes }, null, 2)}\n`,
);
for (const [name, content] of artifacts)
  await createOnly(join(vault, '.obsidian/plugins/arbor', name), content);

const seeds = {
  '.obsidian/community-plugins.json': `${JSON.stringify(['fileclass', 'arbor'])}\n`,
  '.obsidian/app.json': `${JSON.stringify({ restrictedMode: false, alwaysUpdateLinks: true })}\n`,
  '.obsidian/plugins/fileclass/data.json': `${JSON.stringify(
    {
      classFilesPath: 'Classes/',
      fileClassAlias: 'kind',
      enableCanvasEngine: false,
      enableSchemaLog: false,
    },
    null,
    2,
  )}\n`,
  'Welcome.md':
    '# Arbor synthetic sandbox\n\nThis repository-owned vault contains only disposable fixtures.\n\nRun **Arbor: Load supplied Fileclass schemas** from the command palette or Arbor settings.\nSchemas are intentionally absent until that explicit action runs.\n\n[[Example article]] · [[Example feed]] · [[Example clipping]]\n',
  'Example article.md':
    '---\nkind: article\nreading: inbox\n---\n\n# Synthetic article\n\nThis paragraph exists only for Arbor sandbox checks. ^example\n\nNo URL is required to read a local article.\n',
  'Example feed.md':
    '---\nkind: feed\nurl: https://example.test/feed.xml\nenabled: false\n---\n\n# Synthetic feed\n\nNo feed import worker is installed.\n',
  'Example clipping.md':
    '---\nkind: clipping\norigin: "[[Example article#^example]]"\n---\n\n> This paragraph exists only for Arbor sandbox checks.\n\nPersonal writing can go here.\n',
};
for (const [name, content] of Object.entries(seeds)) await createOnly(join(vault, name), content);

// Dedicated application identity: never read the normal Obsidian profile or vault registry.
await createOnly(
  join(root, 'profile/obsidian.json'),
  `${JSON.stringify(
    {
      vaults: {
        a8b0a8b0a8b0a8b0: { path: vault, ts: Date.now(), open: true },
      },
    },
    null,
    2,
  )}\n`,
);
console.log(
  `Prepared ${vault}\nFileclass 0.2.15 pinned to ${sha}; alias: kind; Canvas/log automation disabled only in this synthetic fixture.\nNo schemas loaded yet. Re-running setup preserves existing files; use --update-plugin explicitly for Arbor artifact updates.`,
);
