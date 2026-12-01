import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { NativeReadingView } from '../src/reading/native-view.ts';

function fixture(mode = 'preview', mobile = false, boundary = async () => {}) {
  const document = new JSDOM(
    '<div class="content" tabindex="0"><div class="markdown-preview-view" style="overflow-y:auto"><p>Some article prose</p></div><div class="markdown-source-view"><div class="cm-scroller" style="overflow-y:auto"></div></div></div>',
  ).window.document;
  if (mobile) document.body.classList.add('is-mobile');
  const contentEl = document.querySelector('.content');
  const preview = document.querySelector('.markdown-preview-view');
  const source = document.querySelector('.cm-scroller');
  for (const el of [preview, source]) {
    Object.defineProperties(el, {
      clientHeight: { value: 800 },
      scrollHeight: { value: 2400, configurable: true },
    });
    el.scrollTo = ({ top }) => {
      el.scrollTop = top;
    };
  }
  const file = { path: 'article.md' };
  const editor = {
    top: 0,
    left: 45,
    text: 'Keep this text',
    selection: { anchor: 2, head: 7 },
    getScrollInfo() {
      return { top: this.top, left: this.left };
    },
    scrollTo(left, top) {
      this.left = left;
      this.top = top;
    },
  };
  const view = {
    file,
    contentEl,
    containerEl: contentEl,
    editor,
    mode,
    getMode() {
      return this.mode;
    },
    previewMode: { containerEl: preview },
    addAction() {
      throw new Error('No pagination buttons should be mounted');
    },
  };
  const leaf = { view };
  view.app = { workspace: { activeLeaf: leaf } };
  const reading = new NativeReadingView(boundary);
  reading.show(leaf, view, file);
  const press = (key, options = {}, target = contentEl) => {
    const event = new document.defaultView.KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...options,
    });
    target.dispatchEvent(event);
    return event;
  };
  return { document, reading, leaf, view, file, editor, preview, source, press };
}

for (const mobile of [false, true])
  test(`hardware keys page with 32px overlap, with no controls (mobile=${mobile})`, async () => {
    const boundaries = [];
    const f = fixture('preview', mobile, async (_, d) => {
      boundaries.push(d);
    });
    for (const top of [768, 1536, 1600]) {
      f.press('PageDown');
      assert.equal(f.preview.scrollTop, top);
    }
    assert.deepEqual(boundaries, []);
    f.press('PageDown', { repeat: true });
    assert.deepEqual(boundaries, []);
    f.press('ArrowDown');
    assert.deepEqual(boundaries, [1]);
    await Promise.resolve();
    f.press('PageUp');
    assert.equal(f.preview.scrollTop, 832);
    f.press('ArrowUp');
    assert.equal(f.preview.scrollTop, 64);
    f.press('ArrowUp');
    assert.equal(f.preview.scrollTop, 0);
    f.press('ArrowUp');
    assert.deepEqual(boundaries, [1, -1]);
    assert.equal(f.document.querySelector('button, .arbor-reading-page-controls'), null);
    f.reading.dispose();
  });

test('boundary lock is shared across article transitions and suppresses concurrent fresh presses', async () => {
  let finish,
    calls = 0;
  const f = fixture('preview', true, () => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  f.preview.scrollTop = 1600;
  f.press('PageDown');
  f.press('PageDown');
  f.view.file = { path: 'next.md' };
  f.reading.show(f.leaf, f.view, f.view.file);
  f.press('PageDown');
  assert.equal(calls, 1);
  finish();
  await Promise.resolve();
  f.press('PageDown');
  assert.equal(calls, 2);
  finish();
  f.reading.dispose();
});

test('hardware delivery to body still pages only the active reading leaf', () => {
  const f = fixture('preview', true);
  f.press('PageDown', {}, f.document.body);
  assert.equal(f.preview.scrollTop, 768);
  f.view.app.workspace.activeLeaf = {};
  f.press('PageDown', {}, f.document.body);
  assert.equal(f.preview.scrollTop, 768);
  f.reading.dispose();
});

test('short articles still support fresh-press boundary navigation', () => {
  let calls = 0;
  const f = fixture('preview', true, async () => {
    calls++;
  });
  Object.defineProperty(f.preview, 'scrollHeight', { value: 200 });
  f.press('ArrowDown');
  assert.equal(calls, 1);
  f.reading.dispose();
});

test('input, source, composition, selection, overlay, modifier, stale-file and inactive-leaf guards', () => {
  const f = fixture();
  for (const options of [
    { repeat: true },
    { isComposing: true },
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
  ]) {
    f.press('PageDown', options);
    assert.equal(f.preview.scrollTop, 0);
  }
  for (const tag of ['input', 'textarea', 'select', 'button', 'div']) {
    const input = f.document.createElement(tag);
    if (tag === 'div') input.contentEditable = 'true';
    if (tag === 'div') input.setAttribute('contenteditable', 'true');
    f.view.contentEl.append(input);
    f.press('PageDown', {}, input);
    input.remove();
    assert.equal(f.preview.scrollTop, 0);
  }
  for (const cls of ['modal-container', 'menu', 'suggestion-container']) {
    const overlay = f.document.createElement('div');
    overlay.className = cls;
    f.document.body.append(overlay);
    f.press('PageDown');
    overlay.remove();
    assert.equal(f.preview.scrollTop, 0);
  }
  const selection = f.document.getSelection();
  const range = f.document.createRange();
  range.selectNodeContents(f.document.querySelector('p'));
  selection.addRange(range);
  f.press('PageDown');
  assert.equal(f.preview.scrollTop, 0);
  selection.removeAllRanges();
  f.view.mode = 'source';
  f.press('PageDown');
  assert.equal(f.preview.scrollTop, 0);
  f.view.mode = 'preview';
  f.view.file = {};
  f.press('PageDown');
  assert.equal(f.preview.scrollTop, 0);
  f.view.file = f.file;
  f.view.app.workspace.activeLeaf = {};
  f.press('PageDown');
  assert.equal(f.preview.scrollTop, 0);
  f.view.app.workspace.activeLeaf = f.leaf;
  f.press('PageDown');
  assert.equal(f.preview.scrollTop, 768);
  f.reading.dispose();
  f.press('PageDown');
  assert.equal(f.preview.scrollTop, 768);
});

test('explicit step remains compatible with source scrolling without changing text or selection', () => {
  const f = fixture('source');
  f.reading.step(f.leaf, 1);
  assert.equal(f.editor.top, 768);
  assert.equal(f.editor.left, 45);
  assert.equal(f.editor.text, 'Keep this text');
  assert.deepEqual(f.editor.selection, { anchor: 2, head: 7 });
  f.reading.dispose();
});
