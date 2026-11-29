import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

test('native reading assertions ignore retained hidden CM6 widgets while preview renders', async () => {
  const source = await readFile(
    new URL('../scripts/check-typed-notes-host.mjs', import.meta.url),
    'utf8',
  );
  const expression = source.match(/const group=\(\)=>[^;]+;/u)?.[0];
  assert.ok(expression);
  const dom = new JSDOM(
    '<div id="leaf"><div class="cm-editor"><span class="arbor-note-group" data-note-path="Clip.md"></span></div><div class="markdown-preview-view"><p><span class="arbor-note-group" data-note-path="Clip.md"></span></p></div></div>',
  );
  try {
    const root = dom.window.document.querySelector('#leaf'),
      hidden = root.querySelector('.cm-editor .arbor-note-group'),
      visible = root.querySelector('.markdown-preview-view .arbor-note-group');
    hidden.getClientRects = () => [];
    visible.getClientRects = () => [{}];
    const group = new Function('leaf', 'clipping', expression + 'return group;')(
      { view: { containerEl: root } },
      { path: 'Clip.md' },
    );
    assert.equal(group(), visible);
    visible.remove();
    assert.equal(
      group(),
      undefined,
      'wait for reading-mode controls rather than finding cached editor widgets',
    );
  } finally {
    dom.window.close();
  }
});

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
