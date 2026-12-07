import assert from 'node:assert/strict';
import { connect, safe } from './support/host.mjs';
import { sameWatchFixture } from './support/watch-fixture.mjs';

// Opt-in live YouTube check; never invoked by npm test/check.
await safe(new URL('../.sandbox/vault/Arbor Watch Live preflight.md', import.meta.url));
const host = await connect({ timeout: 90_000 });
const stamp = Date.now().toString(36);
const fixturePath = `Arbor Watch Live ${stamp}.md`;
let result;
let failure;
let metricsChanged = false;
let sidebars;
const restoreSidebars = async () => {
  if (!sidebars) return;
  await host.evaluate(`(() => {
    const before = ${JSON.stringify(sidebars)};
    if (before.left) app.workspace.leftSplit.collapse(); else app.workspace.leftSplit.expand();
    if (before.right) app.workspace.rightSplit.collapse(); else app.workspace.rightSplit.expand();
  })()`);
  sidebars = undefined;
};
const screenshot = async (name) => {
  await host.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  await host.evaluate('new Promise(resolve => setTimeout(resolve, 250))');
  await host.screenshot(name);
};
// Reused public-API guards, executed afresh at each CDP compare-and-swap boundary.
const cleanupGuards = `
  const state = window.__arborWatchLiveProbe;
  const path = ${JSON.stringify(fixturePath)}, stamp = ${JSON.stringify(stamp)};
  if (!state || state.stamp !== stamp || state.path !== path || !state.file || !state.verified || typeof state.verifiedSnapshot !== 'string') throw Error('Fixture proof is missing or belongs to another run; retain probe.');
  const currentFile = () => state.file.path === path && app.vault.getAbstractFileByPath(path) === state.file;
  const member = target => {
    let found = false;
    app.workspace.iterateAllLeaves(leaf => { if (leaf === target) found = true; });
    return found;
  };
  const showsFixture = view => view.file === state.file || view.file?.path === path || view.getState?.()?.file === path;
  const assertOwner = () => {
    if (window.__arborWatchLiveProbe !== state || !currentFile() || !member(state.leaf) || state.leaf.view !== state.watchView || state.watchView?.leaf !== state.leaf || state.watchView.app !== app || state.watchView.getViewType() !== 'arbor-youtube-watch' || state.watchView.file !== state.file) throw Error('Fixture identity or owned view changed; retain probe.');
  };
  const assertClean = bytes => {
    app.workspace.iterateAllLeaves(leaf => {
      const view = leaf.view;
      if (showsFixture(view) && view.getViewType() === 'markdown' && view.getMode() === 'source' && (!view.editor || view.editor.getValue() !== bytes)) throw Error('A dirty fixture editor must be retained.');
      if (leaf !== state.leaf && showsFixture(view)) throw Error('Another leaf is showing the fixture; retain it.');
    });
  };
`;
const cleanupFixture = async () => {
  // Phase 1 is read-only. Preserve the pinned proof even if later ownership,
  // dirty-editor or byte checks refuse cleanup, then prove all non-progress bytes.
  const verifiedSnapshot = await host.evaluate(`(() => {
    const state = window.__arborWatchLiveProbe;
    if (!state) return null;
    if (state.stamp !== ${JSON.stringify(stamp)} || state.path !== ${JSON.stringify(fixturePath)} || !state.verified || typeof state.verifiedSnapshot !== 'string') throw Error('No pinned verified snapshot is available; retain probe.');
    return state.verifiedSnapshot;
  })()`);
  if (verifiedSnapshot === null) {
    if (result) throw new Error('The verified fixture probe disappeared before cleanup.');
    return false;
  }
  await host.save(`watch-live-${stamp}-source.md`, verifiedSnapshot);
  const preflight = await host.evaluate(`(async () => {
    ${cleanupGuards}
    if (state.cleanupPhase !== undefined || state.verifiedSnapshot !== ${JSON.stringify(verifiedSnapshot)}) throw Error('Fixture proof changed or an earlier cleanup is uncertain; reconcile without retrying.');
    assertOwner();
    const bytes = await app.vault.read(state.file);
    assertOwner(); assertClean(bytes);
    return {bytes, verifiedSnapshot: state.verifiedSnapshot};
  })()`);
  assert.equal(
    preflight.verifiedSnapshot,
    verifiedSnapshot,
    'Pinned source proof changed during preflight.',
  );
  assert.ok(
    sameWatchFixture(preflight.verifiedSnapshot, preflight.bytes),
    'Fixture bytes failed the full pre-close proof; retain source and probe.',
  );

  // Phase 2 CAS checks the exact proven bytes, then closes only our live view.
  const postClose = await host.evaluate(`(async () => {
    ${cleanupGuards}
    if (state.cleanupPhase !== undefined || state.verifiedSnapshot !== ${JSON.stringify(preflight.verifiedSnapshot)}) throw Error('Fixture proof changed before close; retain probe.');
    assertOwner();
    const bytes = await app.vault.read(state.file);
    assertOwner(); assertClean(bytes);
    if (state.cleanupPhase !== undefined || bytes !== ${JSON.stringify(preflight.bytes)}) throw Error('Fixture changed before close; retain it without retrying.');
    state.cleanupPhase = 'closing';
    await state.watchView.onClose();
    assertOwner();
    const post = await app.vault.read(state.file);
    assertOwner(); assertClean(post);
    state.cleanupPhase = 'closed';
    return post;
  })()`);
  assert.ok(
    sameWatchFixture(preflight.verifiedSnapshot, postClose),
    'Post-flush fixture bytes failed full proof; do not detach or delete.',
  );

  // Phase 3 CAS checks post-flush bytes before detach, and again before deletion.
  return host.evaluate(`(async () => {
    ${cleanupGuards}
    if (state.cleanupPhase !== 'closed' || state.verifiedSnapshot !== ${JSON.stringify(preflight.verifiedSnapshot)}) throw Error('Closed fixture proof changed; retain probe.');
    assertOwner();
    const bytes = await app.vault.read(state.file);
    assertOwner(); assertClean(bytes);
    if (state.cleanupPhase !== 'closed' || bytes !== ${JSON.stringify(postClose)}) throw Error('Fixture changed after close; do not detach or delete.');
    const restore = app.workspace.activeLeaf === state.leaf;
    state.cleanupPhase = 'detaching';
    state.leaf.detach();
    if (member(state.leaf)) throw Error('Owned fixture leaf was not detached; retain probe.');
    state.cleanupPhase = 'detached';
    if (restore && member(state.originalLeaf)) app.workspace.setActiveLeaf(state.originalLeaf, {focus: false});
    if (!currentFile()) throw Error('Fixture identity changed after detach; retain probe.');
    const finalBytes = await app.vault.read(state.file);
    if (window.__arborWatchLiveProbe !== state || state.cleanupPhase !== 'detached' || member(state.leaf) || !currentFile() || (state.watchView.file !== state.file && state.watchView.file !== null) || finalBytes !== ${JSON.stringify(postClose)}) throw Error('Fixture changed before deletion; retain source and probe.');
    assertClean(finalBytes);
    state.cleanupPhase = 'deleting';
    await app.vault.delete(state.file);
    if (window.__arborWatchLiveProbe !== state || app.vault.getAbstractFileByPath(path) !== null) throw Error('Fixture deletion is uncertain; retain probe and do not retry.');
    delete window.__arborWatchLiveProbe;
    return true;
  })()`);
};
try {
  result = await host.evaluate(String.raw`(async () => {
    if ('__arborWatchLiveProbe' in window) throw Error('Reconcile the pending live fixture probe before starting another run.');
    const plugin = app.plugins.plugins.arbor, fileclass = app.plugins.plugins.fileclass;
    const config = plugin?.configuration();
    if (!config?.bindingProperty || !plugin.articleClass || !fileclass?.api) throw Error('Load Arbor and Fileclass in the owned sandbox first.');
    const stamp = ${JSON.stringify(stamp)}, path = ${JSON.stringify(fixturePath)};
    if (app.vault.getAbstractFileByPath(path)) throw Error('Live fixture already exists.');
    const originalLeaf = app.workspace.activeLeaf;
    const body = '\n\nThis synthetic source text must survive transcript retrieval.\n';
    const initial = '---\n' + JSON.stringify(config.bindingProperty) + ': ' + JSON.stringify(plugin.articleClass) + '\nreading: inbox\ntitle: Arbor live Defuddle acceptance\nurl: https://www.youtube.com/watch?v=oXqDllZfe5g\nplayback_seconds: 12\nwatch_probe: ' + stamp + '\n---' + body;
    const probe = { originalLeaf, body, stamp, path };
    window.__arborWatchLiveProbe = probe; // Reserve ownership before an asynchronous create.
    const file = await app.vault.create(path, initial);
    if (window.__arborWatchLiveProbe !== probe) throw Error('Fixture creation ownership changed; reconcile without overwriting the pending probe.');
    probe.file = file;
    const wait = async (check, label) => {
      for (let i = 0; i < 300; i++) {
        const value = await check(); if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Timed out waiting for ' + label);
    };
    await wait(async () => (await fileclass.api.explain(path))?.fileClasses.includes(plugin.articleClass), 'article indexing');
    const leaf = app.workspace.getLeaf('tab');
    window.__arborWatchLiveProbe.leaf = leaf;
    await leaf.openFile(file, { state: { mode: 'preview' }, active: true });
    await wait(() => leaf.view.getViewType() === 'arbor-youtube-watch' && leaf.view.containerEl.querySelector('.arbor-watch-transcript'), 'Watch routing');
    const root = leaf.view.containerEl;
    window.__arborWatchLiveProbe.watchView = leaf.view;
    await wait(() => root.querySelectorAll('.arbor-watch-paragraph').length > 20, 'live timestamped transcript; current feedback: ' + root.textContent.slice(-800));
    const saved = await app.vault.read(file);
    const props = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!saved.includes(body + '\n## Transcript\n')) throw Error('Transcript append did not preserve the original body.');
    if (!saved.includes('watch_probe: ' + stamp)) throw Error('Unknown property changed.');
    if (leaf.view.getDisplayText() !== 'Arbor live Defuddle acceptance') throw Error('Human title was replaced.');
    if (root.querySelector('.arbor-watch-controls, .arbor-watch-seek')) throw Error('Removed player/follow/timestamp controls are still rendered.');
    const visibleText = [...root.querySelectorAll('.arbor-watch-text')].map(element => element.textContent);
    if (visibleText.some(text => /^[0-9]+:[0-9]+[ ]*·/u.test(text))) throw Error('Time metadata is still displayed as transcript prose.');
    if (!root.querySelector('.view-header [aria-label="Done"]') || !root.querySelector('.view-header [aria-label="Open Markdown"]')) throw Error('Native header actions unavailable.');
    if (root.textContent.includes('Back to Watch list')) throw Error('Removed Back button returned.');
    const iframe = await wait(() => root.querySelector('iframe'), 'automatic player iframe');
    if (new URL(iframe.src).searchParams.get('autoplay') !== '1') throw Error('Player was not configured for automatic playback.');
    const transcript = root.querySelector('.arbor-watch-transcript');
    transcript.scrollTop = transcript.scrollHeight;
    await new Promise(resolve => requestAnimationFrame(resolve));
    const playerRect = iframe.getBoundingClientRect(), viewport = root.getBoundingClientRect();
    if (playerRect.top < viewport.top - 1 || playerRect.bottom > viewport.bottom + 1 || playerRect.height <= 0) throw Error('The video left the viewport when scrolling the transcript.');
    window.__arborWatchLiveProbe.verified = true;
    window.__arborWatchLiveProbe.verifiedSnapshot = saved;
    await wait(() => plugin.testing.inspectWatchPlayback(leaf)?.ready, 'fixture player API readiness');
    return { path, stamp, cleanupVerified: false, videoId: 'oXqDllZfe5g', transcriptParagraphs: root.querySelectorAll('.arbor-watch-paragraph').length,
      clickablePassages: root.querySelectorAll('.arbor-watch-timed').length,
      videoVisibleAfterTranscriptScroll: true, noManualPlayerControls: true, noFollowToggleBar: true, noVisibleTimeButtons: true, sourceBodyPreserved: true,
      unknownPropertyPreserved: true, humanTitlePreserved: true, nativeHeaderActions: true, noBackButton: true,
      automaticPlayerLoaded: true, autoplayRequested: true, status: root.querySelector('.arbor-watch-status')?.textContent,
      playbackSecondsAtReadback: props?.playback_seconds };
  })()`);
  assert.ok(result.clickablePassages > 20);
  assert.equal(result.videoVisibleAfterTranscriptScroll, true);
  assert.equal(result.status, '', 'The ready player must not expose partial-API startup errors');
  await screenshot('watch-live-defuddle-desktop.png');
  // Bind playback inspection to THIS fixture's iframe, not another open tab for
  // the same video. DOM's frame-owner ID identifies its out-of-process target.
  const handle = await host.call('Runtime.evaluate', {
    expression: `window.__arborWatchLiveProbe.leaf.view.containerEl.querySelector('iframe')`,
  });
  const { node } = await host.call('DOM.describeNode', { objectId: handle.result.objectId });
  const targets = await host.call('Target.getTargets');
  const frame = targets.targetInfos.find((target) => target.targetId === node.frameId);
  const inspectPlayer = `new Promise(resolve => setTimeout(() => {const v=document.querySelector('video');resolve(v ? {paused:v.paused,currentTime:v.currentTime,readyState:v.readyState,error:v.error?.code} : {videoElement:false});},4000))`;
  const samplePlayer = async () => {
    if (frame) {
      const session = await host.call('Target.attachToTarget', {
        targetId: frame.targetId,
        flatten: true,
      });
      try {
        return await host.evaluate(inspectPlayer, session.sessionId);
      } finally {
        await host.call('Target.detachFromTarget', { sessionId: session.sessionId });
      }
    }
    if (node.frameId) {
      const world = await host.call('Page.createIsolatedWorld', {
        frameId: node.frameId,
        worldName: 'arbor-watch-live-probe',
      });
      const inspected = await host.call('Runtime.evaluate', {
        expression: inspectPlayer,
        contextId: world.executionContextId,
        awaitPromise: true,
        returnByValue: true,
      });
      if (inspected.exceptionDetails) throw new Error(JSON.stringify(inspected.exceptionDetails));
      return inspected.result.value;
    }
    return {
      inspected: false,
      reason: 'No fixture frame ID exposed; autoplay request is not playback proof.',
    };
  };
  result.player = await samplePlayer();
  assert.equal(
    result.player.paused,
    false,
    'The actual fixture video must be playing, not merely configured for autoplay',
  );
  assert.ok(
    result.player.currentTime > 12 && result.player.readyState >= 2,
    'The actual fixture video must advance beyond its saved 12-second position',
  );
  assert.ok(!result.player.error, 'The fixture video must not report a media error');
  sidebars = await host.evaluate(`(() => {
    const before = {left: app.workspace.leftSplit.collapsed, right: app.workspace.rightSplit.collapsed};
    app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse(); return before;
  })()`);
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
    const root = window.__arborWatchLiveProbe.leaf.view.containerEl.querySelector('.arbor-watch');
    const transcript = root.querySelector('.arbor-watch-transcript'); transcript.scrollTop = transcript.scrollHeight;
    const player = root.querySelector('iframe').getBoundingClientRect();
    return {width:innerWidth,rootWidth:root.clientWidth,scrollWidth:root.scrollWidth,videoTop:player.top,videoBottom:player.bottom,height:innerHeight};
  })()`);
  assert.equal(narrow.width, 390);
  assert.ok(
    narrow.scrollWidth <= narrow.rootWidth + 1,
    'The live transcript must not overflow the narrow viewport',
  );
  assert.ok(
    narrow.videoTop >= 0 && narrow.videoBottom <= narrow.height,
    'The live video must remain visible while the narrow transcript scrolls',
  );
  result.liveVideoVisibleAt390px = true;
  const browsing = await host.evaluate(`(async () => {
    const root = window.__arborWatchLiveProbe.leaf.view.containerEl;
    const transcript = root.querySelector('.arbor-watch-transcript');
    if (root.querySelectorAll('.arbor-watch-paragraph.is-active[aria-current="true"]').length !== 1) throw Error('Exactly one current paragraph must receive subtle emphasis.');
    if (!root.querySelector('.view-header-title')?.textContent.includes('Arbor live Defuddle acceptance')) throw Error('The native header did not publish the meaningful video title.');
    window.__arborWatchLiveProbe.assertCurrentCue = () => {
      const observation = app.plugins.plugins.arbor.testing.inspectWatchPlayback(window.__arborWatchLiveProbe.leaf);
      const apiTime = observation?.seconds;
      const cueSeconds = observation?.activeCueSeconds;
      const earliest = observation?.cueStarts.reduce((latest, seconds) => seconds <= Math.max(0, apiTime - 3.5) ? Math.max(latest, seconds) : latest, -1) ?? -1;
      if (!observation?.ready || !Number.isFinite(apiTime) || cueSeconds === undefined || cueSeconds > apiTime + 0.25 || cueSeconds < earliest) throw Error('The emphasized paragraph did not track the actual player API time.');
      return {apiTime,cueSeconds};
    };
    window.__arborWatchLiveProbe.assertCurrentCue();
    const focused = document.activeElement;
    transcript.dispatchEvent(new WheelEvent('wheel', {deltaY:-500,bubbles:true}));
    transcript.scrollTop = Math.max(1, transcript.scrollHeight / 2);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const parked = transcript.scrollTop;
    await new Promise(resolve => setTimeout(resolve, 3000));
    const back = [...root.querySelectorAll('button')].find(button => button.textContent.trim() === 'Return to playback');
    if (!back || back.hidden || getComputedStyle(back).display === 'none') throw Error('Manual browsing did not offer the floating return action.');
    if (Math.abs(transcript.scrollTop - parked) > 2) throw Error('Automatic follow interrupted manual browsing.');
    if (document.activeElement !== focused) throw Error('Current-paragraph emphasis stole keyboard focus.');
    return {parked, returnVisible:true};
  })()`);
  result.playerWhileBrowsing = await samplePlayer();
  assert.equal(
    result.playerWhileBrowsing.paused,
    false,
    'Manual browsing must not pause the video',
  );
  assert.ok(
    result.playerWhileBrowsing.currentTime > result.player.currentTime + 2,
    'The video must keep advancing while transcript following is paused',
  );
  await host.evaluate(`(() => {
    const transcript = window.__arborWatchLiveProbe.leaf.view.containerEl.querySelector('.arbor-watch-transcript');
    if (Math.abs(transcript.scrollTop - ${browsing.parked}) > 2) throw Error('Progress updates interrupted the parked transcript.');
  })()`);
  result.cueWhileBrowsing = await host.evaluate('window.__arborWatchLiveProbe.assertCurrentCue()');
  assert.ok(
    Math.abs(result.cueWhileBrowsing.apiTime - result.playerWhileBrowsing.currentTime) < 2.5,
    'The source player API must agree with the actual fixture media clock',
  );
  await screenshot('watch-live-browsing-narrow-390.png');
  await host.evaluate(`(async () => {
    const root = window.__arborWatchLiveProbe.leaf.view.containerEl;
    [...root.querySelectorAll('button')].find(button => button.textContent.trim() === 'Return to playback').click();
    await new Promise(resolve => requestAnimationFrame(resolve));
    const transcript = root.querySelector('.arbor-watch-transcript');
    const back = [...root.querySelectorAll('button')].find(button => button.textContent.trim() === 'Return to playback');
    if (back && !back.hidden && getComputedStyle(back).display !== 'none') throw Error('Returning to playback left the browse action visible.');
    if (transcript.scrollTop >= ${browsing.parked / 2}) throw Error('Returning did not restore the current playback passage.');
    if (root.querySelectorAll('.arbor-watch-paragraph.is-active[aria-current="true"]').length !== 1) throw Error('Returning lost current-paragraph emphasis.');
    const current = root.querySelector('.arbor-watch-paragraph.is-active');
    const passage = current.getBoundingClientRect(), viewport = transcript.getBoundingClientRect();
    if (Math.abs((passage.top + passage.bottom - viewport.top - viewport.bottom) / 2) > 2) throw Error('The current paragraph was not centered in the visible transcript.');
    const style = getComputedStyle(current);
    if (style.boxShadow !== 'none' || parseFloat(style.borderRadius) !== 0 || (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) !== 0)) throw Error('Current-paragraph emphasis must be background only, not an outlined card.');
  })()`);
  result.playerAfterReturn = await samplePlayer();
  assert.equal(
    result.playerAfterReturn.paused,
    false,
    'Browsing and returning must not pause the video',
  );
  assert.ok(
    result.playerAfterReturn.currentTime > result.playerWhileBrowsing.currentTime + 2,
    'Returning must not seek backward to the saved watching position',
  );
  result.cueAfterReturn = await host.evaluate('window.__arborWatchLiveProbe.assertCurrentCue()');
  assert.ok(
    Math.abs(result.cueAfterReturn.apiTime - result.playerAfterReturn.currentTime) < 2.5,
    'Returning must retain the real media/API clock relationship',
  );
  result.activeParagraphCentered = true;
  result.backgroundOnlyEmphasis = true;
  result.activeParagraphEmphasis = true;
  result.activeParagraphTracksPlayback = true;
  result.manualScrollPausesFollow = true;
  result.videoKeepsPlayingWhileBrowsing = true;
  result.floatingReturnResumesFollow = true;
  result.returnPreservesPlayback = true;
  await screenshot('watch-live-defuddle-narrow-390.png');
  await host.call('Emulation.clearDeviceMetricsOverride');
  metricsChanged = false;
  await restoreSidebars();
  await host.evaluate(`(async () => {
    const state = window.__arborWatchLiveProbe, leaf = state.leaf;
    const wait = async (check, label) => {
      for (let i = 0; i < 300; i++) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Timed out waiting for ' + label);
    };
    const root = leaf.view.containerEl;
    const markdown = root.querySelector('.view-actions [aria-label="Open Markdown"]');
    if (!markdown) throw Error('The deliberate Markdown escape is unavailable.');
    markdown.click();
    await wait(() => leaf.view.getViewType() === 'markdown' && leaf.view.file === state.file && leaf.view.getMode() === 'source', 'deliberate Markdown escape');
    const sourceView = leaf.view, file = state.file, path = state.path;
    const member = () => {
      let found = false;
      app.workspace.iterateAllLeaves(candidate => { if (candidate === leaf) found = true; });
      return found;
    };
    const owned = () => window.__arborWatchLiveProbe === state && member() && app.workspace.activeLeaf === leaf && state.file === file && file.path === path && app.vault.getAbstractFileByPath(path) === file;
    const saved = await app.vault.read(file);
    if (!owned() || leaf.view !== sourceView || sourceView.file !== file || sourceView.getMode() !== 'source' || sourceView.editor.getValue() !== saved) throw Error('The source editor changed or is not clean; preserve it rather than navigating.');
    // Let native file-open observe leaving Source before returning to the same file;
    // otherwise Obsidian coalesces the whole round trip into no file-open event.
    let leftSource = false;
    const leaveRef = app.workspace.on('file-open', opened => {
      if (!opened && app.workspace.activeLeaf === leaf && leaf.view.getViewType() === 'empty') leftSource = true;
    });
    try {
      await leaf.setViewState({type:'empty'});
      await wait(() => leftSource, 'native navigation away from Markdown');
      if (!owned() || leaf.view.getViewType() !== 'empty') throw Error('The owned navigation context changed; do not open another link.');
      await app.workspace.openLinkText(path, '', false);
    } finally {
      app.workspace.offref(leaveRef);
    }
    await wait(() => app.workspace.activeLeaf === leaf && leaf.view.getViewType() === 'arbor-youtube-watch' && leaf.view.file === state.file, 'native link returning to Watch after an explicit Markdown visit');
    state.watchView = leaf.view;
    await wait(() => leaf.view.containerEl.querySelectorAll('.arbor-watch-text').length > 20, 'saved transcript presentation after link navigation');
    const prose = [...leaf.view.containerEl.querySelectorAll('.arbor-watch-text')].map(node => node.textContent);
    if (prose.some(text => /&#(?:[0-9]+|x[0-9a-f]+);/iu.test(text) || /^[0-9]+:[0-9]{2}\\s*·/u.test(text))) throw Error('Native link navigation exposed raw transcript timestamps or HTML entities.');
  })()`);
  result.explicitMarkdownEscape = true;
  result.nativeLinkReopensWatch = true;
  result.cleanDecodedTranscript = true;
} catch (error) {
  failure = error;
} finally {
  const cleanupErrors = [];
  try {
    if (metricsChanged) {
      try {
        await host.call('Emulation.clearDeviceMetricsOverride');
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    try {
      await restoreSidebars();
    } catch (error) {
      cleanupErrors.push(error);
    }
    try {
      const verified = await cleanupFixture();
      if (result) result.cleanupVerified = verified;
    } catch (error) {
      cleanupErrors.push(error);
    }
    if (cleanupErrors.length)
      throw new AggregateError(
        failure ? [failure, ...cleanupErrors] : cleanupErrors,
        `Live fixture cleanup failed for ${fixturePath}; retain/reconcile pending probe and source evidence.`,
      );
    if (!failure && result) {
      assert.equal(
        result.cleanupVerified,
        true,
        'A passing native gate requires verified cleanup.',
      );
      result.sourceEvidence = `watch-live-${stamp}-source.md`;
      result.errors = host.errors;
      await host.save(
        'watch-live-defuddle.json',
        JSON.stringify({ time: new Date().toISOString(), result }, null, 2),
      );
      console.log(JSON.stringify(result, null, 2));
    }
  } finally {
    host.close();
  }
}
if (failure) throw failure;
