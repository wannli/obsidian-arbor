import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bundleTest } from './support/bundle.mjs';

const { registerClippingHighlights } = await bundleTest(
  `export {registerClippingHighlights} from './src/marking/highlights/host.ts';`,
  {
    obsidian: `
    export {MarkdownView, Notice, parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
    export const editorInfoField = {};
    export class MarkdownRenderChild { register(clean) { this.clean = clean; } }
    export class SuggestModal {}
  `,
    configure(builder) {
      builder.onResolve({ filter: /clipping-highlight-editor\.ts$/ }, () => ({
        path: 'editor',
        namespace: 'invalidation-test',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'invalidation-test' }, () => ({
        contents: 'export const clippingEditorExtension = () => [];',
      }));
    },
  },
);
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
};
const wait = async () => {
  await new Promise((resolve) => setTimeout(resolve, 130));
  await settle();
};

function fixture() {
  const dom = new JSDOM('<main><p>Before <strong>rich words</strong> after.</p></main>');
  const root = dom.window.document.querySelector('main');
  const source = {
    path: 'Source.md',
    extension: 'md',
    content: 'Before **rich words** after. ^anchor\n',
  };
  const clipping = {
    path: 'Clip.md',
    extension: 'md',
    content: '---\nkind: clipping\norigin: "[[Source#^anchor]]"\n---\n\n> **rich words**\n',
  };
  const unrelated = { path: 'Other.md', extension: 'md', content: 'Unrelated prose.\n' };
  const files = new Map([source, clipping, unrelated].map((file) => [file.path, file]));
  const events = [],
    postprocessors = [];
  let membership = { fileClasses: ['other'] },
    reads = 0;
  const token = {
    settings: { fileClassAlias: 'kind', classFilesPath: 'Schemas' },
    api: {
      version: '1.1',
      getSchema: async () => ({ fields: [] }),
      listFileClasses: async () => [],
      listNotes: async () => [{ path: clipping.path }],
      explain: async (path) => {
        if (path === unrelated.path) {
          if (membership instanceof Error) throw membership;
          return typeof membership === 'function' ? membership() : membership;
        }
        return { fileClasses: [path === clipping.path ? 'clipping' : 'article'] };
      },
    },
  };
  const on = (type) => (name, callback) => {
    events.push({ type, name, callback });
    return {};
  };
  const app = {
    vault: {
      getFileByPath: (path) => files.get(path) ?? null,
      read: async (file) => {
        reads++;
        return file.content;
      },
      on: on('vault'),
    },
    metadataCache: { getFirstLinkpathDest: () => source, on: on('metadata') },
    workspace: { on: on('workspace'), onLayoutReady: (ready) => ready() },
  };
  const plugin = {
    app,
    registerEditorExtension() {},
    registerMarkdownPostProcessor: (process) => postprocessors.push(process),
    registerEvent() {},
    register() {},
    addCommand() {},
  };
  const controller = new AbortController();
  const host = registerClippingHighlights(
    plugin,
    () => token,
    () => 'clipping',
    controller.signal,
  );
  postprocessors[0](root, {
    sourcePath: source.path,
    getSectionInfo: () => ({ text: source.content, lineStart: 0, lineEnd: 0 }),
    addChild() {},
  });
  return {
    root,
    source,
    clipping,
    unrelated,
    files,
    token,
    controller,
    set membership(value) {
      membership = value;
    },
    get reads() {
      return reads;
    },
    mark: () => root.querySelector('.arbor-clipped'),
    event(type, name, file = unrelated) {
      events
        .filter((event) => event.type === type && event.name === name)
        .forEach((event) => event.callback(file));
    },
    dispose() {
      host.dispose();
      dom.window.close();
    },
  };
}

test('verified unrelated modifies preserve exact native marks and do not reread sources or clippings', async () => {
  const f = fixture();
  try {
    await wait();
    const mark = f.mark(),
      reads = f.reads;
    assert.ok(mark);
    f.unrelated.content = 'Changed unrelated prose.';
    f.event('vault', 'modify');
    f.event('metadata', 'changed');
    await settle();
    assert.equal(f.mark(), mark);
    assert.equal(f.reads, reads);
    f.event('metadata', 'resolved');
    await settle();
    assert.equal(f.mark(), mark, 'unchanged reverse index must not repaint');
  } finally {
    f.dispose();
  }
});

test('unknown, failed and newly-member unrelated-file verification fails closed', async () => {
  for (const membership of [
    undefined,
    {},
    { fileClasses: ['clipping'] },
    new Error('unavailable'),
  ]) {
    const f = fixture();
    try {
      await wait();
      assert.ok(f.mark());
      f.membership = membership;
      f.event('vault', 'modify');
      await settle();
      assert.equal(f.mark(), null, String(membership));
    } finally {
      f.dispose();
    }
  }
});

test('delete, rename, configuration change and source-body edits never use unrelated-edit retention', async () => {
  for (const fault of ['delete', 'rename', 'configuration', 'source']) {
    const f = fixture();
    try {
      await wait();
      assert.ok(f.mark());
      if (fault === 'configuration') f.token.settings.fileClassAlias = 'changed';
      if (fault === 'source') {
        f.source.content = f.source.content.replace('rich words', 'different');
        f.event('vault', 'modify', f.source);
      } else f.event('vault', fault === 'configuration' ? 'modify' : fault);
      await settle();
      assert.equal(f.mark(), null, fault);
    } finally {
      f.dispose();
    }
  }
});

test('class-files edits invalidate even when Fileclass explains schema definitions as nonmembers', async () => {
  for (const path of ['Schemas/clipping.md', 'Schemas/Nested/base.md']) {
    const f = fixture();
    try {
      f.files.delete(f.unrelated.path);
      f.unrelated.path = path;
      f.files.set(path, f.unrelated);
      f.membership = null;
      await wait();
      assert.ok(f.mark());
      f.event('vault', 'modify');
      assert.equal(f.mark(), null, 'schema edits must invalidate before any nonmember fast path');
    } finally {
      f.dispose();
    }
  }
});

test('late verification cannot retain a renamed/replaced file or republish after invalidation/unload', async () => {
  for (const fault of ['rename', 'replacement', 'delete-event', 'configuration', 'abort']) {
    const f = fixture();
    try {
      await wait();
      assert.ok(f.mark());
      let release;
      f.membership = () =>
        new Promise((resolve) => {
          release = resolve;
        });
      f.event('vault', 'modify');
      await settle();
      if (fault === 'rename') {
        f.files.delete(f.unrelated.path);
        f.unrelated.path = 'Moved.md';
        f.files.set(f.unrelated.path, f.unrelated);
      }
      if (fault === 'replacement') f.files.set(f.unrelated.path, { ...f.unrelated });
      if (fault === 'delete-event') f.event('vault', 'delete', f.clipping);
      if (fault === 'configuration') f.token.settings.classFilesPath = 'Elsewhere';
      if (fault === 'abort') f.controller.abort();
      release({ fileClasses: ['other'] });
      await settle();
      assert.equal(f.mark(), null, fault);
    } finally {
      f.dispose();
    }
  }
});
