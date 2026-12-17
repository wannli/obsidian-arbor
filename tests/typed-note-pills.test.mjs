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
  notePillTheme,
  renderNotePills,
  visibleText,
} = await bundleTest(
  `
  export {registerClippingHighlights} from './src/marking/highlights/host.ts';
  export {clippingEditorExtension} from './src/marking/highlights/editor.ts';
  export {clippingHighlights} from './src/marking/highlights/derive.ts';
  export {notePillCss,notePillTheme,renderNotePills} from './src/marking/highlights/note-pills.ts';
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

async function previewFixture(
  t,
  { multi = false, hyperlink = false, italic = false, overlap, detached = false, inspection } = {},
) {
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
  if (italic) f.source.content = 'Before *rich words* after. ^passage\n';
  if (overlap)
    f.add(
      'Other clip.md',
      `---\nkind: [Book, clipping]\norigin: "[[Article#^passage]]"\nsupports: ["[[Missing]]"]\n---\n\n> **rich words**${overlap === 'different' ? ' after.' : ''}\n`,
    );
  const root = f.app.doc.createElement('div');
  root.className = 'markdown-preview-view';
  root.innerHTML = multi
    ? '<p>First tail. </p><p>Second finish.</p>'
    : hyperlink
      ? '<p>Before <a href="https://example.test">rich words</a> after. </p>'
      : italic
        ? '<p>Before <em>rich words</em> after. </p>'
        : '<p>Before <strong>rich words</strong> after. </p>';
  if (!detached) f.app.doc.body.append(root);
  const events = [],
    processors = [],
    edits = [],
    anchors = [],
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
  if (inspection) {
    const explain = f.token.api.explain;
    f.token.api.explain = async (...args) => {
      if (args[0] === f.clipping.path && inspection.wait) await inspection.wait;
      return explain(...args);
    };
  }
  const host = registerClippingHighlights(
    plugin,
    f.get,
    () => 'clipping',
    f.controller.signal,
    (path, anchor) => {
      edits.push(path);
      anchors.push(anchor);
    },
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
  if (detached) {
    f.app.doc.body.append(root);
    await wait();
  }
  return {
    ...f,
    root,
    edits,
    anchors,
    host,
    events,
    processors,
    notify(type, name, file) {
      events.filter((e) => e.type === type && e.name === name).forEach((e) => e.callback(file));
    },
  };
}

test('reading type pill is inline after the highlighted fragment, edits its owner, and keeps named non-preset relations', async (t) => {
  const f = await previewFixture(t),
    before = f.source.content;
  const paragraph = f.root.querySelector('p'),
    pills = paragraph.querySelector('.arbor-note-pills');
  assert.equal(pills.className, 'arbor-note-pills');
  assert.equal(pills.previousElementSibling.className, 'arbor-clipped');
  assert.equal(pills.querySelectorAll('button').length, 1);
  assert.equal(pills.querySelector('button').textContent, 'Book');
  assert.match(
    pills.querySelector('button').getAttribute('aria-label'),
    /Edit captured Book.*Clip/,
  );
  assert.doesNotMatch(pills.textContent, /Clip|Edit…/);
  assert.equal(pills.querySelector('.arbor-note-type').textContent, 'Book');
  assert.deepEqual(
    [...pills.querySelectorAll('[data-relationship]')].map((el) => el.dataset.relationship),
    ['written_by'],
  );
  assert.equal(pills.querySelector('.arbor-relationship-label'), null);
  assert.equal(pills.querySelector('.arbor-note-relations a').textContent, 'written by Person');
  assert.equal(
    visibleText(f.root).text.trim(),
    'Before rich words after.',
    'bookmark text excludes generated pills and relationship names',
  );
  paragraph
    .querySelector('.arbor-clipped')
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
  assert.equal(f.anchors[0], pills.querySelector('button'));
  assert.equal(f.anchors[0].getAttribute('aria-haspopup'), 'menu');
  pills
    .querySelector('button')
    .dispatchEvent(
      new f.dom.window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
    );
  assert.deepEqual(f.edits, [f.clipping.path, f.clipping.path]);
  pills
    .querySelector('button')
    .dispatchEvent(
      new f.dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  const touchClick = new f.dom.window.MouseEvent('click', { bubbles: true, cancelable: true });
  Object.defineProperty(touchClick, 'pointerType', { value: 'touch' });
  pills.querySelector('button').dispatchEvent(touchClick);
  assert.deepEqual(
    f.edits,
    Array(4).fill(f.clipping.path),
    'Enter, Space and synthesized touch clicks edit only the captured owner; physical touch remains unproved',
  );
  pills.querySelector('button').dispatchEvent(
    new f.dom.window.KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.equal(f.edits.length, 4);
  assert.equal(f.source.content, before);
});

test('reader pills stay upright inside an italic quotation without changing the source emphasis', async (t) => {
  const f = await previewFixture(t, { italic: true });
  const emphasis = f.root.querySelector('em');
  const pills = emphasis.querySelectorAll('.arbor-note-pill');
  assert.equal(pills.length, 2, 'exercise pills inserted inside the source emphasis');
  const computed = (element) => f.dom.window.getComputedStyle(element);
  assert.equal(computed(emphasis).fontStyle, 'italic');
  for (const pill of pills) assert.equal(computed(pill).fontStyle, 'normal');
  const outsidePreview = f.app.doc.createElement('em');
  outsidePreview.append(emphasis.querySelector('.arbor-note-pills').cloneNode(true));
  f.app.doc.body.append(outsidePreview);
  assert.equal(
    computed(outsidePreview.querySelector('a.arbor-note-pill')).fontStyle,
    'italic',
    'the preview-only override does not change pills outside the reader',
  );
  assert.equal(f.source.content, 'Before *rich words* after. ^passage\n');
});

test('inline pill sizing follows native tag metrics without reserving vertical padding in the line box', () => {
  const root = notePillTheme['.arbor-note-pills'],
    pill = notePillTheme['a.arbor-note-pill, button.arbor-note-pill'];
  assert.equal(root.fontSize, 'inherit');
  assert.equal(root.fontFamily, 'inherit');
  assert.equal(pill.fontSize, 'var(--tag-size, 1em)');
  assert.equal(pill.lineHeight, '1');
  assert.equal(pill.minHeight, '0');
  assert.equal(pill.marginBlock, 'calc(-1 * var(--tag-padding-y, 0.15em))');
  assert.match(notePillTheme['.arbor-note-group'].rowGap, /1lh/);
});

test('each saved destination is one grey inline relationship phrase beside its purple owner type', () => {
  const opened = [],
    provider = {
      note: () => ({
        path: 'Clip.md',
        name: 'Clip',
        type: 'clipping',
        relationships: [
          { name: 'written_by', label: 'Written by', links: [{ text: 'Truth', path: 'Truth.md' }] },
          {
            name: 'related_to',
            label: 'Related to',
            links: [
              { text: 'Zen', path: 'Zen.md' },
              { text: 'Mindfulness', path: 'Mindfulness.md' },
              { text: 'Missing', link: '[[Missing]]' },
            ],
          },
        ],
      }),
      open: (path, newTab) => opened.push({ path, newTab }),
      edit() {},
    };
  const root = renderNotePills(document, ['Clip.md'], provider);
  const pills = [...root.querySelectorAll('.arbor-note-relationship')];
  assert.deepEqual(
    pills.map((p) => p.textContent),
    ['written by Truth', 'related to Zen', 'related to Mindfulness', 'related to Missing'],
  );
  assert.equal(root.querySelector('.arbor-relationship-label'), null);
  assert.equal(root.querySelectorAll('button').length, 1);
  assert.equal(root.querySelector('button').textContent, 'clipping');
  assert.equal(notePillTheme['.arbor-note-group'].flexDirection, 'row');
  assert.equal(notePillTheme['.arbor-note-group'].flexWrap, 'wrap');
  assert.equal(notePillTheme['.arbor-note-relations'].display, 'contents');
  assert.equal(notePillTheme['.arbor-note-row'].display, 'contents');
  assert.equal(
    notePillTheme['a.arbor-note-relationship'].backgroundColor,
    'var(--background-modifier-hover)',
  );
  assert.equal(
    notePillTheme['a.arbor-note-pill, button.arbor-note-pill'].backgroundColor,
    'var(--tag-background)',
  );
  pills[0].dispatchEvent(
    new dom.window.KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
  pills[1].click();
  assert.deepEqual(opened, [
    { path: 'Truth.md', newTab: true },
    { path: 'Zen.md', newTab: false },
  ]);
  assert.equal(pills[3].hasAttribute('href'), false);
});

test('reading sections processed off-document paint on attachment without an index change', async (t) => {
  const f = await previewFixture(t, { multi: true, detached: true });
  assert.equal(f.root.querySelectorAll('.arbor-clipped').length, 2);
  assert.equal(f.root.querySelectorAll('.arbor-note-type').length, 1);
  assert.ok(f.root.querySelectorAll('p')[1].querySelector('.arbor-note-type'));
});

test('reading sections attached during an unchanged index inspection recover without repainting existing highlights', async (t) => {
  const inspection = {},
    f = await previewFixture(t, { inspection }),
    original = f.root.querySelector('.arbor-clipped');
  let release;
  inspection.wait = new Promise((resolve) => {
    release = resolve;
  });
  f.notify('metadata', 'resolved');
  const root = f.app.doc.createElement('div');
  root.innerHTML = '<p>Before <strong>rich words</strong> after. </p>';
  f.processors[0](root, {
    sourcePath: f.source.path,
    getSectionInfo: () => ({ text: f.source.content, lineStart: 0, lineEnd: 0 }),
    addChild() {},
  });
  f.app.doc.body.append(root);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(root.querySelector('.arbor-note-type'), null);
  release();
  await wait();
  assert.ok(root.querySelector('.arbor-note-type'));
  assert.equal(
    f.root.querySelector('.arbor-clipped'),
    original,
    'unchanged saved passages do not flicker',
  );
});

test('overlapping captured owners keep separate type controls and named relationship groups at their own fragment ends', async (t) => {
  for (const overlap of ['same', 'different']) {
    const f = await previewFixture(t, { overlap }),
      types = [...f.root.querySelectorAll('.arbor-note-type')];
    assert.equal(types.length, 2);
    const groups = [...f.root.querySelectorAll('.arbor-note-group')];
    assert.equal(new Set(groups.map((g) => g.getAttribute('aria-label'))).size, 2);
    const owner = f.root.querySelector('[data-note-path="Clip.md"]'),
      other = f.root.querySelector('[data-note-path="Other clip.md"]');
    assert.equal(owner.querySelector('.arbor-note-relationship').textContent, 'written by Person');
    assert.equal(
      other.querySelector('.arbor-note-relationship').textContent,
      'supports [[Missing]]',
    );
    assert.equal(owner.querySelector('[data-relationship="supports"]'), null);
    assert.equal(other.querySelector('[data-relationship="written_by"]'), null);
    const root = owner.closest('.arbor-note-pills'),
      otherRoot = other.closest('.arbor-note-pills');
    if (overlap === 'same') assert.equal(root, otherRoot);
    else {
      assert.notEqual(root, otherRoot);
      assert.equal(root.previousElementSibling.textContent, 'rich words');
      assert.match(otherRoot.previousElementSibling.textContent, /after\./);
    }
    assert.equal(
      JSON.parse(f.root.querySelector('.arbor-clipped').dataset.arborClippings).length,
      2,
    );
    types.forEach((button) => button.click());
    assert.deepEqual(new Set(f.edits), new Set(['Clip.md', 'Other clip.md']));
    assert.doesNotMatch(
      f.root.querySelector('.arbor-note-pills').textContent,
      /Edit…|Other clip|Clip/,
    );
  }
});

test('multi-paragraph pills follow only the final matched paragraph; no source or quotation is rewritten', async (t) => {
  const f = await previewFixture(t, { multi: true });
  const before = f.source.content,
    quote = f.clipping.content;
  assert.equal(f.root.querySelectorAll('.arbor-clipped').length, 2);
  const paragraphs = f.root.querySelectorAll('p');
  assert.equal(paragraphs[0].nextElementSibling, paragraphs[1]);
  assert.equal(paragraphs[0].querySelector('.arbor-note-pills'), null);
  const inline = paragraphs[1].querySelector('.arbor-note-pills');
  assert.ok(inline);
  assert.equal(inline.previousElementSibling.className, 'arbor-clipped');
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
  assert.equal(f.edits.length, 0);
  f.root.querySelector('.arbor-note-relations a').click();
  assert.equal(f.opened.length, 0);
  f.app.doc.getSelection().removeAllRanges();
  f.root.querySelector('.arbor-note-pill').click();
  await wait();
  assert.deepEqual(f.edits, [f.clipping.path]);
  assert.equal(
    sourceLink.querySelector('button,a'),
    null,
    'owner controls are outside the native anchor',
  );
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
  assert.equal(f.edits.length, 0);
  f.host.dispose();
  assert.equal(f.root.querySelector('.arbor-note-pills'), null);
  assert.equal(f.app.doc.querySelector('style[data-arbor-note-pills]'), null);
});

test('real CM6 groups overlapping owners at exact endpoints and waits for the final paragraph of multi-paragraph captures', () => {
  const cases = [
    {
      source: 'Before rich words after. ^passage\n',
      a: 'rich words',
      b: 'words',
      groups: [['Clip.md', 'Other.md']],
    },
    {
      source: 'Before rich words after. ^passage\n',
      a: 'rich words',
      b: 'words after.',
      groups: [['Clip.md'], ['Other.md']],
    },
    {
      source: 'First tail. ^passage\n\nSecond finish. Other.\n',
      a: 'tail.\n\nSecond finish.',
      b: 'tail.',
      groups: [['Other.md'], ['Clip.md']],
    },
  ];
  for (const scenario of cases) {
    document.getSelection().removeAllRanges();
    const parent = document.createElement('div'),
      edits = [];
    document.body.append(parent);
    const ranges = clippingHighlights(scenario.source, [
      { path: 'Clip.md', blockId: 'passage', quotation: scenario.a },
      { path: 'Other.md', blockId: 'passage', quotation: scenario.b },
    ]);
    const extension = clippingEditorExtension({
      path: () => 'Source.md',
      ranges: () => ranges,
      open() {},
      subscribe: () => () => {},
      pills: {
        note: (path) => ({
          path,
          name: path,
          type: path === 'Clip.md' ? 'Book' : 'person',
          relationships: [],
        }),
        open() {},
        edit: (path) => edits.push(path),
      },
    });
    const view = new EditorView({
      parent,
      state: EditorState.create({ doc: scenario.source, extensions: [extension] }),
    });
    try {
      const positions = [];
      view.state.field(extension[0]).between(0, scenario.source.length, (from, to, value) => {
        if (value.spec.widget) positions.push({ from, to, block: value.spec.block });
      });
      const expected = [...new Set(ranges.filter((r) => r.pillPaths.length).map((r) => r.to))].sort(
        (a, b) => a - b,
      );
      assert.deepEqual(
        positions,
        expected.map((at) => ({ from: at, to: at, block: false })),
      );
      assert.deepEqual(
        [...parent.querySelectorAll('.arbor-note-pills')].map((root) =>
          [...root.querySelectorAll('.arbor-note-group')].map((group) => group.dataset.notePath),
        ),
        scenario.groups,
      );
      parent.querySelectorAll('.arbor-note-type').forEach((button) => button.click());
      assert.deepEqual(new Set(edits), new Set(['Clip.md', 'Other.md']));
      assert.equal(view.state.doc.toString(), scenario.source);
    } finally {
      view.destroy();
      parent.remove();
    }
  }
});

test('real CM6 inline widgets expose keyboard/editor type pills, preserve source text/selection and disappear on dirty-buffer mismatches', () => {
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
    open(paths, newTab) {
      opened.push({ paths, newTab });
    },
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
    assert.equal(
      widget.querySelector('.arbor-note-relationship').textContent,
      'written by A long related person name',
    );
    assert.equal(widget.querySelector('.arbor-relationship-label'), null);
    assert.equal(view.state.doc.toString(), source);
    const link = widget.querySelector('.arbor-note-pill');
    link.focus();
    link.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    assert.deepEqual(opened, []);
    assert.deepEqual(edited, ['Clip.md']);
    const positions = [];
    view.state.field(extension[0]).between(0, source.length, (from, to, value) => {
      if (value.spec.widget) positions.push({ from, to, block: value.spec.block });
    });
    const end = source.indexOf(' after.');
    assert.deepEqual(positions, [{ from: end, to: end, block: false }]);
    assert.ok(widget.closest('.cm-line'));
    const mark = parent.querySelector('.arbor-clipped');
    mark.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(opened.length, 0, 'ordinary caret clicks remain native');
    mark.dispatchEvent(
      new dom.window.MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true }),
    );
    assert.deepEqual(opened, [{ paths: ['Clip.md'], newTab: true }]);
    assert.equal(
      view.state.doc.toString(),
      source,
      'keyboard activation does not insert a newline',
    );
    widget.querySelector('button').click();
    assert.deepEqual(edited, ['Clip.md', 'Clip.md']);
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
