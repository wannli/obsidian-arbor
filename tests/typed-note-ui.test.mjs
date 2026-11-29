import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, host, settle } from './helpers/typed-note-fixture.mjs';
import { editorClipping } from '../src/marking/selection.ts';

function setup(t) {
  const f = fixture();
  t.after(() => f.dispose());
  const changed = [];
  const ui = new host.TypedNoteUI(
    f.app,
    f.get,
    () => 'clipping',
    f.controller.signal,
    () => changed.push(true),
  );
  return { ...f, ui, changed };
}
const latest = () => host.Modal.opened.filter((modal) => !modal.didClose).at(-1);
const row = (name, modal = latest()) =>
  host.Setting.rows.filter((row) => row.el === modal.contentEl && row.name === name).at(-1);
const button = (title, modal = latest()) =>
  host.Setting.rows
    .filter((row) => row.el === modal.contentEl)
    .flatMap((row) => row.buttons)
    .find((button) => button.title === title);
const pick = (choice) => {
  const picker = latest();
  picker.close();
  picker.onChooseSuggestion(choice);
};
async function openLink(f, defaultLink = true) {
  await f.ui.link(f.source, editorClipping(f.source.content, 0, 6), () => {}, defaultLink);
  const modal = latest();
  await button('Find or create note…').click();
  await settle();
  return modal;
}
async function relationship(f, field, foreground = false) {
  const parent = latest(),
    setting = row(foreground ? 'Add relationship…' : 'Other relationships…');
  setting.change(field);
  await setting.buttons[0].click();
  await settle();
  const confirm = latest();
  assert.equal(confirm.title, 'Relationship destinations');
  assert.match(confirm.contentEl.textContent, /not enforced|not proven/);
  await button('I will check the destination').click();
  await settle();
  return parent;
}

test('link-or-create picker saves only the optional source reference; existing destination body/properties/origin stay unchanged', async (t) => {
  const f = setup(t),
    before = f.person.content;
  const parent = await openLink(f);
  assert.equal(
    parent.selection.snapshot,
    undefined,
    'native modal selection is focus state, not the passage snapshot',
  );
  pick(latest().getSuggestions('Alias')[0]);
  await settle();
  assert.equal(parent.didClose, true);
  assert.equal(f.person.content, before);
  assert.equal(f.writes.length, 1);
  assert.match(f.source.content, /\[\^arbor-/);
  assert.match(host.Notice.messages.at(-1), /Source reference saved.*Destination retained/);
});

test('source-link choice is explicit and can be disabled without changing the configured default or any file', async (t) => {
  const f = setup(t);
  await f.ui.link(
    f.source,
    editorClipping(f.source.content, 0, 6),
    () => {
      throw new Error('No source write requested');
    },
    true,
  );
  row('Link this passage in the source').change(false);
  await button('Find or create note…').click();
  await settle();
  pick(latest().getSuggestions('Alias')[0]);
  await settle();
  assert.equal(f.writes.length, 0);
  assert.match(host.Notice.messages.at(-1), /No source reference was requested/);
});

test('explicit creation keeps its note when the later source write is blocked by a stale selection', async (t) => {
  const f = setup(t);
  let stale = false;
  await f.ui.link(
    f.source,
    editorClipping(f.source.content, 0, 6),
    () => {
      if (stale) throw new Error('Selection became stale');
    },
    true,
  );
  const parent = latest();
  await button('Find or create note…').click();
  await settle();
  pick('create');
  const create = latest();
  assert.equal(create.title, 'Create typed note');
  assert.equal(
    row('Fileclass').draft,
    undefined,
    'creation type is not inferred from search or candidates',
  );
  row('Fileclass').change('person');
  row('Name').change('Explicit destination');
  stale = true;
  await button('Create note').click();
  await settle();
  const saved = f.files.get('Notes/Explicit destination.md');
  assert.ok(saved);
  assert.deepEqual(f.props(saved), { kind: 'person' });
  assert.match(parent.contentEl.textContent, /Selection became stale.*Destination.*kept/);
  assert.equal(f.source.content, 'Before **rich words** after. ^passage\n');
  assert.equal(f.writes.length, 1);
});

test('presets foreground ordered actions, all other declared relationships remain editable, and occupied single links require explicit replacement', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  await f.token.api.setValue(f.clipping.path, 'written_by', '[[Old]]');
  f.files.get('Classes/Book.md').content = '---\narbor_relationships: [supports]\n---\n';
  const before = f.person.content;
  await f.ui.edit(f.clipping.path);
  await settle();
  const parent = latest();
  assert.deepEqual(row('Add relationship…').dropdown.options, {
    '': 'Choose a field…',
    supports: 'Supports',
  });
  assert.ok(row('Other relationships…').dropdown.options.written_by);
  await relationship(f, 'written_by');
  const picker = latest();
  assert.ok(
    picker.getSuggestions('Alias').some((value) => value !== 'create' && value.file === f.person),
  );
  pick(picker.getSuggestions('Alias')[0]);
  await settle();
  assert.match(latest().title, /Replace Written by/);
  assert.equal(f.props(f.clipping).written_by, '[[Old]]');
  await button('Cancel').click();
  assert.equal(f.props(f.clipping).written_by, '[[Old]]');
  await relationship(f, 'written_by');
  pick(latest().getSuggestions('Alias')[0]);
  await settle();
  await button('Replace link').click();
  await settle();
  assert.equal(f.props(f.clipping).written_by, '[[People/Person]]');
  assert.equal(f.person.content, before);
  assert.equal(parent.didClose, undefined);
});

test('relationship destination creation uses an explicit type and appends without overwriting existing list members', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  await f.token.api.setValue(f.clipping.path, 'supports', ['[[Keep]]']);
  await f.ui.edit(f.clipping.path);
  await settle();
  await relationship(f, 'supports', true);
  pick('create');
  row('Fileclass').change('person');
  row('Name').change('Related creation');
  await button('Create note').click();
  await settle();
  const destination = f.files.get('Notes/Related creation.md');
  assert.ok(destination);
  assert.deepEqual(f.props(destination), { kind: 'person' });
  assert.deepEqual(f.props(f.clipping).supports, ['[[Keep]]', '[[Notes/Related creation]]']);
  assert.doesNotMatch(destination.content, /origin:|supports:/);
});

test('Other fields uses Fileclass field operations and retains saved values when closed', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  await button('Other fields…').click();
  await settle();
  assert.equal(latest().title, 'Other fields');
  const summary = row('Summary');
  summary.change('Saved through Fileclass');
  await summary.buttons[0].click();
  await settle();
  latest().close();
  assert.equal(f.props(f.clipping).summary, 'Saved through Fileclass');
  assert.ok(f.writes.some((write) => write.kind === 'field' && write.name === 'summary'));
});

test('stale candidate identity and owner moves are refused without changing either destination or owner field', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const parent = latest();
  await relationship(f, 'written_by', true);
  const choice = latest().getSuggestions('Alias')[0];
  f.move(f.clipping, 'Moved/Clip.md');
  pick(choice);
  await settle();
  assert.equal(f.props(f.clipping).written_by, undefined);
  assert.match(parent.contentEl.textContent, /owner or destination moved/);
});

test('closing the contextual form during asynchronous candidate loading cannot open a late picker', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const parent = latest();
  await relationship(f, 'written_by', true);
  const original = f.token.api.explain;
  let release;
  // The API method itself is pinned; delay its existing callable through file access instead.
  const read = f.app.vault.read;
  f.app.vault.read = async (file) => read(file);
  const service2 = await f.service();
  const notes = service2.notes;
  service2.notes = () =>
    new Promise((resolve) => {
      release = async () => resolve(await notes());
    });
  const choosing = f.ui.choose(
    service2,
    f.clipping,
    () => {},
    undefined,
    true,
    () => !parent.didClose,
  );
  await settle();
  parent.close();
  const count = host.Modal.opened.length;
  await release();
  await choosing;
  assert.equal(host.Modal.opened.length, count);
  assert.equal(f.token.api.explain, original);
});
