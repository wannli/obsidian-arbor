import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture } from './support/queue-host.mjs';

const { confirmReextraction, Modal } = await bundleTest(
  "export {confirmReextraction} from './src/capture/reextract-modal.ts'; export {Modal} from 'obsidian';",
  {
    obsidian: `
    export class Modal {
      static latest;
      constructor(app) { this.contentEl = app.contentEl; Modal.latest = this; }
      open() { this.onOpen(); }
      close() { this.onClose(); }
      setTitle(title) { this.title = title; }
    }
    export class Setting {
      constructor(el) { this.el = el; }
      addButton(fn) {
        const buttonEl = this.el.createEl('button');
        const button = {
          buttonEl,
          setButtonText(text) { buttonEl.textContent = text; return button; },
          setWarning() { buttonEl.classList.add('mod-warning'); return button; },
          onClick(fn) { buttonEl.addEventListener('click', fn); return button; },
        };
        fn(button); return this;
      }
    }
  `,
  },
);

for (const action of ['accept', 'cancel', 'dismiss', 'unload']) {
  test(`re-extraction confirmation: ${action}`, async () => {
    const document = documentFixture();
    const contentEl = document.querySelector('#content');
    const controller = new AbortController();
    const result = confirmReextraction({ contentEl }, { path: 'Article.md' }, controller.signal);
    assert.equal(Modal.latest.title, 'Replace article text?');
    assert.match(contentEl.textContent, /including local edits and inline links/);
    assert.match(contentEl.textContent, /Properties and separate clipping notes are kept/);
    const [cancel, confirm] = contentEl.querySelectorAll('button');
    assert.equal(document.activeElement, cancel);
    assert.ok(confirm.classList.contains('mod-warning'));
    if (action === 'accept') confirm.click();
    else if (action === 'cancel') cancel.click();
    else if (action === 'unload') controller.abort();
    else Modal.latest.close();
    assert.equal(await result, action === 'accept');
    assert.equal(contentEl.childElementCount, 0);
  });
}

test('unloaded plugin cannot open a new replacement dialog', async () => {
  const controller = new AbortController();
  controller.abort();
  assert.equal(await confirmReextraction({}, {}, controller.signal), false);
});
