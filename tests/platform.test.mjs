import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  splitFrontmatter,
  frontmatterProperties,
  tryFrontmatterProperties,
  createFrontmatter,
  reservedProperty,
} from '../src/platform/note/frontmatter.ts';
import { sanitizeNoteName, freeNotePath } from '../src/platform/note/filenames.ts';
import { articleIdentityUrl, normalizeHttpUrl, tryHttpUrl } from '../src/platform/urls.ts';
import { delay, withTimeout, SerialQueue, errorMessage } from '../src/platform/async.ts';
import {
  assertContentSize,
  assertBoundedTree,
  MAX_CONTENT_BYTES,
  MAX_DOM_DEPTH,
} from '../src/platform/limits.ts';
import { configuredNewNotePath, guardedNoteStore } from '../src/platform/note/guarded-store.ts';
import { lineOffset } from '../src/platform/note/offsets.ts';

test('frontmatter splits BOM/CRLF and preserves exact body bytes', () => {
  const bytes = '\uFEFF---\r\nkind: article\r\nurl: https://example.test\r\n---\r\n\r\nBody\r\n';
  const split = splitFrontmatter(bytes);
  assert.equal(split.prefix + split.body, bytes);
  assert.equal(split.body, '\r\nBody\r\n');
  assert.deepEqual(frontmatterProperties(bytes), { kind: 'article', url: 'https://example.test' });
  assert.equal(split.contentStart, split.prefix.length);
});

test('frontmatter supports missing and empty mappings but rejects malformed and duplicate metadata', () => {
  assert.deepEqual(frontmatterProperties('Body'), {});
  assert.deepEqual(frontmatterProperties('---\n---\nBody'), {});
  assert.deepEqual(frontmatterProperties('---\n\n---\n'), {});
  assert.deepEqual(frontmatterProperties('---\n# only a comment\n---\n'), {});
  assert.throws(() => frontmatterProperties('---\nurl: https://example.test'), /Unterminated YAML/);
  assert.equal(tryFrontmatterProperties('---\nurl: https://example.test'), null);
  for (const yaml of ['url: one\nurl: two', '[one, two]', 'hello', 'bad: [']) {
    const bytes = `---\n${yaml}\n---\nBody`;
    assert.throws(() => frontmatterProperties(bytes));
    assert.equal(tryFrontmatterProperties(bytes), null);
  }
  assert.equal(splitFrontmatter('body\n---\nx: 1\n---\n').exists, false);
  assert.deepEqual(frontmatterProperties(createFrontmatter({ kind: 'article', title: 'a: b' })), {
    kind: 'article',
    title: 'a: b',
  });
  assert.ok(reservedProperty('__proto__'));
  assert.equal(reservedProperty('title'), false);
});

test('source line offsets preserve CRLF and clamp beyond the last line', () => {
  const bytes = 'first\r\nsecond\r\nlast';
  assert.equal(lineOffset(bytes, 0), 0);
  assert.equal(lineOffset(bytes, 1), 7);
  assert.equal(lineOffset(bytes, 2), 15);
  assert.equal(lineOffset(bytes, 3), bytes.length);
  assert.equal(lineOffset('', 1), 0);
  assert.throws(() => lineOffset(bytes, -1), /Invalid source line/);
});

test('article identity ignores only fragments; publisher links retain anchors', () => {
  assert.equal(
    articleIdentityUrl(' HTTPS://EXAMPLE.test/a?q=1#part '),
    'https://example.test/a?q=1',
  );
  assert.equal(articleIdentityUrl('../b#x', 'https://example.test/a/'), 'https://example.test/b');
  assert.equal(normalizeHttpUrl('#part', 'https://example.test/a'), 'https://example.test/a#part');
  assert.notEqual(
    articleIdentityUrl('https://example.test/?q=1'),
    articleIdentityUrl('https://example.test/?q=2'),
  );
  for (const value of [
    'javascript:alert(1)',
    'file:///tmp/x',
    'https://user:pass@example.test',
    'not a URL',
  ]) {
    assert.equal(tryHttpUrl(value), null);
    assert.throws(() => articleIdentityUrl(value));
  }
});

test('portable filenames and candidate allocation never perform writes', () => {
  const options = { maxLength: 80, fallback: 'Note' };
  for (const name of ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'LPT9', 'CON.txt']) {
    assert.equal(sanitizeNoteName(name, options), `Note ${name}`);
  }
  assert.equal(sanitizeNoteName('.. ', options), 'Note');
  assert.equal(sanitizeNoteName('a/b: c', options), 'a-b- c');
  const occupied = new Set(['Note.md', 'Note 2.md']);
  assert.equal(
    freeNotePath(
      'Note',
      (name) => `${name}.md`,
      (path) => occupied.has(path),
    ),
    'Note 3.md',
  );
  assert.throws(
    () =>
      freeNotePath(
        'Note',
        (name) => name,
        () => true,
        2,
      ),
    /unoccupied/,
  );
});

test('configured new-note paths share root handling and reject a stale folder without writes', () => {
  for (const path of ['', '/', 'Notes', 'Notes/']) {
    const parent = { path },
      calls = [];
    const app = {
      fileManager: {
        getNewFileParent: (source, name) => {
          calls.push([source, name]);
          return parent;
        },
      },
      vault: { getAbstractFileByPath: () => parent },
    };
    assert.equal(
      configuredNewNotePath(app, 'Source.md', 'Person'),
      path.startsWith('Notes') ? 'Notes/Person.md' : 'Person.md',
    );
    assert.deepEqual(calls, [['Source.md', 'Person.md']]);
    app.vault.getAbstractFileByPath = () => ({ path });
    assert.throws(
      () => configuredNewNotePath(app, 'Source.md', 'Person'),
      /new-note folder is unavailable/,
    );
  }
});

test('timeouts bound waiting without repeating the operation, and delays honor aborts', async () => {
  let finish;
  let calls = 0;
  const operation = new Promise((resolve) => {
    calls++;
    finish = resolve;
  });
  await assert.rejects(withTimeout(operation, 1, 'deadline'), /deadline/);
  finish('persisted later');
  assert.equal(await operation, 'persisted later');
  assert.equal(calls, 1);
  const controller = new AbortController();
  const waiting = delay(1000, controller.signal);
  controller.abort(new Error('stopped'));
  await assert.rejects(waiting, /stopped/);
  await assert.rejects(
    withTimeout(Promise.resolve('too late'), 100, 'deadline', controller.signal),
    /stopped/,
  );
  assert.equal(await withTimeout(Promise.resolve('ok'), 1000, 'deadline'), 'ok');
  assert.equal(errorMessage('message'), 'message');
});

test('serial queue keeps ordering and recovers after rejection', async () => {
  const queue = new SerialQueue();
  const order = [];
  const first = queue.run(async () => {
    order.push('first');
    throw new Error('failed');
  });
  const second = queue.run(async () => {
    order.push('second');
    return 2;
  });
  await assert.rejects(first, /failed/);
  assert.equal(await second, 2);
  await queue.drain();
  assert.deepEqual(order, ['first', 'second']);
});

test('resource bounds count UTF-8 bytes and template contents', () => {
  assert.throws(() => assertContentSize('é'.repeat(MAX_CONTENT_BYTES / 2 + 1), 'bytes'), /bytes/);
  const { document } = new JSDOM().window;
  const template = document.createElement('template');
  let node = template.content;
  for (let index = 0; index < MAX_DOM_DEPTH + 1; index++) {
    const child = document.createElement('div');
    node.appendChild(child);
    node = child;
  }
  assert.throws(() => assertBoundedTree(template, 'depth', { includeTemplates: true }), /depth/);
});

function storeFixture(policy = 'matching') {
  const file = { path: 'note.md', extension: 'md' };
  let current = 'before';
  let identity = file;
  const editors = [];
  let processing;
  const app = {
    vault: {
      getAbstractFileByPath: () => identity,
      read: async () => current,
      process: async (_file, update) => {
        processing?.();
        current = update(current);
        for (const editor of editors) if (editor.sync) editor.bytes = current;
      },
    },
    workspace: {
      iterateAllLeaves: (callback) => {
        for (const editor of editors)
          callback({
            view: {
              file,
              getViewType: () => 'markdown',
              getMode: () => 'source',
              editor: { getValue: () => editor.bytes },
            },
          });
      },
    },
  };
  return {
    file,
    editors,
    store: guardedNoteStore(app, file, { editorPolicy: policy }),
    bytes: () => current,
    replaceIdentity: () => {
      identity = { ...file };
    },
    duringProcess: (callback) => {
      processing = callback;
    },
    change: (value) => {
      current = value;
    },
  };
}

test('guarded store rejects byte races, replaced identities and divergent editors', async () => {
  const fixture = storeFixture();
  assert.equal(await fixture.store.read(), 'before');
  fixture.duringProcess(() => fixture.change('raced'));
  assert.equal(await fixture.store.replaceIfUnchanged('before', 'after'), false);
  assert.equal(fixture.bytes(), 'raced');
  fixture.replaceIdentity();
  await assert.rejects(fixture.store.read(), /unavailable/);
  const edited = storeFixture();
  edited.editors.push({ bytes: 'unsaved' });
  await assert.rejects(edited.store.read(), /unsaved/);
  assert.equal(await edited.store.replaceIfUnchanged('before', 'after'), false);
});

test('guarded store preserves matching/forbidden editor policies and never retries uncertain writes', async () => {
  const matching = storeFixture();
  matching.editors.push({ bytes: 'before', sync: true });
  assert.equal(await matching.store.replaceIfUnchanged('before', 'after'), true);
  assert.equal(await matching.store.read(), 'after');
  const forbidden = storeFixture('forbid');
  forbidden.editors.push({ bytes: 'before', sync: true });
  await assert.rejects(forbidden.store.read(), /source editor/);
  assert.equal(await forbidden.store.replaceIfUnchanged('before', 'after'), false);
  const uncertain = storeFixture();
  let calls = 0;
  uncertain.duringProcess(() => {
    calls++;
    uncertain.replaceIdentity();
  });
  assert.equal(await uncertain.store.replaceIfUnchanged('before', 'after'), false);
  assert.equal(calls, 1);
});
