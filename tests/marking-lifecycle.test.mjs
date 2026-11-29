import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { collectPreviewClipping } from '../src/marking/preview-selection.ts';
import { HighlightCache } from '../src/marking/highlights/cache.ts';
import { HighlightScheduler } from '../src/marking/highlights/scheduler.ts';
import { projectClippingText } from '../src/marking/selection.ts';

const settle = () => new Promise((resolve) => setImmediate(resolve));

function preview() {
  const dom = new JSDOM(
    '<main><p>First <strong>bold words</strong>.</p><p>Last <code>code</code> rest.</p></main>',
  );
  const root = dom.window.document.querySelector('main');
  const snapshot = 'First **bold words**.\n\nLast `code` rest.\n';
  const sections = [...root.children].map((element, at) => ({
    element,
    context: {
      sourcePath: 'Source.md',
      docId: 'native-document',
      getSectionInfo: () => ({ text: snapshot, lineStart: at * 2, lineEnd: at * 2 }),
    },
  }));
  const range = dom.window.document.createRange();
  range.setStart(root.querySelector('strong').firstChild, 0);
  range.setEnd(root.querySelector('code').firstChild, 4);
  dom.window.getSelection().addRange(range);
  return { dom, root, snapshot, sections };
}

test('DOM collection preserves partial multi-paragraph bounds and does not mutate selection or DOM', () => {
  const f = preview();
  try {
    const before = f.root.innerHTML,
      selected = f.dom.window.getSelection().toString();
    const result = collectPreviewClipping(f.root, f.snapshot, 'Source.md', f.sections);
    assert.equal(result.markdown, '**bold words**.\n\nLast ` code `');
    assert.equal(result.text, 'bold words.\n\nLast code');
    assert.equal(result.paragraphFrom, 0);
    assert.equal(f.root.innerHTML, before);
    assert.equal(f.dom.window.getSelection().toString(), selected);
  } finally {
    f.dom.window.close();
  }
});

test('DOM collection rejects stale, foreign, disconnected and unsupported section provenance', () => {
  for (const fault of ['stale', 'foreign', 'document', 'detached', 'image']) {
    const f = preview();
    try {
      const last = f.sections[1];
      if (fault === 'stale')
        last.context.getSectionInfo = () => ({ text: 'old', lineStart: 2, lineEnd: 2 });
      if (fault === 'foreign') last.context.sourcePath = 'Foreign.md';
      if (fault === 'document') last.context.docId = 'other-native-document';
      if (fault === 'detached') f.sections.pop();
      if (fault === 'image') last.element.append(f.dom.window.document.createElement('img'));
      assert.throws(
        () => collectPreviewClipping(f.root, f.snapshot, 'Source.md', f.sections),
        undefined,
        fault,
      );
    } finally {
      f.dom.window.close();
    }
  }
});

test('inline projection maps entity and nested formatting offsets to the original source bytes', () => {
  const source = 'A **bold &amp; *nested*** and `code`.';
  const result = projectClippingText(source);
  assert.equal(result.text, 'A bold & nested and code.');
  const amp = result.text.indexOf('&');
  assert.equal(source.slice(result.starts[amp], result.ends[amp]), '&amp;');
  const nested = result.text.indexOf('nested');
  assert.equal(source.slice(result.starts[nested], result.ends[nested + 5]), 'nested');
  assert.throws(() => projectClippingText('A [[native link]]'), /unsupported/);
});

test('highlight snapshots deduplicate reads but reject a replacement identity, and clear starts a new revision', async () => {
  let file = { path: 'Source.md' },
    reads = 0,
    release;
  const cache = new HighlightCache(
    () => file,
    () => {
      reads++;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  );
  const pending = cache.snapshot(file.path);
  assert.equal(cache.snapshot(file.path), pending);
  assert.equal(reads, 1);
  file = { path: file.path };
  release('old bytes');
  await assert.rejects(pending, /identity changed/);
  cache.clear();
  const next = cache.snapshot(file.path);
  release('new bytes');
  assert.equal(await next, 'new bytes');
  assert.equal(reads, 2);
  cache.positionUpdated(file.path, 'bookmark bytes');
  assert.equal(await cache.snapshot(file.path), 'bookmark bytes');
});

test('scheduler serializes trailing work, rejects stale publication and stops pending retry timers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let revision = 0,
    publishes = 0,
    clears = 0,
    calls = 0,
    release;
  const scheduler = new HighlightScheduler({
    valid: () => true,
    revision: () => revision,
    clear: () => {
      clears++;
    },
    publish: () => {
      revision++;
      publishes++;
    },
    refresh: () => {
      calls++;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
    report: () => assert.fail('unexpected error'),
    recovered() {},
  });
  scheduler.request();
  assert.equal(clears, 1);
  assert.equal(publishes, 1);
  t.mock.timers.tick(100);
  assert.equal(calls, 1);
  await scheduler.refresh(); // queues one trailing refresh, never concurrent
  scheduler.request();
  assert.equal(publishes, 2);
  release(true);
  await settle();
  assert.equal(publishes, 2, 'stale refresh must not republish');
  assert.equal(calls, 2);
  scheduler.dispose();
  release(true);
  await settle();
  t.mock.timers.tick(2000);
  await settle();
  assert.equal(calls, 2);
  assert.equal(publishes, 2);
});

test('scheduler clears failed verification without poisoning a later refresh', async () => {
  let failing = true,
    clears = 0,
    publishes = 0,
    reports = 0;
  const scheduler = new HighlightScheduler({
    valid: () => true,
    revision: () => 0,
    clear: () => {
      clears++;
    },
    publish: () => {
      publishes++;
    },
    refresh: async () => {
      if (failing) throw new Error('unverified');
      return true;
    },
    report: () => {
      reports++;
    },
    recovered() {},
  });
  await scheduler.refresh();
  assert.equal(clears, 1);
  assert.equal(reports, 1);
  failing = false;
  await scheduler.refresh();
  assert.equal(publishes, 2);
  scheduler.dispose();
});
