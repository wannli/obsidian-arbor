import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { JSDOM } from 'jsdom';
import { EditorState } from '@codemirror/state';
import { bundleTest } from './support/bundle.mjs';
import { fixture as noteFixture } from './helpers/typed-note-fixture.mjs';

const dom = new JSDOM('<html><head></head><body></body></html>', { pretendToBeVisual: true });
for (const name of ['window', 'document', 'MutationObserver', 'HTMLElement', 'Node', 'Window'])
  globalThis[name] = dom.window[name];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
const { EditorView } = await import('@codemirror/view');
after(() => dom.window.close());
const {
  registerClippingHighlights,
  clippingEditorExtension,
  clippingHighlights,
  notePillCss,
  visibleText,
} = await bundleTest(
  `
  export {registerClippingHighlights} from './src/marking/highlights/host.ts';
  export {clippingEditorExtension} from './src/marking/highlights/editor.ts';
  export {clippingHighlights} from './src/marking/highlights/derive.ts';
  export {notePillCss} from './src/marking/highlights/note-pills.ts';
  export {visibleText} from './src/reading/visible-text.ts';`,
  {
    platform: 'browser',
    external: ['file:*'],
    configure(builder) {
      builder.onResolve({ filter: /^@codemirror\/(state|view)$/ }, (args) => ({
        path: new URL(`../node_modules/${args.path}/dist/index.js`, import.meta.url).href,
        external: true,
      }));
    },
    obsidian: `import {StateField} from '@codemirror/state';
    export const editorInfoField=StateField.define({create:()=>undefined,update:v=>v});
    export class MarkdownView {} export class Notice {constructor(message){}}
    export class MarkdownRenderChild {constructor(element){} register(clean){this.clean=clean;}}
    export class SuggestModal {setPlaceholder(){} open(){} close(){this.onClose();} onClose(){}}
    export function parseLinktext(text){const i=text.indexOf('#');return i<0?{path:text,subpath:''}:{path:text.slice(0,i),subpath:text.slice(i)};}`,
  },
);
const wait = async () => {
  await new Promise((resolve) => setTimeout(resolve, 140));
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

async function previewFixture(t, { multi = false, hyperlink = false } = {}) {
  const f = noteFixture();
  const service = await f.service();
  await service.classify(f.clipping, 'Book');
  await f.token.api.setValue(f.clipping.path, 'written_by', '[[People/Person]]');
  f.files.get('Classes/Book.md').content = '---\narbor_relationships: [supports]\n---\n';
  if (multi) {
    f.source.content = 'First tail. ^passage\n\nSecond finish.\n';
    f.clipping.content =
      '---\nkind: [Book, clipping]\norigin: "[[Article#^passage]]"\nwritten_by: "[[People/Person]]"\n---\n\n> tail.\n>\n> Second finish.\n';
  } else if (hyperlink)
    f.source.content = 'Before [rich words](https://example.test) after. ^passage\n';
  const root = f.app.doc.createElement('div');
  root.className = 'markdown-preview-view';
  root.innerHTML = multi
    ? '<p>First tail. </p><p>Second finish.</p>'
    : hyperlink
      ? '<p>Before <a href="https://example.test">rich words</a> after. </p>'
      : '<p>Before <strong>rich words</strong> after. </p>';
  f.app.doc.body.append(root);
  const events = [],
    processors = [],
    edits = [],
    cleanups = [];
  const on = (type) => (name, callback) => {
    events.push({ type, name, callback });
    return {};
  };
  f.app.vault.on = on('vault');
  f.app.metadataCache.on = on('metadata');
  f.app.workspace.on = on('workspace');
  f.app.workspace.onLayoutReady = (cb) => cb();
  const plugin = {
    app: f.app,
    registerEditorExtension() {},
    registerMarkdownPostProcessor: (cb) => processors.push(cb),
    registerEvent() {},
    register: (cb) => cleanups.push(cb),
    addCommand() {},
  };
  const host = registerClippingHighlights(
    plugin,
    f.get,
    () => 'clipping',
    f.controller.signal,
    (path) => edits.push(path),
  );
  processors[0](root, {
    sourcePath: f.source.path,
    getSectionInfo: () => ({ text: f.source.content, lineStart: 0, lineEnd: multi ? 2 : 0 }),
    addChild() {},
  });
  t.after(() => {
    host.dispose();
    f.dispose();
  });
  await wait();
  return {
    ...f,
    root,
    edits,
    host,
    events,
    notify(type, name, file) {
      events.filter((e) => e.type === type && e.name === name).forEach((e) => e.callback(file));
    },
  };
}

test('reading pills sit beneath the passage with all saved note-owned relationships, including fields absent from presets', async (t) => {
  const f = await previewFixture(t),
    before = f.source.content;
  const paragraph = f.root.querySelector('p'),
    pills = paragraph.nextElementSibling;
  assert.equal(pills.className, 'arbor-note-pills');
  assert.equal(pills.querySelector('.arbor-note-type').textContent, 'Book');
  assert.deepEqual(
    [...pills.querySelectorAll('[data-relationship]')].map((el) => el.dataset.relationship),
    ['written_by'],
  );
  assert.equal(pills.querySelector('.arbor-relationship-label').textContent, 'Written by:');
  assert.equal(pills.querySelector('.arbor-note-relations a').textContent, 'Person');
  assert.equal(
    visibleText(f.root).text.trim(),
    'Before rich words after.',
    'bookmark text excludes generated pills and relationship names',
  );
  pills
    .querySelector('a')
    .dispatchEvent(
      new f.dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  await wait();
  assert.equal(f.opened.at(-1).file, f.clipping);
  pills.querySelector('.arbor-note-relations a').click();
  await wait();
  assert.equal(f.opened.at(-1).file, f.person);
  pills.querySelector('button').click();
  assert.deepEqual(f.edits, [f.clipping.path]);
  assert.equal(f.source.content, before);
});

test('multi-paragraph pills follow only the final matched paragraph; no source or quotation is rewritten', async (t) => {
  const f = await previewFixture(t, { multi: true });
  const before = f.source.content,
    quote = f.clipping.content;
  assert.equal(f.root.querySelectorAll('.arbor-clipped').length, 2);
  const paragraphs = f.root.querySelectorAll('p');
  assert.equal(paragraphs[0].nextElementSibling, paragraphs[1]);
  assert.equal(paragraphs[1].nextElementSibling.className, 'arbor-note-pills');
  assert.equal(f.root.querySelectorAll('.arbor-note-group').length, 1);
  f.host.refresh();
  await wait();
  assert.equal(f.source.content, before);
  assert.equal(f.clipping.content, quote);
});

test('source hyperlinks keep their destination while separate pills remain actionable; selection suppresses navigation', async (t) => {
  const f = await previewFixture(t, { hyperlink: true });
  const sourceLink = f.root.querySelector('p a');
  assert.equal(sourceLink.getAttribute('href'), 'https://example.test');
  assert.equal(sourceLink.querySelector('.arbor-clipped').hasAttribute('role'), false);
  const range = f.app.doc.createRange();
  range.selectNodeContents(sourceLink);
  f.app.doc.getSelection().addRange(range);
  f.root
    .querySelector('.arbor-note-pill')
    .dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  await wait();
  assert.equal(f.opened.length, 0);
  f.app.doc.getSelection().removeAllRanges();
  f.root.querySelector('.arbor-note-pill').click();
  await wait();
  assert.equal(f.opened.at(-1).file, f.clipping);
});

test('external relationship edits repaint, empty fields disappear, stale file identities cannot be opened, and unload removes pills/styles', async (t) => {
  const f = await previewFixture(t);
  await f.token.api.setValue(f.clipping.path, 'written_by', '');
  f.notify('metadata', 'changed', f.clipping);
  await wait();
  assert.equal(f.root.querySelector('.arbor-note-relations'), null);
  assert.ok(f.root.querySelector('.arbor-note-pill'));
  const old = f.root.querySelector('.arbor-note-pill');
  f.files.set(f.clipping.path, { ...f.clipping });
  old.click();
  await wait();
  assert.equal(f.opened.length, 0);
  f.host.dispose();
  assert.equal(f.root.querySelector('.arbor-note-pills'), null);
  assert.equal(f.app.doc.querySelector('style[data-arbor-note-pills]'), null);
});

test('real CM6 block widgets expose keyboard/editor pills, preserve source text/selection and disappear on dirty-buffer mismatches', () => {
  const parent = document.createElement('div');
  parent.style.width = '280px';
  document.body.append(parent);
  const source = 'Before rich words after. ^passage\n';
  let enabled = true;
  const updates = new Set(),
    opened = [],
    edited = [];
  let note = {
    path: 'Clip.md',
    name: 'Long captured note title with wrapping',
    type: 'Book',
    relationships: [
      {
        name: 'written_by',
        label: 'Written by',
        links: [{ text: 'A long related person name', path: 'Person.md', link: '[[Person]]' }],
      },
    ],
  };
  const pills = {
    note: (path) => (enabled && path === 'Clip.md' ? note : undefined),
    open: (path, newTab) => opened.push({ path, newTab }),
    edit: (path) => edited.push(path),
  };
  const extension = clippingEditorExtension({
    path: () => 'Source.md',
    ranges: (_path, snapshot) =>
      enabled
        ? clippingHighlights(snapshot, [
            { path: 'Clip.md', blockId: 'passage', quotation: 'rich words' },
          ])
        : [],
    open() {},
    pills,
    subscribe: (update) => {
      updates.add(update);
      return () => updates.delete(update);
    },
  });
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: source, extensions: [extension] }),
  });
  try {
    const widget = parent.querySelector('.arbor-note-pills');
    assert.ok(widget);
    assert.equal(view.state.doc.toString(), source);
    const link = widget.querySelector('.arbor-note-pill');
    link.focus();
    link.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    assert.deepEqual(opened, [{ path: 'Clip.md', newTab: false }]);
    assert.equal(
      view.state.doc.toString(),
      source,
      'keyboard activation does not insert a newline',
    );
    widget.querySelector('button').click();
    assert.deepEqual(edited, ['Clip.md']);
    view.dispatch({ selection: { anchor: 7, head: 11 } });
    note = { ...note, type: 'person' };
    updates.forEach((update) => update());
    assert.equal(view.state.selection.main.anchor, 7);
    assert.equal(view.state.selection.main.head, 11);
    assert.equal(parent.querySelector('.arbor-note-type').textContent, 'person');
    view.dispatch({ changes: { from: 7, to: 11, insert: 'changed' } });
    assert.equal(parent.querySelector('.arbor-note-pills'), null);
    assert.equal(parent.querySelector('.arbor-clipped'), null);
    enabled = false;
    updates.forEach((update) => update());
    assert.match(notePillCss, /overflow-wrap:anywhere/);
    assert.match(notePillCss, /white-space:normal/);
    assert.match(notePillCss, /var\(--tag-background\)/);
  } finally {
    view.destroy();
    parent.remove();
  }
  assert.equal(updates.size, 0);
});
