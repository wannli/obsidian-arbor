import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { parseDocument } from 'yaml';

const root = new URL('../schemas/', import.meta.url);

async function schema(name) {
  const raw = await readFile(new URL(`${name}.md`, root), 'utf8');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/u.exec(raw);
  assert.ok(match, `${name}: complete YAML frontmatter`);
  const document = parseDocument(match[1], { uniqueKeys: true });
  assert.deepEqual(document.errors, [], `${name}: valid unambiguous YAML`);
  return document.toJS();
}

const declarations = {
  article: {
    articles_source: 'Input',
    articles_edition: 'Input',
    articles_sequence: 'Number',
    publication: 'Input',
    edition: 'Input',
    reading: 'Select',
    extraction: 'Select',
    url: 'Input',
    title: 'Input',
    published: 'Input',
    feed: 'Input',
    topics: 'MultiInput',
    bookmark: 'Input',
    video_cache_status: 'Input',
    video_cache_error: 'Input',
    playback_seconds: 'Number',
    dog_ear: 'Boolean',
    error: 'Input',
  },
  feed: {
    url: 'Input',
    title: 'Input',
    prefix: 'Input',
    enabled: 'Boolean',
    deleted_urls: 'MultiInput',
    error: 'Input',
  },
  clipping: { origin: 'Input', related_to: 'MultiFile', written_by: 'MultiFile' },
  person: {},
  entity: {},
  location: {},
  topic: {},
  claim: {},
  ground: {},
  warrant: {},
  backing: {},
  question: {},
};

const required = {
  article: [],
  feed: ['url'],
  clipping: ['origin'],
  person: [],
  entity: [],
  location: [],
  topic: [],
  claim: [],
  ground: [],
  warrant: [],
  backing: [],
  question: [],
};

test('bundle contains exactly the twelve approved lowercase schema names', async () => {
  assert.deepEqual(
    (await readdir(root)).sort(),
    Object.keys(declarations)
      .map((name) => `${name}.md`)
      .sort(),
  );
});

for (const [name, expected] of Object.entries(declarations)) {
  test(`${name}: exact approved fields and Fileclass kinds`, async () => {
    const definition = await schema(name);
    assert.deepEqual(Object.keys(definition), ['fields']);
    assert.ok(Array.isArray(definition.fields));
    assert.deepEqual(
      definition.fields.map(({ name: field }) => field),
      Object.keys(expected),
    );
    for (const field of definition.fields) {
      assert.deepEqual(Object.keys(field).sort(), ['id', 'name', 'options', 'path', 'type']);
      assert.equal(field.type, expected[field.name]);
      assert.equal(field.path, '', 'all supplied fields are flat root fields');
      assert.equal(typeof field.id, 'string');
      assert.ok(field.id.length > 0);
    }
  });

  test(`${name}: only agreed requirements, without defaults or extra options`, async () => {
    const { fields } = await schema(name);
    const actualRequired = fields
      .filter(({ options }) => !Array.isArray(options) && options.required === true)
      .map(({ name: field }) => field);
    assert.deepEqual(actualRequired, required[name]);
    for (const field of fields) {
      if (Array.isArray(field.options)) {
        assert.equal(field.type, 'Select');
      } else {
        assert.deepEqual(
          field.options,
          required[name].includes(field.name)
            ? { required: true }
            : name === 'clipping'
              ? {
                  baseFile: 'arbor-relationships.base',
                  viewName: field.name === 'related_to' ? 'Topics' : 'People',
                }
              : {},
        );
      }
    }
  });
}

test('reading and extraction declare the exact independent optional state sets', async () => {
  const { fields } = await schema('article');
  assert.deepEqual(fields.find(({ name }) => name === 'reading').options, [
    'stream',
    'inbox',
    'later',
    'done',
  ]);
  assert.deepEqual(fields.find(({ name }) => name === 'extraction').options, [
    'pending',
    'complete',
    'failed',
  ]);
  assert.equal(
    fields.some(({ name }) => name === 'status'),
    false,
  );
});

test('all field identifiers are distinct across the supplied bundle', async () => {
  const ids = [];
  for (const name of Object.keys(declarations)) {
    ids.push(...(await schema(name)).fields.map(({ id }) => id));
  }
  assert.equal(ids.length, 26);
  assert.equal(new Set(ids).size, ids.length);
});
