import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { connect, safe } from './support/host.mjs';

// Only after coordinated main-worktree dev integration, sandbox:update, reload and explicit loading.
// Existing clipping schemas/Bases are NEVER upgraded here. Test-owned fixtures alone are cleaned up.
const suffix = Date.now();
const artifact = new URL('../.sandbox/vault/.obsidian/plugins/arbor/main.js', import.meta.url);
await safe(artifact);
const artifactSha256 = createHash('sha256')
  .update(await readFile(artifact))
  .digest('hex');
const host = await connect({ timeout: 90_000 });
try {
  await host.call('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const result = await host.evaluate(`(async()=>{
    const suffix=${suffix};
    const plugin=app.plugins.plugins.arbor,fileclass=app.plugins.plugins.fileclass,api=fileclass?.api,alias=fileclass?.settings?.fileClassAlias;
    if(!plugin?.testing?.highlightsReady()||!app.commands.commands['arbor:keep-clipping'])throw Error('Install the corrected clipping-centred interface first.');
    if(app.commands.commands['arbor:link-or-create-note'])throw Error('The removed generic passage-attachment command is still installed.');
    for(const name of ['article','feed','clipping','person','entity','location','topic','claim','ground','warrant','backing','question'])if(!await api.getSchema(name))throw Error('Explicitly load the supplied schemas first: '+name);
    const schema=await api.getSchema(plugin.clippingClass);
    for(const [name,view] of [['related_to','Topics'],['written_by','People']]){
      const field=schema?.fields.find(field=>field.name===name);
      if(field?.type!=='MultiFile'||field.options?.baseFile!=='arbor-relationships.base'||field.options?.viewName!==view)throw Error('The occupied clipping schema does not have the approved '+name+' binding. Inspect/edit it explicitly in Fileclass; this check will not overwrite it.');
    }
    if(!alias||fileclass.settings.globalFileClass)throw Error('This bounded fixture needs a binding alias and no global-primary class. Settings were not changed.');
    const folder=fileclass.settings.classFilesPath?.replace(/\\/+$/,'');
    if(!folder||folder.split('/').some(part=>!part||part.startsWith('.'))||/[\\\\:]/.test(folder))throw Error('Unsupported schema folder.');
    const created=[],original=app.workspace.activeLeaf;let leaf,createEvent;
    const wait=async(check,label)=>{for(let attempt=0;attempt<70;attempt++){const result=await check();if(result)return result;await new Promise(resolve=>setTimeout(resolve,100));}throw Error('Clipping-centred native check timed out: '+label);};
    const track=async(path,content)=>{if(app.vault.getAbstractFileByPath(path))throw Error('Fixture path occupied: '+path);const file=await app.vault.create(path,content);created.push(file);return file;};
    const header=type=>'---\\n'+JSON.stringify(alias)+': '+JSON.stringify(type)+'\\n';
    const modal=title=>[...document.querySelectorAll('.modal')].find(el=>el.querySelector('.modal-title')?.textContent===title);
    const row=(root,name)=>[...root.querySelectorAll('.setting-item')].find(el=>el.querySelector('.setting-item-name')?.textContent===name);
    const click=(root,text)=>{const button=[...root.querySelectorAll('button')].find(button=>button.textContent.trim()===text);if(!button)throw Error('Missing native button: '+text);button.click();};
    const close=root=>{const control=root.querySelector('.modal-close-button,.modal-close')??[...root.querySelectorAll('.modal-header-button')].find(el=>el.querySelector('.lucide-x'));if(!control)throw Error('Native close control unavailable.');control.click();};
    const select=(root,name,value)=>{const input=row(root,name)?.querySelector('select');if(!input)throw Error('Missing selector: '+name);input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));};
    const text=(root,name,value)=>{const input=row(root,name)?.querySelector('input');if(!input)throw Error('Missing text field: '+name);input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));};
    const pick=async(query,label,owner,relationship)=>{const input=await wait(()=>[...document.querySelectorAll('.prompt-input')].at(-1),'relationship search');if(!input.placeholder.includes(owner.basename)||!input.placeholder.includes(relationship))throw Error('Picker lost owner/relationship context.');input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));const item=await wait(()=>[...document.querySelectorAll('.suggestion-item')].find(el=>el.textContent.includes(label)),'destination suggestion');item.click();};
    let clipping;
    try {
      const semantic='arbor-proof-'+suffix;
      await track(folder+'/'+semantic+'.md','---\\nfields: []\\narbor_relationships: [related_to]\\n---\\n');
      await wait(async()=>!!await api.getSchema(semantic),'owned semantic fixture');
      const opening='Proof '+suffix+' passage',ending='Second proof finish '+suffix+'.',passage=opening+' after.\\n\\n'+ending,sourceBefore='Before '+passage+' Remaining prose.\\n\\nAuthored reference [^ordinary].\\n\\n[^ordinary]: Preserve this authored footnote.\\n';
      const source=await track('Arbor typed source '+suffix+'.md',sourceBefore);
      const person=await track('Arbor typed person '+suffix+'.md',header(['entity','person'])+'aliases: ["Proof alias '+suffix+'"]\\norigin: original\\n---\\n\\nExisting destination writing.\\n');
      const topic=await track('Arbor typed topic '+suffix+'.md',header(['claim','topic'])+'---\\n\\nExisting topic writing.\\n');
      const control=await track('Arbor wrong type '+suffix+'.md',header('entity')+'---\\n');
      const personBefore=await app.vault.read(person);
      await wait(async()=>(await api.explain(person.path))?.fileClasses.includes('person'),'multi-type destination recognition');
      leaf=app.workspace.getLeaf(true);await leaf.openFile(source);
      const mode=async(value,livePreview)=>{const state=leaf.getViewState();await leaf.setViewState({...state,state:{...state.state,file:source.path,mode:value,...(livePreview===undefined?{}:{source:!livePreview})}});};
      await mode('source',false);await wait(()=>leaf.view.editor?.getValue().includes(passage),'source editor');
      const editor=leaf.view.editor,from=editor.getValue().indexOf(passage);editor.setSelection(editor.offsetToPos(from),editor.offsetToPos(from+passage.length));
      createEvent=app.vault.on('create',file=>{if(file.extension==='md'&&file.basename.startsWith(opening)){clipping=file;created.push(file);}});
      app.commands.executeCommandById('arbor:keep-clipping');
      await wait(async()=>clipping&&(await api.explain(clipping.path))?.fileClasses.includes(plugin.clippingClass),'captured clipping');
      await wait(()=>[...document.querySelectorAll('.notice')].some(el=>el.textContent.includes('clipping complete')&&el.textContent.includes(clipping.path)),'capture completion');
      app.vault.offref(createEvent);createEvent=undefined;
      const sourceAfterCapture=await app.vault.read(source),clippingBefore=await app.vault.read(clipping),origin=await api.getValue(clipping.path,'origin');
      if(sourceAfterCapture.replace(/ \\^[a-zA-Z0-9-]+(?=\\n)/,'')!==sourceBefore)throw Error('Capture changed source beyond its paragraph ID.');
      for(const [field,destination,other] of [['written_by',person,topic],['related_to',topic,person]]){
        const candidates=await api.fileCandidates(clipping.path,field),links=candidates.map(candidate=>decodeURIComponent(candidate.link));
        if(!links.some(link=>link.includes(destination.basename))||links.some(link=>link.includes(control.basename)||link.includes(other.basename)))throw Error('Native candidate view did not select the intended multi-type fixture for '+field+'. No filtering guarantee is inferred from fallback results.');
      }
      editor.setCursor({line:0,ch:0});document.getSelection()?.removeAllRanges();
      await mode('preview');
      const group=()=>[...leaf.view.containerEl.querySelectorAll('.markdown-preview-view .arbor-note-group')].find(el=>el.dataset.notePath===clipping.path&&el.getClientRects().length);
      await wait(group,'inline clipping pill');
      if(group().querySelector('.arbor-note-type')?.textContent!==plugin.clippingClass||group().querySelectorAll('button').length!==1||group().textContent.includes(clipping.basename))throw Error('Captured title/Edit row was not removed.');
      const inline=group().closest('.arbor-note-pills');if(!inline.closest('p')?.textContent.includes(ending)||!inline.previousElementSibling?.matches('.arbor-clipped'))throw Error('Type pill is not inline at the final matched fragment.');
      const firstParagraph=[...leaf.view.containerEl.querySelectorAll('.markdown-preview-view p')].find(el=>el.textContent.includes(opening));if(firstParagraph?.querySelector('.arbor-note-pills')||leaf.view.containerEl.querySelectorAll('.markdown-preview-view .arbor-note-type').length!==1)throw Error('Multi-paragraph capture duplicated or misplaced the type control.');
      document.getSelection()?.removeAllRanges();group().querySelector('.arbor-note-type').click();
      const edit=await wait(()=>modal(clipping.basename),'captured-owner editor');
      select(edit,'Classify captured note',semantic);click(row(edit,'Classify captured note'),'Classify');
      await wait(async()=>(await api.explain(clipping.path))?.fileClasses[0]===semantic,'same-note primary classification');
      await wait(()=>row(edit,'Other relationships…'),'other named relationship');
      select(edit,'Other relationships…','written_by');click(row(edit,'Other relationships…'),'Find or create destination…');
      const warning=await wait(()=>modal('Relationship destinations'),'candidate limitation notice');
      if(!warning.textContent.includes(clipping.path)||!warning.textContent.includes('Written by')||!warning.textContent.includes('not enforced'))throw Error('Owner, field or filtering limitation missing.');
      click(warning,'I will check the destination');await pick('Proof alias '+suffix,person.basename,clipping,'Written by');
      await wait(async()=>Array.isArray(await api.getValue(clipping.path,'written_by'))&&(await api.getValue(clipping.path,'written_by')).some(link=>decodeURIComponent(link).includes(person.basename)),'owner list write');
      await wait(()=>row(edit,'Add relationship…'),'foreground action');
      select(edit,'Add relationship…','related_to');click(row(edit,'Add relationship…'),'Find or create destination…');
      click(await wait(()=>modal('Relationship destinations'),'second limitation notice'),'I will check the destination');
      await pick('No match '+suffix,'Create new typed note…',clipping,'Related to');
      const create=await wait(()=>modal('Create relationship destination'),'explicit destination creation');
      if(!create.textContent.includes(clipping.basename)||!create.textContent.includes('Related to'))throw Error('Creation lost named owner context.');
      const name='Arbor created topic '+suffix;let destination;
      createEvent=app.vault.on('create',file=>{if(file.extension==='md'&&file.basename===name){destination=file;created.push(file);}});
      select(create,'Fileclass','topic');text(create,'Name',name);click(create,'Create note');
      await wait(async()=>destination&&(await api.explain(destination.path))?.fileClasses.includes('topic'),'typed destination');
      await wait(async()=>(await api.getValue(clipping.path,'related_to'))?.some(link=>decodeURIComponent(link).includes(destination.basename)),'owner relationship after creation');
      app.vault.offref(createEvent);createEvent=undefined;
      close(edit);
      await wait(()=>group()?.querySelector('[data-relationship="written_by"]')&&group()?.querySelector('[data-relationship="related_to"]'),'all saved relationship groups, regardless of preset');
      if(await app.vault.read(source)!==sourceAfterCapture)throw Error('Enrichment wrote source content or quotations.');
      if(await app.vault.read(person)!==personBefore)throw Error('Existing destination was changed.');
      if(await api.getValue(clipping.path,'origin')!==origin||!((await api.explain(clipping.path)).fileClasses.includes(plugin.clippingClass)))throw Error('Captured provenance/membership changed.');
      const quote=clippingBefore.slice(clippingBefore.indexOf('> '));if(!(await app.vault.read(clipping)).endsWith(quote))throw Error('Captured quotation or writing changed.');
      for(const livePreview of [true,false]){await mode('source',livePreview);await wait(()=>leaf.view.containerEl.querySelector('.cm-line .arbor-note-type'),'inline editor type pill');}
      await mode('preview');await wait(group,'reopened reading pill');
      if(group().scrollWidth>group().clientWidth+2)throw Error('Owner/relationship group overflows narrow pane.');
      const pillBackground=getComputedStyle(group().querySelector('.arbor-note-type')).backgroundColor;
      await app.plugins.unloadPlugin('arbor');if(document.querySelector('.arbor-note-pills,style[data-arbor-note-pills]'))throw Error('Pill lifecycle cleanup failed.');
      await app.plugins.loadPlugin('arbor');await wait(group,'pills after reload');
      return {suppliedSchemas:12,clippingCapture:true,sameCapturedOwner:true,namedRelationships:true,multiTypeCandidateFixtures:true,sourceUnchangedAfterCapture:true,authoredFootnotesPreserved:true,noSourceAssociations:true,existingDestinationUnchanged:true,allSavedRelationshipsVisible:true,explicitDestinationCreation:true,inlineTypePill:true,multiParagraphFinalPlacement:true,readingPills:true,livePreviewPills:true,sourcePills:true,narrowWidth:innerWidth,pillBackground,unloadCleanup:true,artifactScope:'native desktop synthetic scenario only; no physical touch, arbitrary Base-filter guarantee, implicit-membership, mover or cross-device proof'};
    } finally {
      if(createEvent)app.vault.offref(createEvent);
      for(const dialog of [...document.querySelectorAll('.modal')])if(['Create relationship destination','Relationship destinations',clipping?.basename].includes(dialog.querySelector('.modal-title')?.textContent))close(dialog);
      if(leaf)leaf.detach();if(original)await app.workspace.revealLeaf(original);
      for(const file of created.reverse()){if(app.vault.getFileByPath(file.path)!==file)throw Error('Fixture identity changed; refusing cleanup: '+file.path);await app.vault.delete(file);}
    }
  })()`);
  assert.equal(result.sourceUnchangedAfterCapture, true);
  assert.equal(host.errors.length, 0, 'No captured native errors');
  const report = { time: new Date().toISOString(), artifactSha256, ...result, errors: host.errors };
  await host.save('clipping-centred-host.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await host.call('Emulation.clearDeviceMetricsOverride').catch(() => {});
  host.close();
}
