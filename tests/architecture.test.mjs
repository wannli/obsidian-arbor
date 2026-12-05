import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const features = new Set(['capture', 'feeds', 'reading', 'states', 'marking', 'schemas', 'watch']);

async function sources(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const path = resolve(directory, entry.name);
        return entry.isDirectory() ? sources(path) : entry.name.endsWith('.ts') ? [path] : [];
      }),
    )
  ).flat();
}

test('shared modules do not import features and features do not import peer adapters', async () => {
  const violations = [];
  for (const path of await sources(root)) {
    const owner = relative(root, path).split('/')[0];
    const source = await readFile(path, 'utf8');
    for (const match of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/gu)) {
      const specifier = match[1];
      if (!specifier.startsWith('.')) continue;
      const target = relative(root, resolve(dirname(path), specifier)).split('/')[0];
      if (
        (owner === 'platform' && features.has(target)) ||
        (features.has(owner) && features.has(target) && owner !== target)
      ) {
        violations.push(`${relative(root, path)} -> ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, [], 'wire cross-feature actions explicitly in main.ts');
});

test('pure cores have no Obsidian runtime dependency', async () => {
  const pure = [
    'capture/url.ts',
    'capture/extraction.ts',
    'capture/extraction-save.ts',
    'feeds/parser.ts',
    'states/states.ts',
    'schemas/loading.ts',
    'marking/clipping.ts',
    'marking/selection.ts',
    'marking/inline-projection.ts',
    'marking/highlights/derive.ts',
    'reading/position.ts',
    'reading/bookmark.ts',
    'reading/screenful.ts',
    'platform/note/frontmatter.ts',
    'platform/note/filenames.ts',
    'platform/urls.ts',
    'platform/async.ts',
    'platform/youtube.ts',
    'watch/transcript.ts',
    'watch/metadata.ts',
    'marking/transcript-selection.ts',
  ];
  for (const name of pure) {
    const source = await readFile(resolve(root, name), 'utf8');
    assert.doesNotMatch(source, /import\s+(?!type\b)[^;]*from\s*['"]obsidian['"]/u, name);
  }
});
