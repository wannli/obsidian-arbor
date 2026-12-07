import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture } from './support/queue-host.mjs';

const { promptTranscript, Modal } = await bundleTest(
  "export {promptTranscript} from './src/watch/transcript-import.ts'; export {Modal} from 'obsidian';",
  {
    obsidian: `
      export class Modal {
        static latest;
        constructor(app) { this.contentEl = app.contentEl; Modal.latest = this; }
        open() { this.onOpen(); }
        close() { this.onClose(); }
        setTitle(title) { this.title = title; }
      }
    `,
  },
);

function fixture() {
  const document = documentFixture(
    '<button id="open">Paste transcript</button><div id="content"></div>',
  );
  const contentEl = document.querySelector('#content');
  // The dialog has no vault/store capabilities. Only the caller can persist its result.
  const app = { contentEl };
  const result = promptTranscript(app);
  const textarea = contentEl.querySelector('textarea');
  const buttons = [...contentEl.querySelectorAll('button')];
  const cancel = buttons.find((button) => button.textContent === 'Cancel');
  const submit = buttons.find((button) => button.textContent === 'Import transcript');
  function input(value) {
    textarea.value = value;
    textarea.dispatchEvent(new document.defaultView.Event('input', { bubbles: true }));
  }
  return { document, contentEl, result, textarea, cancel, submit, input, modal: Modal.latest };
}

test('explicit transcript import opens a native modal and imports raw textarea contents through public controls', async () => {
  const f = fixture();
  assert.equal(f.modal.title, 'Import transcript');
  assert.match(f.textarea.placeholder, /VTT.*SRT.*plain/iu);
  assert.match(f.textarea.getAttribute('aria-label'), /transcript/iu);
  assert.equal(f.document.activeElement, f.textarea);
  assert.equal(f.submit.disabled, true);
  const pasted = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n <literal caption> \n';
  f.input(pasted);
  assert.equal(f.submit.disabled, false);
  f.submit.click();
  assert.equal(await f.result, pasted);
  assert.equal(f.contentEl.childElementCount, 0);
});

for (const value of ['', ' \r\n\t ', 'x'.repeat(1024 * 1024 + 1), 'é'.repeat(600_000)]) {
  test(`invalid transcript input stays open (${value.length} characters) and cannot submit`, async () => {
    const f = fixture();
    let settled = false;
    void f.result.then(() => {
      settled = true;
    });
    f.input(value);
    assert.equal(f.submit.disabled, true);
    // Also reject programmatic clicks that bypass the native disabled-button behavior.
    f.submit.dispatchEvent(new f.document.defaultView.MouseEvent('click', { bubbles: true }));
    await Promise.resolve();
    assert.equal(settled, false);
    assert.equal(f.contentEl.contains(f.textarea), true);
    assert.match(f.contentEl.querySelector('[role="status"]').textContent, /nonempty|1 MiB/iu);
    f.input('A valid plain transcript');
    assert.equal(f.submit.disabled, false);
    assert.equal(f.contentEl.querySelector('[role="status"]').textContent, '');
    f.submit.click();
    assert.equal(await f.result, 'A valid plain transcript');
  });
}

for (const action of ['cancel', 'dismiss']) {
  test(`transcript ${action} resolves undefined, clears controls, and ignores detached submit events`, async () => {
    const f = fixture();
    f.input('Do not write this caption.');
    if (action === 'cancel') f.cancel.click();
    else f.modal.close(); // Native Escape/backdrop dismissal follows Modal.close().
    assert.equal(await f.result, undefined);
    assert.equal(f.contentEl.childElementCount, 0);
    f.submit.click();
    f.modal.close();
    assert.equal(await f.result, undefined);
    assert.equal(f.contentEl.childElementCount, 0);
  });
}

test('accepted transcript resolves once despite repeated submit/dismiss and a later independent prompt', async () => {
  const first = fixture();
  first.input('First transcript');
  first.submit.click();
  first.input('Late stale event');
  first.submit.click();
  first.modal.close();
  const second = fixture();
  second.input('Second transcript');
  second.submit.click();
  assert.equal(await first.result, 'First transcript');
  assert.equal(await second.result, 'Second transcript');
});

test('transcript input accepts exactly the UTF-8 byte limit without silently truncating', async () => {
  const f = fixture();
  const value = 'é'.repeat(512 * 1024);
  f.input(value);
  assert.equal(f.submit.disabled, false);
  f.submit.click();
  assert.equal(await f.result, value);
});
