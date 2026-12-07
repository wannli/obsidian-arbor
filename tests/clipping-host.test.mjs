import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { JSDOM } from 'jsdom';

const { registerClipping, clippingFileclass, MarkdownView, Modal, Notice, Setting } =
  await bundleTest(
    `export { registerClipping } from './src/marking/host.ts'; export {clippingFileclass} from './src/marking/fileclass.ts'; export * from 'obsidian';`,
    {
      platform: 'browser',
      obsidian: `

      export function getFrontMatterInfo(content) { const match = /^---\\n([\\s\\S]*?)\\n---/.exec(content); return {exists: !!match, frontmatter: match?.[1] ?? ''}; }
      export function parseYaml(content) { const raw = /^origin: (.*)$/m.exec(content)?.[1]; return {origin: raw?.startsWith('"') ? JSON.parse(raw) : raw?.startsWith("'") ? raw.slice(1, -1) : raw}; }

      export {MarkdownView, Notice, parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
      export class MarkdownRenderChild { constructor(el) { this.el = el; } register(fn) { this.cleanup = fn; } }
      export class Modal {
        static latest;
        constructor(app) { this.app = app; this.contentEl = app.element(); Modal.latest = this; }
        setTitle(title) { this.title = title; }
        open() { this.onOpen(); }
        close() { this.closed = true; this.onClose(); }
      }
      export class Setting {
        static rows = [];
        constructor(el) { this.buttons = []; Setting.rows.push(this); }
        setName(name) { this.name = name; return this; } setDesc(desc) { this.desc = desc; return this; }
        addDropdown(fn) { const dropdown = { options: {}, addOption: (key, label) => { dropdown.options[key] = label; return dropdown; }, onChange: cb => { this.change = cb; return dropdown; } }; this.dropdown = dropdown; fn(dropdown); return this; }
        addText(fn) { const text = { onChange: cb => { this.change = cb; return text; } }; fn(text); return this; }
        addToggle(fn) { const toggle = { onChange: cb => { this.change = cb; return toggle; } }; fn(toggle); return this; }
        addButton(fn) { const button = { setButtonText: title => { button.title = title; return button; }, setDisabled: disabled => { button.disabled = disabled; return button; }, onClick: cb => { button.click = cb; return button; } }; this.buttons.push(button); fn(button); return this; }
      }
    `,
    },
  );
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};

function fixture({ mode = 'source', required = false, stream = false, captureActive } = {}) {
  Notice.messages = [];
  Setting.rows = [];
  const dom = new JSDOM('<div id="preview"><p>Before <strong>rich words</strong> after.</p></div>');
  const doc = dom.window.document;
  const element = () => {
    const el = doc.createElement('div');
    el.empty = () => {
      el.textContent = '';
    };
    el.createEl = (_tag, options = {}) => {
      const child = element();
      child.setText = (text) => {
        child.textContent = text;
      };
      child.textContent = options.text ?? '';
      el.appendChild(child);
      return child;
    };
    return el;
  };
  const root = { path: '' },
    folder = { path: 'Notes' };
  const source = { path: 'Article.md', extension: 'md', content: 'Before **rich words** after.\n' };
  const files = new Map([[source.path, source]]),
    values = new Map();
  const commands = [],
    events = [],
    children = [],
    cleanup = [],
    retained = [];
  let postprocess;
  const schema = {
    fields: [
      { name: 'origin', id: 'origin', path: '', type: 'Input', options: { required: true } },
      ...(required
        ? [{ name: 'topic', id: 'topic', path: '', type: 'Select', options: { required: true } }]
        : []),
    ],
  };
  const token = {
    settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' },
    api: {
      version: '1.1',
      listFileClasses: async () => [],
      getSchema: async () => schema,
      explain: async (path) => ({
        fileClasses: [path === source.path ? (stream ? 'article' : 'other') : 'clipping'],
      }),
      getFields: async () =>
        schema.fields.map((field) => ({ ...field, owner: 'clipping', isRoot: true })),
      getValue: async (_path, name) => (name === 'origin' ? '[[Article#^test]]' : values.get(name)),
      allowedValues: async () => ['One', 'Two'],
      fileCandidates: async () => [],
      setValue: async (_path, name, value) => {
        values.set(name, value);
        return { ok: true };
      },
    },
  };
  const view = new MarkdownView();
  const preview = doc.getElementById('preview');
  const cursor = (side) => ({
    ch: side === 'from' ? 0 : source.content.trimEnd().replace(/ \^arbor-[a-z0-9]+$/u, '').length,
  });
  Object.assign(view, {
    file: source,
    getViewType: () => 'markdown',
    getMode: () => mode,
    previewMode: { containerEl: preview, get: () => source.content, rerender() {} },
    addAction: () => doc.createElement('button'),
    editor: {
      getValue: () => source.content,
      listSelections: () => [{}],
      getCursor: cursor,
      posToOffset: (pos) => pos.ch,
    },
  });
  const plugin = {
    app: {
      element,
      metadataCache: { getFirstLinkpathDest: (path) => files.get(path + '.md') ?? null },
      workspace: {
        on: (name, callback) => {
          const event = { name, callback };
          events.push(event);
          return event;
        },
        getActiveViewOfType: () => view,
        onLayoutReady: (cb) => cb(),
        iterateAllLeaves: (cb) => cb({ view }),
      },
      fileManager: {
        getNewFileParent: () => folder,
        generateMarkdownLink: (file, _path, subpath) =>
          `[[${file.path.replace(/\.md$/u, '')}${subpath}]]`,
      },
      vault: {
        getFileByPath: (path) => files.get(path) ?? null,
        getAbstractFileByPath: (path) =>
          path === '' ? root : path === 'Notes' ? folder : files.get(path),
        read: async (file) => file.content,
        process: async (file, update) => {
          file.content = update(file.content);
        },
        create: async (path, content) => {
          assert.ok(!files.has(path));
          const file = { path, content, extension: 'md' };
          files.set(path, file);
          return file;
        },
      },
    },
    addCommand: (command) => commands.push(command),
    registerEvent() {},
    registerDomEvent() {},
    register: (cb) => cleanup.push(cb),
    registerMarkdownPostProcessor: (callback) => {
      postprocess = callback;
    },
  };
  const controller = new AbortController();
  const get = () => token;
  registerClipping(
    plugin,
    get,
    () => 'clipping',
    () => 'article',
    async (file) => {
      retained.push(file);
    },
    controller.signal,
    captureActive,
  );
  const context = {
    sourcePath: source.path,
    docId: 'document',
    getSectionInfo: () => ({ text: source.content, lineStart: 0, lineEnd: 0 }),
    addChild: (child) => children.push(child),
  };
  postprocess(preview, context);
  const select = () => {
    const range = doc.createRange();
    const text = preview.querySelector('strong').firstChild;
    range.setStart(text, 0);
    range.setEnd(text, text.length);
    doc.getSelection().removeAllRanges();
    doc.getSelection().addRange(range);
  };
  return {
    plugin,
    token,
    get,
    controller,
    source,
    files,
    view,
    cursor,
    commands,
    events,
    context,
    doc,
    preview,
    select,
    children,
    retained,
    values,
    schema,
    postprocess: (element, context) => postprocess(element, context),
  };
}

test('the existing Keep clipping command delegates an active projected source without also capturing Markdown', async () => {
  let captures = 0;
  const f = fixture({
    captureActive: () => {
      captures++;
      return true;
    },
  });
  f.commands.find((command) => command.id === 'keep-clipping').callback();
  await settle();
  assert.equal(captures, 1);
  assert.equal(f.files.size, 1);
  assert.deepEqual(Notice.messages, []);
});

test('an unhandled projected-source command retains the normal Markdown capture path', async () => {
  let probes = 0;
  const f = fixture({
    captureActive: () => {
      probes++;
      return false;
    },
  });
  f.commands.find((command) => command.id === 'keep-clipping').callback();
  await settle();
  assert.equal(probes, 1);
  assert.equal(f.files.size, 2);
  assert.match(
    [...f.files.values()].find((file) => file !== f.source).content,
    /Before \*\*rich words\*\* after\./u,
  );
});

test('passage entry points offer only clipping capture, never arbitrary destination attachment', () => {
  for (const mode of ['source', 'preview']) {
    const f = fixture({ mode });
    assert.deepEqual(
      f.commands.map((c) => c.id),
      ['keep-clipping'],
    );
    assert.equal(f.files.size, 1);
    f.controller.abort();
  }
});

test('reading multi-paragraph selections ignore interspersed generated pills without quoting their labels', async () => {
  const f = fixture({ mode: 'preview' });
  multipleParagraphs(f);
  f.preview.firstElementChild.insertAdjacentHTML(
    'afterend',
    '<div class="arbor-note-pills"><a>Generated label</a><button>Edit…</button></div>',
  );
  const paragraphs = f.preview.querySelectorAll('p');
  const range = f.doc.createRange();
  range.setStart(paragraphs[0].firstChild, 0);
  range.setEnd(paragraphs[2].lastChild, paragraphs[2].lastChild.length);
  f.doc.getSelection().addRange(range);
  f.commands.find((command) => command.id === 'keep-clipping').callback();
  await settle();
  const clipping = [...f.files.values()].find((file) => file !== f.source);
  assert.ok(clipping, Notice.messages.join('\n'));
  assert.doesNotMatch(clipping.content, /Generated|Edit/);
  assert.match(clipping.content, /Middle &/);
  assert.equal(f.files.size, 2);
  f.controller.abort();
});

test('queue bar labels are never captured, including selections ending inside either bar', async () => {
  for (const [barClass, endInside] of ['arbor-queue-footer', 'arbor-queue-topbar'].flatMap((bar) =>
    [false, true].map((endInside) => [bar, endInside]),
  )) {
    const f = fixture({ mode: 'preview' });
    const footer = f.preview.ownerDocument.createElement('div');
    footer.className = barClass;
    footer.innerHTML = '<p>Inbox 1 of 12</p><button>Later →</button>';
    f.preview.append(footer);
    if (endInside) {
      const range = f.doc.createRange();
      range.setStart(f.preview.querySelector('p').firstChild, 0);
      range.setEnd(footer.querySelector('p').firstChild, 5);
      f.doc.getSelection().addRange(range);
    } else f.select();
    f.commands[0].callback();
    await settle();
    if (endInside) {
      assert.equal(f.files.size, 1);
      assert.match(Notice.messages.at(-1), /generated content/);
    } else {
      const saved = [...f.files.values()].find((file) => file !== f.source);
      assert.ok(saved, Notice.messages.join('\n'));
      assert.doesNotMatch(saved.content, /Inbox 1 of 12|Later/);
    }
    f.controller.abort();
  }
});

test('inline type controls are excluded from capture offsets/text while endpoints inside controls remain unsupported', async () => {
  for (const selection of ['after-pill', 'across-pill', 'inside-pill']) {
    const f = fixture({ mode: 'preview' }),
      paragraph = f.preview.querySelector('p');
    paragraph
      .querySelector('strong')
      .insertAdjacentHTML(
        'beforebegin',
        '<span class="arbor-note-pills"><button>person</button><span>Written by: Person</span></span>',
      );
    if (selection === 'after-pill') f.select();
    else {
      const range = f.doc.createRange();
      range.selectNodeContents(
        selection === 'inside-pill' ? paragraph.querySelector('button') : paragraph,
      );
      f.doc.getSelection().addRange(range);
    }
    f.commands[0].callback();
    await settle();
    if (selection === 'inside-pill') {
      assert.equal(f.files.size, 1);
      assert.match(Notice.messages.at(-1), /generated content/);
    } else {
      const saved = [...f.files.values()].find((file) => file !== f.source);
      assert.ok(saved, Notice.messages.join('\n'));
      assert.doesNotMatch(saved.content, /person|Written by/);
      assert.match(saved.content, /> (?:Before )?\*\*rich words\*\*/);
    }
    f.controller.abort();
  }
});

test('editor command and reading-mode command reach the same snapshot/provenance save operation', async () => {
  for (const mode of ['source', 'preview']) {
    const f = fixture({ mode });
    if (mode === 'preview') f.select();
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 2, Notice.messages.join('\n'));
    const saved = [...f.files.values()].find((file) => file !== f.source);
    assert.match(saved.content, /kind: clipping/);
    assert.match(saved.content, /origin:.*#\^arbor-/);
    assert.match(
      saved.content,
      mode === 'preview' ? /> \*\*rich words\*\*/ : /> Before \*\*rich words\*\* after\./,
    );
    assert.match(Notice.messages.at(-1), /clipping complete/);
  }
});

test('whole-paragraph preview selections accept both text and enclosing element boundaries', async () => {
  for (const boundary of ['contents', 'node', 'container', 'next-start']) {
    const f = fixture({ mode: 'preview' });
    const paragraph = f.preview.querySelector('p');
    const range = f.doc.createRange();
    if (boundary === 'contents') range.selectNodeContents(paragraph);
    if (boundary === 'node') range.selectNode(paragraph);
    if (boundary === 'container') range.selectNodeContents(f.preview);
    if (boundary === 'next-start') {
      const next = f.doc.createElement('p');
      next.textContent = 'Not selected.';
      f.preview.appendChild(next);
      range.setStart(paragraph.firstChild, 0);
      range.setEnd(next.firstChild, 0);
    }
    f.doc.getSelection().removeAllRanges();
    f.doc.getSelection().addRange(range);
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 2, `${boundary}: ${Notice.messages.join('\n')}`);
    const saved = [...f.files.values()].find((file) => file !== f.source);
    assert.match(saved.content, /> Before \*\*rich words\*\* after\./);
    assert.doesNotMatch(saved.content, /Not selected/);
  }
});

test('normalizing preview boundaries still rejects unmapped paragraphs, headings and images', async () => {
  for (const content of [
    '<p>Another paragraph.</p>',
    '<h2>A heading</h2>',
    '<img src="fixture.png">',
    '<hr>',
  ]) {
    const f = fixture({ mode: 'preview' });
    f.preview.insertAdjacentHTML('beforeend', content);
    const range = f.doc.createRange();
    range.selectNodeContents(f.preview);
    f.doc.getSelection().removeAllRanges();
    f.doc.getSelection().addRange(range);
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 1, content);
    assert.match(Notice.messages.at(-1), /ordinary prose paragraph|uniquely/);
    assert.equal(f.source.content, 'Before **rich words** after.\n');
  }
});

function multipleParagraphs(f) {
  f.source.content =
    'First **bold tail**. ^existing\n\nMiddle &amp; paragraph.\n\nLast `code` rest.\n';
  f.preview.innerHTML =
    '<p>First <strong>bold tail</strong>. </p><p>Middle &amp; paragraph.</p><p>Last <code>code</code> rest.</p>';
  f.context.getSectionInfo = (paragraph) => {
    const line = [...f.preview.querySelectorAll('p')].indexOf(paragraph) * 2;
    return { text: f.source.content, lineStart: line, lineEnd: line };
  };
}

test('reading-mode and editor commands capture partial-boundary multi-paragraph passages with one origin', async () => {
  for (const mode of ['source', 'preview']) {
    const f = fixture({ mode });
    multipleParagraphs(f);
    const before = f.source.content;
    if (mode === 'source')
      f.view.editor.getCursor = (side) => ({
        ch:
          side === 'from' ? f.source.content.indexOf('**bold') : f.source.content.indexOf(' rest.'),
      });
    else {
      const range = f.doc.createRange();
      range.setStart(f.preview.querySelector('strong').firstChild, 0);
      range.setEnd(f.preview.querySelector('code').firstChild, 4);
      f.doc.getSelection().addRange(range);
    }
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 2, Notice.messages.join('\n'));
    const saved = [...f.files.values()].find((file) => file !== f.source);
    assert.equal(f.source.content, before);
    assert.match(saved.content, /origin:.*#\^existing/);
    assert.match(
      saved.content,
      /> \*\*bold tail\*\*\.\n> \n> Middle (?:&amp;|&) paragraph\.\n> \n> Last ` ?code ?`\n$/,
    );
    assert.doesNotMatch(saved.content, /> First|rest\./);
    assert.match(Notice.messages.at(-1), /clipping complete/);
  }
});

test('whole multi-paragraph preview selection excludes native IDs and untouched end-boundary paragraphs', async () => {
  for (const boundary of ['contents', 'next-start']) {
    const f = fixture({ mode: 'preview' });
    multipleParagraphs(f);
    const range = f.doc.createRange();
    range.selectNodeContents(f.preview);
    if (boundary === 'next-start') {
      const next = f.doc.createElement('p');
      next.textContent = 'Not selected.';
      f.preview.append(next);
      range.setEnd(next.firstChild, 0);
    }
    f.doc.getSelection().addRange(range);
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 2, Notice.messages.join('\n'));
    const saved = [...f.files.values()].find((file) => file !== f.source);
    assert.match(saved.content, /> First \*\*bold tail\*\*\./);
    assert.match(saved.content, /> Last ` ?code ?` rest\./);
    assert.doesNotMatch(saved.content, /> .*\^existing|Not selected/);
  }
});

test('source selections with incomplete formatting or non-prose blocks save plain quotations without changing source', async () => {
  for (const content of ['# Heading\n', '- List item\n', 'Before **rich words** after.\n']) {
    const f = fixture();
    f.source.content = content;
    f.view.editor.getValue = () => content;
    f.view.editor.getCursor = (side) => ({
      ch:
        side === 'from'
          ? 0
          : content.indexOf('rich') >= 0
            ? content.indexOf('rich') + 4
            : content.length,
    });
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 2, Notice.messages.join('\n'));
    assert.equal(f.source.content, content);
    assert.match([...f.files.values()].find((file) => file !== f.source).content, /origin:/);
  }
});

test('preview heading selection keeps visible text with an article-level origin', async () => {
  const f = fixture({ mode: 'preview' });
  f.source.content = '# A heading\n';
  f.preview.innerHTML = '<h1>A heading</h1>';
  const range = f.doc.createRange();
  range.selectNodeContents(f.preview.querySelector('h1'));
  f.doc.getSelection().addRange(range);
  f.commands[0].callback();
  await settle();
  assert.equal(f.files.size, 2, Notice.messages.join('\n'));
  assert.equal(f.source.content, '# A heading\n');
  assert.match([...f.files.values()].find((file) => file !== f.source).content, /> A heading/);
});

test('multi-paragraph previews reject stale and foreign later paragraphs before writing', async () => {
  for (const fault of ['stale', 'foreign', 'document']) {
    const f = fixture({ mode: 'preview' });
    multipleParagraphs(f);
    const before = f.source.content;
    const last = f.preview.lastElementChild;
    f.postprocess(last, {
      ...f.context,
      sourcePath: fault === 'foreign' ? 'Foreign.md' : f.source.path,
      docId: fault === 'document' ? 'another-document' : f.context.docId,
      getSectionInfo: () => ({
        text: fault === 'stale' ? 'stale' : f.source.content,
        lineStart: 4,
        lineEnd: 4,
      }),
    });
    const range = f.doc.createRange();
    range.selectNodeContents(f.preview);
    f.doc.getSelection().addRange(range);
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 1, fault);
    assert.equal(f.source.content, before);
  }
});

test('whole editor paragraph selections allow a trailing line ending without quoting separators', async () => {
  const f = fixture();
  f.view.editor.getCursor = (side) => ({ ch: side === 'from' ? 0 : f.source.content.length });
  f.commands[0].callback();
  await settle();
  assert.equal(f.files.size, 2, Notice.messages.join('\n'));
  assert.match(
    [...f.files.values()].find((file) => file !== f.source).content,
    /> Before \*\*rich words\*\* after\./,
  );
});

test('preview rejects foreign embeds, stale contexts, generated content and cleaned-up render sections before writing', async () => {
  for (const fault of ['foreign', 'stale', 'generated', 'unloaded']) {
    const f = fixture({ mode: 'preview' });
    f.select();
    if (fault === 'foreign') f.context.sourcePath = 'Embedded.md';
    if (fault === 'stale')
      f.context.getSectionInfo = () => ({ text: 'old content', lineStart: 0, lineEnd: 0 });
    if (fault === 'generated') f.preview.querySelector('p').append(' generated');
    if (fault === 'unloaded') f.children[0].cleanup();
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 1, fault);
    assert.equal(f.source.content, 'Before **rich words** after.\n', fault);
  }
});

test('editor context menu freezes selection before menu focus changes; repeated session capture is blocked', async () => {
  const f = fixture();
  const items = [];
  f.events
    .find((event) => event.name === 'editor-menu')
    .callback(
      {
        addItem: (callback) => {
          const item = {
            setTitle: (title) => {
              item.title = title;
              return item;
            },
            setIcon: () => item,
            onClick: (click) => {
              item.click = click;
              return item;
            },
          };
          callback(item);
          items.push(item);
        },
      },
      f.view.editor,
      f.view,
    );
  assert.equal(items[0].title, 'Keep clipping');
  f.view.editor.getCursor = () => ({ ch: 0 });
  items[0].click();
  await settle();
  f.view.editor.getCursor = f.cursor;
  f.commands[0].callback();
  await settle();
  assert.equal(f.files.size, 2);
  assert.match(Notice.messages.at(-1), /already attempted/);
});

test('legacy article retention is invoked before saving a clipping', async () => {
  const f = fixture({ stream: true });
  f.commands[0].callback();
  await settle();
  assert.deepEqual(f.retained, [f.source]);
  assert.equal(f.files.size, 2);
});

test('required Select uses note-specific choices and validated writes, with verified readback', async () => {
  const f = fixture({ required: true });
  f.commands[0].callback();
  await settle();
  assert.equal(f.files.size, 2);
  assert.equal(Modal.latest.title, 'Complete required fields');
  const row = Setting.rows.find((row) => row.name === 'topic');
  assert.deepEqual(row.dropdown.options, { '': 'Choose…', 1: 'One', 2: 'Two' });
  row.change('2');
  await row.buttons[0].click();
  await settle();
  assert.equal(f.values.get('topic'), 'Two');
  assert.equal(Modal.latest.closed, true);
  assert.match(Notice.messages.at(-1), /clipping complete/);
});

test('closing required fields retains destination and reports incomplete without a status property', async () => {
  const f = fixture({ required: true });
  f.commands[0].callback();
  await settle();
  Modal.latest.close();
  await settle();
  assert.equal(f.files.size, 2);
  assert.match(Notice.messages.at(-1), /clipping incomplete/);
  assert.ok([...f.files.values()].every((file) => !file.content.includes('incomplete:')));
});

test('a failed field write is not resubmitted and already saved values remain', async () => {
  const f = fixture({ required: true });
  let writes = 0;
  f.token.api.setValue = async (_path, name, value) => {
    writes++;
    f.values.set(name, value);
    throw new Error('Disconnected after write');
  };
  f.commands[0].callback();
  await settle();
  const row = Setting.rows.find((row) => row.name === 'topic');
  row.change('1');
  await row.buttons[0].click();
  await row.buttons[0].click();
  assert.equal(writes, 1);
  assert.equal(f.values.get('topic'), 'One');
  Modal.latest.close();
  await settle();
  assert.equal(f.files.size, 2);
});

test('Fileclass configuration changes and deleted identities are rejected', async () => {
  const f = fixture();
  const provider = await clippingFileclass(f.plugin.app, f.get, 'clipping', f.controller.signal);
  f.token.settings.fileClassAlias = 'changed';
  assert.throws(provider.check, /configuration changed/);
  f.token.settings.fileClassAlias = 'kind';
  f.files.delete(f.source.path);
  await assert.rejects(provider.verify(f.source), /deleted or replaced/);
});

test('unload closes completion and keeps the note; no capture starts after abort', async () => {
  const f = fixture({ required: true });
  f.commands[0].callback();
  await settle();
  f.controller.abort();
  await settle();
  assert.equal(Modal.latest.closed, true);
  assert.equal(f.files.size, 2);
  f.commands[0].callback();
  await settle();
  assert.equal(f.files.size, 2);
});

test('unavailable schemas and conflicting binding aliases fail without source or destination writes', async () => {
  for (const fault of ['missing', 'conflict']) {
    const f = fixture();
    if (fault === 'missing') f.token.api.getSchema = async () => null;
    else f.token.settings.fileClassAlias = 'origin';
    f.commands[0].callback();
    await settle();
    assert.equal(f.files.size, 1);
    assert.equal(f.source.content, 'Before **rich words** after.\n');
  }
});

test('an empty effective-field cache cannot falsely report complete creation', async () => {
  const f = fixture({ required: true });
  f.token.api.getFields = async () => [];
  f.commands[0].callback();
  await settle();
  assert.equal(f.files.size, 2);
  assert.match(Notice.messages.at(-1), /uncertain.*effective fields are not ready/);
});

test('late mover relocation keeps saved content but cannot report completion with a broken origin', async () => {
  const f = fixture();
  const create = f.plugin.app.vault.create;
  f.plugin.app.vault.create = async (path, content) => {
    const file = await create(path, content);
    f.files.delete(path);
    file.path = 'Moved/Clipping.md';
    f.files.set(file.path, file);
    f.plugin.app.metadataCache.getFirstLinkpathDest = () => null;
    return file;
  };
  f.commands[0].callback();
  await settle();
  assert.equal(f.files.size, 2);
  assert.ok(f.files.has('Moved/Clipping.md'));
  assert.match(Notice.messages.at(-1), /uncertain.*origin no longer resolves/);
});

test('a changed field definition is rejected before the name-only setter runs', async () => {
  const f = fixture({ required: true });
  let writes = 0;
  f.token.api.setValue = async () => {
    writes++;
    return { ok: true };
  };
  f.commands[0].callback();
  await settle();
  const row = Setting.rows.find((row) => row.name === 'topic');
  row.change('1');
  f.schema.fields[1] = { ...f.schema.fields[1], type: 'Input' };
  await row.buttons[0].click();
  assert.equal(writes, 0);
  Modal.latest.close();
  await settle();
  assert.equal(f.files.size, 2);
});
