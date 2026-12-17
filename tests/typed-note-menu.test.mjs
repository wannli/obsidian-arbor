import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, host, settle } from './helpers/typed-note-fixture.mjs';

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
  const anchor = f.app.doc.createElement('button');
  f.app.doc.body.append(anchor);
  return { ...f, ui, anchor, changed };
}
const latest = () => host.Modal.opened.filter((modal) => !modal.didClose).at(-1);
const menu = () => host.Menu.opened.at(-1);
const action = (name) =>
  menu()
    .items.find((item) => item.title === name)
    .click();
const pick = (choice) => {
  const picker = latest();
  picker.close();
  picker.onChooseSuggestion(choice);
};

test('pill opens an anchored native menu without a full editor or writes', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  f.files.get('Classes/Book.md').content = '---\narbor_relationships: [supports]\n---\n';
  const before = f.clipping.content,
    writes = f.writes.length;
  await f.ui.menu(f.clipping.path, f.anchor);
  assert.deepEqual(
    menu().items.map((item) => item.title),
    ['Change type…', 'Supports…', 'Written by…', 'Edit details…'],
  );
  assert.equal(menu().doc, f.anchor.ownerDocument);
  assert.deepEqual(menu().position, { x: 0, y: 0 });
  assert.equal(latest(), undefined);
  assert.equal(f.writes.length, writes);
  assert.equal(f.clipping.content, before);
});

test('change type opens a searchable picker and saves only an explicit selection', async (t) => {
  const f = setup(t),
    before = f.clipping.content;
  await f.ui.menu(f.clipping.path, f.anchor);
  await action('Change type…');
  assert.deepEqual(latest().getSuggestions('bo'), ['Book']);
  assert.equal(f.clipping.content, before);
  pick('Book');
  await settle();
  assert.deepEqual(f.props(f.clipping).kind, ['Book', 'clipping']);
  assert.equal(f.changed.length, 1);
  assert.match(f.clipping.content, /> \*\*rich words\*\*/);
  assert.equal(f.props(f.clipping).origin, '[[Article#^passage]]');
});

test('relationship opens its destination picker directly and writes only the captured owner', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  const source = f.source.content,
    person = f.person.content;
  await f.ui.menu(f.clipping.path, f.anchor);
  await action('Supports…');
  assert.equal(host.Modal.opened.length, 1);
  assert.match(latest().placeholder, /Clip.*Supports/);
  const choice = latest()
    .getSuggestions('Alias')
    .find((choice) => choice.file === f.person);
  assert.ok(choice);
  pick(choice);
  await settle();
  assert.deepEqual(f.props(f.clipping).supports, ['[[People/Person]]']);
  assert.equal(f.source.content, source);
  assert.equal(f.person.content, person);
  assert.equal(f.changed.length, 1);
});

test('occupied single relationships require explicit replacement confirmation', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.token.api.setValue(f.clipping.path, 'written_by', '[[Old]]');
  await f.ui.menu(f.clipping.path, f.anchor);
  await action('Written by…');
  pick(
    latest()
      .getSuggestions('Alias')
      .find((choice) => choice.file === f.person),
  );
  await settle();
  assert.equal(latest().title, 'Replace Written by?');
  assert.equal(f.props(f.clipping).written_by, '[[Old]]');
  latest().close();
  assert.equal(f.props(f.clipping).written_by, '[[Old]]');
});

test('details editor remains available and unload hides the menu and blocks delayed actions', async (t) => {
  const f = setup(t);
  await f.ui.menu(f.clipping.path, f.anchor);
  await action('Edit details…');
  await settle();
  assert.equal(latest().title, 'Clip');
  latest().close();
  await f.ui.menu(f.clipping.path, f.anchor);
  const before = f.clipping.content;
  f.controller.abort();
  assert.ok(menu().didHide);
  await action('Change type…');
  assert.equal(latest(), undefined);
  assert.equal(f.clipping.content, before);
});

test('moving an owner or changing its field while picking cannot redirect the write', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.menu(f.clipping.path, f.anchor);
  await action('Supports…');
  const choice = latest()
    .getSuggestions('Alias')
    .find((choice) => choice.file === f.person);
  await f.token.api.setValue(f.clipping.path, 'supports', ['[[Existing]]']);
  pick(choice);
  await settle();
  assert.deepEqual(f.props(f.clipping).supports, ['[[Existing]]']);
  assert.match(host.Notice.messages.at(-1), /field value or definition changed/);
  await f.ui.menu(f.clipping.path, f.anchor);
  await action('Supports…');
  const second = latest()
    .getSuggestions('Alias')
    .find((choice) => choice.file === f.person);
  f.move(f.clipping, 'Moved/Clip.md');
  pick(second);
  await settle();
  assert.match(host.Notice.messages.at(-1), /owner moved or changed/);
  assert.deepEqual(f.props(f.clipping).supports, ['[[Existing]]']);
});

test('menu does not open for uncaptured notes or detached anchors', async (t) => {
  const f = setup(t);
  await f.ui.menu(f.person.path, f.anchor);
  assert.equal(host.Menu.opened.length, 0);
  assert.match(host.Notice.messages.at(-1), /Keep a clipping/);
  f.anchor.remove();
  await f.ui.menu(f.clipping.path, f.anchor);
  assert.equal(host.Menu.opened.length, 0);
});
