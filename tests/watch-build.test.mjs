import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Exercise installable artifact names and bundled feature styling, not a source-text assertion.
test('installable build includes Watch in main.js and bundles its stylesheet into styles.css', async () => {
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  await promisify(execFile)(process.execPath, ['scripts/build.mjs'], { cwd });
  const main = await readFile(new URL('../dist/main.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../dist/styles.css', import.meta.url), 'utf8');
  assert.ok(main.includes('arbor-youtube-watch'));
  assert.ok(css.includes('.arbor-watch-transcript'));
  assert.doesNotMatch(css, /@import[^;]*watch\/view\.css/u);
});
