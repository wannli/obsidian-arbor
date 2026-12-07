import assert from 'node:assert/strict';
import { connect, safe } from './support/host.mjs';

// Native Watch acceptance against the repository-owned synthetic vault only.
await safe(new URL('../.sandbox/vault/Arbor Watch Acceptance preflight.md', import.meta.url));
const host = await connect({ timeout: 90_000 });
let result;
let metricsChanged = false;
try {
  result = await host.evaluate(String.raw`(async () => {
    const originalOnline = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
    const plugin = app.plugins.plugins.arbor;
    const fileclass = app.plugins.plugins.fileclass;
    if (!plugin || !fileclass?.api) throw Error('Load Arbor and Fileclass in the synthetic vault first.');
    const config = plugin.configuration();
    const alias = config?.bindingProperty;
    const articleClass = plugin.articleClass;
    if (typeof alias !== 'string' || !alias.trim() || typeof articleClass !== 'string' || !articleClass.trim()) throw Error('Arbor/Fileclass has no configured article binding.');
    const queueType = 'arbor-reading-queues', watchType = 'arbor-youtube-watch';
    const queueLeaf = app.workspace.getLeavesOfType(queueType)[0];
    if (!queueLeaf) throw Error('Open the Arbor reading queue in the synthetic vault first.');
    const originalLeaf = app.workspace.activeLeaf;
    const stamp = Date.now().toString(36);
    const videoId = 'M7lc1UVf-VE';
    const paths = [
      'Arbor Watch Acceptance ' + stamp + '.md',
      'Arbor Watch Acceptance Missing Transcript ' + stamp + '.md',
    ];
    const createdSources = [];
    const verifiedClippings = [];
    const clippingCandidates = [];
    let clippingRef;
    let cleanupAllowed = false;
    const wait = async (check, label) => {
      for (let i = 0; i < 120; i++) {
        const value = await check();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Timed out waiting for ' + label);
    };
    const frontmatter = (title, seconds, transcript) => {
      const body = transcript
        ? '\n\n0:00 · The opening passage is synthetic and exists for Watch acceptance.\n\n0:12 · A second synthetic transcript passage supports selecting a native range.\n\n0:45 · A final synthetic passage verifies transcript rendering.\n'
        : '\n\n# Synthetic video without transcript\n';
      return '---\n' + JSON.stringify(alias) + ': ' + JSON.stringify(articleClass) + '\nreading: inbox\ntitle: ' + JSON.stringify(title) + '\nurl: https://www.youtube.com/watch?v=' + videoId + '\nplayback_seconds: ' + seconds + '\n---' + body;
    };
    const ownedCreate = async (path, title, seconds, transcript) => {
      if (!/^Arbor Watch Acceptance(?: Missing Transcript)? [a-z0-9]+\.md$/u.test(path)) throw Error('Fixture path is outside the expected synthetic naming scheme.');
      if (app.vault.getAbstractFileByPath(path)) throw Error('Synthetic fixture path already exists: ' + path);
      const file = await app.vault.create(path, frontmatter(title, seconds, transcript));
      if (file.path !== path || app.vault.getAbstractFileByPath(path) !== file) throw Error('Vault did not create the expected fixture identity.');
      createdSources.push(file);
      return file;
    };
    const watchLeafFor = (path) => app.workspace.getLeavesOfType(watchType).find(l => l.view.file?.path === path && l.view.containerEl.querySelector('.arbor-watch-transcript'));
    const chooseWatchAndOpen = async (path) => {
      await wait(() => queueLeaf.view.containerEl.querySelector('.arbor-queue-tabs button[aria-label="Watch"]'), 'Watch tab');
      queueLeaf.view.containerEl.querySelector('.arbor-queue-tabs button[aria-label="Watch"]').click();
      const row = await wait(() => [...queueLeaf.view.containerEl.querySelectorAll('.arbor-queue-row')].find(e => e.dataset.articlePath === path), 'Watch queue row ' + path);
      row.click();
      return await wait(() => watchLeafFor(path), 'Watch detail for ' + path);
    };
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
    try {
      await wait(() => queueLeaf.view.containerEl.querySelectorAll('.arbor-queue-tabs button').length >= 2, 'native queue tabs');
      const tabs = [...queueLeaf.view.containerEl.querySelectorAll('.arbor-queue-tabs button')].map(b => b.getAttribute('aria-label'));
      if (tabs.indexOf('Watch') !== 1) throw Error('Watch is not the second real queue tab: ' + JSON.stringify(tabs));
      if (!queueLeaf.view.containerEl.querySelector('.arbor-queue-tabs button[aria-label="Watch"] svg')) throw Error('The Watch tab icon is not available in this Obsidian host.');

      const articleSchema = await fileclass.api.getSchema(articleClass);
      const playbackField = articleSchema?.fields?.find(field => field.name === 'playback_seconds' && field.type === 'Number');
      if (!playbackField) throw Error('Synthetic article schema must declare playback_seconds as Number. Add that optional field to the owned sandbox schema, then rerun; no schema/config files were changed.');

      const title = 'Arbor Synthetic Watch ' + stamp;
      const video = await ownedCreate(paths[0], title, 123, true);
      await wait(async () => (await fileclass.api.explain(video.path))?.fileClasses.includes(articleClass), 'Fileclass article indexing');
      clippingRef = app.vault.on('create', file => {
        if (file.extension === 'md' && !createdSources.includes(file)) clippingCandidates.push(file);
      });

      // Exercise the actual native file-open route, independently of the Watch queue click path.
      const routeLeaf = app.workspace.getLeaf('tab');
      await routeLeaf.openFile(video, { state: { mode: 'preview' }, active: true });
      const routedLeaf = await wait(() => watchLeafFor(video.path), 'automatic file-open route to Watch');
      if (routedLeaf.view.getViewType() !== watchType) throw Error('Opening a YouTube article did not route to arbor-youtube-watch.');
      if (routedLeaf.view.getDisplayText() !== title) throw Error('The meaningful synthetic title was not preserved.');
      const routedTranscript = routedLeaf.view.containerEl.querySelector('.arbor-watch-transcript');
      if (!routedTranscript || routedTranscript.querySelectorAll('.arbor-watch-paragraph').length !== 3) throw Error('Automatic Watch routing did not display the saved transcript.');

      // Then exercise the real Watch queue row opener as a separate path.
      const watchLeaf = await chooseWatchAndOpen(video.path);
      const view = watchLeaf.view;
      if (view.getViewType() !== watchType) throw Error('Watch queue did not open the registered Watch view.');
      if (view.getDisplayText() !== title) throw Error('Queue-open title was not preserved.');
      const transcript = view.containerEl.querySelector('.arbor-watch-transcript');
      if (!transcript || transcript.querySelectorAll('.arbor-watch-paragraph').length !== 3 || !transcript.textContent.includes('opening passage')) throw Error('Saved transcript was not displayed as selectable Watch text.');
      if (view.containerEl.querySelector('iframe') || view.containerEl.querySelector('script[src*="youtube.com/iframe_api"]')) throw Error('Offline Watch unexpectedly loaded the IFrame API.');

      // Click prose at the first cue; clipping time is t=0, independent of playback_seconds=123.
      document.getSelection()?.removeAllRanges();
      transcript.querySelector('.arbor-watch-paragraph')?.click();
      const spans = [...transcript.querySelectorAll('.arbor-watch-text')];
      const range = document.createRange();
      range.setStart(spans[0].firstChild, 0);
      range.setEnd(spans[2].firstChild, spans[2].textContent.length);
      const selection = document.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      transcript.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      const keep = view.containerEl.querySelector('.view-header [aria-label="Keep clipping"]');
      if (!keep || keep.hidden || keep.getAttribute('aria-disabled') === 'true') throw Error('A DOM Range selection did not enable the native Keep clipping action.');
      app.commands.executeCommandById('arbor:keep-clipping');

      const quoteStart = 'The opening passage is synthetic and exists for Watch acceptance.';
      const quoteNext = 'A second synthetic transcript passage supports selecting a native range.';
      const quoteLast = 'A final synthetic passage verifies transcript rendering.';
      const clipping = await wait(async () => {
        for (const candidate of clippingCandidates) {
          if (app.vault.getAbstractFileByPath(candidate.path) !== candidate) continue;
          const explanation = await fileclass.api.explain(candidate.path);
          if (!explanation?.fileClasses?.includes(plugin.clippingClass)) continue;
          const saved = await app.vault.read(candidate);
          const originValue = app.metadataCache.getFileCache(candidate)?.frontmatter?.origin;
          if (typeof originValue !== 'string' || app.metadataCache.getFirstLinkpathDest(video.basename, candidate.path) !== video) continue;
          if (!saved.includes(quoteStart) || !saved.includes(quoteNext) || !saved.includes(quoteLast) || !saved.includes('[0:00](https://www.youtube.com/watch?v=' + videoId + '&t=0)')) continue;
          if (/> (?:0:00|0:12|0:45) ·/u.test(saved)) throw Error('A hidden source timestamp leaked into the clipping quotation.');
          if (!saved.split(String.fromCharCode(10)).some(line => line.startsWith('[0:00]('))) throw Error('The video-time context was included in the source quotation.');
          verifiedClippings.push(candidate);
          return { file: candidate, saved, origin: originValue };
        }
        return undefined;
      }, 'verified native Watch transcript clipping');
      await wait(() => [...document.querySelectorAll('.notice')].some(notice => notice.textContent.includes(clipping.file.path)), 'native clipping completion notice');
      if (app.metadataCache.getFirstLinkpathDest(video.basename, clipping.file.path) !== video) throw Error('Native clipping origin does not resolve to the source note.');
      const hasClippingMark = (path) => [...view.containerEl.querySelectorAll('.arbor-clipped')].some(mark => JSON.parse(mark.dataset.arborClippings).includes(path));
      await wait(() => hasClippingMark(clipping.file.path) && view.containerEl.querySelectorAll('.arbor-clipped').length >= 3, 'normal article clipping highlights across all three transcript paragraphs');
      const ownerPill = await wait(() => [...view.containerEl.querySelectorAll('.arbor-note-group')].find(group => group.dataset.notePath === clipping.file.path)?.querySelector('.arbor-note-type'), 'normal captured-owner type pill');
      ownerPill.click();
      const editor = await wait(() => [...document.querySelectorAll('.modal')].find(modal => modal.querySelector('.modal-title')?.textContent === clipping.file.basename), 'shared captured-owner editor');
      await wait(() => [...editor.querySelectorAll('button')].some(button => button.textContent === 'Related to'), 'normal named relationship controls');
      const closeEditor = editor.querySelector('.modal-close-button,.modal-close') ?? [...editor.querySelectorAll('.modal-header-button')].find(control => control.querySelector('.lucide-x'));
      if (!closeEditor) throw Error('Native captured-owner close control is unavailable.');
      closeEditor.click();
      await wait(() => !editor.isConnected, 'closing the unchanged captured-owner editor');
      if ((await app.vault.read(clipping.file)) !== clipping.saved) throw Error('Merely opening the clipping editor changed the saved clipping.');

      // Old Watch captures placed the timestamp inside the quote. Recognise them without migration.
      const legacyPath = 'Arbor Watch Acceptance Legacy Clipping ' + stamp + '.md';
      if (app.vault.getAbstractFileByPath(legacyPath)) throw Error('Legacy fixture path already exists.');
      const legacyBytes = '---\n' + JSON.stringify(alias) + ': ' + JSON.stringify(plugin.clippingClass) + '\norigin: ' + JSON.stringify(clipping.origin) + '\n---\n\n> opening\n> \n> [0:00](https://www.youtube.com/watch?v=' + videoId + '&t=0)\n';
      const legacy = await app.vault.create(legacyPath, legacyBytes);
      verifiedClippings.push(legacy);
      await wait(() => hasClippingMark(legacy.path), 'unchanged legacy quoted-time clipping highlight');
      if ((await app.vault.read(legacy)) !== legacyBytes) throw Error('Legacy clipping compatibility rewrote the saved note.');

      // Existing marks split text nodes and pills insert controls. The same prose must remain selectable.
      const markedTranscript = view.containerEl.querySelector('.arbor-watch-transcript');
      const decoratedRange = document.createRange(); decoratedRange.selectNodeContents(markedTranscript);
      document.getSelection().removeAllRanges(); document.getSelection().addRange(decoratedRange);
      markedTranscript.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      const decoratedKeep = view.containerEl.querySelector('.view-header [aria-label="Keep clipping"]');
      if (!decoratedKeep || decoratedKeep.hidden || decoratedKeep.getAttribute('aria-disabled') === 'true') throw Error('Native clipping marks/pills broke exact text selection.');
      document.getSelection().removeAllRanges();

      if (view.containerEl.textContent.includes('Back to Watch list')) throw Error('The removed Back button is still rendered.');
      if (!view.containerEl.querySelector('.view-header [aria-label="Done"]') || !view.containerEl.querySelector('.view-header [aria-label="Open Markdown"]')) throw Error('Watch actions are not in the native header.');
      queueLeaf.view.containerEl.querySelector('.arbor-queue-tabs button[aria-label="Watch"]').click();
      await app.workspace.revealLeaf(queueLeaf);
      await wait(() => queueLeaf.view.containerEl.querySelector('.arbor-queue-tabs button[aria-label="Watch"][aria-pressed="true"]'), 'selected Watch return');
      await wait(() => queueLeaf.view.containerEl.querySelector('.arbor-queue-row[aria-current="true"]')?.dataset.articlePath === video.path, 'selected source row on Watch return');

      // Close and reopen the Watch file via its queue entry while offline.
      watchLeaf.detach();
      await wait(() => !watchLeafFor(video.path), 'closing Watch file');
      const reopened = await chooseWatchAndOpen(video.path);
      if (!/^playback_seconds: 123$/mu.test(await app.vault.read(video))) throw Error('Reopening Watch changed the independent playback_seconds 123.');
      const external = reopened.view.containerEl.querySelector('.view-header [aria-label="Open in YouTube"]');
      if (!external || new URL(external.dataset.url).searchParams.get('t') !== '123') throw Error('Native external playback fallback did not restore the saved position.');
      if (reopened.view.containerEl.querySelector('iframe') || reopened.view.containerEl.querySelector('script[src*="youtube.com/iframe_api"]')) throw Error('Offline reopening unexpectedly loaded a network player.');

      const onlineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
      Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
      try {
        const noTranscript = await ownedCreate(paths[1], 'Arbor Synthetic Offline Video ' + stamp, 123, false);
        await wait(async () => (await fileclass.api.explain(noTranscript.path))?.fileClasses.includes(articleClass), 'offline fallback note indexing');
        const missing = await chooseWatchAndOpen(noTranscript.path);
        const empty = missing.view.containerEl.querySelector('.arbor-watch-transcript');
        if (missing.view.getDisplayText() !== 'Arbor Synthetic Offline Video ' + stamp) throw Error('Offline fallback did not preserve the supplied title.');
        if (!empty?.textContent.includes('No transcript is saved')) throw Error('Missing transcript did not show the actionable fallback state.');
        if (missing.view.containerEl.querySelector('iframe')) throw Error('Offline rendering unexpectedly loaded the player.');
        const beforeImport = await app.vault.read(noTranscript);
        [...empty.querySelectorAll('button')].find(button => button.textContent === 'Paste transcript')?.click();
        const textarea = await wait(() => document.querySelector('textarea[aria-label="Transcript (VTT, SRT, or plain text)"]'), 'native transcript import modal');
        textarea.value = 'WEBVTT\n\n00:02.000 --> 00:04.000\nSynthetic imported caption one.\n\n00:07.000 --> 00:09.000\nSynthetic imported caption two.';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        const submit = [...textarea.closest('.modal').querySelectorAll('button')].find(button => button.textContent === 'Import transcript');
        if (!submit || submit.disabled) throw Error('Native transcript import did not accept valid VTT.');
        submit.click();
        await wait(() => missing.view.containerEl.querySelectorAll('.arbor-watch-paragraph').length === 2, 'imported transcript rendering');
        const imported = await app.vault.read(noTranscript);
        const originalBody = beforeImport.slice(beforeImport.indexOf('\n---\n') + 5);
        const renderedImport = [...missing.view.containerEl.querySelectorAll('.arbor-watch-text')].map(element => element.textContent).join('\n');
        if (!imported.includes(originalBody + '\n## Transcript\n') || !renderedImport.includes('Synthetic imported caption one.') || !renderedImport.includes('Synthetic imported caption two.') || /0:02|0:07/u.test(renderedImport)) throw Error('Native VTT import did not preserve source text and hide only time metadata.');
        if (!/^playback_seconds: 123$/mu.test(imported) || new URL(missing.view.containerEl.querySelector('.view-header [aria-label="Open in YouTube"]').dataset.url).searchParams.get('t') !== '123') throw Error('Transcript import changed the independent saved watching position.');
      } finally {
        if (onlineDescriptor) Object.defineProperty(Navigator.prototype, 'onLine', onlineDescriptor);
        else delete Navigator.prototype.onLine;
      }
      await chooseWatchAndOpen(video.path);
      if (!watchLeafFor(video.path)?.view.containerEl.querySelector('.arbor-watch-text')) throw Error('Transcript Watch view was not restored for viewport screenshots.');

      document.getSelection()?.removeAllRanges();
      const verifiedBodies = new Map();
      for (const file of [...createdSources, ...verifiedClippings]) {
        if (app.vault.getAbstractFileByPath(file.path) !== file) throw Error('Owned fixture identity changed before readback: ' + file.path);
        verifiedBodies.set(file, await app.vault.read(file));
      }
      cleanupAllowed = true;
      window.__arborWatchAcceptance = { createdSources, verifiedClippings, verifiedBodies, originalLeaf, watchType };
      return {
        queueTabs: tabs,
        watchViewType: watchType,
        autoRoutedFileOpen: true,
        preservedTitle: title,
        transcriptParagraphs: 3,
        rangeClipping: clipping.file.path,
        nativeOrigin: clipping.origin,
        timestampLink: 'https://www.youtube.com/watch?v=' + videoId + '&t=0',
        returnedToSelectedWatchEntry: true,
        reopenedPlaybackSeconds: 123,
        offlineReadingWithoutPlayer: true,
        nativeHeaderActions: true,
        noBackButton: true,
        offlineMissingTranscriptFallback: true,
        nativeVttImport: true,
        importPreservesWatchingPosition: true,
        noManualPlayerOrFollowControls: !view.containerEl.querySelector('.arbor-watch-controls'),
        noTranscriptTimeButtons: !view.containerEl.querySelector('.arbor-watch-seek'),
        threeParagraphClippingWithoutTimePrefixes: true,
        sharedKeepClippingCommand: true,
        normalArticleClippingHighlights: true,
        sharedCapturedOwnerEditor: true,
        legacyClippingWithoutMigration: true,
        decoratedTranscriptSelection: true,
        cleanupVerified: true,
      };
    } finally {
      if (originalOnline) Object.defineProperty(Navigator.prototype, 'onLine', originalOnline);
      else delete Navigator.prototype.onLine;
      if (clippingRef) app.vault.offref(clippingRef);
      document.getSelection()?.removeAllRanges();
      if (cleanupAllowed) {
        // Defer deletion until screenshots have been captured by the parent CDP session.
        window.__arborWatchAcceptance.cleanupReady = true;
      }
    }
  })()`);

  assert.equal(result.watchViewType, 'arbor-youtube-watch');
  assert.equal(result.autoRoutedFileOpen, true);
  assert.equal(result.transcriptParagraphs, 3);
  assert.equal(result.reopenedPlaybackSeconds, 123);
  assert.equal(result.offlineReadingWithoutPlayer, true);
  assert.equal(result.nativeHeaderActions, true);
  assert.equal(result.noBackButton, true);
  assert.equal(result.nativeVttImport, true);
  assert.equal(result.importPreservesWatchingPosition, true);

  await host.screenshot('watch-host-desktop.png');
  await host.evaluate(`(() => {
    window.__arborWatchSidebars = { left: app.workspace.leftSplit.collapsed, right: app.workspace.rightSplit.collapsed };
    app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse();
  })()`);
  try {
    metricsChanged = true;
    await host.call('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await host.evaluate(
      `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`,
    );
    const narrow = await host.evaluate(`(() => {
      const root = document.querySelector('.arbor-watch');
      return { width: innerWidth, rootWidth: root?.clientWidth, rootScrollWidth: root?.scrollWidth,
        bodyWidth: document.body.clientWidth, bodyScrollWidth: document.body.scrollWidth };
    })()`);
    assert.equal(narrow.width, 390);
    assert.ok(
      narrow.rootWidth <= 390 && narrow.rootScrollWidth <= narrow.rootWidth + 1,
      `Watch content overflows narrow viewport: ${JSON.stringify(narrow)}`,
    );
    assert.ok(
      narrow.bodyScrollWidth <= narrow.bodyWidth + 1,
      `Document overflows narrow viewport: ${JSON.stringify(narrow)}`,
    );
    await host.screenshot('watch-host-narrow-390.png');
  } finally {
    await host.call('Emulation.clearDeviceMetricsOverride');
    await host.evaluate(`(() => {
      const state = window.__arborWatchSidebars;
      if (state && !state.left) app.workspace.leftSplit.expand();
      if (state && !state.right) app.workspace.rightSplit.expand();
      delete window.__arborWatchSidebars;
    })()`);
    metricsChanged = false;
  }

  const cleaned = await host.evaluate(`(async () => {
    const state = window.__arborWatchAcceptance;
    if (!state?.cleanupReady) throw Error('Acceptance fixtures were not verified for cleanup.');
    const fixtures = [...state.verifiedClippings, ...state.createdSources];
    const restoreFocus = fixtures.some(file => app.workspace.activeLeaf?.view?.file === file);
    for (const file of [...fixtures].reverse()) {
      if (app.vault.getAbstractFileByPath(file.path) !== file) throw Error('Fixture identity changed; refusing cleanup: ' + file.path);
      const expected = state.verifiedBodies.get(file);
      if (typeof expected !== 'string' || (await app.vault.read(file)) !== expected) throw Error('Fixture body changed; refusing cleanup: ' + file.path);
      let dirty = false;
      app.workspace.iterateAllLeaves(leaf => {
        if (leaf.view.file === file && leaf.view.getViewType() === 'markdown' && leaf.view.getMode() === 'source' && leaf.view.editor.getValue() !== expected) dirty = true;
      });
      if (dirty) throw Error('Fixture has unsaved edits; refusing cleanup: ' + file.path);
      await app.vault.delete(file);
    }
    for (const leaf of app.workspace.getLeavesOfType(state.watchType)) {
      if ([...state.createdSources].some(file => leaf.view.file === file)) leaf.detach();
    }
    if (restoreFocus && state.originalLeaf?.view?.containerEl?.isConnected) app.workspace.setActiveLeaf(state.originalLeaf, { focus: true });
    delete window.__arborWatchAcceptance;
    return true;
  })()`);
  assert.equal(cleaned, true);

  assert.equal(host.errors.length, 0, 'No captured app errors during Watch acceptance');
  const report = {
    time: new Date().toISOString(),
    result,
    errors: host.errors,
    scope:
      'Native synthetic-vault offline Watch acceptance; native header/sidebar navigation and clipping; desktop and 390px emulated viewport. Automatic playback is checked separately online.',
  };
  await host.save('watch-host.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (metricsChanged) await host.call('Emulation.clearDeviceMetricsOverride').catch(() => {});
  host.close();
}
