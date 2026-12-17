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
async function relationship(f, field) {
  const parent = latest(),
    count = host.Modal.opened.length,
    action = row('Relationships').buttons.find(
      (button) => button.buttonEl.dataset.arborRelationship === field,
    );
  assert.ok(action, 'Each named relationship has its own button');
  await action.click();
  await settle();
  assert.equal(
    host.Modal.opened.length,
    count + 1,
    'Open one picker directly, without an acknowledgement modal',
  );
  assert.ok(latest() instanceof host.SuggestModal);
  assert.doesNotMatch(
    latest().contentEl.textContent,
    /filtering|fallback|not enforced|not proven/i,
  );
  return parent;
}

test('contextual enrichment requires a captured owner, not an arbitrary semantic destination', async (t) => {
  const f = setup(t),
    before = f.person.content;
  await f.ui.edit(f.person.path);
  await settle();
  assert.equal(host.Modal.opened.length, 0);
  assert.match(host.Notice.messages.at(-1), /Keep a clipping before contextual enrichment/);
  assert.equal(f.person.content, before);
  assert.equal(f.writes.length, 0);
});

test('named relationship context is visible before choosing or creating; cancellation writes nothing', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const before = f.source.content,
    writes = f.writes.length;
  assert.equal(latest().title, 'Clip');
  assert.doesNotMatch(
    latest().contentEl.textContent,
    /Captured owner:|Open note|Classify|Other fields…|Presets order/,
  );
  await relationship(f, 'written_by', true);
  assert.match(latest().placeholder, /Clip.*Written by/);
  pick('create');
  assert.equal(latest().title, 'Create relationship destination');
  assert.match(latest().contentEl.textContent, /Clip.*Written by/);
  latest().close();
  assert.equal(f.writes.length, writes);
  assert.equal(f.source.content, before);
});

test('repeated Base-bound and unrestricted relationship searches open directly without a warning or note', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const owner = f.clipping.content,
    source = f.source.content,
    destination = f.person.content,
    writes = f.writes.length;
  for (const field of ['written_by', 'supports', 'written_by']) {
    await relationship(f, field, true);
    assert.match(latest().placeholder, /Clip.*(Written by|Supports)/);
    latest().close();
  }
  assert.ok(host.Modal.opened.every((modal) => modal.title !== 'Relationship destinations'));
  assert.equal(f.clipping.content, owner);
  assert.equal(f.source.content, source);
  assert.equal(f.person.content, destination);
  assert.equal(f.writes.length, writes);
});

test('searchable type control focuses on open, filters on typing and commits only an explicit selection', async (t) => {
  const f = setup(t);
  await f.ui.edit(f.clipping.path);
  await settle();
  const modal = latest(),
    input = modal.contentEl.querySelector('[data-arbor-type]'),
    suggest = host.AbstractInputSuggest.instances.at(-1),
    before = f.clipping.content;
  assert.ok(input);
  assert.equal(f.app.doc.activeElement, input);
  assert.equal(input.value, 'clipping');
  assert.deepEqual(suggest.getSuggestions('clipping'), ['clipping', 'person', 'Book']);
  input.value = 'Bo';
  input.dispatchEvent(new f.app.doc.defaultView.Event('input', { bubbles: true }));
  assert.deepEqual(suggest.getSuggestions('Bo'), ['Book']);
  assert.equal(f.clipping.content, before);
  input.value = 'no such type';
  assert.deepEqual(suggest.getSuggestions(input.value), []);
  assert.equal(f.clipping.content, before);
  suggest.selectSuggestion(
    'Book',
    new f.app.doc.defaultView.KeyboardEvent('keydown', { key: 'Enter' }),
  );
  await settle();
  assert.deepEqual(f.props(f.clipping).kind, ['Book', 'clipping']);
  assert.ok(suggest.didClose);
  assert.ok(row('Summary'));
  assert.equal(f.app.doc.activeElement, latest().contentEl.querySelector('[data-arbor-type]'));
  assert.match(f.clipping.content, /> \*\*rich words\*\*/);
  assert.equal(f.props(f.clipping).origin, '[[Article#^passage]]');
});

test('mobile editor opens without focusing the type field or summoning the keyboard', async (t) => {
  const f = setup(t);
  f.app.doc.body.classList.add('is-mobile');
  await f.ui.edit(f.clipping.path);
  await settle();
  const input = latest().contentEl.querySelector('[data-arbor-type]');
  assert.ok(input);
  assert.notEqual(
    f.app.doc.activeElement,
    input,
    'opening the modal must not open a mobile keyboard',
  );
  assert.equal(input.value, 'clipping');
  input.focus();
  assert.equal(f.app.doc.activeElement, input, 'type search remains available on deliberate tap');
});

test('tabbing past the type dropdown and closing the owner never commits a draft; popovers close on unload', async (t) => {
  const f = setup(t);
  await f.ui.edit(f.clipping.path);
  await settle();
  const before = f.clipping.content,
    suggest = host.AbstractInputSuggest.instances.at(-1);
  const tab = suggest.handlers.find((handler) => handler.key === 'Tab');
  assert.ok(tab);
  assert.notEqual(tab.fn(), false);
  assert.equal(f.clipping.content, before);
  f.controller.abort();
  suggest.selectSuggestion(
    'Book',
    new f.app.doc.defaultView.KeyboardEvent('keydown', { key: 'Enter' }),
  );
  await settle();
  assert.ok(suggest.didClose);
  assert.ok(latest() === undefined);
  assert.equal(f.clipping.content, before);
});

test('created destinations survive a stale owner, without attaching passages or editing source', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const parent = latest(),
    source = f.source.content;
  await relationship(f, 'written_by', true);
  pick('create');
  row('Fileclass').change('person');
  row('Name').change('Explicit destination');
  const create = f.app.vault.create;
  f.app.vault.create = async (...args) => {
    const saved = await create(...args);
    f.move(f.clipping, 'Moved/Clip.md');
    return saved;
  };
  await button('Create note').click();
  await settle();
  assert.ok(f.files.has('Notes/Explicit destination.md'));
  assert.equal(f.props(f.clipping).written_by, undefined);
  assert.equal(f.source.content, source);
  assert.match(latest().contentEl.textContent, /owner moved|owner or destination moved/);
  assert.equal(parent.didClose, undefined);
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
  assert.deepEqual(
    row('Relationships').buttons.map((button) => button.title),
    ['Supports', 'Written by'],
  );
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

test('a typed destination title goes straight to type selection, without asking for the name again', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.token.api.setValue(f.clipping.path, 'supports', ['[[Keep]]']);
  await f.ui.edit(f.clipping.path);
  await settle();
  await relationship(f, 'supports');
  const search = latest();
  search.inputEl.value = '  My new destination  ';
  const label = f.app.doc.createElement('div');
  search.renderSuggestion('create', label);
  assert.equal(label.textContent, 'Create “My new destination”…');
  pick('create');
  const types = latest();
  assert.ok(types instanceof host.SuggestModal);
  assert.match(types.placeholder, /My new destination.*choose a type/);
  assert.equal(row('Name'), undefined);
  assert.equal(button('Create note'), undefined);
  assert.deepEqual(types.getSuggestions('PERSON'), ['person']);
  assert.deepEqual(types.getSuggestions('unknown'), []);
  pick('person');
  await settle();
  const destination = f.files.get('Notes/My new destination.md');
  assert.ok(destination);
  assert.deepEqual(f.props(destination), { kind: 'person' });
  assert.deepEqual(f.props(f.clipping).supports, ['[[Keep]]', '[[Notes/My new destination]]']);
});

test('cancelling type selection or unloading before selection creates nothing', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const writes = f.writes.length;
  await relationship(f, 'supports');
  latest().inputEl.value = 'Cancelled';
  pick('create');
  latest().close();
  await relationship(f, 'supports');
  latest().inputEl.value = 'Unloaded';
  pick('create');
  const types = latest();
  f.controller.abort();
  await types.onChooseSuggestion('person');
  assert.equal(f.writes.length, writes);
  assert.equal(f.files.has('Notes/Cancelled.md'), false);
  assert.equal(f.files.has('Notes/Unloaded.md'), false);
});

test('type selection never retries an uncertain creation or links its unverified destination', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  await relationship(f, 'supports');
  latest().inputEl.value = 'Uncertain';
  pick('create');
  const types = latest(),
    create = f.app.vault.create;
  let attempts = 0;
  f.app.vault.create = async (...args) => {
    attempts++;
    await create(...args);
    throw new Error('Write acknowledgement lost');
  };
  types.close();
  await types.onChooseSuggestion('person');
  await types.onChooseSuggestion('person');
  await settle();
  assert.equal(attempts, 1);
  assert.ok(f.files.has('Notes/Uncertain.md'));
  assert.equal(f.props(f.clipping).supports, undefined);
  assert.match(host.Notice.messages.at(-1), /uncertain|inspect/i);
});

test('inline fields autosave through Fileclass without Save buttons or losing focus', async (t) => {
  const f = setup(t),
    service = await f.service();
  await service.classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  assert.equal(latest().title, 'Clip');
  assert.equal(button('Other fields…'), undefined);
  const summary = row('Summary');
  assert.equal(button('Save'), undefined);
  summary.text.inputEl.focus();
  summary.change('Saved through Fileclass');
  summary.text.inputEl.dispatchEvent(new f.app.doc.defaultView.Event('blur'));
  await settle();
  assert.equal(f.app.doc.activeElement, summary.text.inputEl);
  latest().close();
  assert.equal(f.props(f.clipping).summary, 'Saved through Fileclass');
  assert.ok(f.writes.some((write) => write.kind === 'field' && write.name === 'summary'));
});

test('inline field controls retain supported value types and unsupported fields have no save action', async (t) => {
  const f = setup(t);
  for (const [name, type] of [
    ['count', 'Number'],
    ['flag', 'Boolean'],
    ['date', 'Date'],
    ['choice', 'Select'],
    ['cycle', 'Cycle'],
    ['tags', 'Multi'],
    ['items', 'MultiInput'],
    ['nested', 'Object'],
  ])
    f.schemas.get('Book').fields.push(f.field(name, type));
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const parent = latest();
  for (const [name, input, expected] of [
    ['Count', '4', 4],
    ['Flag', 'true', true],
    ['Date', '2026-06-01', '2026-06-01'],
    ['Choice', 'Two', 'Two'],
    ['Cycle', 'One', 'One'],
    ['Items', 'a, b', ['a', 'b']],
  ]) {
    const setting = row(name);
    setting.change(input);
    row('Origin').text.inputEl.dispatchEvent(new f.app.doc.defaultView.Event('blur'));
    await settle();
    assert.deepEqual(f.props(f.clipping)[name.toLowerCase()], expected);
    assert.equal(latest(), parent);
  }
  row('One').change(true);
  row('Two').change(true);
  row('Origin').text.inputEl.dispatchEvent(new f.app.doc.defaultView.Event('blur'));
  await settle();
  assert.deepEqual(f.props(f.clipping).tags, ['One', 'Two']);
  assert.equal(row('Nested').buttons.length, 0);
  assert.equal(button('Save'), undefined);
});

test('closing flushes pending field edits and a type change waits for autosave', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  row('Summary').change('Saved on close');
  latest().close();
  await settle();
  assert.equal(f.props(f.clipping).summary, 'Saved on close');
  await f.ui.edit(f.clipping.path);
  await settle();
  row('Summary').change('Saved before type');
  host.AbstractInputSuggest.instances
    .at(-1)
    .selectSuggestion(
      'person',
      new f.app.doc.defaultView.KeyboardEvent('keydown', { key: 'Enter' }),
    );
  await settle();
  assert.equal(f.props(f.clipping).summary, 'Saved before type');
  assert.equal(f.props(f.clipping).kind[0], 'person');
});

test('stale autosave shows the failure inline and stops further edits without retrying', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.ui.edit(f.clipping.path);
  await settle();
  const parent = latest();
  row('Summary').change('My pending edit');
  await f.token.api.setValue(f.clipping.path, 'summary', 'External edit');
  row('Summary').text.inputEl.dispatchEvent(new f.app.doc.defaultView.Event('blur'));
  await settle();
  assert.equal(f.props(f.clipping).summary, 'External edit');
  assert.match(parent.contentEl.textContent, /value or definition changed/);
  const writes = f.writes.length;
  row('Summary').change('Never retried');
  row('Summary').text.inputEl.dispatchEvent(new f.app.doc.defaultView.Event('blur'));
  await settle();
  assert.equal(f.writes.length, writes);
  assert.ok([...parent.contentEl.querySelectorAll('input,button')].every((el) => el.disabled));
});

test('saved relationships are compact readable chips; the cross confirms and removes only the chosen exact link', async (t) => {
  const f = setup(t);
  await (await f.service()).classify(f.clipping, 'Book');
  await f.token.api.setValue(f.clipping.path, 'supports', [
    '[[People/Person|Alias]]',
    '[[Missing]]',
  ]);
  await f.ui.edit(f.clipping.path);
  await settle();
  const parent = latest(),
    chips = [...parent.contentEl.querySelectorAll('.arbor-relationship-chip')];
  assert.deepEqual(
    chips.map((el) => el.textContent),
    ['supports Person×', 'supports Missing×'],
  );
  assert.doesNotMatch(parent.contentEl.textContent, /\[\[|\]\]|Remove$/);
  assert.equal(
    chips[0].querySelector('button').getAttribute('aria-label'),
    'Remove supports Person',
  );
  chips[0].querySelector('button').click();
  assert.equal(latest().title, 'Remove relationship?');
  assert.doesNotMatch(latest().contentEl.textContent, /\[\[/);
  await button('Cancel').click();
  assert.equal(f.props(f.clipping).supports.length, 2);
  chips[0].querySelector('button').click();
  await button('Remove link').click();
  await settle();
  assert.deepEqual(f.props(f.clipping).supports, ['[[Missing]]']);
  assert.equal(latest(), parent);
  assert.deepEqual(
    [...parent.contentEl.querySelectorAll('.arbor-relationship-chip')].map((el) => el.textContent),
    ['supports Missing×'],
  );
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
  const field = (await service2.fields(f.clipping)).find((row) => row.info.name === 'written_by');
  const choosing = f.ui.chooseDestination(
    service2,
    f.clipping,
    field,
    () => {},
    [],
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
