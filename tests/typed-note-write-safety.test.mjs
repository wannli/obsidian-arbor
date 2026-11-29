import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './helpers/typed-note-fixture.mjs';
import { editorClipping } from '../src/marking/selection.ts';

const setup = (t) => {
  const f = fixture();
  t.after(() => f.dispose());
  return f;
};

test('duplicate YAML and a destination that lost typed membership fail before source or classification writes', async (t) => {
  const f = setup(t),
    service = await f.service();
  f.clipping.content = f.clipping.content.replace('kind: clipping', 'kind: clipping\nkind: Book');
  await assert.rejects(service.classify(f.clipping, 'Book'), /Invalid or duplicate YAML/);
  assert.equal(f.writes.length, 0);
  f.person.content = 'Untyped destination body.\n';
  await assert.rejects(
    service.linkPassage(f.source, f.person, editorClipping(f.source.content, 0, 6), () => {}),
    /no longer recognised as a typed note/,
  );
  assert.equal(f.writes.length, 0);
});

test('classification keeps a moved note and reports an origin that no longer resolves instead of claiming complete provenance', async (t) => {
  const f = setup(t),
    process = f.app.vault.process,
    resolve = f.app.metadataCache.getFirstLinkpathDest;
  f.app.vault.process = async (file, update) => {
    const result = await process(file, update);
    f.move(file, 'Moved/Clip.md');
    return result;
  };
  f.app.metadataCache.getFirstLinkpathDest = (path, from) =>
    from === 'Moved/Clip.md' && path === 'Article' ? null : resolve(path, from);
  const service = await f.service();
  await assert.rejects(service.classify(f.clipping, 'Book'), /origin no longer resolves/);
  assert.deepEqual(f.props(f.clipping).kind, ['Book', 'clipping']);
  assert.equal(f.files.get('Moved/Clip.md'), f.clipping);
  assert.match(f.clipping.content, /> \*\*rich words\*\*/);
});

test('a relationship destination moving during a successful field write is reported as uncertain without retry or rollback', async (t) => {
  const f = setup(t),
    set = f.token.api.setValue;
  let calls = 0;
  f.token.api.setValue = async (...args) => {
    calls++;
    const result = await set(...args);
    f.move(f.person, 'Moved/Person.md');
    return result;
  };
  const service = await f.service();
  await service.classify(f.clipping, 'Book');
  const field = (await service.fields(f.clipping)).find((row) => row.info.name === 'written_by');
  await assert.rejects(
    service.relationship(f.clipping, field, '[[People/Person]]', 'add', f.person),
    /destination moved or changed/,
  );
  assert.equal(calls, 1);
  assert.equal(f.props(f.clipping).written_by, '[[People/Person]]');
  assert.ok(f.files.has('Moved/Person.md'));
});
