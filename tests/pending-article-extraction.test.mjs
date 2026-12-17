import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
const window = new JSDOM('', { url: 'https://example.org/' }).window;
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
const { PendingArticleExtractor } = await import('../src/capture/pending.ts');
const initial =
  '---\nkind: article\nurl: https://example.org/article\nreading: later\nextraction: pending\ncustom: keep\n---\n';
const html = {
  status: 200,
  headers: { 'content-type': 'text/html' },
  text:
    '<title>Extracted article</title><article><h1>Extracted article</h1><p>' +
    'A useful passage about reading and preserving personal notes. '.repeat(10) +
    '</p></article>',
};
function fixture() {
  const file = { path: 'Saved.md', extension: 'md', content: initial };
  const files = new Map([[file.path, file]]);
  const controller = new AbortController();
  const state = {
    requests: 0,
    writes: 0,
    online: true,
    leaves: [],
    get: async () => html,
    beforeProcess: null,
  };
  const app = {
    workspace: { iterateAllLeaves: (fn) => state.leaves.forEach(fn) },
    vault: {
      getAbstractFileByPath: (path) => files.get(path),
      read: async (f) => f.content,
      process: async (f, update) => {
        state.beforeProcess?.();
        f.content = update(f.content);
        state.writes++;
        for (const { view } of state.leaves)
          if (view.file === f && view.editor) view.editor.value = f.content;
        return f.content;
      },
    },
  };
  const token = {
    settings: { classFilesPath: 'Classes/', fileClassAlias: 'kind' },
    api: {
      version: '1.1',
      listFileClasses: async () => [],
      getSchema: async () => ({}),
      explain: async () => ({ fileClasses: ['article'] }),
    },
  };
  const dependencies = {
    app,
    getFileclass: () => token,
    articleClass: () => 'article',
    signal: controller.signal,
    online: () => state.online,
    get: async (...args) => {
      state.requests++;
      return state.get(...args);
    },
  };
  const extractor = new PendingArticleExtractor(dependencies);
  return { file, files, state, controller, token, dependencies, extractor };
}

test('new-import extraction persists the page title and preserves other YAML bytes and provenance', async () => {
  const f = fixture();
  f.file.content =
    initial.replace(
      'custom: keep',
      'custom: keep\nfeed: "[[Feeds/News]]"\ntitle: "Feed teaser" # Keep title comment\npublished: 2026-11-27',
    ) + 'Original feed summary.\n';
  const snapshot = f.file.content;
  assert.equal((await f.extractor.run(f.file, snapshot)).outcome, 'complete');
  assert.match(f.file.content, /title: "Extracted article" # Keep title comment/);
  assert.match(
    f.file.content,
    /feed: "\[\[Feeds\/News\]\]"\npublished: 2026-11-27|published: 2026-11-27/,
  );
  assert.match(f.file.content, /custom: keep\n/);
  assert.match(f.file.content, /reading: later\n/);
  assert.doesNotMatch(f.file.content, /Original feed summary/);
});

test('opening can finish extraction before the import batch reaches the article without a false conflict', async () => {
  const f = fixture();
  const snapshot = f.file.content;
  assert.equal((await f.extractor.run(f.file)).outcome, 'complete');
  const saved = f.file.content;
  const writes = f.state.writes;
  assert.equal((await f.extractor.run(f.file, snapshot)).outcome, 'skipped');
  assert.equal(f.state.requests, 1);
  assert.equal(f.state.writes, writes);
  assert.equal(f.file.content, saved);
});

test('an imported snapshot changed before processing causes no request or write', async () => {
  const f = fixture();
  const snapshot = f.file.content;
  f.file.content += 'User writing while the import batch was queued.\n';
  const before = f.file.content;
  assert.equal((await f.extractor.run(f.file, snapshot)).outcome, 'conflict');
  assert.equal(f.file.content, before);
  assert.equal(f.state.requests, 0);
  assert.equal(f.state.writes, 0);
});

test('YouTube saves and explicit re-extraction never invoke prose extraction or mark the video failed', async () => {
  for (const url of [
    'https://m.youtube.com/watch?v=dQw4w9WgXc',
    'https://youtu.be/dQw4w9WgXc',
    'https://www.youtube.com/playlist?list=PL-example',
  ]) {
    const f = fixture();
    f.file.content = initial.replace('https://example.org/article', url);
    const saved = f.file.content;
    assert.equal((await f.extractor.run(f.file)).outcome, 'skipped');
    assert.equal((await f.extractor.refresh(f.file, async () => true)).outcome, 'skipped');
    assert.equal(f.state.requests, 0);
    assert.equal(f.file.content, saved);
  }
});

test('extracts a native source-link placeholder but preserves any additional writing', async () => {
  const f = fixture();
  f.file.content = initial + '[Shared article](https://example.org/article)';
  assert.equal((await f.extractor.run(f.file)).outcome, 'complete');
  assert.doesNotMatch(f.file.content, /\[Shared article\]/);
  assert.match(f.file.content, /A useful passage/);
  for (const body of [
    '[Shared article](https://example.org/other)',
    '[Shared article](https://example.org/article)\nMy writing',
  ]) {
    const guarded = fixture();
    guarded.file.content = initial + body;
    const before = guarded.file.content;
    assert.equal((await guarded.extractor.run(guarded.file)).outcome, 'conflict');
    assert.equal(guarded.file.content, before);
    assert.equal(guarded.state.requests, 0);
  }
});

test('ordinary pending extraction never replaces an existing title with the page title', async () => {
  const f = fixture();
  f.file.content = initial.replace('custom: keep', 'custom: keep\ntitle: User title');
  assert.equal((await f.extractor.run(f.file)).outcome, 'complete');
  assert.match(f.file.content, /title: User title/);
});

test('offline and restricted new imports retain the feed title and text', async () => {
  for (const offline of [true, false]) {
    const f = fixture();
    f.file.content =
      initial.replace('custom: keep', 'custom: keep\nfeed: "[[News]]"\ntitle: Feed title') +
      'Original feed summary.\n';
    const snapshot = f.file.content;
    f.state.online = !offline;
    f.state.get = async () => ({ ...html, status: 403 });
    const result = await f.extractor.run(f.file, snapshot);
    assert.equal(result.outcome, offline ? 'deferred' : 'failed');
    assert.equal(
      f.file.content,
      offline ? snapshot : snapshot.replace('extraction: pending', 'extraction: failed'),
    );
  }
});

test('a generic hostname page title does not replace the imported feed title', async () => {
  const f = fixture();
  f.file.content = initial.replace(
    'custom: keep',
    'custom: keep\nfeed: "[[News]]"\ntitle: Feed title',
  );
  f.state.get = async () => ({
    ...html,
    text: html.text.replaceAll('Extracted article', 'example.org'),
  });
  assert.equal((await f.extractor.run(f.file, f.file.content)).outcome, 'complete');
  assert.match(f.file.content, /title: Feed title/);
});

test('extracts an existing pending placeholder in place, preserving metadata and sharing concurrent triggers', async () => {
  const f = fixture();
  let release;
  f.state.get = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const first = f.extractor.run(f.file),
    second = f.extractor.run(f.file);
  assert.equal(first, second);
  while (!release) await new Promise((resolve) => setImmediate(resolve));
  release(html);
  assert.equal((await first).outcome, 'complete');
  assert.equal(f.state.requests, 1);
  assert.equal(f.files.size, 1);
  assert.match(f.file.content, /extraction: complete/);
  assert.match(f.file.content, /reading: later\n/);
  assert.match(f.file.content, /custom: keep/);
  assert.match(f.file.content, /useful passage/);
  assert.equal((await f.extractor.run(f.file)).outcome, 'skipped');
  assert.equal(f.state.requests, 1);
});

test('opening a pending feed article replaces its summary in place and preserves its feed link', async () => {
  const f = fixture();
  f.file.content =
    initial.replace('custom: keep', 'custom: keep\nfeed: "[[Subscriptions/News.md]]"') +
    '\nFeed-provided summary.\n';
  const result = await f.extractor.run(f.file);
  assert.equal(result.outcome, 'complete');
  assert.match(f.file.content, /extraction: complete/);
  assert.match(f.file.content, /feed: "\[\[Subscriptions\/News\.md\]\]"/);
  assert.match(f.file.content, /custom: keep/);
  assert.match(f.file.content, /useful passage/);
  assert.doesNotMatch(f.file.content, /Feed-provided summary/);
  assert.equal(f.files.size, 1);
});

test('feed extraction failure preserves the summary and does not automatically retry a failed article', async () => {
  const f = fixture();
  const summary = '\nFeed-provided summary worth keeping.\n';
  f.file.content = initial.replace('custom: keep', 'custom: keep\nfeed: "[[News.md]]"') + summary;
  f.state.get = async () => ({ ...html, status: 403 });
  assert.equal((await f.extractor.run(f.file)).outcome, 'failed');
  assert.equal(
    f.file.content,
    initial
      .replace('custom: keep', 'custom: keep\nfeed: "[[News.md]]"')
      .replace('extraction: pending', 'extraction: failed') + summary,
  );
  assert.equal((await f.extractor.run(f.file)).outcome, 'skipped');
  assert.equal(f.state.requests, 1);
});

test('changes made while fetching a feed article prevent replacing either body or status', async () => {
  const f = fixture();
  f.file.content =
    initial.replace('custom: keep', 'custom: keep\nfeed: "[[News.md]]"') + '\nFeed summary.\n';
  f.state.get = async () => {
    f.file.content += '\nAdded while fetching.\n';
    return html;
  };
  assert.equal((await f.extractor.run(f.file)).outcome, 'conflict');
  assert.match(f.file.content, /Feed summary/);
  assert.match(f.file.content, /Added while fetching/);
  assert.match(f.file.content, /extraction: pending/);
  assert.doesNotMatch(f.file.content, /useful passage/);
});

test('a plaintext feed path does not authorize replacing a populated article', async () => {
  const f = fixture();
  f.file.content =
    initial.replace('custom: keep', 'custom: keep\nfeed: News.md') + '\nFeed summary.\n';
  const before = f.file.content;
  assert.equal((await f.extractor.run(f.file)).outcome, 'conflict');
  assert.equal(f.state.requests, 0);
  assert.equal(f.file.content, before);
});

test('offline and transport failures retain pending status and can be retried explicitly', async () => {
  const f = fixture();
  f.state.online = false;
  assert.equal((await f.extractor.run(f.file)).outcome, 'deferred');
  assert.equal(f.state.requests, 0);
  f.state.online = true;
  f.state.get = async () => {
    throw Error('network unavailable');
  };
  assert.equal((await f.extractor.run(f.file)).outcome, 'deferred');
  assert.equal(f.file.content, initial);
  assert.equal(f.state.writes, 0);
  f.state.get = async () => html;
  assert.equal((await f.extractor.run(f.file)).outcome, 'complete');
});

test('writing, completed notes, invalid URLs, and wrong Fileclass membership cannot authorize retrieval', async () => {
  for (const change of [
    (s) => s + '\nPersonal writing',
    (s) => s.replace('pending', 'complete'),
    (s) => s.replace('https://example.org/article', 'file:///private'),
  ]) {
    const f = fixture();
    f.file.content = change(initial);
    assert.notEqual((await f.extractor.run(f.file)).outcome, 'complete');
    assert.equal(f.state.requests, 0);
    assert.equal(f.state.writes, 0);
  }
  const f = fixture();
  f.token.api.explain = async () => ({ fileClasses: ['feed'] });
  f.file.content = initial.replace('kind: article', 'kind: feed');
  assert.equal((await f.extractor.run(f.file)).outcome, 'skipped');
  assert.equal(f.state.requests, 0);
});

test('edits, deletion, reclassification, or unload during retrieval prevent body and status writes', async () => {
  for (const mutate of [
    (f) => {
      f.file.content += '\nMy writing';
    },
    (f) => f.files.delete(f.file.path),
    (f) => {
      f.token.settings.fileClassAlias = 'changed';
    },
    (f) => {
      f.token.settings.classFilesPath = 'Different/';
    },
    (f) => {
      f.token.api.explain = async () => ({ fileClasses: ['feed'] });
    },
    (f) => f.controller.abort(),
  ]) {
    const f = fixture();
    f.state.get = async () => {
      mutate(f);
      return html;
    };
    assert.notEqual((await f.extractor.run(f.file)).outcome, 'complete');
    assert.equal(f.state.writes, 0);
  }
});

test('unchanged source editors are synchronised, while unsaved editor content blocks extraction', async () => {
  const f = fixture();
  const editor = {
    value: initial,
    getValue() {
      return this.value;
    },
  };
  f.state.leaves.push({
    view: { file: f.file, editor, getViewType: () => 'markdown', getMode: () => 'source' },
  });
  assert.equal((await f.extractor.run(f.file)).outcome, 'complete');
  assert.equal(editor.value, f.file.content);
  const other = fixture();
  editor.value = initial + '\nUnsaved writing';
  other.state.leaves.push({
    view: { file: other.file, editor, getViewType: () => 'markdown', getMode: () => 'source' },
  });
  assert.equal((await other.extractor.run(other.file)).outcome, 'conflict');
  assert.equal(other.state.requests, 0);
  assert.equal(other.file.content, initial);
});

test('editor changes inside the atomic callback are protected', async () => {
  const f = fixture();
  const editor = {
    value: initial,
    getValue() {
      return this.value;
    },
  };
  f.state.leaves.push({
    view: { file: f.file, editor, getViewType: () => 'markdown', getMode: () => 'source' },
  });
  f.state.beforeProcess = () => {
    editor.value += '\nTyped during extraction';
  };
  assert.equal((await f.extractor.run(f.file)).outcome, 'conflict');
  assert.equal(f.state.writes, 0);
  assert.equal(f.file.content, initial);
  assert.match(editor.value, /Typed during extraction/);
});

test('temporary Fileclass index invalidation is rechecked before the combined body/status save', async () => {
  const f = fixture();
  let missing = 0;
  f.state.get = async () => {
    missing = 2;
    return html;
  };
  f.token.api.explain = async () => (missing-- > 0 ? null : { fileClasses: ['article'] });
  assert.equal((await f.extractor.run(f.file)).outcome, 'complete');
  assert.equal(f.state.requests, 1);
  assert.match(f.file.content, /extraction: complete/);
});

test('a fresh extractor resumes pending text but does not re-fetch a result persisted before shutdown', async () => {
  for (const afterSave of [false, true]) {
    const f = fixture();
    const app = f.dependencies.app;
    const process = app.vault.process;
    if (afterSave) {
      app.vault.process = async (...args) => {
        await process(...args);
        f.controller.abort();
      };
    } else {
      f.state.get = async () => {
        f.controller.abort();
        return html;
      };
    }
    assert.notEqual((await f.extractor.run(f.file)).outcome, 'complete');
    if (afterSave) {
      assert.match(f.file.content, /extraction: complete/);
      assert.match(f.file.content, /useful passage/);
    } else assert.equal(f.file.content, initial);
    app.vault.process = process;
    f.state.get = async () => html;
    const reopened = new PendingArticleExtractor({
      ...f.dependencies,
      signal: new AbortController().signal,
    });
    assert.equal((await reopened.run(f.file)).outcome, afterSave ? 'skipped' : 'complete');
    assert.equal(f.state.requests, afterSave ? 1 : 2);
    assert.match(f.file.content, /extraction: complete/);
    assert.match(f.file.content, /useful passage/);
  }
});

test('HTTP failures become failed only on the unchanged pending note', async () => {
  const f = fixture();
  f.state.get = async () => ({ ...html, status: 403 });
  assert.equal((await f.extractor.run(f.file)).outcome, 'failed');
  assert.match(f.file.content, /extraction: failed/);
});

test('explicit confirmed refresh replaces existing completed text in one write, preserving properties', async () => {
  const f = fixture();
  f.file.content =
    initial.replace('pending', 'complete') + '\nExisting article and my inline links.\n';
  const inspected = f.file.content;
  assert.equal((await f.extractor.run(f.file)).outcome, 'skipped');
  let confirmations = 0;
  const result = await f.extractor.refresh(f.file, async (bytes) => {
    confirmations++;
    assert.equal(bytes, inspected);
    assert.equal(f.state.requests, 0);
    return true;
  });
  assert.equal(result.outcome, 'complete');
  assert.equal(confirmations, 1);
  assert.equal(f.state.writes, 1);
  assert.equal(f.state.requests, 1);
  assert.match(f.file.content, /reading: later\n/);
  assert.match(f.file.content, /custom: keep\n/);
  assert.match(f.file.content, /extraction: complete/);
  assert.match(f.file.content, /useful passage/);
  assert.doesNotMatch(f.file.content, /Existing article/);
});

test('declining refresh never fetches or writes', async () => {
  const f = fixture();
  f.file.content = initial.replace('pending', 'complete') + '\nKeep me.\n';
  const before = f.file.content;
  assert.equal((await f.extractor.refresh(f.file, async () => false)).outcome, 'skipped');
  assert.equal(f.state.requests, 0);
  assert.equal(f.state.writes, 0);
  assert.equal(f.file.content, before);
});

test('refresh failure preserves all existing bytes and status', async () => {
  for (const get of [
    async () => ({ ...html, status: 403 }),
    async () => ({ ...html, text: '<html><title>Blocked</title></html>' }),
    async () => {
      throw Error('offline transport');
    },
  ]) {
    const f = fixture();
    f.file.content = initial.replace('pending', 'complete') + '\nMy existing article.\n';
    const before = f.file.content;
    f.state.get = get;
    assert.notEqual((await f.extractor.refresh(f.file, async () => true)).outcome, 'complete');
    assert.equal(f.state.writes, 0);
    assert.equal(f.file.content, before);
  }
});

test('changes while confirming abort before retrieval; changes while fetching abort before replacement', async () => {
  for (const stage of ['confirm', 'fetch']) {
    const f = fixture();
    f.file.content = initial.replace('pending', 'complete') + '\nExisting text.\n';
    const edit = () => {
      f.file.content += '\nNew local or synced edit.\n';
    };
    if (stage === 'fetch')
      f.state.get = async () => {
        edit();
        return html;
      };
    const result = await f.extractor.refresh(f.file, async () => {
      if (stage === 'confirm') edit();
      return true;
    });
    assert.equal(result.outcome, 'conflict');
    assert.equal(f.state.requests, stage === 'confirm' ? 0 : 1);
    assert.equal(f.state.writes, 0);
    assert.match(f.file.content, /New local or synced edit/);
  }
});

test('refresh rejects active-article changes, deletion, configuration changes and unload during retrieval', async () => {
  for (const mutate of [
    (f) => {
      f.active = false;
    },
    (f) => f.files.delete(f.file.path),
    (f) => {
      f.token.settings.fileClassAlias = 'changed';
    },
    (f) => f.controller.abort(),
  ]) {
    const f = fixture();
    f.active = true;
    f.file.content = initial.replace('pending', 'complete') + '\nExisting text.\n';
    const before = f.file.content;
    f.state.get = async () => {
      mutate(f);
      return html;
    };
    assert.notEqual(
      (
        await f.extractor.refresh(
          f.file,
          async () => true,
          () => f.active,
        )
      ).outcome,
      'complete',
    );
    assert.equal(f.file.content, before);
    assert.equal(f.state.writes, 0);
  }
});

test('refresh shares the per-file job lock with automatic extraction and never opens duplicate confirmations', async () => {
  const f = fixture();
  f.file.content = initial.replace('pending', 'complete') + '\nExisting text.\n';
  let accept;
  const first = f.extractor.refresh(
    f.file,
    () =>
      new Promise((resolve) => {
        accept = resolve;
      }),
  );
  while (!accept) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.extractor.run(f.file), first);
  assert.equal(
    (
      await f.extractor.refresh(f.file, async () => {
        throw Error('duplicate dialog');
      })
    ).outcome,
    'skipped',
  );
  accept(true);
  assert.equal((await first).outcome, 'complete');
  assert.equal(f.state.requests, 1);
  assert.equal(f.state.writes, 1);
});

test('refresh repairs failed status or inserts missing status without changing unrelated YAML', async () => {
  for (const header of [
    initial.replace('pending', 'failed'),
    initial.replace('extraction: pending\n', ''),
    initial.replaceAll('\n', '\r\n'),
  ]) {
    const f = fixture();
    f.file.content = header + '\nExisting text.\n';
    assert.equal((await f.extractor.refresh(f.file, async () => true)).outcome, 'complete');
    assert.match(f.file.content, /extraction: complete/);
    assert.match(f.file.content, /custom: keep/);
    assert.equal(f.state.writes, 1);
  }
});

test('refresh refuses unsaved source-editor content before confirmation or retrieval', async () => {
  const f = fixture();
  f.file.content = initial.replace('pending', 'complete') + '\nExisting text.\n';
  const before = f.file.content;
  f.state.leaves.push({
    view: {
      file: f.file,
      getViewType: () => 'markdown',
      getMode: () => 'source',
      editor: { getValue: () => before + 'Unsaved' },
    },
  });
  assert.equal(
    (
      await f.extractor.refresh(f.file, async () => {
        throw Error('must not confirm');
      })
    ).outcome,
    'conflict',
  );
  assert.equal(f.state.requests, 0);
  assert.equal(f.state.writes, 0);
});
