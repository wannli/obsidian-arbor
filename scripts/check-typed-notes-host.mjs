import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { connect, safe } from './support/host.mjs';

// Run only AFTER coordinated integration into main-worktree dev and sandbox:update.
// This script never builds, installs schemas, changes Fileclass settings or accesses another vault.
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
  const result = await host.evaluate(`(async () => {
    const suffix = ${suffix};
    const plugin = app.plugins.plugins.arbor, fileclass = app.plugins.plugins.fileclass;
    if (!plugin?.testing?.highlightsReady() || !app.commands.commands['arbor:link-or-create-note']) throw Error('Install the implemented Arbor interface from integrated dev first.');
    const api = fileclass?.api, alias = fileclass?.settings?.fileClassAlias;
    const supplied = ['article','feed','clipping','person','entity','location','topic','claim','ground','warrant','backing','question'];
    for (const name of supplied) if (!await api?.getSchema(name)) throw Error('Run the explicit supplied-schema loader first: missing ' + name);
    if (!alias || fileclass.settings.globalFileClass) throw Error('This bounded fixture needs the configured binding alias and no global-primary Fileclass. Settings were not changed.');
    const folder = fileclass.settings.classFilesPath?.replace(/\\/+$/, '');
    if (!folder || folder.split('/').some(part => !part || part.startsWith('.')) || /[\\\\:]/.test(folder)) throw Error('Unsupported synthetic schema folder.');
    const paths = {
      schema: folder + '/arbor-proof-' + suffix + '.md',
      source: 'Arbor typed source ' + suffix + '.md',
      clipping: 'Arbor typed clipping ' + suffix + '.md',
      person: 'Arbor typed person ' + suffix + '.md',
    };
    const semantic = 'arbor-proof-' + suffix, aliasName = 'Proof alias ' + suffix;
    const created = [], original = app.workspace.activeLeaf;
    let leaf, createEvent;
    const wait = async (check, label) => {
      for (let attempt = 0; attempt < 70; attempt++) { const result = await check(); if (result) return result; await new Promise(resolve => setTimeout(resolve, 100)); }
      throw Error('Native typed-note check timed out: ' + label);
    };
    const track = async (path, content) => {
      if (app.vault.getAbstractFileByPath(path)) throw Error('Fixture path occupied: ' + path);
      const file = await app.vault.create(path, content); created.push(file); return file;
    };
    const header = type => '---\\n' + JSON.stringify(alias) + ': ' + JSON.stringify(type) + '\\n';
    const modal = title => [...document.querySelectorAll('.modal')].find(el => el.querySelector('.modal-title')?.textContent === title);
    const row = (root, name) => [...root.querySelectorAll('.setting-item')].find(el => el.querySelector('.setting-item-name')?.textContent === name);
    const close = root => {
      const control = root.querySelector('.modal-close-button, .modal-close') ?? [...root.querySelectorAll('.modal-header-button')].find(el => el.querySelector('.lucide-x'));
      if (!control) throw Error('Native modal close control is unavailable.');
      control.click();
    };
    const click = (root, text) => { const button = [...root.querySelectorAll('button')].find(button => button.textContent.trim() === text); if (!button) throw Error('Missing native button: ' + text); button.click(); };
    const select = (root, name, value) => { const input = row(root, name)?.querySelector('select'); if (!input) throw Error('Missing native selector: ' + name); input.value = value; input.dispatchEvent(new Event('change', {bubbles:true})); };
    const text = (root, name, value) => { const input = row(root, name)?.querySelector('input'); if (!input) throw Error('Missing native field: ' + name); input.value = value; input.dispatchEvent(new Event('input', {bubbles:true})); };
    const pick = async (query, label) => {
      const input = await wait(() => [...document.querySelectorAll('.prompt-input')].at(-1), 'native note search');
      input.value = query; input.dispatchEvent(new Event('input', {bubbles:true}));
      const item = await wait(() => [...document.querySelectorAll('.suggestion-item')].find(el => el.textContent.includes(label)), 'note suggestion ' + label);
      item.click();
    };
    const body = content => content.replace(/^---\\r?\\n[\\s\\S]*?\\r?\\n---(?:\\r?\\n|$)/, '');
    try {
      await track(paths.schema, '---\\nfields:\\n  - {name: written_by, id: proof-author, type: File, path: "", options: {}}\\n  - {name: supports, id: proof-supports, type: MultiFile, path: "", options: {}}\\n  - {name: summary, id: proof-summary, type: Input, path: "", options: {}}\\narbor_relationships: [supports]\\n---\\n');
      await wait(async () => (await api.getSchema(semantic))?.fields.length === 3, 'synthetic schema recognition');
      const passage = 'Proof ' + suffix + ' passage';
      const source = await track(paths.source, header(plugin.articleClass) + '---\\n\\n' + passage + ' remains unchanged. ^arbor-proof\\n');
      const origin = '[[' + paths.source.slice(0, -3) + '#^arbor-proof]]';
      const clipping = await track(paths.clipping, header(plugin.clippingClass) + 'origin: ' + JSON.stringify(origin) + '\\n---\\n\\n> ' + passage + '\\n\\nPersonal clipping writing.\\n');
      const person = await track(paths.person, header('person') + 'aliases: [' + JSON.stringify(aliasName) + ']\\norigin: original\\n---\\n\\nPersonal destination body.\\n');
      const personBefore = await app.vault.read(person), clippingBody = body(await app.vault.read(clipping));
      await wait(async () => (await api.explain(clipping.path))?.fileClasses.includes(plugin.clippingClass), 'clipping recognition');
      leaf = app.workspace.getLeaf(true); await leaf.openFile(source);
      const mode = async (value, livePreview) => { const state = leaf.getViewState(); await leaf.setViewState({...state, state:{...state.state,file:source.path,mode:value,...(livePreview === undefined ? {} : {source: !livePreview})}}); };
      await mode('preview');
      const pills = () => [...leaf.view.containerEl.querySelectorAll('.arbor-note-group')].find(el => el.dataset.notePath === clipping.path);
      await wait(pills, 'reading passage pill');
      click(pills(), 'Edit…');
      const edit = await wait(() => modal(clipping.basename), 'captured-note form');
      await wait(() => row(edit, 'Classify captured note'), 'classification control');
      select(edit, 'Classify captured note', semantic); click(row(edit, 'Classify captured note'), 'Classify');
      await wait(async () => (await api.explain(clipping.path))?.fileClasses[0] === semantic, 'actual semantic primary recognition');
      await wait(() => row(edit, 'Other relationships…'), 'non-preset relationship action');
      select(edit, 'Other relationships…', 'written_by'); click(row(edit, 'Other relationships…'), 'Find or create destination…');
      const warning = await wait(() => modal('Relationship destinations'), 'candidate limitation notice');
      if (!warning.textContent.includes('not enforced')) throw Error('Candidate filtering limitation was not reported.');
      click(warning, 'I will check the destination'); await pick(aliasName, person.basename);
      await wait(async () => (await api.getValue(clipping.path, 'written_by'))?.includes(person.basename), 'saved owner relationship');
      if (await app.vault.read(person) !== personBefore) throw Error('Choosing an existing relationship destination changed it.');
      click(edit, 'Other fields…'); const other = await wait(() => modal('Other fields'), 'other fields');
      await wait(() => row(other, 'Summary'), 'summary field');text(other, 'Summary', 'Saved in native host');click(row(other, 'Summary'), 'Save');
      await wait(async () => await api.getValue(clipping.path, 'summary') === 'Saved in native host', 'Fileclass field write');
      close(other);close(edit);
      await wait(() => pills()?.querySelector('[data-relationship="written_by"]'), 'saved non-preset relationship pills');
      const group = pills();
      if (group.querySelector('.arbor-note-type')?.textContent !== semantic) throw Error('Pill does not use actual primary Fileclass.');
      if (group.scrollWidth > group.clientWidth + 2) throw Error('Passage pills overflow the narrow pane.');
      const pillBackground = getComputedStyle(group.querySelector('.arbor-note-pill')).backgroundColor;
      if (['transparent','rgba(0, 0, 0, 0)'].includes(pillBackground)) throw Error('Native-theme note pill has no background.');
      if (body(await app.vault.read(clipping)) !== clippingBody) throw Error('Classification/relationships changed clipping quotation or writing.');
      await mode('source');await wait(() => leaf.view.editor, 'native source editor');
      await wait(() => leaf.view.containerEl.querySelector('.cm-editor .arbor-note-pills'), 'source-mode block widget');
      const editor = leaf.view.editor;
      const choosePassage = () => {const from=editor.getValue().indexOf(passage);editor.setSelection(editor.offsetToPos(from),editor.offsetToPos(from+passage.length));};
      choosePassage();if (!app.commands.executeCommandById('arbor:link-or-create-note')) throw Error('Native linking command is unavailable.');
      const linkModal = await wait(() => modal('Link or create note'), 'link-or-create form');
      const toggle = row(linkModal, 'Link this passage in the source')?.querySelector('.checkbox-container');
      if (toggle && !toggle.classList.contains('is-enabled')) toggle.click();
      click(linkModal, 'Find or create note…');await pick(aliasName, person.basename);
      await wait(async () => (await app.vault.read(source)).includes('[^arbor-'), 'native source footnote');
      if (await app.vault.read(person) !== personBefore) throw Error('Source linking changed the existing destination.');
      await wait(() => editor.getValue().includes('[^arbor-'), 'native source-buffer save propagation');
      choosePassage();app.commands.executeCommandById('arbor:link-or-create-note');
      const createLink = await wait(() => modal('Link or create note'), 'explicit creation entry');
      const sourceToggle = row(createLink, 'Link this passage in the source')?.querySelector('.checkbox-container');
      if (sourceToggle?.classList.contains('is-enabled')) sourceToggle.click();
      click(createLink, 'Find or create note…');await pick('No existing match ' + suffix, 'Create new typed note…');
      const create = await wait(() => modal('Create typed note'), 'explicit typed creation');
      const name = 'Arbor created person ' + suffix, parent=app.fileManager.getNewFileParent(source.path,name+'.md');
      const parentPath=parent.path.replace(/\\/+$/, '');
      const expected = parentPath ? parentPath+'/'+name+'.md' : name+'.md';
      if (app.vault.getAbstractFileByPath(expected)) throw Error('Typed creation fixture path occupied.');
      let typedFile;
      createEvent=app.vault.on('create',file=>{if(file.path===expected){typedFile=file;created.push(file);}});
      select(create,'Fileclass','person');text(create,'Name',name);click(create,'Create note');
      await wait(async () => typedFile && (await api.explain(typedFile.path))?.fileClasses.includes('person'), 'created typed note recognition');
      app.vault.offref(createEvent);createEvent=undefined;
      await wait(() => !modal('Create typed note') && !modal('Link or create note'), 'creation completion');
      for (const livePreview of [true,false]) { await mode('source', livePreview);await wait(() => leaf.view.containerEl.querySelector('.cm-editor .arbor-note-pills [data-relationship="written_by"]'), livePreview?'Live Preview pills':'source-mode pills'); }
      await mode('preview');await wait(() => pills()?.querySelector('[data-relationship="written_by"]'), 'reopened reading pills');
      await app.plugins.unloadPlugin('arbor');
      if (document.querySelector('.arbor-note-pills, style[data-arbor-note-pills]')) throw Error('Pills or styles survived unload.');
      await app.plugins.loadPlugin('arbor');await wait(pills,'pills after reload');
      return {suppliedSchemas:12,classifiedSameNote:true,primaryRecognition:true,existingDestinationUnchanged:true,sourceReferenceSaved:true,
        nonPresetRelationshipVisible:true,otherFieldsSaved:true,typedCreationPath:typedFile.path,readingPills:true,livePreviewPills:true,sourcePills:true,
        narrowWidth:innerWidth,pillBackground,unloadCleanup:true,artifactScope:'native desktop synthetic DOM/command flow; no physical touch, mover timing, filter guarantee or cross-device proof'};
    } finally {
      if (createEvent) app.vault.offref(createEvent);
      for (const dialog of [...document.querySelectorAll('.modal')]) if (/^(Link or create note|Create typed note|Other fields|Relationship destinations|Arbor typed clipping)/.test(dialog.querySelector('.modal-title')?.textContent ?? '')) close(dialog);
      if (leaf) leaf.detach();if(original) await app.workspace.revealLeaf(original);
      for (const file of created.reverse()) {if(app.vault.getFileByPath(file.path)!==file)throw Error('Fixture identity changed; refusing cleanup: '+file.path);await app.vault.delete(file);}
    }
  })()`);
  assert.equal(result.nonPresetRelationshipVisible, true);
  assert.equal(host.errors.length, 0, 'No captured native errors');
  const report = { time: new Date().toISOString(), artifactSha256, ...result, errors: host.errors };
  await host.save('typed-notes-host.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await host.call('Emulation.clearDeviceMetricsOverride').catch(() => {});
  host.close();
}
