import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { connect, safe } from './support/host.mjs';

// Actual native renderer proof, confined to create-only, per-run synthetic fixtures.
const suffix = Date.now();
const paths = [
  `Arbor highlight source ${suffix}.md`,
  `Arbor highlight first ${suffix}.md`,
  `Arbor highlight second ${suffix}.md`,
];
for (const path of paths) await safe(new URL(`../.sandbox/vault/${path}`, import.meta.url));
const artifact = new URL('../.sandbox/vault/.obsidian/plugins/arbor/main.js', import.meta.url);
await safe(artifact);
const artifactSha256 = createHash('sha256')
  .update(await readFile(artifact))
  .digest('hex');
const host = await connect();
try {
  const result = await host.evaluate(`(async () => {
    const paths = ${JSON.stringify(paths)};
    const plugin = app.plugins.plugins.arbor;
    const fileclass = app.plugins.plugins.fileclass;
    const alias = fileclass.settings.fileClassAlias;
    if (!alias || !plugin?.testing.highlightsReady()) throw Error('Load Arbor highlights and Fileclass first.');
    const original = app.workspace.activeLeaf;
    const created = [];
    let leaf;
    const wait = async check => {
      for (let attempt = 0; attempt < 60; attempt++) {
        const result = await check();
        if (result) return result;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Native clipping highlights did not reach the expected state.');
    };
    const header = role => '---\\n' + JSON.stringify(alias) + ': ' + JSON.stringify(role) + '\\n';
    try {
      const source = await app.vault.create(paths[0], header(plugin.articleClass) + '---\\n\\nFirst saved quotation appears here. ^arbor-highlight-one\\n\\nSecond **saved quotation** appears here. ^arbor-highlight-two\\n');
      created.push(source);
      for (const [path, block, quotation] of [[paths[1], 'one', 'First saved quotation'], [paths[2], 'two', 'Second **saved quotation**']]) {
        const origin = '[[' + paths[0].slice(0, -3) + '#^arbor-highlight-' + block + ']]';
        created.push(await app.vault.create(path, header(plugin.clippingClass) + 'origin: ' + JSON.stringify(origin) + '\\n---\\n\\n> ' + quotation + '\\n'));
      }
      await wait(async () => {
        const rows = await fileclass.api.listNotes(plugin.clippingClass, { columns: ['origin'] });
        return paths.slice(1).every(path => rows.some(row => row.path === path));
      });
      leaf = app.workspace.getLeaf(true);
      const openSource = async () => {
        await leaf.openFile(source);
        const state = leaf.getViewState();
        await leaf.setViewState({ ...state, state: { ...state.state, file: source.path, mode: 'preview' } });
      };
      const highlighted = () => {
        const marks = [...leaf.view.previewMode.containerEl.querySelectorAll('.arbor-clipped')];
        const represented = new Set(marks.flatMap(mark => JSON.parse(mark.dataset.arborClippings ?? '[]')));
        return paths.slice(1).every(path => represented.has(path)) ? marks : undefined;
      };
      await openSource();
      const marks = await wait(highlighted);
      const paragraphs = [...leaf.view.previewMode.containerEl.querySelectorAll('p')];
      if (!paragraphs.some(paragraph => paragraph.textContent.endsWith(' '))) throw Error('The fixture did not exercise native paragraph-ID whitespace.');
      const before = await app.vault.read(source);
      plugin.testing.refreshClippingHighlights();
      await wait(highlighted);
      if (await app.vault.read(source) !== before) throw Error('Highlight refresh changed article bytes.');
      // Exercise the real bookmark-only metadata path, sampling actual presentation frames.
      await new Promise(resolve => setTimeout(resolve, 200));
      const root = leaf.view.previewMode.containerEl;
      const stableMarks = [...root.querySelectorAll('.arbor-clipped')];
      const oldBookmark = app.metadataCache.getFileCache(source)?.frontmatter?.bookmark;
      let bookmarkFrames = 0, bookmarkFlickerFrames = 0, sampling = true, frame;
      const sample = () => {
        if (!sampling) return;
        bookmarkFrames++;
        if (!highlighted()) bookmarkFlickerFrames++;
        frame = requestAnimationFrame(sample);
      };
      frame = requestAnimationFrame(sample);
      try {
        for (const bookmark of ['First saved quotation', 'Second saved quotation']) {
          await app.fileManager.processFrontMatter(source, fm => { fm.bookmark = bookmark; });
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      } finally {
        sampling = false; cancelAnimationFrame(frame);
        await app.fileManager.processFrontMatter(source, fm => { if (oldBookmark === undefined) delete fm.bookmark; else fm.bookmark = oldBookmark; });
      }
      if (!bookmarkFrames || bookmarkFlickerFrames || stableMarks.some(mark => !mark.isConnected)) throw Error('Bookmark changes made reading-mode clipping highlights flicker: ' + bookmarkFlickerFrames + '/' + bookmarkFrames + ' frames.');
      const marked = highlighted();
      const highlightBackground = getComputedStyle(marked[0]).backgroundColor;
      if (['transparent', 'rgba(0, 0, 0, 0)'].includes(highlightBackground)) throw Error('Clipping marks have no visible highlight background.');
      const first = marked.find(mark => JSON.parse(mark.dataset.arborClippings).includes(paths[1]));
      first.click();
      await wait(() => app.workspace.getActiveFile()?.path === paths[1]);
      await openSource();
      await wait(highlighted);
      const sourceState = leaf.getViewState();
      await leaf.setViewState({ ...sourceState, state: { ...sourceState.state, mode: 'source' } });
      const editorMarks = await wait(() => {
        const marks = [...leaf.view.containerEl.querySelectorAll('.cm-editor .arbor-clipped')];
        const represented = new Set(marks.flatMap(mark => JSON.parse(mark.dataset.arborClippings ?? '[]')));
        return paths.slice(1).every(path => represented.has(path)) ? marks : undefined;
      });
      const editorHighlightBackground = getComputedStyle(editorMarks[0]).backgroundColor;
      if (['transparent', 'rgba(0, 0, 0, 0)'].includes(editorHighlightBackground)) throw Error('Editor clipping marks have no visible highlight background.');
      await openSource(); await wait(highlighted);
      return { expectedClippings: 2, highlightedClippings: 2, nativeTrailingWhitespace: true,
        sourceBytesPreserved: true, clickOpensClipping: true, reopeningRestoresHighlights: true, highlightBackground,
        editorHighlights: 2, editorHighlightBackground, bookmarkFrames, bookmarkFlickerFrames,
        highlightTexts: highlighted().map(mark => mark.textContent) };
    } finally {
      if (leaf) leaf.detach();
      if (original) await app.workspace.revealLeaf(original);
      for (const file of created.reverse()) {
        if (app.vault.getFileByPath(file.path) !== file) throw Error('Test fixture identity changed; refusing cleanup.');
        await app.vault.delete(file);
      }
    }
  })()`);
  assert.equal(result.highlightedClippings, result.expectedClippings);
  assert.equal(host.errors.length, 0, 'No captured app errors during native highlight checks');
  const report = {
    time: new Date().toISOString(),
    artifactSha256,
    ...result,
    errors: host.errors,
    scope:
      'Native desktop reading-mode and editor highlight visibility, paragraph-ID whitespace, bookmark-only updates without highlight flicker, reading-mode click/open/reopen, and source-byte preservation on refresh; not mobile or a full editor interaction proof',
  };
  await host.save('clipping-highlights-host.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  host.close();
}
