import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { connect, safe } from './support/host.mjs';

// Real capture commands and presentation adapters, using only create-only synthetic fixtures.
const suffix = Date.now();
const paths = ['preview', 'source'].map((mode) => `Arbor multi-paragraph ${mode} ${suffix}.md`);
for (const path of paths) await safe(new URL(`../.sandbox/vault/${path}`, import.meta.url));
const artifact = new URL('../.sandbox/vault/.obsidian/plugins/arbor/main.js', import.meta.url);
await safe(artifact);
const artifactSha256 = createHash('sha256')
  .update(await readFile(artifact))
  .digest('hex');
const host = await connect();
try {
  const results = await host.evaluate(String.raw`(async () => {
    const paths = ${JSON.stringify(paths)}, suffix = ${JSON.stringify(suffix)};
    const plugin = app.plugins.plugins.arbor, fileclass = app.plugins.plugins.fileclass;
    if (!plugin?.testing.highlightsReady() || !fileclass?.api) throw Error('Load Arbor and Fileclass first.');
    const original = app.workspace.activeLeaf, created = [], results = [];
    let leaf, captureRef;
    const wait = async (check, label = 'state') => {
      for (let attempt = 0; attempt < 60; attempt++) {
        const value = await check(); if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Native multi-paragraph capture did not reach ' + label + ': ' + JSON.stringify({ mode: leaf?.view?.getMode(), file: leaf?.view?.file?.path, previewMarks: leaf?.view?.previewMode?.containerEl?.querySelectorAll('.arbor-clipped').length, selection: document.getSelection()?.toString() }));
    };
    // Only this check's known synthetic frontmatter is stripped; native metadata supplies origin values.
    const body = content => content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trimStart();
    try {
      leaf = app.workspace.getLeaf(true);
      for (const [at, mode] of ['preview', 'source'].entries()) {
        const marker = 'arborcapture' + suffix + mode, tick = String.fromCharCode(96);
        const sourceBody = 'Before ' + marker + ' **bold tail**.\n\nMiddle &amp; paragraph.\n\nLast ' + tick + 'code' + tick + ' after.\n';
        const header = '---\n' + JSON.stringify(fileclass.settings.fileClassAlias) + ': ' + JSON.stringify(plugin.articleClass) + '\n---\n\n';
        const source = await app.vault.create(paths[at], header + sourceBody); created.push(source);
        await wait(async () => (await fileclass.api.explain(source.path))?.fileClasses.includes(plugin.articleClass));
        await leaf.openFile(source);
        // Let native open/route transitions finish before choosing the capture mode.
        await new Promise(resolve => setTimeout(resolve, 1600));
        const state = leaf.getViewState();
        await leaf.setViewState({ ...state, state: { ...state.state, file: source.path, mode, source: mode === 'source' } });
        await new Promise(resolve => setTimeout(resolve, 1800));
        const view = leaf.view;
        if (view.getMode() !== mode) throw Error('The fixture did not enter ' + mode + ': ' + view.getMode());
        const captured = [];
        captureRef = app.vault.on('create', file => {
          if (file.extension === 'md' && file.basename.startsWith(marker)) { captured.push(file); created.push(file); }
        });
        if (mode === 'preview') {
          const root = view.previewMode.containerEl, paragraphs = [...root.querySelectorAll('p')];
          if (paragraphs.length !== 3) throw Error('Expected three native prose paragraphs.');
          const range = root.ownerDocument.createRange();
          range.setStart(paragraphs[0].firstChild, paragraphs[0].firstChild.textContent.indexOf(marker));
          range.setEnd(paragraphs[2].querySelector('code').firstChild, 4);
          const selection = root.ownerDocument.getSelection(); selection.removeAllRanges(); selection.addRange(range);
        } else {
          const text = view.editor.getValue();
          view.editor.setSelection(view.editor.offsetToPos(text.indexOf(marker)), view.editor.offsetToPos(text.indexOf(' after.')));
        }
        if (!app.commands.executeCommandById('arbor:keep-clipping')) throw Error('Keep clipping command is unavailable.');
        const clipping = await wait(() => captured.length === 1 && captured[0]);
        await wait(async () => (await fileclass.api.explain(clipping.path))?.fileClasses.includes(plugin.clippingClass));
        await wait(() => [...document.querySelectorAll('.notice')].some(notice => notice.textContent.includes('clipping complete') && notice.textContent.includes(clipping.path)));
        app.vault.offref(captureRef); captureRef = undefined;
        const saved = await app.vault.read(clipping), origin = await wait(() => app.metadataCache.getFileCache(clipping)?.frontmatter?.origin);
        const wiki = typeof origin === 'string' && /^\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/u.exec(origin);
        const markdown = typeof origin === 'string' && /^\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))\)$/u.exec(origin);
        const link = wiki?.[1] ?? markdown?.[1] ?? markdown?.[2];
        if (!link) throw Error('The clipping has no native origin.');
        const decoded = wiki ? link : decodeURIComponent(link), hash = decoded.indexOf('#');
        const parsed = { path: decoded.slice(0, hash), subpath: decoded.slice(hash) };
        if (app.metadataCache.getFirstLinkpathDest(parsed.path, clipping.path) !== source || !/^#\^arbor-[a-z0-9]+$/u.test(parsed.subpath)) throw Error('The origin does not resolve to the first source paragraph.');
        const expected = marker + ' **bold tail**.\n\nMiddle ' + (mode === 'source' ? '&amp;' : '&') + ' paragraph.\n\nLast ' + tick + (mode === 'preview' ? ' code ' : 'code') + tick;
        const expectedBody = expected.split('\n').map(line => '> ' + line).join('\n') + '\n';
        if (body(saved).trimStart() !== expectedBody) throw Error('The saved quotation lost paragraph boundaries, formatting or selection edges.');
        const savedSourceBody = body(await app.vault.read(source));
        if (savedSourceBody.replace(' ' + parsed.subpath.slice(1), '') !== sourceBody) throw Error('Capture changed source text beyond its first-paragraph ID.');
        view.previewMode.containerEl.ownerDocument.getSelection()?.removeAllRanges();
        if (mode === 'source') view.editor.setCursor({ line: 0, ch: 0 });
        const inReadingMode = () => new Set([...leaf.view.previewMode.containerEl.querySelectorAll('.arbor-clipped')]
          .filter(mark => JSON.parse(mark.dataset.arborClippings ?? '[]').includes(clipping.path)).map(mark => mark.closest('p'))).size;
        const inEditor = () => new Set([...leaf.view.containerEl.querySelectorAll('.cm-editor .arbor-clipped')]
          .filter(mark => JSON.parse(mark.dataset.arborClippings ?? '[]').includes(clipping.path)).map(mark => mark.closest('.cm-line'))).size;
        if (mode === 'source') await wait(() => inEditor() === 3);
        const show = async (mode, source = false) => {
          const current = leaf.getViewState(); await leaf.setViewState({ ...current, state: { ...current.state, mode, source } });
          await wait(() => leaf.view.getMode() === mode, 'native mode ' + mode);
          if (mode === 'source') await wait(() => !!leaf.view.containerEl.querySelector('.markdown-source-view.is-live-preview') === !source, source ? 'source mode' : 'Live Preview');
        };
        await show('preview'); await wait(() => inReadingMode() === 3);
        const lastMark = [...leaf.view.previewMode.containerEl.querySelectorAll('.arbor-clipped')]
          .filter(mark => JSON.parse(mark.dataset.arborClippings ?? '[]').includes(clipping.path)).at(-1);
        lastMark.click(); await wait(() => app.workspace.getActiveFile()?.path === clipping.path);
        await leaf.openFile(source); await new Promise(resolve => setTimeout(resolve, 1600));
        await show('source', false); await wait(() => inEditor() === 3, 'Live Preview highlights');
        await show('source', true); await wait(() => inEditor() === 3, 'source highlights');
        await show('preview'); await wait(() => inReadingMode() === 3, 'reading highlights after editor toggles');
        results.push({ mode, savedParagraphs: 3, readingModeParagraphs: 3, livePreviewParagraphs: 3, sourceModeParagraphs: 3, oneNativeOrigin: true, sourceTextPreserved: true, lastParagraphOpensClipping: true });
      }
      return results;
    } finally {
      if (captureRef) app.vault.offref(captureRef);
      leaf?.view?.previewMode?.containerEl?.ownerDocument.getSelection()?.removeAllRanges();
      if (leaf) leaf.detach();
      if (original) await app.workspace.revealLeaf(original);
      for (const file of created.reverse()) {
        if (app.vault.getFileByPath(file.path) !== file) throw Error('Fixture identity changed; refusing cleanup.');
        await app.vault.delete(file);
      }
    }
  })()`);
  assert.equal(results.length, 2);
  assert.equal(
    host.errors.length,
    0,
    'No captured app errors during native multi-paragraph capture',
  );
  const report = {
    time: new Date().toISOString(),
    artifactSha256,
    results,
    errors: host.errors,
    scope:
      'Native desktop multi-paragraph command capture from reading/source modes, partial boundaries, preserved source text and formatting, native origin, three-paragraph highlights in reading/live-preview/source modes, and last-paragraph navigation; not touch selection or command-palette focus proof',
  };
  await host.save('clipping-capture-host.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  host.close();
}
