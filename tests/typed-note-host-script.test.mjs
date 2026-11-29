import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('native typed-note scenario compiles without connecting to Obsidian or generating sandbox artifacts', async () => {
  const source = await readFile(
    new URL('../scripts/check-typed-notes-host.mjs', import.meta.url),
    'utf8',
  );
  const start =
    source.indexOf('const result = await host.evaluate(`') +
    'const result = await host.evaluate(`'.length;
  const end = source.indexOf('`)\x3b', start);
  assert.ok(start > 0 && end > start);
  const template = source.slice(start, end);
  const expression = new Function('suffix', 'return `' + template + '`;')(123);
  assert.doesNotThrow(() => new Function('return ' + expression));
  assert.match(source, /connect\(\{ timeout: 90_000 \}\)/);
  assert.match(source, /app\.vault\.getFileByPath\(file\.path\)!==file/);
  assert.doesNotMatch(source, /execSync|spawnSync|child_process/);
  assert.match(source, /executeCommandById\('arbor:keep-clipping'\)/);
  assert.match(source, /sourceUnchangedAfterCapture:true/);
  assert.match(source, /clipping-centred-host\.json/);
  assert.match(source, /Picker lost owner\/relationship context/);
  // Syntax/guard coverage only. This test does not run the native scenario or establish host proof.
});
