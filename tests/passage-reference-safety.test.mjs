import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editorClipping } from '../src/marking/selection.ts';
import { clippingHighlights } from '../src/marking/highlights/derive.ts';
import { addPassageReference, passageReferences } from '../src/marking/passage-references.ts';

test('CRLF partial and multi-paragraph references preserve source bytes and rederive exact passage ranges', () => {
  for (const source of ['Before rich words after.\r\n', 'First tail.\r\n\r\nLast head rest.\r\n']) {
    const multi = source.startsWith('First');
    const selection = editorClipping(
      source,
      source.indexOf(multi ? 'tail' : 'rich'),
      source.indexOf(multi ? ' rest.' : ' after.'),
    );
    const saved = addPassageReference(selection, '[Person](People/Person.md)', 'arbor-crlf');
    const references = passageReferences(saved);
    assert.equal(references.length, 1);
    const highlights = clippingHighlights(
      saved,
      references.map((reference) => ({ ...reference, path: 'People/Person.md' })),
    );
    assert.equal(highlights.length, multi ? 2 : 1);
    const original = saved
      .slice(0, saved.indexOf('\n\n[^arbor-crlf]:'))
      .replace(' ^arbor-crlf', '')
      .replace('\n\n[^arbor-crlf]', '');
    assert.equal(
      original,
      source,
      'only the precise anchor, citation and appended definition are inserted',
    );
  }
});

test('fenced/nested fake citations and duplicate definitions cannot become saved passage associations', () => {
  const source = 'Before rich words after.\n';
  const saved = addPassageReference(editorClipping(source, 7, 17), '[[Person]]', 'arbor-native');
  const citation = saved.slice(saved.indexOf('[^arbor-native]'));
  for (const fake of [
    `\`\`\`md\n${citation}\`\`\`\n`,
    citation
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n'),
  ]) {
    assert.deepEqual(passageReferences(source + '\n' + fake), []);
  }
  const definition = saved.slice(saved.indexOf('[^arbor-native]:'));
  assert.deepEqual(passageReferences(saved + '\n' + definition), []);
});
