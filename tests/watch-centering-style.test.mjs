import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const css = await readFile(new URL('../src/watch/view.css', import.meta.url), 'utf8');

test('Watch gives first and last cues half a viewport of scroll room without adding selectable text', () => {
  const dom = new JSDOM(`<style>${css}</style>`);
  const rules = [...dom.window.document.styleSheets[0].cssRules];
  const transcript = rules.find((rule) => rule.selectorText === '.arbor-watch-transcript');
  for (const edge of ['padding-top', 'padding-bottom'])
    assert.equal(
      parseFloat(transcript.style.getPropertyValue(edge)),
      0,
      'vertical padding must not shrink the percentage-height reference viewport',
    );
  for (const selector of [
    '.arbor-watch-transcript:has(.arbor-watch-paragraph)::before',
    '.arbor-watch-transcript:has(.arbor-watch-paragraph)::after',
  ]) {
    const spacer = rules.find((rule) =>
      rule.selectorText
        ?.split(',')
        .map((s) => s.trim())
        .includes(selector),
    );
    assert.ok(spacer, `${selector} must reserve endpoint scroll space`);
    assert.equal(
      spacer.style.height,
      '50%',
      'space follows the actual flex viewport as it resizes',
    );
    assert.equal(spacer.style.display, 'block');
    assert.match(
      spacer.style.content,
      /^(?:""|'')$/u,
      'spacers must not add transcript or clipping text',
    );
  }
  dom.window.close();
});
