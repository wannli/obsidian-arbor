// THROWAWAY technical observations, not production acceptance tests or a second reading engine.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { connect, sandbox, safe } from './host.mjs';
import './setup.mjs';

const host = await connect();
const proof = `app.plugins.plugins['arbor-native-reading-proof']`;
const file = new URL('vault/_Arbor proof/Article.md', sandbox);
await safe(file);
const hash = async () => createHash('sha256').update(await readFile(file)).digest('hex');
const beforeHash = await hash();
const protectedNames=['.obsidian/community-plugins.json','.obsidian/plugins/arbor/main.js','.obsidian/plugins/arbor/manifest.json',
  '.obsidian/plugins/fileclass/main.js','.obsidian/plugins/fileclass/data.json','Classes/article.md','Classes/feed.md','Classes/clipping.md'];
async function protectedHashes() {
  return Object.fromEntries(await Promise.all(protectedNames.map(async name=>{
    const path=new URL(`vault/${name}`,sandbox);await safe(path);
    try{return[name,createHash('sha256').update(await readFile(path)).digest('hex')];}
    catch(error){if(error.code==='ENOENT')return[name,null];throw error;}
  })));
}
const protectedBefore=await protectedHashes();
const report = { created: new Date().toISOString(), environment: {}, cases: {}, screenshotErrors: [], restores: [], beforeHash };
const only = process.argv.find(value=>value.startsWith('--only='))?.slice('--only='.length);
async function screenshot(name) {
  try { await host.screenshot(name); } catch(error) { report.screenshotErrors.push({name,error:String(error)}); }
}
const settle = () => host.evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
const waitFor = expression => host.evaluate(`new Promise((resolve,reject) => {
  const end = performance.now()+8000;
  function check() { if (${expression}) resolve(); else if(performance.now()>end) reject(new Error('Native readiness condition timed out')); else requestAnimationFrame(check); } check();
})`);
const snapshot = () => host.evaluate(`${proof}.snapshot()`);
async function restore(text, displayedText = text) {
  const event = {case:report.activeCase,text,displayedText};report.restores.push(event);
  try {
    event.result = await host.evaluate(`${proof}.restore(${JSON.stringify(text)},${JSON.stringify(displayedText)})`);
    await settle(); return event.result;
  } catch(error) { event.error=String(error);event.snapshot=await snapshot().catch(()=>null);throw error; }
}
async function desktop(width = 1100, height = 850) {
  await host.call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
  await waitFor(`innerWidth===${width} && innerHeight===${height} && (()=>{
    const plugin=${proof};if(!plugin)return true;
    let root;try{root=plugin.current().previewMode.containerEl;}catch{return true;}
    const rect=root.getBoundingClientRect();
    return Math.abs(rect.right-innerWidth)<=2 && Math.abs(rect.bottom-innerHeight)<=2;
  })()`);
  await settle();
}
async function freshFlow() {
  await host.evaluate(`(async () => {
    const leaf=${proof}.current().leaf;${proof}.flow();
    await leaf.setViewState({type:'empty',state:{},active:true});
    await leaf.setViewState({type:'markdown',state:{file:'_Arbor proof/Article.md',mode:'preview'},active:true});
  })()`);
  await waitFor(`${proof}.current().previewMode.containerEl.textContent.includes('PROOF_P001')`);
  await settle();
}
async function observe(name, action) {
  if(only && only!==name)return;
  report.activeCase=name;
  try { report.cases[name] = await action(); }
  catch(error) { report.cases[name] = { ...report.cases[name], error: String(error) }; }
  await host.save('report.json', JSON.stringify(report,null,2)+'\n');
}
try {
  await desktop();
  await waitFor(`!!app.vault.getFileByPath('_Arbor proof/Article.md')`);
  await host.evaluate(`(async () => {
    await app.plugins.loadManifests();
    if (${proof}) await app.plugins.unloadPlugin('arbor-native-reading-proof');
    await app.plugins.loadPlugin('arbor-native-reading-proof');
    app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse();
    const file = app.vault.getFileByPath('_Arbor proof/Article.md');
    if (!file) throw new Error('Fixture metadata not available');
    const leaf = app.workspace.getLeaf(false);
    await leaf.openFile(file);
    await leaf.setViewState({type:'markdown',state:{file:file.path,mode:'preview'},active:true});
  })()`);
  await freshFlow();
  report.environment = await host.evaluate(`({apiVersion:${proof}.version,userAgent:navigator.userAgent,viewport:{width:innerWidth,height:innerHeight},mobileEmulation:false,readerEngine:'Unmodified native MarkdownView in preview mode'})`);
  report.cases.baseline = await snapshot();

  for (const candidate of ['public','internal','internal-constrained']) await observe(`columns-${candidate}`, async () => {
    await freshFlow();
    await host.evaluate(`${proof}.columns('${candidate}')`); await settle();
    const first = await snapshot();
    const measure = () => host.evaluate(`(() => {
      const target=[...${proof}.touched][0]; let viewport=target;
      while(viewport && !/(auto|scroll)/.test(getComputedStyle(viewport).overflowX)) viewport=viewport.parentElement;
      if(!viewport || !${proof}.current().previewMode.containerEl.contains(viewport)) viewport=${proof}.current().previewMode.containerEl;
      return {left:viewport.scrollLeft,max:viewport.scrollWidth-viewport.clientWidth,stride:parseFloat(target.style.getPropertyValue('--arbor-proof-width'))+32};
    })()`);
    const metrics = await measure(), seen = new Set(), samples=[];
    let last = first, stable=0;
    for(const id of first.visibleParagraphMarkers)seen.add(id);
    for(let page=0;page<300;page++) {
      const current=await measure();
      const next=Math.min(current.max,current.left+current.stride);
      await host.evaluate(`(() => {
        const target=[...${proof}.touched][0]; let viewport=target;
        while(viewport && !/(auto|scroll)/.test(getComputedStyle(viewport).overflowX)) viewport=viewport.parentElement;
        if(!viewport || !${proof}.current().previewMode.containerEl.contains(viewport)) viewport=${proof}.current().previewMode.containerEl;
        viewport.scrollLeft=${next};
      })()`);
      await settle(); last=await snapshot();
      for(const id of last.visibleParagraphMarkers)seen.add(id);
      samples.push({page,...current,visible:last.visible,finalVisible:last.finalVisible});
      if(next===current.left && (await measure()).max===current.max)stable++;else stable=0;
      if(stable===3)break;
    }
    report.cases[`columns-${candidate}`]={candidate,metrics,sampledPages:samples.length,samples,visibleParagraphCoverage:seen.size,finalParagraphVisible:last.finalVisible,first,last};
    const anchor=await restore('PROOF_P073');const anchorSnapshot=await snapshot();
    await restore('PROOF_P150');const citationStart=await snapshot();
    // The same-file native citation must work without an Arbor link interceptor.
    await host.evaluate(`app.workspace.openLinkText('_Arbor proof/Article#^p073','_Arbor proof/Backlink witness.md',false)`);
    let citationWaitError;
    try {await waitFor(`${proof}.textVisible('PROOF_P073')`);} catch(error){citationWaitError=String(error);}
    await settle();const citation=await snapshot();
    return {candidate,metrics,sampledPages:samples.length,samples,sampleCap:300,visibleParagraphCoverage:seen.size,expectedParagraphs:180,
      allParagraphsReached:seen.size===180,finalParagraphVisible:last.finalVisible,first,last,anchor,anchorSnapshot,citationStart,
      citationStartedAway:citationStart.visibleParagraphMarkers.includes('PROOF_P150') && !citationStart.visibleParagraphMarkers.includes('PROOF_P073'),
      nativeCitationShowsPassage73:citation.visibleParagraphMarkers.includes('PROOF_P073'),citationWaitMilliseconds:8000,citationWaitError,citation,
      warning:candidate!=='public'?'Explicitly unsupported native-wrapper dependency; no renderer functions were changed.':'Only the documented preview container and browser CSS.'};
  });

  await observe('native-screenfuls', async () => {
    await freshFlow(); const seen=new Set(); const pages=[]; let stable=0;
    for(let page=0;page<180;page++) {
      const current=await snapshot();
      for(const id of current.visibleParagraphMarkers)seen.add(id);
      const content=await host.evaluate(`${proof}.contentObservation()`);
      const step=await host.evaluate(`${proof}.screenStep(1)`); await settle();
      pages.push({index:page,top:step.before,after:step.after,visible:current.visible,finalVisible:current.finalVisible,
        content});
      if(step.before===step.after && current.finalVisible) stable++; else stable=0;
      if(stable===2)break;
    }
    const last=await snapshot();
    const previous=await host.evaluate(`${proof}.screenStep(-1)`); await settle();
    return {kind:'Instant vertical native screenfuls with 32px overlap — NOT book-style columns',pages,
      visibleParagraphCoverage:seen.size,expectedParagraphs:180,allParagraphsReached:seen.size===180,
      finalParagraphVisible:last.finalVisible,clampedAtEnd:stable===2,previousMovesBack:previous.after<previous.before,
      pathUnchanged:last.path==='_Arbor proof/Article.md',last};
  });

  await observe('anchor-reflow-and-mode-switch', async () => {
    await freshFlow();
    const anchor='paragraph 73, with a distinctive passage about patient reading and stable source references';
    report.cases['anchor-reflow-and-mode-switch']={anchor};
    const initial=await restore(anchor), initialSnapshot=await snapshot();
    Object.assign(report.cases['anchor-reflow-and-mode-switch'],{initial,initialSnapshot});
    await desktop(390,844);const narrow=await restore(anchor), narrowSnapshot=await snapshot();
    Object.assign(report.cases['anchor-reflow-and-mode-switch'],{narrow,narrowSnapshot});
    await desktop(844,390);const landscape=await restore(anchor), landscapeSnapshot=await snapshot();
    Object.assign(report.cases['anchor-reflow-and-mode-switch'],{landscape,landscapeSnapshot});
    await desktop();
    const source=await host.evaluate(`(async () => {
      const leaf=${proof}.current().leaf, view=leaf.view;
      await leaf.setViewState({type:'markdown',state:{file:'_Arbor proof/Article.md',mode:'source'},active:true});
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const result={mode:leaf.view.getMode(),sameLeaf:leaf.view.leaf===leaf,sameFile:leaf.view.file.path==='_Arbor proof/Article.md',editorMatchesFile:leaf.view.editor.getValue()===await app.vault.cachedRead(leaf.view.file)};
      await leaf.setViewState({type:'markdown',state:{file:'_Arbor proof/Article.md',mode:'preview'},active:true});
      return result;
    })()`);
    Object.assign(report.cases['anchor-reflow-and-mode-switch'],{source});
    await waitFor(`${proof}.current().previewMode.containerEl.querySelector('p')`);
    const returned=await restore(anchor);
    return {anchor,initial,narrow,landscape,returned,source,initialSnapshot,narrowSnapshot,landscapeSnapshot,
      limitation:'Controlled, unique plain-text fixture anchor held in memory. Generic normalized Markdown matching, passage retention on content edits, and device lifecycle persistence are NOT implemented.'};
  });

  await observe('selection-and-provenance', async () => {
    await desktop();await restore('PROOF_P073');
    const formatted=await host.evaluate(`${proof}.select('Its formatted quotation contains ordinary words, emphasis, and an internal link.',0,'PROOF_P073')`);
    const before=await host.evaluate(`${proof}.current().previewMode.containerEl.ownerDocument.getSelection()?.toString()`);
    await desktop(650,850);const afterResize=await host.evaluate(`${proof}.current().previewMode.containerEl.ownerDocument.getSelection()?.toString()`);
    await desktop();
    await restore('The same words occur twice. ^duplicate-one','The same words occur twice.');
    const firstDuplicate=await host.evaluate(`${proof}.select('The same words occur twice.')`);
    await restore('The same words occur twice. ^duplicate-two','The same words occur twice.');
    const secondDuplicate=await host.evaluate(`${proof}.select('The same words occur twice.')`);
    await restore('![[Embedded#Snippet]]','FOREIGN_EMBED_QUOTATION');
    await waitFor(`${proof}.current().previewMode.containerEl.textContent.includes('FOREIGN_EMBED_QUOTATION')`);
    const foreign=await host.evaluate(`${proof}.select('FOREIGN_EMBED_QUOTATION belongs only to the embedded note.')`);
    return {formatted,selectionBeforeResize:before,selectionAfterResize:afterResize,selectionSurvivesResize:!!before && before===afterResize,
      firstDuplicate,secondDuplicate,duplicatesDistinguished:firstDuplicate.sourceExcerpt?.includes('^duplicate-one') && secondDuplicate.sourceExcerpt?.includes('^duplicate-two'),foreign,
      limitation:'Programmatically created standard DOM Ranges, not a touch-selection or OS copy-menu test. No Mark write, source mutation, or generic character-offset mapping.'};
  });

  await observe('native-links-history-and-citations', async () => {
    await restore('PROOF_P073');
    const point=await host.evaluate(`(() => {
      const paragraph=${proof}.rangeFor('PROOF_P073').startContainer.parentElement.closest('p');
      const link=paragraph.querySelector('a'),rect=link.getBoundingClientRect();
      return {x:rect.left+rect.width/2,y:rect.top+rect.height/2,href:link.getAttribute('href')};
    })()`);
    await host.call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
    await host.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
    await waitFor(`app.workspace.getActiveFile()?.path==='_Arbor proof/Target.md'`);
    const target=await host.evaluate(`({path:app.workspace.getActiveFile().path,type:app.workspace.activeLeaf.view.getViewType()})`);
    const back=await host.evaluate(`app.commands.executeCommandById('app:go-back')`);
    await waitFor(`app.workspace.getActiveFile()?.path==='_Arbor proof/Article.md'`);await settle();
    await waitFor(`${proof}.current().previewMode.containerEl.textContent.includes('PROOF_P073')`);
    await settle();const history=await snapshot();
    await restore('PROOF_P150');const citationStart=await snapshot();
    await host.evaluate(`app.workspace.openLinkText('_Arbor proof/Article#^p073','_Arbor proof/Backlink witness.md',false)`);
    await waitFor(`${proof}.textVisible('PROOF_P073')`);await settle();
    const citation=await snapshot();
    const links=await host.evaluate(`({witnessToArticle:app.metadataCache.resolvedLinks['_Arbor proof/Backlink witness.md']?.['_Arbor proof/Article.md'],
      targetToArticle:app.metadataCache.resolvedLinks['_Arbor proof/Target.md']?.['_Arbor proof/Article.md'],
      embedRecognized:app.metadataCache.getFileCache(app.vault.getFileByPath('_Arbor proof/Article.md'))?.embeds?.some(embed=>embed.link==='Embedded#Snippet'),
      nativeBacklinkLeaves:app.workspace.getLeavesOfType('backlink').length})`);
    return {point,target,back,history,citationStart,citation,metadata:links,
      citationStartedAway:citationStart.visibleParagraphMarkers.includes('PROOF_P150') && !citationStart.visibleParagraphMarkers.includes('PROOF_P073'),
      nativeCitationShowsPassage73:citation.visibleParagraphMarkers.includes('PROOF_P073')};
  });
  // Screenshots run LAST: an Electron/CDP screenshot timeout must not perturb later resize evidence.
  await desktop();await restore('PROOF_P073');await screenshot('native-desktop.png');
  await desktop(390,844);await restore('PROOF_P073');
  report.narrowScreenshotGeometry=await snapshot();await screenshot('native-narrow-anchor.png');
} catch(error) {
  report.fatal=String(error);
  process.exitCode=1;
} finally {
  try {
    await host.evaluate(`(async()=>{if(${proof})await app.plugins.unloadPlugin('arbor-native-reading-proof');})()`);
    report.cleanup=await host.evaluate(`({pluginUnloaded:!${proof},proofClassesRemaining:document.querySelectorAll('.arbor-proof-public-columns,.arbor-proof-internal-columns,.arbor-proof-constrained').length,
      proofCommandsRemaining:Object.keys(app.commands.commands).filter(id=>id.startsWith('arbor-native-reading-proof:'))})`);
    report.afterHash=await hash();report.articleBytesUnchanged=report.afterHash===beforeHash;
    report.protectedHashesBefore=protectedBefore;report.protectedHashesAfter=await protectedHashes();
    report.protectedFilesUnchanged=JSON.stringify(report.protectedHashesBefore)===JSON.stringify(report.protectedHashesAfter);
    report.consoleErrors=host.errors;
    await host.save('report.json',JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({environment:report.environment,cases:Object.fromEntries(Object.entries(report.cases).map(([name,result])=>[name,result.error?{error:result.error}:{recorded:true}])),cleanup:report.cleanup,articleBytesUnchanged:report.articleBytesUnchanged,consoleErrors:report.consoleErrors.length,fatal:report.fatal},null,2));
  } finally {
    await host.call('Emulation.clearDeviceMetricsOverride').catch(()=>{});
    host.close();
  }
}
