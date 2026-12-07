import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const { transcriptParagraphs, transcriptClipping } = await bundleTest(`
  export { transcriptParagraphs, transcriptClipping } from './src/marking/transcript-selection.ts';
`);

const raw =
  '0:17 · These best practices matter because left to itself&#44; your agent will usually just tell you to call a frontier LLM&#46; So you go ahead and do that and you build a prototype on an LLM API in an afternoon and it works&#44; but soon you&#39;re facing rising costs&#44; &#91;music&#93; privacy concerns&#44; and a model that keeps breaking on cases specific to your product&#46;';
const visible =
  "These best practices matter because left to itself, your agent will usually just tell you to call a frontier LLM. So you go ahead and do that and you build a prototype on an LLM API in an afternoon and it works, but soon you're facing rising costs, [music] privacy concerns, and a model that keeps breaking on cases specific to your product.";
const source = `---\ntitle: Saved YouTube talk\nurl: https://www.youtube.com/watch?v=abcdefghijk\n---\n\n## Transcript\n\n${raw}\n`;

test('the reported entity-encoded caption presents as clean timed prose without changing saved Markdown', () => {
  const [paragraph] = transcriptParagraphs(source);
  assert.equal(paragraph.text, visible);
  assert.equal(paragraph.seconds, 17);
  assert.doesNotMatch(paragraph.text, /&#\d+;|^0:17/u);
  assert.equal(source.slice(source.indexOf(raw)).trimEnd(), raw);
});

test('clipping the reported decoded punctuation and brackets retains exact canonical source provenance', () => {
  const [paragraph] = transcriptParagraphs(source);
  const from = paragraph.text.indexOf("you're");
  const to = paragraph.text.indexOf(' privacy concerns');
  const selection = transcriptClipping(source, [{ index: 0, from, to }]);
  assert.equal(selection.text, "you're facing rising costs, [music]");
  assert.equal(source.slice(selection.paragraphFrom, selection.paragraphTo), raw);
  assert.doesNotMatch(selection.text, /&#\d+;/u);
});
