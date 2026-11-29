import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { ReadingPositionSession } from '../src/reading/position-session.ts';

function fixture({ earlyInteraction = true, reveal = {} } = {}) {
  const dom = new JSDOM(
    '<main><div id="preview"><section style="overflow-y:auto"><p>A sufficiently distinctive saved passage with several words.</p></section></div></main>',
  );
  const doc = dom.window.document,
    root = doc.querySelector('#preview');
  const surface = (element) => {
    Object.defineProperties(element, {
      clientHeight: { value: 200 },
      scrollHeight: { value: 1000 },
    });
    element.getBoundingClientRect = () => ({ top: 0, bottom: 200, left: 0, right: 500 });
    element.scrollTo = ({ top }) => {
      element.scrollTop = top;
    };
    return element;
  };
  const viewport = surface(root.firstElementChild);
  dom.window.Range.prototype.getBoundingClientRect = () => ({
    top: 10,
    bottom: 30,
    left: 0,
    right: 400,
    height: 20,
    width: 400,
  });
  const file = { path: 'Article.md' },
    writes = [],
    errors = [];
  let valid = true;
  const view = {
    previewMode: { containerEl: root },
    containerEl: doc.querySelector('main'),
    getEphemeralState: () => reveal,
    getViewData: () => 'captured exact bytes',
  };
  const session = new ReadingPositionSession(
    view,
    file,
    {
      save: async (...args) => {
        writes.push(args);
      },
    },
    'A sufficiently distinctive',
    earlyInteraction,
    () => valid,
    (error) => errors.push(error),
  );
  return {
    dom,
    doc,
    root,
    viewport,
    view,
    session,
    file,
    writes,
    errors,
    surface,
    invalidate() {
      valid = false;
    },
    scroll(element = viewport) {
      element.dispatchEvent(new dom.window.Event('scroll'));
    },
    dispose() {
      session.stop();
      dom.window.close();
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('session stop drains already captured bytes exactly once even after its view becomes stale', async () => {
  const f = fixture();
  try {
    f.scroll();
    f.invalidate();
    f.session.stop();
    f.session.stop();
    f.session.flush();
    await settle();
    assert.equal(f.writes.length, 1);
    assert.deepEqual(f.writes[0], [
      f.file,
      'A sufficiently distinctive saved passage',
      'captured exact bytes',
    ]);
    f.scroll();
    f.session.flush();
    await settle();
    assert.equal(f.writes.length, 1);
  } finally {
    f.dispose();
  }
});

test('session never captures restoration/selection scrolls or newly invalid work', async () => {
  const f = fixture({ earlyInteraction: false, reveal: { subpath: '#^native-anchor' } });
  try {
    f.scroll();
    f.session.flush();
    assert.equal(f.writes.length, 0);
    f.view.containerEl.dispatchEvent(new f.dom.window.Event('wheel'));
    f.doc.getSelection().selectAllChildren(f.root.querySelector('p'));
    f.scroll();
    f.session.flush();
    assert.equal(f.writes.length, 0);
    f.doc.getSelection().removeAllRanges();
    f.invalidate();
    f.scroll();
    f.session.flush();
    await settle();
    assert.equal(f.writes.length, 0);
  } finally {
    f.dispose();
  }
});

test('session rebinds the native scroll surface after a render and removes the retired listener', async () => {
  const f = fixture();
  try {
    const next = f.surface(f.viewport.cloneNode(true));
    f.viewport.replaceWith(next);
    await settle();
    f.scroll();
    f.session.flush();
    assert.equal(f.writes.length, 0, 'detached surface cannot capture');
    f.scroll(next);
    f.session.flush();
    await settle();
    assert.equal(f.writes.length, 1);
    assert.deepEqual(f.errors, []);
  } finally {
    f.dispose();
  }
});
