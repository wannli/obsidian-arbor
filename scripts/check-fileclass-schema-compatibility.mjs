import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseDocument } from 'yaml';

const modulePath = process.argv[2];
if (!modulePath) {
  console.error('Usage: npm run test:schemas:fileclass -- /path/to/reviewed-fileclass-pure.mjs');
  console.error(
    'The module must export parseFileClass, fileClassNameFromPath, resolveValues, validateField, and isRequired.',
  );
  process.exit(1);
}

const { parseFileClass, fileClassNameFromPath, resolveValues, validateField, isRequired } =
  await import(pathToFileURL(resolve(modulePath)).href);
const parsed = new Map();
let assertions = 0;
function equal(actual, expected, message) {
  assert.deepEqual(actual, expected, message);
  assertions++;
}

for (const name of [
  'article',
  'feed',
  'clipping',
  'person',
  'entity',
  'location',
  'topic',
  'claim',
  'ground',
  'warrant',
  'backing',
  'question',
]) {
  const raw = await readFile(new URL(`../schemas/${name}.md`, import.meta.url), 'utf8');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/u.exec(raw);
  assert.ok(match, `${name}: complete frontmatter`);
  const document = parseDocument(match[1], { uniqueKeys: true });
  equal(document.errors, [], `${name}: YAML errors`);
  const declaration = document.toJS();
  const result = parseFileClass(name, declaration);
  equal(result.errors, [], `${name}: Fileclass parse errors`);
  equal(result.fields.length, declaration.fields.length, `${name}: no silently skipped fields`);
  equal(result.name, name, `${name}: exact case`);
  equal(
    fileClassNameFromPath('Classes/', `Classes/${name}.md`),
    name,
    `${name}: lowercase path identity`,
  );
  parsed.set(name, result);
}

function field(schema, name) {
  const result = parsed.get(schema).fields.find((candidate) => candidate.name === name);
  assert.ok(result, `${schema}.${name}: field exists`);
  return result;
}

for (const [name, expected] of [
  ['reading', ['stream', 'inbox', 'later', 'done']],
  ['extraction', ['pending', 'complete', 'failed']],
]) {
  const current = field('article', name);
  const choices = resolveValues(current);
  equal(choices, expected, `${name}: actual Fileclass value resolution`);
  equal(isRequired(current), false, `${name}: optional`);
  for (const empty of [undefined, null, '']) {
    equal(validateField(current, empty, choices).ok, true, `${name}: absent/empty is valid`);
  }
  for (const value of choices) {
    equal(validateField(current, value, choices).ok, true, `${name}: accept ${value}`);
  }
  for (const value of ['unknown', 'feed', 'archive', 'incomplete', 'INBOX']) {
    equal(validateField(current, value, choices).ok, false, `${name}: reject ${value}`);
  }
}

for (const [schema, name, sample] of [
  ['feed', 'url', 'https://example.test/feed.xml'],
  ['clipping', 'origin', '[[Articles/Example#^passage]]'],
]) {
  const current = field(schema, name);
  equal(isRequired(current), true, `${schema}.${name}: required`);
  for (const empty of [undefined, null, '']) {
    equal(validateField(current, empty).ok, false, `${schema}.${name}: missing rejected`);
  }
  equal(validateField(current, sample).ok, true, `${schema}.${name}: supplied text accepted`);
}

for (const current of parsed.get('article').fields) {
  equal(
    validateField(current, undefined, resolveValues(current)).ok,
    true,
    `article.${current.name}: all article fields optional`,
  );
}
equal(
  validateField(field('feed', 'enabled'), false).ok,
  true,
  'false is a valid explicit preference',
);
equal(validateField(field('article', 'dog_ear'), false).ok, true, 'false is valid for dog-ear');
equal(
  validateField(field('article', 'topics'), ['[[Topics/Example]]']).ok,
  true,
  'topic link list accepted',
);
equal(
  validateField(field('feed', 'deleted_urls'), ['https://example.test/article']).ok,
  true,
  'suppressed URL list accepted',
);
equal(
  validateField(field('article', 'published'), '2026-11-24T09:30').ok,
  true,
  'existing publication string accepted',
);
equal(
  validateField(field('feed', 'url'), 'not-a-url').ok,
  true,
  'Input is not HTTP validation; feed operations must still validate URLs',
);

for (const [name, view] of [
  ['related_to', 'Topics'],
  ['written_by', 'People'],
]) {
  const current = field('clipping', name);
  equal(current.type, 'MultiFile', `${name}: list-valued relationship`);
  equal(isRequired(current), false, `${name}: optional`);
  equal(current.options.baseFile, 'arbor-relationships.base', `${name}: native candidate Base`);
  equal(current.options.viewName, view, `${name}: named view`);
  equal(validateField(current, []).ok, true, `${name}: empty list accepted`);
  equal(
    validateField(current, ['[[Any note]]']).ok,
    true,
    `${name}: shape validation does not enforce target membership`,
  );
}

console.log(
  `PASS: ${parsed.size} schemas parsed by the supplied Fileclass module; ${assertions} assertions.`,
);
console.log(
  'Source-parser/value compatibility only: no live Fileclass indexing, Obsidian, Sync, or other-plugin behavior tested.',
);
