import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { NativeReadingView } from '../src/reading/native-view.ts';

function fixture(mode = 'preview', mobile = false) {
  const document = new JSDOM(
    '<div class="content"><div class="markdown-preview-view" style="overflow-y:auto"></div><div class="markdown-source-view"><div class="cm-scroller" style="overflow-y:auto"></div></div></div>',
  ).window.document;
  if (mobile) document.body.classList.add('is-mobile');
  const contentEl = document.querySelector('.content');
  const preview = document.querySelector('.markdown-preview-view');
  const source = document.querySelector('.cm-scroller');
  for (const el of [preview, source]) {
    Object.defineProperties(el, { clientHeight: { value: 800 }, scrollHeight: { value: 2400 } });
    el.scrollTo = ({ top }) => {
      el.scrollTop = top;
    };
  }
  const file = { path: 'article.md' };
  const actions = [];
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
    editor,
    mode,
    getMode() {
      return this.mode;
    },
    previewMode: { containerEl: preview },
    addAction(icon, label, click) {
      const el = document.createElement('button');
      el.setAttribute('aria-label', label);
      el.onclick = click;
      contentEl.append(el);
      actions.push(el);
      return el;
    },
  };
  const leaf = { view };
  const reading = new NativeReadingView();
  reading.show(leaf, view, file);
  return { reading, leaf, view, file, editor, preview, source, actions };
}

for (const mode of ['preview', 'source'])
  test(`page controls scroll and clamp in ${mode} without changing text, selection or mode`, () => {
    const f = fixture(mode);
    const top = () => (mode === 'source' ? f.editor.top : f.preview.scrollTop);
    const next = f.actions.find((el) => el.getAttribute('aria-label') === 'Page down');
    const previous = f.actions.find((el) => el.getAttribute('aria-label') === 'Page up');
    next.click();
    assert.equal(top(), 768);
    next.click();
    assert.equal(top(), 1536);
    next.click();
    assert.equal(top(), 1600);
    next.click();
    assert.equal(top(), 1600);
    previous.click();
    assert.equal(top(), 832);
    previous.click();
    previous.click();
    assert.equal(top(), 0);
    assert.equal(f.view.mode, mode);
    assert.equal(f.editor.text, 'Keep this text');
    assert.deepEqual(f.editor.selection, { anchor: 2, head: 7 });
    assert.equal(f.editor.left, 45);
  });

test('existing controls follow mode switches without duplicates and are removed on disposal', () => {
  const f = fixture();
  f.view.mode = 'source';
  f.reading.show(f.leaf, f.view, f.file);
  assert.equal(f.actions.length, 2);
  f.actions[1].click();
  assert.equal(f.editor.top, 768);
  f.view.mode = 'preview';
  f.actions[1].click();
  assert.equal(f.preview.scrollTop, 768);
  f.reading.dispose();
  assert.ok(f.actions.every((el) => !el.isConnected));
  f.actions[1].click();
  assert.equal(f.preview.scrollTop, 768);
});

test('mobile controls float together in the view, page in order, and clean up', () => {
  const f = fixture('preview', true);
  const stack = f.view.contentEl.querySelector('.arbor-reading-page-controls');
  assert.ok(stack);
  assert.deepEqual([...stack.children], f.actions);
  assert.equal(f.actions[0].getAttribute('aria-label'), 'Page up');
  assert.equal(f.actions[1].getAttribute('aria-label'), 'Page down');
  f.actions[1].click();
  assert.equal(f.preview.scrollTop, 768);
  f.actions[0].click();
  assert.equal(f.preview.scrollTop, 0);
  f.reading.dispose();
  assert.equal(f.view.contentEl.querySelector('.arbor-reading-page-controls'), null);
  assert.equal(f.view.contentEl.classList.contains('arbor-reading-page-host'), false);
});

test('desktop controls remain in the native action bar', () => {
  const f = fixture();
  assert.equal(f.view.contentEl.querySelector('.arbor-reading-page-controls'), null);
  assert.ok(f.actions.every((action) => action.parentElement === f.view.contentEl));
});

test('stale controls cannot scroll another file or replacement view', () => {
  const f = fixture('source');
  f.view.file = { path: 'different.md' };
  f.actions[1].click();
  assert.equal(f.editor.top, 0);
  f.view.file = f.file;
  f.leaf.view = {};
  f.actions[1].click();
  assert.equal(f.editor.top, 0);
});
