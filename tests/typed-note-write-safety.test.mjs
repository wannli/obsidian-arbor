import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './helpers/typed-note-fixture.mjs';

const setup = (t) => {
  const f = fixture();
  t.after(() => f.dispose());
  return f;
};

test('duplicate YAML and lost captured membership fail before enrichment writes', async (t) => {
  const f = setup(t),
    service = await f.service();
  f.clipping.content = f.clipping.content.replace('kind: clipping', 'kind: clipping\nkind: Book');
  await assert.rejects(service.classify(f.clipping, 'Book'), /Invalid or duplicate YAML/);
  assert.equal(f.writes.length, 0);
  f.clipping.content = '---\nkind: person\n---\nRetained note body.\n';
  await assert.rejects(service.assertCaptured(f.clipping), /no longer recognised as a clipping/);
  assert.equal(f.writes.length, 0);
});

test('membership lost during destination-path resolution blocks create before any destination write', async (t) => {
  const f = setup(t),
    service = await f.service(),
    parent = f.app.fileManager.getNewFileParent,
    before = f.files.size;
  f.app.fileManager.getNewFileParent = (...args) => {
    f.clipping.content = f.clipping.content.replace('kind: clipping', 'kind: person');
    return parent(...args);
  };
  const result = await service.create(f.clipping, 'No orphan', 'person');
  assert.equal(result.outcome, 'uncertain');
  assert.match(result.message, /no longer recognised as a clipping/);
  assert.equal(result.file, undefined);
  assert.equal(f.files.size, before);
  assert.equal(f.files.has('Notes/No orphan.md'), false);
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
