import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, host, settle } from './helpers/typed-note-fixture.mjs';

function setup(t, passage = 'Words without an explicit name') {
  const f = fixture();
  t.after(() => f.dispose());
  f.schemas
    .get('clipping')
    .fields.push(f.field('written_by', 'File'), f.field('related_to', 'MultiFile'));
  f.clipping.content = f.clipping.content.replace('**rich words**', passage);
  const mill = f.add(
    'People/John Stuart Mill.md',
    '---\nkind: person\naliases: [J. S. Mill]\n---\n',
  );
  const curiosity = f.add('Topics/curiosity.md', '---\nkind: topic\n---\n');
  const lacan = f.add('People/Lacan.md', '---\nkind: person\n---\n');
  const people = [f.person, mill, lacan];
  const allowed = { written_by: people, related_to: [...people, curiosity] };
  const calls = [];
  f.token.api.fileCandidates = async (_, field) => {
    calls.push(field);
    return allowed[field].map((file) => ({
      display: file.basename,
      link: f.app.fileManager.generateMarkdownLink(file),
    }));
  };
  const anchor = f.app.doc.createElement('button');
  f.app.doc.body.append(anchor);
  const ui = new host.TypedNoteUI(
    f.app,
    f.get,
    () => 'clipping',
    f.controller.signal,
    () => {},
  );
  const menu = async () => {
    await ui.menu(f.clipping.path, anchor);
    return host.Menu.opened.at(-1).items;
  };
  const pick = async (title) => {
    await (await menu()).find((x) => x.title === title).click();
    return host.Modal.opened.at(-1);
  };
  return { ...f, ui, menu, pick, allowed, calls, mill, curiosity, lacan };
}

test('same-field reuse and article metadata rank above unrelated results without auto-writing', async (t) => {
  const f = setup(t);
  f.source.content = '---\nwritten_by: "[[Person]]"\n---\n';
  f.add(
    'A.md',
    '---\norigin: "[[Article#^other]]"\nwritten_by: "[[John Stuart Mill]]"\nrelated_to: ["[[curiosity]]"]\n---\n',
  );
  f.add('Other.md', '');
  f.add('B.md', '---\norigin: "[[Other#^passage]]"\nwritten_by: "[[Lacan]]"\n---\n');
  const picker = await f.pick('Written by…');
  assert.deepEqual(
    picker
      .getSuggestions('')
      .slice(0, 3)
      .map((x) => x.file),
    [f.mill, f.person, f.lacan],
  );
  assert.equal(picker.getSuggestions('Alias')[0].file, f.person);
  assert.equal((await f.pick('Related to…')).getSuggestions('')[0].file, f.curiosity);
  assert.equal(f.writes.length, 0);
});

test('one-click menu detects names and aliases within boundaries; filters through Fileclass and verifies again at save', async (t) => {
  const f = setup(t, 'J. S. MILL, curiosity, Lacanian theory.');
  const items = await f.menu();
  const quick = items.filter((x) => x.title.includes(':')).map((x) => x.title);
  assert.deepEqual(quick, [
    'Written by: John Stuart Mill',
    'Related to: John Stuart Mill',
    'Related to: curiosity',
  ]);
  assert.equal(f.writes.length, 0);
  f.allowed.written_by = [];
  await items.find((x) => x.title === 'Written by: John Stuart Mill').click();
  assert.match(host.Notice.messages.at(-1), /no longer eligible/);
  assert.equal(f.writes.length, 0);
  await items.find((x) => x.title === 'Related to: curiosity').click();
  assert.deepEqual(f.props(f.clipping).related_to, ['[[Topics/curiosity]]']);
  assert.equal(f.writes.length, 1);
  assert.equal(host.Modal.opened.length, 0);
});

test('three passage chips save in place, remove saved suggestions and restore focus without opening pickers', async (t) => {
  const f = setup(t, 'Lacan, John Stuart Mill, and **curiosity**.');
  await f.ui.edit(f.clipping.path);
  await settle();
  const el = host.Modal.opened.at(-1).contentEl;
  const chips = () =>
    [...el.querySelectorAll('.arbor-relationship-suggestion')].filter((b) =>
      b.textContent.includes('Related to'),
    );
  assert.equal(chips().length, 3);
  for (let i = 1; i <= 3; i++) {
    chips()[0].click();
    await settle();
    assert.equal(el.querySelectorAll('.arbor-relationship-chip').length, i);
    assert.equal(chips().length, 3 - i);
    assert.equal(f.app.doc.activeElement.dataset.arborRelationship, 'related_to');
  }
  assert.equal(host.Modal.opened.length, 1);
  assert.equal(f.props(f.clipping).related_to.length, 3);
});

test('quick replacement still needs confirmation; stale metadata, moved targets and unload cannot silently write', async (t) => {
  const f = setup(t, 'Alias');
  await f.token.api.setValue(f.clipping.path, 'written_by', '[[Lacan]]');
  const items = await f.menu();
  await items.find((x) => x.title === 'Written by: Person').click();
  const confirm = host.Modal.opened.at(-1);
  assert.equal(confirm.title, 'Replace Written by?');
  confirm.close();
  f.person.content = f.person.content.replace('Alias', 'Different');
  f.ui.index.update(f.person);
  assert.ok(!(await f.menu()).some((x) => x.title === 'Written by: Person'));
  f.move(f.person, 'Moved/Person.md');
  await items.find((x) => x.title === 'Related to: Person').click();
  assert.equal(f.writes.length, 1);
  f.controller.abort();
  await items.find((x) => x.title === 'Written by: Person').click();
  assert.equal(host.Modal.opened.length, 1);
});

test('warm pickers reuse metadata and avoid per-note explain calls; explicit search beats context', async (t) => {
  const f = setup(t, 'John Stuart Mill');
  const exact = f.add('People/John.md', '---\nkind: person\n---\n');
  f.allowed.written_by.push(exact);
  let scans = 0,
    inspections = 0;
  const { getMarkdownFiles } = f.app.vault,
    { explain } = f.token.api;
  f.app.vault.getMarkdownFiles = () => {
    scans++;
    return getMarkdownFiles();
  };
  f.token.api.explain = async (path) => {
    if (path !== f.clipping.path) inspections++;
    return explain(path);
  };
  for (let i = 0; i < 3; i++) {
    const picker = await f.pick('Written by…');
    assert.equal(picker.getSuggestions('John')[0].file, exact);
    assert.equal(picker.getSuggestions('J. S. Mill')[0].file, f.mill);
    assert.equal(picker.getSuggestions('People lac')[0].file, f.lacan);
  }
  assert.equal(scans, 1);
  assert.equal(inspections, 0);
  assert.equal(f.calls.filter((name) => name === 'written_by').length, 3);
});

test('a full name outranks an embedded surname, shared aliases require disambiguation', async (t) => {
  const f = setup(t, 'Jorge Luis Borges and Alias.');
  const short = f.add('People/Borges.md', '');
  const full = f.add('People/Jorge Luis Borges.md', '');
  const duplicate = f.add('People/Other.md', '---\naliases: [Alias]\n---\n');
  f.allowed.written_by.push(short, full, duplicate);
  assert.deepEqual(
    (await f.menu()).filter((x) => x.title.includes(':')).map((x) => x.title),
    ['Written by: Jorge Luis Borges'],
  );
  const picker = await f.pick('Written by…');
  assert.equal(picker.getSuggestions('')[0].file, full);
  assert.equal(picker.getSuggestions('Borges')[0].file, short);
});

test('a live highlight supplies the passage without another clipping read', async (t) => {
  const f = setup(t);
  const ui = new host.TypedNoteUI(
    f.app,
    f.get,
    () => 'clipping',
    f.controller.signal,
    () => {},
    (source, owner) => {
      assert.equal(source, f.source);
      assert.equal(owner, f.clipping);
      return 'Lacan';
    },
  );
  let reads = 0;
  f.app.vault.cachedRead = async () => {
    reads++;
    return '';
  };
  const anchor = f.app.doc.createElement('button');
  f.app.doc.body.append(anchor);
  await ui.menu(f.clipping.path, anchor);
  assert.ok(host.Menu.opened.at(-1).items.some((item) => item.title === 'Related to: Lacan'));
  assert.equal(reads, 0);
});

test('an unresponsive candidate source cannot hold the menu hostage', async (t) => {
  const f = setup(t, 'curiosity');
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  f.token.api.fileCandidates = () => pending;
  try {
    const items = await f.menu();
    assert.ok(items.some((x) => x.title === 'Related to…'));
    assert.equal(f.writes.length, 0);
  } finally {
    release([]);
  }
});
