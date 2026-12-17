import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { bundleTest } from './support/bundle.mjs';
import { JSDOM } from 'jsdom';
import { EditorState, StateField } from '@codemirror/state';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  pretendToBeVisual: true,
});
for (const name of ['window', 'document', 'MutationObserver', 'HTMLElement', 'Node', 'Window'])
  globalThis[name] = dom.window[name];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
const { EditorView } = await import('@codemirror/view');
after(() => dom.window.close());
const {
  ClippingHighlightIndex,
  clippingOriginLink,
  clippingEditorExtension,
  registerClippingHighlights,
  transcriptParagraphs,
  transcriptPresentation,
  Notice,
  SuggestModal,
  clippingHighlights,
} = await bundleTest(
  `export * from './src/marking/highlights/derive.ts'; export * from './src/marking/highlights/index.ts'; export * from './src/marking/highlights/editor.ts'; export * from './src/marking/highlights/host.ts'; export {Notice,SuggestModal} from 'obsidian'; export {transcriptParagraphs} from './src/marking/transcript-selection.ts'; export {transcriptPresentation} from './src/platform/transcript.ts';`,
  {
    platform: 'browser',
    external: ['file:*'],
    configure(builder) {
      builder.onResolve({ filter: /^@codemirror\/(state|view)$/ }, (args) => ({
        path: new URL(`../node_modules/${args.path}/dist/index.js`, import.meta.url).href,
        external: true,
      }));
    },
    obsidian: `
      import {StateField} from '@codemirror/state';
      export {parse as parseYaml} from ${JSON.stringify(new URL('../node_modules/yaml/browser/index.js', import.meta.url).href)};
      export const editorInfoField = StateField.define({create:()=>undefined, update:value=>value});
      export {MarkdownView, Notice} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};

      export class MarkdownRenderChild { constructor(element) { this.element=element; } register(clean) { this.clean=clean; } }
      export class SuggestModal {
        static latest;
        constructor(app) {this.app=app; SuggestModal.latest=this;}
        setPlaceholder(text) {this.placeholder=text;}
        open() {this.opened=true;}
        close() {this.onClose();}
        onClose() {this.didClose=true;}
      }
      export function getFrontMatterInfo(text) {const match=/^---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/.exec(text);return {exists:!!match,frontmatter:match?.[1]??'',contentStart:match?.[0].length??0};}
      export function parseLinktext(text) {const at=text.indexOf('#');return at<0?{path:text,subpath:''}:{path:text.slice(0,at),subpath:text.slice(at)};}
    `,
  },
);
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
};
const wait = async () => {
  await new Promise((resolve) => setTimeout(resolve, 150));
  await settle();
};

function fixture() {
  Notice.messages = [];
  const source = {
    path: 'Source.md',
    extension: 'md',
    content: 'Before **rich words** after. ^arbor-a\n',
  };
  const one = {
    path: 'Clippings/One.md',
    basename: 'One',
    extension: 'md',
    content:
      '---\nkind: clipping\norigin: "[[Source#^arbor-a]]"\n---\n\n> **rich words**\n\nPersonal writing.\n',
  };
  const files = new Map([
    [source.path, source],
    [one.path, one],
  ]);
  const token = {
    settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' },
    api: {
      version: '1.1',
      listFileClasses: async () => [],
      getSchema: async () => ({ fields: [] }),
      listNotes: async () =>
        [...files.values()].filter((file) => file !== source).map((file) => ({ path: file.path })),
      explain: async (path) => ({ fileClasses: [path === source.path ? 'article' : 'clipping'] }),
    },
  };
  const controller = new AbortController();
  const events = [],
    commands = [],
    postprocessors = [],
    children = [],
    cleanups = [],
    opened = [];
  const app = {
    vault: {
      getFileByPath: (path) => files.get(path) ?? null,
      read: async (file) => file.content,
      on: (name, callback) => {
        events.push({ type: 'vault', name, callback });
        return {};
      },
    },
    metadataCache: {
      getFirstLinkpathDest: (path, from) =>
        path === 'Source' || path === 'Source.md' || path === '../Source.md' ? source : null,
      on: (name, callback) => {
        events.push({ type: 'metadata', name, callback });
        return {};
      },
    },
    workspace: {
      on: () => ({}),
      onLayoutReady: (callback) => callback(),
      getLeaf: (newTab) => ({ openFile: async (file) => opened.push({ file, newTab }) }),
    },
  };
  const plugin = {
    app,
    registerEditorExtension: (extension) => {
      plugin.extension = extension;
    },
    registerMarkdownPostProcessor: (callback) => postprocessors.push(callback),
    registerEvent() {},
    register: (clean) => cleanups.push(clean),
    addCommand: (command) => commands.push(command),
  };
  const get = () => token;
  const index = new ClippingHighlightIndex(app, get, () => 'clipping', controller.signal);
  const notify = (type, name, ...args) =>
    events
      .filter((event) => event.type === type && event.name === name)
      .forEach((event) => event.callback(...args));
  return {
    source,
    one,
    files,
    token,
    controller,
    app,
    plugin,
    get,
    index,
    notify,
    commands,
    postprocessors,
    children,
    opened,
  };
}

test('origin parser accepts native paragraph links only, including encoded Markdown destinations', () => {
  assert.deepEqual(clippingOriginLink('[[Folder/Source#^arbor-a|source]]'), {
    path: 'Folder/Source',
    blockId: 'arbor-a',
  });
  assert.deepEqual(clippingOriginLink('[source](../Source.md%23%5Earbor-a)'), {
    path: '../Source.md',
    blockId: 'arbor-a',
  });
  for (const bad of [
    'https://example.org/#^id',
    '[[Source#heading]]',
    '[[Source]]',
    '[source](https://example.org/#^id)',
    '[source](https%3A%2F%2Fexample.org%2F%23%5Eid)',
    '[source](%2F%2Fexample.org%2F%23%5Eid)',
    '[source](Source%ZZ%23%5Eid)',
    '[[Source#^bad id]]',
  ])
    assert.equal(clippingOriginLink(bad), undefined);
});

test('index uses Fileclass membership and actual saved snapshot, without source or destination writes', async () => {
  const f = fixture();
  const before = [...f.files.values()].map((file) => file.content);
  await f.index.refresh();
  assert.deepEqual(f.index.forSource('Source.md'), [
    { path: 'Clippings/One.md', quotation: 'rich words', blockId: 'arbor-a' },
  ]);
  assert.deepEqual(
    [...f.files.values()].map((file) => file.content),
    before,
  );
  f.token.api.explain = async () => null;
  await f.index.refresh();
  assert.deepEqual(f.index.forSource('Source.md'), []);
});

test('rename, edit, deletion, reclassification and missing source resolution update the derived index', async () => {
  const f = fixture();
  await f.index.refresh();
  f.files.delete(f.one.path);
  f.one.path = 'Moved/Renamed.md';
  f.files.set(f.one.path, f.one);
  f.one.content = f.one.content.replace('rich words', 'changed quotation');
  await f.index.refresh();
  assert.equal(f.index.forSource('Source.md')[0].path, 'Moved/Renamed.md');
  assert.equal(f.index.forSource('Source.md')[0].quotation, 'changed quotation');
  f.app.metadataCache.getFirstLinkpathDest = () => null;
  await f.index.refresh();
  assert.deepEqual(f.index.forSource('Source.md'), []);
  f.files.delete(f.one.path);
  await f.index.refresh();
  assert.deepEqual(f.index.forSource('Source.md'), []);
});

test('stale, cancelled and replaced-file reads cannot republish references', async () => {
  const f = fixture();
  let release;
  f.app.vault.read = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const refreshing = f.index.refresh();
  await settle();
  f.index.clear();
  release(f.one.content);
  await assert.rejects(refreshing, /changed or was cancelled/);
  assert.deepEqual(f.index.forSource('Source.md'), []);
  f.app.vault.read = async (file) => {
    f.files.set(file.path, { ...file });
    return file.content;
  };
  await assert.rejects(f.index.refresh(), /moved during lookup/);
  assert.deepEqual(f.index.forSource('Source.md'), []);
});

test('malformed quotation/origin and fenced fake snapshots are not indexed', async () => {
  const f = fixture();
  f.one.content = f.one.content.replace('> **rich words**', '```\n> fake\n```');
  await f.index.refresh();
  assert.deepEqual(f.index.forSource('Source.md'), []);
  f.one.content = f.one.content.replace('[[Source#^arbor-a]]', '[[Source#heading]]');
  await f.index.refresh();
  assert.deepEqual(f.index.forSource('Source.md'), []);
});

test('replacement identities, Fileclass reload and abort hide old references even before the next refresh', async () => {
  for (const change of ['source', 'clipping', 'api', 'abort']) {
    const f = fixture();
    await f.index.refresh();
    assert.equal(f.index.forSource('Source.md').length, 1);
    if (change === 'source') f.files.set(f.source.path, { ...f.source });
    if (change === 'clipping') f.files.set(f.one.path, { ...f.one });
    if (change === 'api') f.token.api = { ...f.token.api };
    if (change === 'abort') f.controller.abort();
    assert.deepEqual(f.index.forSource('Source.md'), []);
  }
});

test('real CM6 decorations recompute on edits and index changes without writing a document transaction', async () => {
  const parent = document.createElement('div');
  document.body.append(parent);
  let enabled = true;
  const updates = new Set();
  const opened = [];
  const info = StateField.define({ create: () => 'Source.md', update: (value) => value });
  const extension = clippingEditorExtension({
    path: (state) => state.field(info),
    ranges: (_path, doc) =>
      enabled && doc.includes('words') ? [{ from: 0, to: 5, paths: ['One.md'] }] : [],
    open: (paths, newTab) => opened.push({ paths, newTab }),
    subscribe: (update) => {
      updates.add(update);
      return () => updates.delete(update);
    },
  });
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: 'words here', extensions: [info, extension] }),
  });
  try {
    let mark = parent.querySelector('.arbor-clipped');
    assert.equal(mark.textContent, 'words');
    mark.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.equal(opened.length, 0, 'ordinary click stays editable');
    mark.dispatchEvent(
      new dom.window.MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true }),
    );
    assert.deepEqual(opened, [{ paths: ['One.md'], newTab: true }]);
    mark.classList.add('cm-link');
    mark.dispatchEvent(
      new dom.window.MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true }),
    );
    assert.equal(opened.length, 1, 'native source-link activation is not stolen');
    mark.classList.remove('cm-link');
    const before = view.state.doc.toString();
    enabled = false;
    updates.forEach((update) => update());
    assert.equal(view.state.doc.toString(), before);
    assert.equal(parent.querySelector('.arbor-clipped'), null);
    enabled = true;
    updates.forEach((update) => update());
    assert.ok(parent.querySelector('.arbor-clipped'));
    view.dispatch({ changes: { from: 0, to: 5, insert: 'changed' } });
    assert.equal(parent.querySelector('.arbor-clipped'), null);
  } finally {
    view.destroy();
    parent.remove();
  }
  assert.equal(updates.size, 0);
});

function hostFixture(trailing = '', withPills = false) {
  const f = fixture();
  const root = document.createElement('div');
  root.className = 'markdown-preview-view';
  root.innerHTML = `<p>Before <strong>rich words</strong> after.${trailing}</p>`;
  document.body.append(root);
  const context = {
    sourcePath: f.source.path,
    getSectionInfo: () => ({ text: f.source.content, lineStart: 0, lineEnd: 0 }),
    addChild: (child) => f.children.push(child),
  };
  const host = registerClippingHighlights(
    f.plugin,
    f.get,
    () => 'clipping',
    f.controller.signal,
    withPills ? () => {} : undefined,
  );
  f.postprocessors[0](root, context);
  return {
    ...f,
    root,
    context,
    host,
    dispose() {
      host.dispose();
      root.remove();
    },
  };
}

test('native Reading view decorates a source-proven quoted paragraph and opens its clipping', async () => {
  const f = fixture();
  f.source.content = '> Before **rich words** after.\n\n^arbor-a\n';
  f.one.content = '---\nkind: clipping\norigin: "[[Source#^arbor-a]]"\n---\n\n> > **rich words**\n';
  const root = document.createElement('div');
  root.innerHTML = '<blockquote><p>Before <strong>rich words</strong> after.</p></blockquote>';
  document.body.append(root);
  const host = registerClippingHighlights(f.plugin, f.get, () => 'clipping', f.controller.signal);
  f.postprocessors[0](root, {
    sourcePath: f.source.path,
    getSectionInfo: () => ({ text: f.source.content, lineStart: 0, lineEnd: 2 }),
    addChild: (child) => f.children.push(child),
  });
  try {
    await wait();
    const mark = root.querySelector('blockquote .arbor-clipped');
    assert.equal(mark?.textContent, 'rich words');
    mark.click();
    await settle();
    assert.equal(f.opened[0].file, f.one);
  } finally {
    host.dispose();
    root.remove();
  }
});

test('multi-stanza hard-break quotations paint native preview and real CM6 highlights without source edits', async () => {
  for (const breakHtml of ['<br>', '<br>\n']) {
    const f = fixture();
    f.source.content =
      '> First line  \n> second line\n>\n> Last stanza  \n> final line\n\n^arbor-a\n';
    f.one.content =
      '---\nkind: clipping\norigin: "[[Source#^arbor-a]]"\n---\n\n> > First line  \n> > second line\n> >\n> > Last stanza  \n> > final line\n';
    const root = document.createElement('div');
    root.innerHTML = `<blockquote><p>First line${breakHtml}second line</p><p>Last stanza${breakHtml}final line</p></blockquote>`;
    document.body.append(root);
    const before = root.innerHTML;
    const parent = document.createElement('div');
    document.body.append(parent);
    const host = registerClippingHighlights(f.plugin, f.get, () => 'clipping', f.controller.signal);
    f.postprocessors[0](root, {
      sourcePath: f.source.path,
      getSectionInfo: () => ({ text: f.source.content, lineStart: 0, lineEnd: 7 }),
      addChild: (child) => f.children.push(child),
    });
    let view;
    try {
      await wait();
      for (const p of root.querySelectorAll('p')) {
        assert.equal(
          [...p.querySelectorAll('.arbor-clipped')].map((mark) => mark.textContent).join(''),
          p.textContent,
        );
        assert.ok(p.querySelector('.arbor-clipped'));
      }
      await f.index.refresh();
      const ranges = clippingHighlights(f.source.content, f.index.forSource(f.source.path));
      assert.equal(ranges.length, 2);
      view = new EditorView({
        parent,
        state: EditorState.create({
          doc: f.source.content,
          extensions: [
            clippingEditorExtension({
              path: () => f.source.path,
              ranges: () => ranges,
              open() {},
              subscribe: () => () => {},
            }),
          ],
        }),
      });
      assert.equal(parent.querySelectorAll('.arbor-clipped').length, 4);
      assert.equal(view.state.doc.toString(), f.source.content);
    } finally {
      view?.destroy();
      host.dispose();
      assert.equal(root.innerHTML, before);
      root.remove();
      parent.remove();
    }
  }
});

function transcriptHostFixture({ transformSource } = {}) {
  const f = fixture();
  f.source.content =
    '---\nkind: article\nurl: https://youtu.be/abcdefghijk\ntitle: Human title\ncustom: keep\n---\n\n## Transcript\n\n0:12 · Before **rich words** after. ^arbor-a\n\n1:00 · Before **rich words** after. ^other\n';
  if (transformSource) f.source.content = transformSource(f.source.content);
  const root = document.createElement('div');
  root.className = 'arbor-watch';
  document.body.append(root);
  const paragraphs = transcriptParagraphs(f.source.content).map((paragraph) => {
    const element = document.createElement('span');
    element.className = 'arbor-watch-text';
    element.textContent = transcriptPresentation(paragraph.text).text;
    root.append(element);
    return { element, lineStart: paragraph.lineStart, lineEnd: paragraph.lineEnd };
  });
  let active = f.source;
  const edited = [];
  f.app.workspace.getActiveViewOfType = () => undefined;
  const host = registerClippingHighlights(
    f.plugin,
    f.get,
    () => 'clipping',
    f.controller.signal,
    (path) => edited.push(path),
    () => active,
  );
  const stop = host.decorateTranscript(f.source, f.source.content, paragraphs);
  return {
    ...f,
    root,
    paragraphs,
    host,
    stop,
    edited,
    setActive(file) {
      active = file;
    },
    dispose() {
      document.getSelection().removeAllRanges();
      document.dispatchEvent(new dom.window.Event('selectionchange'));
      stop();
      host.dispose();
      root.remove();
    },
  };
}

test('projected transcript mounts reuse native marks, owner pills, editing and source-bound offsets', async () => {
  const f = transcriptHostFixture();
  const sourceBefore = f.source.content;
  try {
    await wait();
    const first = f.paragraphs[0].element,
      second = f.paragraphs[1].element;
    const mark = first.querySelector('.arbor-clipped');
    assert.equal(mark?.textContent, 'rich words');
    assert.equal(
      second.querySelector('.arbor-clipped'),
      null,
      'equal prose at another line is not matched',
    );
    assert.equal(first.querySelectorAll('.arbor-note-pills').length, 1);
    mark.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await settle();
    assert.equal(f.opened[0].file, f.one);
    first.querySelector('.arbor-note-type').click();
    assert.deepEqual(f.edited, [f.one.path]);
    assert.equal(f.source.content, sourceBefore);
    assert.equal(document.querySelectorAll('style[data-arbor-note-pills]').length, 1);
    const staleMark = mark;
    f.stop();
    staleMark.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await settle();
    assert.equal(f.opened.length, 1, 'disposed annotation callbacks cannot navigate');
    assert.equal(first.textContent, 'Before rich words after.');
    assert.equal(f.root.querySelector('.arbor-clipped, .arbor-note-pills'), null);
    assert.equal(document.querySelector('style[data-arbor-note-pills]'), null);
  } finally {
    f.dispose();
  }
});

test('legacy position-only updates retain marks with authored YAML anchors when cache fields are unchanged', async () => {
  const f = transcriptHostFixture({
    transformSource: (content) => content.replace('custom: keep', 'custom: &kept keep'),
  });
  try {
    await wait();
    const element = f.paragraphs[0].element;
    assert.equal(element.querySelector('.arbor-clipped')?.textContent, 'rich words');
    assert.equal(element.querySelectorAll('.arbor-note-pills').length, 1);
    f.source.content = f.source.content.replace(
      'custom: &kept keep',
      'custom: &kept keep\nplayback_seconds: 24\nbookmark: New resume point',
    );
    f.notify('vault', 'modify', f.source);
    f.notify('metadata', 'changed', f.source);
    f.notify('metadata', 'resolved');
    await wait();
    assert.equal(element.querySelector('.arbor-clipped')?.textContent, 'rich words');
    assert.equal(element.querySelectorAll('.arbor-note-pills').length, 1);
  } finally {
    f.dispose();
  }
});

test('projected transcript marks and owner pills survive cache status and combined progress metadata edits', async () => {
  for (const update of [
    (content) => content.replace('kind: article', 'kind: article\nvideo_cache_status: downloading'),
    (content) =>
      content.replace(
        'kind: article',
        'kind: article\nplayback_seconds: 24\nbookmark: Resume point\nvideo_cache_status: cached\nvideo_cache_error: ""',
      ),
  ]) {
    const f = transcriptHostFixture();
    try {
      await wait();
      const element = f.paragraphs[0].element;
      assert.equal(element.querySelector('.arbor-clipped')?.textContent, 'rich words');
      assert.equal(element.querySelectorAll('.arbor-note-pills').length, 1);
      f.source.content = update(f.source.content);
      f.notify('vault', 'modify', f.source);
      f.notify('metadata', 'changed', f.source);
      f.notify('metadata', 'resolved');
      await wait();
      assert.equal(element.querySelector('.arbor-clipped')?.textContent, 'rich words');
      assert.equal(element.querySelectorAll('.arbor-note-pills').length, 1);
      assert.equal(f.paragraphs[1].element.querySelector('.arbor-clipped'), null);
    } finally {
      f.dispose();
    }
  }
});

test('legacy timestamp-bearing quotations decorate only the visible transcript intersection', async () => {
  const f = transcriptHostFixture();
  f.one.content = f.one.content.replace(
    '> **rich words**',
    '> 0:12 · Before **rich words** after.',
  );
  try {
    await wait();
    const element = f.paragraphs[0].element;
    assert.equal(element.querySelector('.arbor-clipped')?.textContent, 'Before rich words after.');
    assert.equal(element.querySelectorAll('.arbor-note-pills').length, 1);
    assert.doesNotMatch(element.textContent, /0:12/u);
  } finally {
    f.dispose();
  }
});

test('projected owner relationship links use the native provider and never bubble to seek controls', async () => {
  const f = transcriptHostFixture();
  const related = { path: 'Topic.md', basename: 'Topic', extension: 'md', content: 'Topic' };
  f.files.set(related.path, related);
  const resolve = f.app.metadataCache.getFirstLinkpathDest;
  f.app.metadataCache.getFirstLinkpathDest = (path, from) =>
    path === 'Topic' ? related : resolve(path, from);
  f.token.api.explain = async (path) => ({
    fileClasses: [path === f.one.path ? 'clipping' : 'article'],
    fields:
      path === f.one.path ? [{ name: 'topics', type: 'MultiFile', value: ['[[Topic]]'] }] : [],
  });
  let bubbled = 0;
  f.root.addEventListener('click', () => bubbled++);
  try {
    await wait();
    const link = f.root.querySelector('.arbor-note-relationship');
    assert.ok(link);
    link.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await settle();
    assert.equal(f.opened[0].file, related);
    assert.equal(f.opened[0].newTab, true);
    assert.equal(bubbled, 0);
    f.root.querySelector('.arbor-note-type').click();
    assert.equal(bubbled, 0);
  } finally {
    f.dispose();
  }
});

test('mounted transcript annotations refresh without replacing prose containers and dispose independently', async () => {
  const f = transcriptHostFixture();
  try {
    await wait();
    const element = f.paragraphs[0].element;
    assert.ok(element.querySelector('.arbor-clipped'));
    f.files.delete(f.one.path);
    f.notify('vault', 'delete', f.one);
    await wait();
    assert.equal(element.querySelector('.arbor-clipped'), null);
    assert.equal(f.root.firstChild, element);
    f.files.set(f.one.path, f.one);
    f.notify('vault', 'create', f.one);
    await wait();
    assert.ok(element.querySelector('.arbor-note-pills'));
    f.stop();
    f.notify('metadata', 'resolved');
    await wait();
    assert.equal(element.querySelector('.arbor-clipped'), null);
    assert.equal(element.textContent, 'Before rich words after.');
  } finally {
    f.dispose();
  }
});

test('projected repaint and disposal preserve active native ranges until selection collapses', async () => {
  const f = transcriptHostFixture();
  try {
    await wait();
    const element = f.paragraphs[0].element,
      mark = element.querySelector('.arbor-clipped');
    const range = document.createRange();
    range.selectNodeContents(mark);
    const selection = document.getSelection();
    selection.addRange(range);
    // No selection-start notification: invalidation must inspect the live Range itself.
    f.files.delete(f.one.path);
    f.notify('vault', 'delete', f.one);
    await wait();
    assert.equal(selection.toString(), 'rich words');
    assert.equal(element.querySelector('.arbor-clipped'), mark);
    selection.removeAllRanges();
    document.dispatchEvent(new dom.window.Event('selectionchange'));
    await settle();
    assert.equal(element.querySelector('.arbor-clipped'), null);
    f.files.set(f.one.path, f.one);
    f.notify('vault', 'create', f.one);
    await wait();
    const nextMark = element.querySelector('.arbor-clipped');
    const nextRange = document.createRange();
    nextRange.selectNodeContents(nextMark);
    selection.addRange(nextRange);
    f.stop();
    assert.equal(element.querySelector('.arbor-clipped'), nextMark);
    assert.equal(selection.toString(), 'rich words');
    selection.removeAllRanges();
    document.dispatchEvent(new dom.window.Event('selectionchange'));
    await settle();
    assert.equal(element.querySelector('.arbor-clipped'), null);
    assert.equal(document.querySelector('style[data-arbor-note-pills]'), null);
  } finally {
    f.dispose();
  }
});

for (const fault of ['snapshot', 'identity', 'path', 'line bounds', 'prose'])
  test(`projected annotations fail closed on stale ${fault}`, async () => {
    const f = transcriptHostFixture();
    try {
      f.stop();
      const snapshot = f.source.content;
      if (fault === 'snapshot') f.source.content += '\nChanged source.\n';
      if (fault === 'identity') f.files.set(f.source.path, { ...f.source });
      if (fault === 'path') f.source.path = 'Moved.md';
      if (fault === 'prose') f.paragraphs[0].element.textContent += ' changed';
      const paragraphs =
        fault === 'line bounds'
          ? f.paragraphs.map((paragraph) => ({ ...paragraph, lineStart: paragraph.lineStart + 1 }))
          : f.paragraphs;
      const stop = f.host.decorateTranscript(f.source, snapshot, paragraphs);
      await wait();
      assert.equal(f.root.querySelector('.arbor-clipped, .arbor-note-pills'), null);
      stop();
    } finally {
      f.dispose();
    }
  });

test('position-only saves retain exact mounted annotations and active ranges across frontmatter line shifts', async () => {
  const f = transcriptHostFixture();
  try {
    await wait();
    const element = f.paragraphs[0].element,
      mark = element.querySelector('.arbor-clipped');
    const pills = element.querySelector('.arbor-note-pills');
    const range = document.createRange();
    range.selectNodeContents(mark);
    const selection = document.getSelection();
    selection.addRange(range);
    f.source.content = f.source.content.replace(
      'kind: article',
      'kind: article\nplayback_seconds: 24\nbookmark: new\ndog_ear: true',
    );
    f.notify('vault', 'modify', f.source);
    f.notify('metadata', 'changed', f.source);
    f.notify('metadata', 'resolved');
    await wait();
    assert.equal(selection.toString(), 'rich words');
    assert.equal(element.querySelector('.arbor-clipped'), mark);
    assert.equal(element.querySelector('.arbor-note-pills'), pills);
    selection.removeAllRanges();
    // Do not dispatch selectionchange: position-only updates do not need a repaint to stay valid.
    f.source.content = f.source.content.replace('playback_seconds: 24', 'playback_seconds: 36');
    f.notify('vault', 'modify', f.source);
    f.notify('metadata', 'changed', f.source);
    f.notify('metadata', 'resolved');
    await wait();
    assert.equal(element.querySelector('.arbor-clipped'), mark);
    assert.equal(element.querySelector('.arbor-note-pills'), pills);
    // A later changed index still uses the pinned render snapshot's canonical line bounds.
    f.files.set('Clippings/Two.md', { ...f.one, path: 'Clippings/Two.md', basename: 'Two' });
    f.notify('vault', 'create');
    await wait();
    assert.equal(element.querySelectorAll('.arbor-note-group').length, 2);
    assert.equal(element.querySelector('.arbor-clipped').textContent, 'rich words');
  } finally {
    f.dispose();
  }
});

for (const property of ['url', 'title', 'custom', 'body'])
  test(`projected source ${property} edits cannot retain or republish old annotations`, async () => {
    const f = transcriptHostFixture();
    try {
      await wait();
      assert.ok(f.root.querySelector('.arbor-clipped'));
      if (property === 'url')
        f.source.content = f.source.content.replace('abcdefghijk', '12345678901');
      if (property === 'title')
        f.source.content = f.source.content.replace('Human title', 'Changed title');
      if (property === 'custom')
        f.source.content = f.source.content.replace('custom: keep', 'custom: changed');
      if (property === 'body') f.source.content += '\nHuman writing.\n';
      f.notify('vault', 'modify', f.source);
      f.notify('metadata', 'changed', f.source);
      await wait();
      assert.equal(f.root.querySelector('.arbor-clipped, .arbor-note-pills'), null);
    } finally {
      f.dispose();
    }
  });

test('a native range started during a delayed mount read defers the initial annotation paint', async () => {
  const f = transcriptHostFixture();
  try {
    await wait();
    f.stop();
    const read = f.app.vault.read;
    let release;
    f.app.vault.read = (file) =>
      file === f.source
        ? new Promise((resolve) => {
            release = resolve;
          })
        : read(file);
    const stop = f.host.decorateTranscript(f.source, f.source.content, f.paragraphs);
    const range = document.createRange();
    range.selectNodeContents(f.paragraphs[0].element);
    document.getSelection().addRange(range);
    release(f.source.content);
    await settle();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
    assert.equal(document.getSelection().toString(), 'Before rich words after.');
    document.getSelection().removeAllRanges();
    f.app.vault.read = read;
    document.dispatchEvent(new dom.window.Event('selectionchange'));
    await settle();
    assert.ok(f.root.querySelector('.arbor-clipped'));
    stop();
  } finally {
    f.dispose();
  }
});

test('projected mount disposal during a source read cannot paint late annotations', async () => {
  const f = transcriptHostFixture();
  try {
    await wait();
    f.stop();
    let release;
    f.app.vault.read = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const stop = f.host.decorateTranscript(f.source, f.source.content, f.paragraphs);
    stop();
    release(f.source.content);
    await settle();
    assert.equal(f.root.querySelector('.arbor-clipped, .arbor-note-pills'), null);
  } finally {
    f.dispose();
  }
});

test('failed projected-source reads clear only owned annotations, can recover, and dispose without leaking controls', async () => {
  const f = transcriptHostFixture();
  const read = f.app.vault.read;
  try {
    await wait();
    assert.ok(f.root.querySelector('.arbor-clipped'));
    const elements = f.paragraphs.map(({ element }) => element);
    f.app.vault.read = async (file) => {
      if (file === f.source) throw new Error('Source read unavailable');
      return read(file);
    };
    f.notify('vault', 'modify', f.source);
    await wait();
    assert.equal(f.root.querySelector('.arbor-clipped, .arbor-note-pills'), null);
    assert.deepEqual([...f.root.children], elements);
    assert.ok(elements.every((element) => element.textContent === 'Before rich words after.'));
    f.app.vault.read = read;
    f.notify('metadata', 'resolved');
    await wait();
    assert.ok(f.root.querySelector('.arbor-clipped'));
    f.stop();
    assert.equal(f.root.querySelector('.arbor-clipped, .arbor-note-pills'), null);
    assert.equal(document.querySelector('style[data-arbor-note-pills]'), null);
  } finally {
    f.app.vault.read = read;
    f.dispose();
  }
});

test('a rejected pending source paint after disposal cannot republish annotations or leave document styles', async () => {
  const f = transcriptHostFixture();
  try {
    await wait();
    f.stop();
    let reject;
    f.app.vault.read = () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      });
    const stop = f.host.decorateTranscript(f.source, f.source.content, f.paragraphs);
    stop();
    reject(new Error('The source disappeared during inspection'));
    await settle();
    assert.equal(f.root.querySelector('.arbor-clipped, .arbor-note-pills'), null);
    assert.equal(document.querySelector('style[data-arbor-note-pills]'), null);
    assert.equal(f.opened.length, 0);
  } finally {
    f.dispose();
  }
});

test('native preview and projected mounts share their document stylesheet until the final owner disposes', async () => {
  const f = transcriptHostFixture();
  const native = document.createElement('div');
  native.innerHTML = '<p>0:12 · Before <strong>rich words</strong> after.</p>';
  document.body.append(native);
  try {
    f.postprocessors[0](native, {
      sourcePath: f.source.path,
      getSectionInfo: () => ({ text: f.source.content, ...f.paragraphs[0] }),
      addChild: (child) => f.children.push(child),
    });
    await wait();
    assert.ok(native.querySelector('.arbor-clipped'));
    assert.equal(document.querySelectorAll('style[data-arbor-note-pills]').length, 1);
    f.stop();
    assert.equal(document.querySelectorAll('style[data-arbor-note-pills]').length, 1);
    f.children[0].clean();
    assert.equal(document.querySelector('style[data-arbor-note-pills]'), null);
  } finally {
    f.dispose();
    native.remove();
  }
});

test('projected mounts install styles in their own document and clean on plugin unload', async () => {
  const f = transcriptHostFixture();
  const other = new JSDOM(
    '<html><head></head><body><span>Before rich words after.</span></body></html>',
  );
  try {
    const element = other.window.document.querySelector('span');
    f.host.decorateTranscript(f.source, f.source.content, [{ ...f.paragraphs[0], element }]);
    await wait();
    assert.ok(element.querySelector('.arbor-note-pills'));
    assert.equal(other.window.document.querySelectorAll('style[data-arbor-note-pills]').length, 1);
    f.host.dispose();
    assert.equal(element.querySelector('.arbor-clipped, .arbor-note-pills'), null);
    assert.equal(other.window.document.querySelector('style[data-arbor-note-pills]'), null);
  } finally {
    f.dispose();
    other.window.close();
  }
});

test('the shared command retains the native MarkdownView path ahead of its projected-source fallback', async () => {
  const f = transcriptHostFixture();
  try {
    await wait();
    f.setActive(undefined);
    f.app.workspace.getActiveViewOfType = () => ({
      file: f.source,
      getViewData: () => f.source.content,
    });
    f.app.vault.read = () => {
      throw new Error('the MarkdownView branch does not reread saved bytes');
    };
    f.commands.find((command) => command.id === 'open-clippings-in-note').callback();
    await settle();
    assert.equal(f.opened[0].file, f.one);
  } finally {
    f.dispose();
  }
});

test('the shared open-clippings command uses an active projected source and the existing picker', async () => {
  const f = transcriptHostFixture();
  try {
    f.files.set('Clippings/Two.md', { ...f.one, path: 'Clippings/Two.md', basename: 'Two' });
    await wait();
    const command = f.commands.find((command) => command.id === 'open-clippings-in-note');
    command.callback();
    await settle();
    const picker = SuggestModal.latest;
    assert.equal(picker.opened, true);
    assert.equal(picker.getSuggestions('').length, 2);
    picker.onChooseSuggestion(picker.getSuggestions('Two')[0]);
    await settle();
    assert.equal(f.opened[0].file.path, 'Clippings/Two.md');
  } finally {
    f.dispose();
  }
});

for (const fault of ['active source', 'identity', 'unload'])
  test(`the shared projected-source command ignores a delayed read after changed ${fault}`, async () => {
    const f = transcriptHostFixture();
    try {
      await wait();
      let release;
      f.app.vault.read = () =>
        new Promise((resolve) => {
          release = resolve;
        });
      f.commands.find((command) => command.id === 'open-clippings-in-note').callback();
      if (fault === 'active source') f.setActive(undefined);
      if (fault === 'identity') f.files.set(f.source.path, { ...f.source });
      if (fault === 'unload') f.host.dispose();
      release(f.source.content);
      await settle();
      assert.equal(f.opened.length, 0);
    } finally {
      f.dispose();
    }
  });

test('native preview host paints saved clippings, opens them, and removes indicators immediately on deletion', async () => {
  const f = hostFixture();
  try {
    await wait();
    const mark = f.root.querySelector('.arbor-clipped');
    assert.ok(mark, Notice.messages.join('\n'));
    mark.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await settle();
    assert.equal(f.opened[0].file, f.one);
    f.files.delete(f.one.path);
    f.notify('vault', 'delete');
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
    await wait();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
  } finally {
    f.dispose();
  }
  assert.equal(document.querySelectorAll('style[data-arbor-clipping-highlights]').length, 0);
});

test('native paragraph-ID whitespace does not hide saved clippings or change article text', async () => {
  const f = hostFixture(' ');
  const sourceBefore = f.source.content;
  const renderedBefore = f.root.textContent;
  try {
    await wait();
    const mark = f.root.querySelector('.arbor-clipped');
    assert.ok(mark, 'native rendering retains a space after removing the paragraph ID');
    assert.equal(mark.textContent, 'rich words');
    assert.equal(f.root.textContent, renderedBefore);
    assert.equal(f.source.content, sourceBefore);
    mark.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await settle();
    assert.equal(f.opened[0].file, f.one);
  } finally {
    f.dispose();
  }
});

test('equal native paragraphs remain ambiguous after trailing-whitespace comparison', async () => {
  const f = hostFixture(' ');
  f.root.appendChild(f.root.querySelector('p').cloneNode(true));
  f.root.lastElementChild.lastChild.textContent = ' after.';
  try {
    await wait();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
  } finally {
    f.dispose();
  }
});

test('overlapping saved clippings open a choice picker, not an arbitrary note', async () => {
  const f = hostFixture();
  f.files.set('Clippings/Two.md', { ...f.one, path: 'Clippings/Two.md', basename: 'Two' });
  try {
    await wait();
    f.root
      .querySelector('.arbor-clipped')
      .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    const picker = SuggestModal.latest;
    assert.equal(picker.opened, true);
    assert.equal(picker.getSuggestions('').length, 2);
    assert.equal(f.opened.length, 0);
    picker.onChooseSuggestion(picker.getSuggestions('Two')[0]);
    await settle();
    assert.equal(f.opened[0].file.path, 'Clippings/Two.md');
  } finally {
    f.dispose();
  }
  assert.equal(SuggestModal.latest.didClose, true);
});

test('source changes, stale contexts and native render cleanup never leave a guessed highlight', async () => {
  const f = hostFixture();
  try {
    await wait();
    assert.ok(f.root.querySelector('.arbor-clipped'));
    f.source.content = f.source.content.replace('rich words', 'different writing');
    f.notify('vault', 'modify', f.source);
    await wait();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
    f.source.content = 'Before **rich words** after. ^arbor-a\n';
    f.notify('metadata', 'changed');
    await wait();
    assert.ok(f.root.querySelector('.arbor-clipped'));
    f.children[0].clean();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
  } finally {
    f.dispose();
  }
});

test('bookmark-only metadata updates preserve the same rendered highlight nodes', async () => {
  const f = hostFixture(' ');
  try {
    f.source.content =
      '---\nkind: article\nbookmark: old\n---\n\nBefore **rich words** after. ^arbor-a\n';
    f.context.getSectionInfo = () => {
      const line = f.source.content.split('\n').findIndex((line) => line.startsWith('Before '));
      return { text: f.source.content, lineStart: line, lineEnd: line };
    };
    await wait();
    const mark = f.root.querySelector('.arbor-clipped');
    assert.ok(mark);
    f.source.content = f.source.content.replace('bookmark: old', 'bookmark: new\ndog_ear: true');
    f.notify('vault', 'modify', f.source);
    f.notify('metadata', 'changed', f.source);
    f.notify('metadata', 'resolved');
    assert.equal(
      f.root.querySelector('.arbor-clipped'),
      mark,
      'the bookmark event must not remove the visible mark',
    );
    await wait();
    assert.equal(
      f.root.querySelector('.arbor-clipped'),
      mark,
      'a settled bookmark write must not replace the mark either',
    );
    const lazy = document.createElement('div');
    lazy.innerHTML = '<p>Before <strong>rich words</strong> after. </p>';
    f.root.append(lazy);
    f.postprocessors[0](lazy, f.context);
    await settle();
    assert.ok(
      lazy.querySelector('.arbor-clipped'),
      'newly-rendered sections use the changed frontmatter offsets',
    );
  } finally {
    f.dispose();
  }
});

test('source link metadata and clipping quotation changes still invalidate old marks', async () => {
  const f = hostFixture(' ');
  try {
    f.source.content =
      '---\nkind: article\naliases: old\n---\n\nBefore **rich words** after. ^arbor-a\n';
    f.context.getSectionInfo = () => ({ text: f.source.content, lineStart: 5, lineEnd: 5 });
    await wait();
    const mark = f.root.querySelector('.arbor-clipped');
    assert.ok(mark);
    f.source.content = f.source.content.replace('aliases: old', 'aliases: changed');
    f.notify('vault', 'modify', f.source);
    await settle();
    assert.equal(
      f.root.querySelector('.arbor-clipped'),
      null,
      'non-position metadata cannot use the position-only fast path',
    );
    await wait();
    assert.ok(f.root.querySelector('.arbor-clipped'));
    f.one.content = f.one.content.replace('rich words', 'a different quotation');
    f.notify('vault', 'modify', f.one);
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
    await wait();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
  } finally {
    f.dispose();
  }
});

test('active native selection survives index invalidation; decorations refresh after selection collapses', async () => {
  const f = hostFixture();
  try {
    await wait();
    const mark = f.root.querySelector('.arbor-clipped');
    const range = document.createRange();
    range.selectNodeContents(mark);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new dom.window.Event('selectionchange'));
    f.files.delete(f.one.path);
    f.notify('vault', 'delete');
    await wait();
    assert.equal(selection.toString(), 'rich words');
    assert.ok(f.root.querySelector('.arbor-clipped'));
    selection.removeAllRanges();
    document.dispatchEvent(new dom.window.Event('selectionchange'));
    await settle();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
  } finally {
    document.getSelection().removeAllRanges();
    f.dispose();
  }
});

test('native redraw that drops pills but retains clipped text recovers without manual refresh', async () => {
  const f = hostFixture('', true);
  try {
    await wait();
    assert.ok(f.root.querySelector('.arbor-note-pills'));
    f.root.querySelector('.arbor-note-pills').remove();
    assert.ok(f.root.querySelector('.arbor-clipped'));
    await wait();
    assert.ok(f.root.querySelector('.arbor-note-pills'), 'pill recovers after the host redraw');
    assert.equal(f.root.querySelectorAll('.arbor-note-pills').length, 1);
    assert.ok(f.root.querySelector('.arbor-clipped'));
  } finally {
    f.dispose();
  }
});

test('new clipping paints after selection collapses even if selection-start event was missed', async () => {
  const f = hostFixture('', true);
  const selection = document.getSelection();
  const suppressStart = (event) => {
    if (!selection.isCollapsed) event.stopImmediatePropagation();
  };
  try {
    f.files.delete(f.one.path);
    await wait();
    assert.equal(f.root.querySelector('.arbor-note-pills'), null);
    const range = document.createRange();
    range.selectNodeContents(f.root.querySelector('strong'));
    // Model a host that drops selection-start notifications while capture owns the selection.
    document.addEventListener('selectionchange', suppressStart, true);
    selection.removeAllRanges();
    selection.addRange(range);
    f.files.set(f.one.path, f.one);
    f.notify('vault', 'create', f.one);
    await wait();
    assert.equal(f.root.querySelector('.arbor-note-pills'), null);
    document.removeEventListener('selectionchange', suppressStart, true);
    selection.removeAllRanges();
    document.dispatchEvent(new dom.window.Event('selectionchange'));
    await settle();
    assert.ok(
      f.root.querySelector('.arbor-note-pills'),
      'the saved clipping gains its pill on the first tap',
    );
  } finally {
    document.removeEventListener('selectionchange', suppressStart, true);
    selection.removeAllRanges();
    f.dispose();
  }
});

test('preview cleanup preserves the host-loaded stylesheet in a popout document', async () => {
  const f = hostFixture();
  const other = new JSDOM(
    '<html><head></head><body><div class="markdown-preview-view"><p>Before <strong>rich words</strong> after.</p></div></body></html>',
  );
  try {
    // Simulate Obsidian loading plugin styles; host propagation itself needs a native pop-out check.
    const style = other.window.document.createElement('style');
    style.textContent = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
    other.window.document.head.appendChild(style);
    const root = other.window.document.querySelector('div');
    f.postprocessors[0](root, f.context);
    await wait();
    const mark = root.querySelector('.arbor-clipped');
    assert.ok(mark);
    assert.equal(other.window.getComputedStyle(mark).textDecoration, 'underline');
    assert.equal(
      other.window.document.querySelector('style[data-arbor-clipping-highlights]'),
      null,
    );
    f.host.dispose();
    assert.equal(root.querySelector('.arbor-clipped'), null);
    assert.equal(style.isConnected, true, 'the host owns the stylesheet lifecycle');
  } finally {
    f.dispose();
    other.window.close();
  }
});

test('unload during a delayed read cannot paint or navigate after disposal', async () => {
  const f = hostFixture();
  let release;
  f.app.vault.read = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  try {
    await wait();
    f.host.dispose();
    release(f.one.content);
    await settle();
    assert.equal(f.root.querySelector('.arbor-clipped'), null);
    assert.equal(f.opened.length, 0);
  } finally {
    f.dispose();
  }
});
