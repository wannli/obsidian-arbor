import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, host, settle } from './helpers/typed-note-fixture.mjs';
import { editorClipping } from '../src/marking/selection.ts';
import { clippingHighlights } from '../src/marking/highlights/derive.ts';

function setup(t) {
  const f = fixture();
  t.after(() => f.dispose());
  return f;
}
const latest = () => host.Modal.opened.filter((modal) => !modal.didClose).at(-1);
const row = (name) => host.Setting.rows.filter((row) => row.name === name).at(-1);

test('classification changes the actual note identity, preserves all other properties/body/origin and verifies primary Fileclass', async (t) => {
  const f = setup(t),
    service = await f.service(),
    before = f.clipping.content,
    source = f.source.content;
  const complete = await service.classify(f.clipping, 'Book');
  assert.equal(complete, true);
  assert.deepEqual(f.props(f.clipping).kind, ['Book', 'clipping']);
  assert.equal(f.props(f.clipping).origin, '[[Article#^passage]]');
  assert.equal(f.props(f.clipping).custom, 'keep');
  assert.equal(
    f.clipping.content.slice(host.getFrontMatterInfo(f.clipping.content).contentStart),
    before.slice(host.getFrontMatterInfo(before).contentStart),
  );
  assert.deepEqual((await f.token.api.explain(f.clipping.path)).fileClasses, ['Book', 'clipping']);
  assert.equal(f.source.content, source);
  assert.equal(f.files.get('Clip.md'), f.clipping);
  const index = new host.ClippingHighlightIndex(
    f.app,
    f.get,
    () => 'clipping',
    f.controller.signal,
  );
  await index.refresh();
  assert.equal(index.presentation(f.clipping.path).type, 'Book');
  assert.equal(index.forSource(f.source.path).length, 1);
});

test('schema conflicts and global-primary conflicts block classification before writing', async (t) => {
  const f = setup(t),
    service = await f.service(),
    before = f.clipping.content;
  f.schemas.get('Book').fields.push(f.field('origin', 'Number'));
  await assert.rejects(service.classify(f.clipping, 'Book'), /Conflicting fields: origin/);
  assert.equal(f.writes.length, 0);
  assert.equal(f.clipping.content, before);
  f.schemas.get('Book').fields.pop();
  f.define('Global');
  f.token.settings.globalFileClass = 'Global';
  await assert.rejects(service.classify(f.clipping, 'Book'), /Global.*precede/);
  assert.equal(f.writes.length, 0);
});

test('binding YAML alone is not classification proof when Fileclass resolves another primary class', async (t) => {
  const f = setup(t);
  const real = f.token.api.explain;
  f.token.api.explain = async (path) => {
    const value = await real(path);
    if (value?.fileClasses.includes('Book')) throw new Error('Unverified primary recognition');
    return value;
  };
  const service = await f.service();
  await assert.rejects(service.classify(f.clipping, 'Book'), /Unverified primary/);
  assert.deepEqual(f.props(f.clipping).kind, ['Book', 'clipping']);
  assert.equal(f.writes.length, 1, 'saved binding is kept, not rolled back or blindly retried');
});

test('typed creation uses the configured binding/folder on API 1.1 and follows mover identity', async (t) => {
  const f = setup(t),
    service = await f.service();
  const create = f.app.vault.create;
  f.app.vault.create = async (path, content) => {
    const file = await create(path, content);
    f.move(file, 'Moved/Created.md');
    return file;
  };
  const result = await service.create(f.source, 'Created', 'person');
  assert.equal(result.outcome, 'complete');
  assert.equal(result.file.path, 'Moved/Created.md');
  assert.deepEqual(f.props(result.file), { kind: 'person' });
  assert.equal(f.token.api.createNote, undefined, 'does not require a dependency upgrade');
  assert.equal(f.writes[0].path, 'Notes/Created.md');
});

test('required-field completion happens after creation and cancellation keeps the saved note and already saved values', async (t) => {
  const f = setup(t);
  f.schemas
    .get('person')
    .fields.push(
      f.field('first', 'Input', { required: true }),
      f.field('second', 'Input', { required: true }),
    );
  const service = await f.service(),
    creating = service.create(f.source, 'Incomplete', 'person');
  await settle();
  assert.ok(f.files.has('Notes/Incomplete.md'));
  assert.equal(latest().title, 'Complete required fields');
  row('first').change('Saved first');
  await row('first').buttons[0].click();
  await settle();
  latest().close();
  const result = await creating;
  assert.equal(result.outcome, 'incomplete');
  assert.equal(f.props(result.file).first, 'Saved first');
  assert.equal(f.props(result.file).second, undefined);
  assert.doesNotMatch(result.file.content, /incomplete:/);
});

test('classification required-field cancellation retains its new semantic type and quotation', async (t) => {
  const f = setup(t);
  f.schemas.get('Book').fields.push(f.field('title', 'Input', { required: true }));
  const service = await f.service(),
    classifying = service.classify(f.clipping, 'Book');
  await settle();
  latest().close();
  assert.equal(await classifying, false);
  assert.deepEqual(f.props(f.clipping).kind, ['Book', 'clipping']);
  assert.match(f.clipping.content, /> \*\*rich words\*\*/);
});

test('single/multi relationship writes affect only the owner; stale values/definitions block a write', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  const destinationBefore = f.person.content;
  let fields = await service.fields(f.clipping),
    single = fields.find((row) => row.info.name === 'written_by');
  const candidates = await service.choices(f.clipping, single);
  assert.match(candidates.warning, /Filtering is unverified.*fall back.*not enforced/);
  assert.equal(candidates.unverified, true);
  await service.relationship(f.clipping, single, '[[People/Person]]', 'add');
  fields = await service.fields(f.clipping);
  single = fields.find((row) => row.info.name === 'written_by');
  await assert.rejects(
    service.relationship(f.clipping, single, '[[Other]]', 'add'),
    /Replace explicitly/,
  );
  await service.relationship(f.clipping, single, '[[Other]]', 'replace');
  await assert.rejects(
    service.relationship(f.clipping, single, '[[People/Person]]', 'replace'),
    /value or definition changed/,
  );
  let multi = (await service.fields(f.clipping)).find((row) => row.info.name === 'supports');
  await service.relationship(f.clipping, multi, '[[Keep]]', 'add');
  multi = (await service.fields(f.clipping)).find((row) => row.info.name === 'supports');
  await service.relationship(f.clipping, multi, '[[People/Person]]', 'add');
  multi = (await service.fields(f.clipping)).find((row) => row.info.name === 'supports');
  await service.relationship(f.clipping, multi, '[[People/Person]]', 'remove');
  assert.deepEqual(f.props(f.clipping).supports, ['[[Keep]]']);
  f.schemas.get('Book').fields.find((field) => field.name === 'supports').type = 'Input';
  await assert.rejects(
    service.relationship(f.clipping, multi, '[[New]]', 'add'),
    /value or definition changed/,
  );
  assert.equal(f.person.content, destinationBefore);
});

test('dirty owner/source buffers, dependency changes, stale source snapshots and replaced files are guarded', async (t) => {
  const f = setup(t),
    service = await f.service();
  f.view(f.clipping, f.clipping.content + 'Unsaved');
  await assert.rejects(service.classify(f.clipping, 'Book'), /unsaved source editor content/);
  assert.equal(f.writes.length, 0);
  const selection = editorClipping(f.source.content, 0, 6);
  f.source.content += 'Changed';
  await assert.rejects(
    service.linkPassage(f.source, f.person, selection, () => {}),
    /Source or destination changed/,
  );
  assert.equal(f.writes.length, 0);
  f.token.api = { ...f.token.api };
  assert.throws(service.check, /Fileclass or its configuration changed/);
});

test('uncertain field and source writes keep their real effects and are never retried', async (t) => {
  const f = setup(t);
  const set = f.token.api.setValue;
  let writes = 0;
  f.token.api.setValue = async (...args) => {
    writes++;
    await set(...args);
    throw new Error('Lost field acknowledgement');
  };
  const service = await f.service();
  await service.classify(f.clipping, 'Book');
  const single = (await service.fields(f.clipping)).find((row) => row.info.name === 'written_by');
  await assert.rejects(
    service.relationship(f.clipping, single, '[[People/Person]]', 'add'),
    /Lost field acknowledgement/,
  );
  assert.equal(writes, 1);
  assert.equal(f.props(f.clipping).written_by, '[[People/Person]]');
  const process = f.app.vault.process;
  f.app.vault.process = async (...args) => {
    await process(...args);
    throw new Error('Lost source acknowledgement');
  };
  const selection = editorClipping(f.source.content, 0, 6),
    before = f.person.content;
  await assert.rejects(
    service.linkPassage(f.source, f.person, selection, () => {}),
    /Lost source acknowledgement/,
  );
  assert.match(f.source.content, /\[\^arbor-/);
  assert.equal(f.person.content, before);
});

test('source-side references index saved existing notes without modifying their properties, body or origin', async (t) => {
  const f = setup(t),
    service = await f.service(),
    before = f.person.content;
  await service.linkPassage(
    f.source,
    f.person,
    editorClipping(
      f.source.content,
      f.source.content.indexOf('**'),
      f.source.content.indexOf(' after.'),
    ),
    () => {},
  );
  assert.equal(f.person.content, before);
  assert.equal(f.writes.length, 1);
  const index = new host.ClippingHighlightIndex(
    f.app,
    f.get,
    () => 'clipping',
    f.controller.signal,
  );
  await index.refresh();
  const references = index.forSource(f.source.path);
  assert.equal(references.length, 2);
  assert.ok(references.some((ref) => ref.path === f.person.path));
  assert.equal(clippingHighlights(f.source.content, references).length, 1);
  assert.equal(await index.refresh(), false, 'stable multiple origins/notes do not repaint');
  f.move(f.person, 'People/Renamed.md');
  f.source.content = f.source.content.replaceAll('People/Person', 'People/Renamed');
  await index.refresh();
  assert.equal(index.presentation(f.person.path).name, 'Renamed');
  f.files.delete(f.person.path);
  await index.refresh();
  assert.ok(index.forSource(f.source.path).every((ref) => ref.path !== f.person.path));
});

test('all saved relationships render in resolved field order even when absent from the flat preset', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  f.files.get('Classes/Book.md').content = '---\narbor_relationships: [supports]\n---\n';
  await f.token.api.setValue(f.clipping.path, 'written_by', '[[People/Person]]');
  await f.token.api.setValue(f.clipping.path, 'supports', ['[[Missing]]']);
  assert.deepEqual(await service.preset(f.clipping), ['supports']);
  const index = new host.ClippingHighlightIndex(
    f.app,
    f.get,
    () => 'clipping',
    f.controller.signal,
  );
  await index.refresh();
  const note = index.presentation(f.clipping.path);
  assert.deepEqual(
    note.relationships.map((row) => row.name),
    ['written_by', 'supports'],
  );
  assert.equal(note.relationships[0].links[0].path, f.person.path);
  assert.equal(note.relationships[1].links[0].path, undefined);
  assert.equal(note.relationships[0].label, 'Written by');
  f.files.set(f.person.path, { ...f.person });
  assert.equal(
    index.presentation(f.clipping.path).relationships[0].links[0].path,
    undefined,
    'replacement identity cannot inherit a verified link',
  );
});

test('missing/invalid preset is not a schema engine, and bad preset shape explains the schema-note error', async (t) => {
  const f = setup(t),
    service = await f.service();
  assert.deepEqual(await service.preset(f.clipping), []);
  f.files.get('Classes/clipping.md').content = '---\narbor_relationships: {not: a-list}\n---\n';
  await assert.rejects(service.preset(f.clipping), /Invalid arbor_relationships.*flat list/);
});

test('creation before type/name cancellation writes nothing; explicit existing picker selection preserves destination bytes', async (t) => {
  const f = setup(t),
    ui = new host.TypedNoteUI(
      f.app,
      f.get,
      () => 'clipping',
      f.controller.signal,
      () => {},
    ),
    service = await f.service();
  let chosen;
  await ui.choose(service, f.source, (choice) => {
    chosen = choice;
  });
  let picker = latest();
  const suggestions = picker.getSuggestions('Alias');
  assert.equal(suggestions[0].file, f.person);
  assert.ok(suggestions.includes('create'));
  const noResults = picker.getSuggestions('No match');
  assert.deepEqual(noResults, ['create']);
  assert.equal(f.writes.length, 0);
  const element = f.app.doc.createElement('div');
  picker.renderSuggestion(suggestions[0], element);
  assert.match(element.textContent, /person/);
  picker.onChooseSuggestion('create');
  let create = latest();
  assert.equal(create.title, 'Create typed note');
  create.close();
  assert.equal(f.writes.length, 0);
  const before = f.person.content;
  picker.onChooseSuggestion(suggestions[0]);
  assert.equal(chosen.file, f.person);
  assert.equal(f.person.content, before);
});

test('UI unload closes open pickers/required forms, retains saved notes and prevents late UI continuation', async (t) => {
  const f = setup(t),
    ui = new host.TypedNoteUI(
      f.app,
      f.get,
      () => 'clipping',
      f.controller.signal,
      () => {},
    ),
    service = await f.service();
  await ui.choose(service, f.source, () => {});
  const picker = latest();
  f.schemas.get('person').fields.push(f.field('missing', 'Input', { required: true }));
  const creating = service.create(f.source, 'Kept on unload', 'person');
  await settle();
  const completion = latest();
  f.controller.abort();
  await settle();
  assert.equal(picker.didClose, true);
  assert.equal(completion.didClose, true);
  const result = await creating;
  assert.equal(result.outcome, 'uncertain');
  assert.ok(f.files.has('Notes/Kept on unload.md'));
});
