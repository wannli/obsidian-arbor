import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  visibleText,
  captureVisibleBookmark,
  restoreVisibleBookmark,
} from '../src/reading/visible-text.ts';
import { ReadingPositionView } from '../src/reading/position-view.ts';

function fixture() {
  const dom = new JSDOM(
    '<div id="view"><button>Next</button><div id="root" style="overflow-y:auto"><div class="metadata-container">Private metadata</div><p>First <strong>formatted</strong> passage has enough words to remember.</p><p>Second paragraph has another distinct phrase to remember.</p><div class="internal-embed">Embedded secrets</div><p hidden>Hidden words</p></div></div>',
  );
  const { document } = dom.window;
  const root = document.querySelector('#root');
  Object.defineProperties(root, { clientHeight: { value: 200 }, scrollHeight: { value: 1000 } });
  root.scrollTop = 0;
  root.getBoundingClientRect = () => ({ top: 0, bottom: 200, left: 0, right: 500 });
  const scrolls = [];
  root.scrollTo = ({ top }) => {
    root.scrollTop = top;
    scrolls.push(top);
    root.dispatchEvent(new dom.window.Event('scroll'));
  };
  const rect = (top) => ({ top, bottom: top + 20, left: 0, right: 400, width: 400, height: 20 });
  // Synthetic layout: first and second paragraphs are separated vertically.
  dom.window.Range.prototype.getBoundingClientRect = function () {
    const block = this.startContainer.parentElement.closest('p');
    const paragraphs = [...root.querySelectorAll('p')];
    return rect(paragraphs.indexOf(block) * 300 - root.scrollTop);
  };
  const file = { path: 'Article.md' };
  const view = {
    file,
    getMode: () => 'preview',
    getViewData: () => 'saved bytes',
    getEphemeralState: () => ({}),
    previewMode: { containerEl: root },
    containerEl: document.querySelector('#view'),
  };
  const leaf = { view };
  const writes = [],
    entries = [],
    errors = [];
  const position = {
    async bookmark() {
      return 'Second paragraph has another distinct';
    },
    async enter(file, valid) {
      if (valid()) entries.push(file);
    },
    async save(...args) {
      writes.push(args);
    },
  };
  const reader = new ReadingPositionView(position, (error) => errors.push(error));
  return { dom, root, view, leaf, file, reader, position, writes, entries, errors, scrolls };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('scroll saves debounce to one verified capture rather than writing on every event', async () => {
  const f = fixture();
  await f.reader.show(f.leaf, f.view, f.file);
  f.root.dispatchEvent(new f.dom.window.Event('wheel', { bubbles: true }));
  for (let i = 0; i < 5; i++) f.root.dispatchEvent(new f.dom.window.Event('scroll'));
  assert.equal(f.writes.length, 0);
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.equal(f.writes.length, 1);
  f.reader.dispose();
  f.dom.window.close();
});

test('overlapping preview shows both wait for the same dog-ear write to settle', async () => {
  const f = fixture();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  f.position.enter = async (file) => {
    await pending;
    f.entries.push(file);
  };
  const first = f.reader.show(f.leaf, f.view, f.file);
  await settle();
  let secondDone = false;
  const second = f.reader.show(f.leaf, f.view, f.file).then(() => {
    secondDone = true;
  });
  try {
    await settle();
    assert.equal(secondDone, false);
  } finally {
    release();
    await Promise.all([first, second]);
    f.reader.dispose();
    f.dom.window.close();
  }
  assert.equal(f.entries.length, 1);
});

test('interaction during an asynchronous entry cancels automatic position restoration', async () => {
  const f = fixture();
  let release;
  f.position.bookmark = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const opening = f.reader.show(f.leaf, f.view, f.file);
  f.root.dispatchEvent(new f.dom.window.Event('wheel', { bubbles: true }));
  release('Second paragraph');
  await opening;
  assert.equal(f.scrolls.length, 0);
  f.reader.dispose();
  f.dom.window.close();
});

test('source escape flushes a captured preview anchor, then re-entry starts a fresh session', async () => {
  const f = fixture();
  await f.reader.show(f.leaf, f.view, f.file);
  f.root.dispatchEvent(new f.dom.window.Event('wheel', { bubbles: true }));
  f.root.dispatchEvent(new f.dom.window.Event('scroll'));
  f.view.getMode = () => 'source';
  f.reader.reconcile([f.leaf], f.leaf);
  await settle();
  assert.equal(f.writes.length, 1);
  await f.reader.show(f.leaf, f.view, f.file);
  assert.equal(f.entries.length, 1);
  f.view.getMode = () => 'preview';
  await f.reader.show(f.leaf, f.view, f.file);
  assert.equal(f.entries.length, 2);
  f.reader.dispose();
  f.dom.window.close();
});

test('text map spans inline formatting and separates paragraphs while excluding metadata and embeds', () => {
  const f = fixture();
  assert.equal(
    visibleText(f.root).text,
    'First formatted passage has enough words to remember. Second paragraph has another distinct phrase to remember.',
  );
  assert.match(captureVisibleBookmark(f.root, f.root), /^First formatted passage/u);
  assert.equal(
    restoreVisibleBookmark(f.root, f.root, 'Second paragraph has another distinct'),
    true,
  );
  assert.equal(f.root.scrollTop, 300);
  assert.match(captureVisibleBookmark(f.root, f.root), /^Second paragraph/u);
  assert.equal(restoreVisibleBookmark(f.root, f.root, 'deleted passage'), false);
  f.root.insertAdjacentHTML(
    'beforeend',
    '<div style="display:none"><p>Hidden ancestor text</p></div>',
  );
  assert.equal(visibleText(f.root).text.includes('Hidden ancestor'), false);
  f.root.querySelector('p').insertAdjacentHTML('beforeend', '<br>After a hard break.');
  assert.match(visibleText(f.root).text, /remember\. After a hard break\./u);
  f.dom.window.close();
});

test('restore never writes a new bookmark; a real scroll debounces and flushes when the file changes', async () => {
  const f = fixture();
  await f.reader.show(f.leaf, f.view, f.file);
  assert.equal(f.root.scrollTop, 300);
  assert.equal(f.entries.length, 1);
  assert.equal(f.writes.length, 0);
  // Header controls count as interaction as well as the article surface.
  f.view.containerEl
    .querySelector('button')
    .dispatchEvent(new f.dom.window.Event('pointerdown', { bubbles: true }));
  f.root.dispatchEvent(new f.dom.window.Event('scroll'));
  f.view.file = { path: 'Other.md' };
  f.reader.reconcile([f.leaf], f.leaf);
  await settle();
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0][0], f.file);
  assert.match(f.writes[0][1], /^Second paragraph/u);
  assert.equal(f.writes[0][2], 'saved bytes');
  f.reader.dispose();
  f.dom.window.close();
});

test('blank/image-only viewports retain the last text bookmark, and native selection blocks capture', async () => {
  const f = fixture();
  await f.reader.show(f.leaf, f.view, f.file);
  f.root.dispatchEvent(new f.dom.window.Event('wheel', { bubbles: true }));
  const selection = f.dom.window.getSelection();
  selection.selectAllChildren(f.root.querySelector('p'));
  f.root.dispatchEvent(new f.dom.window.Event('scroll'));
  f.reader.flush();
  await settle();
  assert.equal(f.writes.length, 0);
  selection.removeAllRanges();
  f.root.scrollTop = 800; // no visible text in synthetic layout
  f.root.dispatchEvent(new f.dom.window.Event('scroll'));
  f.reader.flush();
  await settle();
  assert.equal(f.writes.length, 0);
  f.reader.dispose();
  f.dom.window.close();
});

test('explicit paragraph/line reveals beat bookmarks; source editing never restores or marks', async () => {
  const f = fixture();
  f.view.getEphemeralState = () => ({ subpath: '#^citation' });
  await f.reader.show(f.leaf, f.view, f.file);
  assert.deepEqual(f.scrolls, []);
  f.reader.dispose();
  f.dom.window.close();
  const source = fixture();
  source.view.getMode = () => 'source';
  await source.reader.show(source.leaf, source.view, source.file);
  assert.equal(source.entries.length, 0);
  assert.deepEqual(source.scrolls, []);
  source.reader.dispose();
  source.dom.window.close();
});

test('stale async entries do not mark or restore another file; returning to an existing tab updates dog-ear', async () => {
  const f = fixture();
  let release;
  f.position.bookmark = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const opening = f.reader.show(f.leaf, f.view, f.file);
  f.view.file = { path: 'Other.md' };
  release('Second paragraph');
  await opening;
  assert.equal(f.entries.length, 0);
  assert.equal(f.scrolls.length, 0);
  f.reader.dispose();
  f.dom.window.close();
  const back = fixture();
  await back.reader.show(back.leaf, back.view, back.file);
  back.reader.reconcile([back.leaf], {});
  await back.reader.show(back.leaf, back.view, back.file);
  assert.equal(back.entries.length, 2);
  back.reader.dispose();
  back.dom.window.close();
});

test('hidden-page and disposal flush captured anchors once, and dispose removes listeners', async () => {
  const f = fixture();
  await f.reader.show(f.leaf, f.view, f.file);
  f.root.dispatchEvent(new f.dom.window.Event('wheel', { bubbles: true }));
  f.root.dispatchEvent(new f.dom.window.Event('scroll'));
  Object.defineProperty(f.dom.window.document, 'visibilityState', { value: 'hidden' });
  f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  f.reader.dispose();
  await settle();
  assert.equal(f.writes.length, 1);
  f.root.dispatchEvent(new f.dom.window.Event('scroll'));
  f.reader.flush();
  await settle();
  assert.equal(f.writes.length, 1);
  f.dom.window.close();
});
