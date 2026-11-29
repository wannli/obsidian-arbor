import assert from 'node:assert/strict';
import { connect } from './support/host.mjs';

const host = await connect({ timeout: 25_000 });
const { evaluate } = host;
try {
  const result = await evaluate(String.raw`(async()=>{
 const wait=async(fn)=>{for(let i=0;i<60;i++){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out waiting for native UI');};
 const original=app.workspace.activeLeaf;
 const online=Object.getOwnPropertyDescriptor(navigator,'onLine');
 Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
 const originalFiles=new Set(app.vault.getMarkdownFiles().map(f=>f.path));
 const path='Arbor modes proof '+Date.now()+'.md';
 const text='---\nkind: article\n---\n\n'+Array.from({length:120},(_,i)=>'Paragraph '+i+' '+ 'Native scrolling preserves edits. '.repeat(20)).join('\n\n');
 const file=await app.vault.create(path,text);let leaf;const results=[];const captures=[];
 try{
  await wait(async()=> (await app.plugins.plugins.fileclass.api.explain(file.path))?.fileClasses.includes('article'));
  leaf=app.workspace.getLeaf('tab');await leaf.openFile(file,{state:{mode:'source'}});
  await wait(()=>app.plugins.plugins.arbor.testing.hasRouted(leaf, file));
  for(const [mode,source] of [['source',false],['preview',false],['source',true]]){
   await leaf.setViewState({type:'markdown',state:{file:file.path,mode,source},active:true});
   const view=leaf.view;
   await wait(()=>view.getMode()===mode);
   const button=name=>[...view.containerEl.querySelectorAll('[aria-label]')].find(e=>e.getAttribute('aria-label')===name);
   await wait(()=>button('Next screenful')&&button('Previous screenful'));
   const viewport=await wait(()=> mode==='source'?[...view.contentEl.querySelectorAll('.markdown-source-view .cm-scroller')].find(e=>e.clientHeight>100&&e.scrollHeight>e.clientHeight):[view.previewMode.containerEl,...view.previewMode.containerEl.querySelectorAll('*')].find(e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight&&e.clientHeight>100));
   const top=()=>mode==='source'?view.editor.getScrollInfo().top:viewport.scrollTop;
   const selection=mode==='source'?JSON.stringify(view.editor.listSelections()):null;
   if(mode==='source')view.editor.scrollTo(null,0);else viewport.scrollTop=0;
   await new Promise(r=>setTimeout(r,100));
   const before=top();button('Next screenful').click();await new Promise(r=>setTimeout(r,150));const after=top();
   if(after<=before)throw Error('Next did not scroll '+mode+' source='+source+' '+before+' -> '+after+' actual mode='+view.getMode()+' file='+view.file?.path+' active='+(app.workspace.activeLeaf===leaf));
   button('Previous screenful').click();await new Promise(r=>setTimeout(r,150));
   if(top()>=after)throw Error('Previous did not scroll '+mode);
   if(view.getMode()!==mode)throw Error('Mode changed while paging');
   if(mode==='source'&&JSON.stringify(view.editor.listSelections())!==selection)throw Error('Selection changed');
   if(await app.vault.read(file)!==text)throw Error('Article text changed');
   results.push({mode,source,next:after,previous:top(),selectionPreserved:true,textPreserved:true});
   const url='https://example.test/arbor-ui-check-'+Date.now();
   const priorDialogs=new Set(activeDocument.querySelectorAll('.modal'));
   app.commands.executeCommandById('arbor:capture-new-article');
   const dialog=await wait(()=>[...activeDocument.querySelectorAll('.modal')].find(e=>!priorDialogs.has(e)&&e.textContent.includes('Save URL to Inbox')));
   const input=dialog.querySelector('input[type=url]');input.value=url;input.dispatchEvent(new input.ownerDocument.defaultView.Event('input',{bubbles:true}));
   [...dialog.querySelectorAll('button')].find(e=>e.textContent==='Save').click();
   const saved=await wait(()=>app.vault.getMarkdownFiles().find(f=>!originalFiles.has(f.path)&&f!==file&&app.metadataCache.getFileCache(f)?.frontmatter?.url===url));
   captures.push(saved);
   await wait(()=>!dialog.isConnected);
   app.workspace.setActiveLeaf(leaf);
   await leaf.openFile(file);
   await wait(()=>app.plugins.plugins.arbor.testing.hasRouted(leaf, file));
  }
  return {paging:results,captureSavedInAllThreeModes:captures.length};
 }finally{
  if(online)Object.defineProperty(navigator,'onLine',online);else delete navigator.onLine;
  leaf?.detach();if(original)app.workspace.setActiveLeaf(original);
  for(const saved of captures)if(app.vault.getAbstractFileByPath(saved.path)===saved)await app.vault.delete(saved);
  if(app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
 }
})()
`);
  console.log(JSON.stringify(result));
} finally {
  host.close();
}
