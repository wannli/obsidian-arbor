import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, host } from './helpers/typed-note-fixture.mjs';
import { keepClipping } from '../src/marking/clipping.ts';
import { editorClipping } from '../src/marking/selection.ts';
import { clippingHighlights } from '../src/marking/highlights/derive.ts';

test('capture, same-note classification and named enrichment use only clipping provenance; authored source content survives unchanged except its anchor', async (t) => {
  const f = fixture();
  t.after(() => f.dispose());
  f.files.delete(f.clipping.path);
  const before =
    'Before **rich words** after.\n\n[Authored native link](People/Person.md) [^ordinary]\n\n[^ordinary]: Authored footnote.\n\n[^arbor-old]: [[People/Person]] ([passage](#^arbor-owned))\n\n    > **rich words**\n';
  f.source.content = before;
  const provider = await host.clippingFileclass(f.app, f.get, 'clipping', f.controller.signal);
  const store = host.createClippingStore(
    { app: f.app },
    f.source,
    provider,
    () => {},
    () => 'article',
    async () => {},
  );
  const start = before.indexOf('**'),
    end = before.indexOf(' after.');
  const capture = await keepClipping(
    editorClipping(before, start, end),
    { property: 'kind', className: 'clipping' },
    store,
    () => 'arbor-owned',
  );
  assert.equal(capture.outcome, 'complete', capture.message);
  const owner = capture.file,
    source = f.source.content,
    destination = f.person.content;
  assert.equal(source, before.replace(' after.\n', ' after. ^arbor-owned\n'));
  const body = owner.content.slice(host.getFrontMatterInfo(owner.content).contentStart);
  assert.match(body, /> \*\*rich words\*\*/);
  assert.equal(f.props(owner).origin, '[[Article#^arbor-owned]]');
  const service = await f.service();
  assert.equal('linkPassage' in service, false);
  await service.classify(owner, 'Book');
  const field = (await service.fields(owner)).find((row) => row.info.name === 'written_by');
  await service.relationship(owner, field, '[[People/Person]]', 'add', f.person);
  assert.equal(f.files.get(owner.path), owner);
  assert.deepEqual(f.props(owner).kind, ['Book', 'clipping']);
  assert.equal(owner.content.slice(host.getFrontMatterInfo(owner.content).contentStart), body);
  assert.equal(f.props(owner).written_by, '[[People/Person]]');
  assert.equal(f.person.content, destination);
  assert.equal(
    f.source.content,
    source,
    'classification/relationship never write source, citations or duplicated quotation',
  );
  const index = new host.ClippingHighlightIndex(
    f.app,
    f.get,
    () => 'clipping',
    f.controller.signal,
  );
  await index.refresh();
  assert.deepEqual(
    index.forSource(f.source.path).map((r) => r.path),
    [owner.path],
  );
  assert.equal(index.presentation(f.person.path), undefined);
  assert.equal(index.presentation(owner.path).relationships[0].links[0].path, f.person.path);
  assert.equal(clippingHighlights(source, index.forSource(f.source.path)).length, 1);
});

test('lost captured membership blocks relationship writes and creation without editing source or destinations', async (t) => {
  const f = fixture();
  t.after(() => f.dispose());
  const service = await f.service();
  await service.classify(f.clipping, 'Book');
  const field = (await service.fields(f.clipping)).find((row) => row.info.name === 'written_by');
  const source = f.source.content,
    destination = f.person.content,
    writes = f.writes.length;
  f.clipping.content = f.clipping.content.replace('  - clipping', '  - person');
  await assert.rejects(
    service.relationship(f.clipping, field, '[[People/Person]]', 'add', f.person),
    /no longer recognised as a clipping/,
  );
  await assert.rejects(service.create(f.clipping, 'Not created', 'person'), /Keep a clipping/);
  assert.equal(f.writes.length, writes);
  assert.equal(f.source.content, source);
  assert.equal(f.person.content, destination);
});
