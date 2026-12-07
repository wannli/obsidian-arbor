import assert from 'node:assert/strict';
import { connect, safe } from './support/host.mjs';

// Opt-in live YouTube check; never invoked by npm test/check.
await safe(new URL('../.sandbox/vault/Arbor Watch Live preflight.md', import.meta.url));
const host = await connect({ timeout: 90_000 });
let result;
try {
  result = await host.evaluate(String.raw`(async () => {
    const plugin = app.plugins.plugins.arbor, fileclass = app.plugins.plugins.fileclass;
    const config = plugin?.configuration();
    if (!config?.bindingProperty || !plugin.articleClass || !fileclass?.api) throw Error('Load Arbor and Fileclass in the owned sandbox first.');
    const stamp = Date.now().toString(36), path = 'Arbor Watch Live ' + stamp + '.md';
    if (app.vault.getAbstractFileByPath(path)) throw Error('Live fixture already exists.');
    const originalLeaf = app.workspace.activeLeaf;
    const body = '\n\nThis synthetic source text must survive transcript retrieval.\n';
    const initial = '---\n' + JSON.stringify(config.bindingProperty) + ': ' + JSON.stringify(plugin.articleClass) + '\nreading: inbox\ntitle: Arbor live Defuddle acceptance\nurl: https://www.youtube.com/watch?v=oXqDllZfe5g\nplayback_seconds: 12\nwatch_probe: ' + stamp + '\n---' + body;
    const file = await app.vault.create(path, initial);
    window.__arborWatchLiveProbe = { file, originalLeaf, body, stamp };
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
    await wait(() => root.querySelectorAll('.arbor-watch-paragraph').length > 20, 'live timestamped transcript; current feedback: ' + root.textContent.slice(-800));
    const saved = await app.vault.read(file);
    const props = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!saved.includes(body + '\n## Transcript\n')) throw Error('Transcript append did not preserve the original body.');
    if (!saved.includes('watch_probe: ' + stamp)) throw Error('Unknown property changed.');
    if (root.querySelector('h1')?.textContent !== 'Arbor live Defuddle acceptance') throw Error('Human title was replaced.');
    if (!root.querySelector('.view-header [aria-label="Done"]') || !root.querySelector('.view-header [aria-label="Open Markdown"]')) throw Error('Native header actions unavailable.');
    if (root.textContent.includes('Back to Watch list')) throw Error('Removed Back button returned.');
    const iframe = await wait(() => root.querySelector('iframe'), 'automatic player iframe');
    if (new URL(iframe.src).searchParams.get('autoplay') !== '1') throw Error('Player was not configured for automatic playback.');
    window.__arborWatchLiveProbe.verified = true;
    window.__arborWatchLiveProbe.verifiedSnapshot = saved;
    return { path, videoId: 'oXqDllZfe5g', transcriptParagraphs: root.querySelectorAll('.arbor-watch-paragraph').length,
      seekControls: root.querySelectorAll('.arbor-watch-seek').length, sourceBodyPreserved: true,
      unknownPropertyPreserved: true, humanTitlePreserved: true, nativeHeaderActions: true, noBackButton: true,
      automaticPlayerLoaded: true, autoplayRequested: true, status: root.querySelector('.arbor-watch-status')?.textContent,
      playbackSecondsAtReadback: props?.playback_seconds };
  })()`);
  assert.ok(result.seekControls > 20);
  await host.screenshot('watch-live-defuddle-desktop.png');
  // Bind playback inspection to THIS fixture's iframe, not another open tab for
  // the same video. DOM's frame-owner ID identifies its out-of-process target.
  const handle = await host.call('Runtime.evaluate', {
    expression: `window.__arborWatchLiveProbe.leaf.view.containerEl.querySelector('iframe')`,
  });
  const { node } = await host.call('DOM.describeNode', { objectId: handle.result.objectId });
  const targets = await host.call('Target.getTargets');
  const frame = targets.targetInfos.find((target) => target.targetId === node.frameId);
  const inspectPlayer = `new Promise(resolve => setTimeout(() => {const v=document.querySelector('video');resolve(v ? {paused:v.paused,currentTime:v.currentTime,readyState:v.readyState,error:v.error?.code} : {videoElement:false});},4000))`;
  if (frame) {
    const session = await host.call('Target.attachToTarget', {
      targetId: frame.targetId,
      flatten: true,
    });
    try {
      result.player = await host.evaluate(inspectPlayer, session.sessionId);
    } finally {
      await host.call('Target.detachFromTarget', { sessionId: session.sessionId });
    }
  } else if (node.frameId) {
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
    result.player = inspected.result.value;
  } else {
    result.player = {
      inspected: false,
      reason: 'No fixture frame ID exposed; autoplay request is not playback proof.',
    };
  }
  result.errors = host.errors;
  await host.save(
    'watch-live-defuddle.json',
    JSON.stringify({ time: new Date().toISOString(), result }, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await host
    .evaluate(
      `(async () => {
    const state=window.__arborWatchLiveProbe; if(!state)return;
    const restore = app.workspace.activeLeaf === state.leaf;
    state.leaf?.detach();
    if(state.verified && app.vault.getAbstractFileByPath(state.file.path)===state.file) {
      const bytes=await app.vault.read(state.file);
      const bodyOf = text => text.replace(/^---\\r?\\n[\\s\\S]*?\\r?\\n---/, '');
      if(bodyOf(bytes) === bodyOf(state.verifiedSnapshot) && bytes.includes('watch_probe: '+state.stamp)) await app.vault.delete(state.file);
    }
    if(restore && state.originalLeaf?.view?.containerEl?.isConnected) app.workspace.setActiveLeaf(state.originalLeaf,{focus:true});
    delete window.__arborWatchLiveProbe;
  })()`,
    )
    .catch((error) => console.error('Live fixture cleanup failed:', error.message));
  host.close();
}
