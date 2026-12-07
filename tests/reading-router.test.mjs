import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';

const { ReadingRouter, MarkdownView, drainPositionBeforeStop, guardedNoteStore } = await bundleTest(
  `
  export { ReadingRouter } from './src/reading/router.ts';
  export { drainPositionBeforeStop } from './src/reading/commands.ts';
  export { guardedNoteStore } from './src/platform/note/guarded-store.ts';
  export { MarkdownView } from 'obsidian';
`,
  { obsidian: 'export class MarkdownView {} export class Notice {}' },
);

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

function fixture({
  explain = async () => ({ fileClasses: ['article'] }),
  focused = false,
  positionShow = () => {},
  watchRoute,
  source = 'Saved source bytes.',
  saved = 'Saved source bytes.',
} = {}) {
  const lifetime = new AbortController();
  const file = { path: 'article.md', extension: 'md' };
  const calls = { show: [], remove: [], position: [], modes: [], disposed: 0 };
  let mode = 'source';
  const view = Object.assign(new MarkdownView(), {
    file,
    getMode: () => mode,
    getViewType: () => 'markdown',
    editor: { hasFocus: () => focused, getValue: () => source },
  });
  const leaf = {
    view,
    getViewState: () => ({ type: 'markdown', state: { file: file.path, mode } }),
    async setViewState(state) {
      calls.modes.push(state.state.mode);
      mode = state.state.mode;
    },
  };
  view.leaf = leaf;
  const events = new Map();
  const metadataEvents = new Map();
  const workspace = {
    activeLeaf: leaf,
    getLeavesOfType: () => [leaf],
    getActiveFile: () => workspace.activeLeaf?.view.file ?? null,
    iterateAllLeaves: (callback) => callback(leaf),
    on: (name, callback) => {
      events.set(name, callback);
      return {};
    },
    onLayoutReady() {},
  };
  const fileclass = {
    settings: { classFilesPath: 'Classes', fileClassAlias: 'kind' },
    api: { version: '1.1', explain },
  };
  const app = {
    workspace,
    vault: {
      getAbstractFileByPath: (path) => (path === file.path ? file : null),
      read: async () => saved,
    },
    metadataCache: {
      on: (name, callback) => {
        metadataEvents.set(name, callback);
        return {};
      },
    },
  };
  const router = new ReadingRouter(
    app,
    () => fileclass,
    () => 'article',
    lifetime.signal,
    {
      show: (...args) => calls.show.push(args),
      remove: (target) => calls.remove.push(target),
      dispose: () => {
        calls.disposed++;
      },
    },
    {
      reconcile() {},
      show: (...args) => {
        calls.position.push(args);
        return positionShow(...args);
      },
    },
    watchRoute,
  );
  return {
    router,
    file,
    leaf,
    view,
    workspace,
    lifetime,
    calls,
    events,
    metadataEvents,
    fileclass,
    app,
  };
}

test('confirmed articles route to preview, and an explicit Markdown choice survives later routing', async () => {
  const f = fixture();
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, ['preview']);
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  assert.equal(f.calls.position.length, 1);
  await f.router.openAsMarkdown(f.view);
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, ['preview', 'source']);
  assert.equal(f.view.getMode(), 'source');
  f.lifetime.abort();
  f.router.dispose();
});

test('YouTube handoff runs before prose controls and preserves explicit Markdown escape', async () => {
  const routed = [];
  const f = fixture({
    watchRoute: async (leaf, file, current) => {
      assert.equal(current(), true);
      routed.push(file.path);
      return true;
    },
  });
  await f.router.route(f.file);
  assert.deepEqual(routed, ['article.md']);
  assert.deepEqual(f.calls.show, []);
  assert.deepEqual(f.calls.position, []);
  await f.router.openMarkdownFile(f.file, f.leaf);
  await f.router.route(f.file);
  assert.deepEqual(routed, ['article.md']);
  assert.equal(f.view.getMode(), 'source');
  f.lifetime.abort();
  f.router.dispose();
});

test('registered native link open hands a confirmed article to Watch despite clean source autofocus', async () => {
  const routed = [];
  const f = fixture({
    focused: true,
    watchRoute: async (leaf, file, current) => {
      assert.equal(current(), true);
      routed.push(file);
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    assert.deepEqual(routed, [f.file]);
    assert.deepEqual(f.calls.modes, []);
    assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('a normal native link to a previously seen article retries Watch without treating seen as an edit choice', async () => {
  const routed = [];
  const f = fixture({
    focused: true,
    watchRoute: async (_leaf, file) => {
      routed.push(file);
      return true;
    },
  });
  try {
    await f.router.route(f.file);
    assert.equal(f.router.hasSeen(f.leaf, f.file), true);
    assert.deepEqual(routed, []);
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    assert.deepEqual(routed, [f.file]);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('explicit Markdown own file-open and refreshes stay source, but a later normal native link enters Watch', async () => {
  const routed = [];
  const f = fixture({
    focused: true,
    watchRoute: async (_leaf, file) => {
      routed.push(file);
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    const transition = f.leaf.setViewState;
    f.leaf.setViewState = async (state) => {
      await transition(state);
      f.events.get('file-open')(f.file);
      f.events.get('layout-change')();
    };
    await f.router.openMarkdownFile(f.file, f.leaf);
    await settle();
    f.metadataEvents.get('changed')(f.file);
    f.events.get('layout-change')();
    await settle();
    assert.deepEqual(routed, []);
    assert.equal(f.view.getMode(), 'source');
    f.events.get('file-open')(f.file);
    await settle();
    assert.deepEqual(routed, [f.file]);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('Watch escape owns its delayed native file-open after setViewState resolves, then releases the next link', async () => {
  let handoffs = 0;
  const f = fixture({
    focused: true,
    watchRoute: async (leaf, file) => {
      handoffs++;
      leaf.view = { file, watch: true };
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.leaf.view = { file: f.file, watch: true };
    const transition = f.leaf.setViewState;
    f.leaf.setViewState = async (state) => {
      await transition(state);
      f.leaf.view = f.view;
      // Native file-open is deliberately NOT emitted by the setViewState promise.
    };
    await f.router.openMarkdownFile(f.file, f.leaf);
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    await settle();
    assert.equal(f.leaf.view, f.view);
    assert.equal(f.view.getMode(), 'source');
    assert.equal(handoffs, 0);
    f.events.get('file-open')(f.file);
    await settle();
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    await settle();
    assert.equal(handoffs, 0, 'the delayed own native open must not return to Watch');
    assert.equal(f.leaf.view, f.view);
    assert.equal(f.view.getMode(), 'source');
    f.events.get('file-open')(f.file);
    await settle();
    assert.equal(handoffs, 1, 'the next external native link must not be swallowed');
    assert.equal(f.leaf.view.watch, true);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('same-file Markdown mode choices with no own file-open cannot swallow the next external link', async () => {
  for (const escape of ['openAsMarkdown', 'openMarkdownFile']) {
    let enabled = false,
      handoffs = 0;
    const f = fixture({
      watchRoute: async (leaf, file) => {
        if (!enabled) return false;
        handoffs++;
        leaf.view = { file, watch: true };
        return true;
      },
    });
    try {
      await f.router.route(f.file);
      f.router.register({ registerEvent() {} }, () => {});
      if (escape === 'openAsMarkdown') await f.router.openAsMarkdown(f.view);
      else await f.router.openMarkdownFile(f.file, f.leaf);
      assert.equal(f.view.getMode(), 'source');
      enabled = true;
      f.events.get('layout-change')();
      f.metadataEvents.get('changed')(f.file);
      await settle();
      assert.equal(handoffs, 0);
      f.events.get('file-open')(f.file);
      await settle();
      assert.equal(handoffs, 1);
      assert.equal(f.leaf.view.watch, true);
    } finally {
      f.lifetime.abort();
      f.router.dispose();
    }
  }
});

test('native link handoff uses matching-editor byte guards, not focus as a dirty-editor bypass', async () => {
  for (const focused of [true, false]) {
    let attempts = 0,
      handoffs = 0;
    const f = fixture({
      focused,
      source: 'Unsaved exact bytes 👩‍💻 & entities.',
      watchRoute: async (_leaf, file, current) => {
        attempts++;
        await guardedNoteStore(f.app, file, {
          editorPolicy: 'matching',
          check: () => {
            if (!current()) throw new Error('The active note changed.');
          },
        }).read();
        handoffs++;
        return true;
      },
    });
    try {
      f.router.register({ registerEvent() {} }, () => {});
      const original = f.view.editor.getValue();
      f.events.get('file-open')(f.file);
      await settle();
      assert.equal(attempts, 1);
      assert.equal(handoffs, 0);
      assert.equal(f.view.editor.getValue(), original);
      assert.equal(await f.app.vault.read(f.file), 'Saved source bytes.');
      assert.deepEqual(f.calls.modes, []);
      f.events.get('layout-change')();
      f.metadataEvents.get('changed')(f.file);
      await settle();
      assert.equal(attempts, 1, 'a declined/uncertain native handoff must not replay on refresh');
      f.events.get('file-open')(f.file);
      await settle();
      assert.equal(attempts, 2, 'only a new native open authorizes another guarded attempt');
      assert.equal(handoffs, 0);
      assert.equal(f.view.editor.getValue(), original);
    } finally {
      f.lifetime.abort();
      f.router.dispose();
    }
  }
});

test('clean focused native links pass the actual matching-editor read boundary before Watch', async () => {
  let handoffs = 0;
  const f = fixture({
    focused: true,
    watchRoute: async (_leaf, file, current) => {
      const snapshot = await guardedNoteStore(f.app, file, {
        editorPolicy: 'matching',
        check: () => {
          if (!current()) throw new Error('The active note changed.');
        },
      }).read();
      assert.equal(snapshot, f.view.editor.getValue());
      handoffs++;
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    assert.equal(handoffs, 1);
    assert.deepEqual(f.calls.modes, []);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('layout and metadata refresh alone never override a focused native editor', async () => {
  let handoffs = 0;
  const f = fixture({
    focused: true,
    watchRoute: async () => {
      handoffs++;
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    await settle();
    assert.equal(handoffs, 0);
    assert.deepEqual(f.calls.modes, []);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('ordinary non-YouTube links and absent Watch callbacks preserve a seen native Source choice', async () => {
  for (const watchRoute of [undefined, async () => false]) {
    const f = fixture({ watchRoute });
    try {
      await f.router.route(f.file);
      await f.router.openAsMarkdown(f.view);
      const modes = [...f.calls.modes];
      f.router.register({ registerEvent() {} }, () => {});
      f.events.get('file-open')(f.file);
      await settle();
      assert.equal(f.view.getMode(), 'source');
      assert.deepEqual(f.calls.modes, modes);
    } finally {
      f.lifetime.abort();
      f.router.dispose();
    }
  }
});

test('overlapping layout membership checks retain one native-open intent but only the latest may hand off', async () => {
  const membership = deferred();
  let handoffs = 0;
  const f = fixture({
    focused: true,
    explain: () => membership.promise,
    watchRoute: async () => {
      handoffs++;
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    f.events.get('layout-change')();
    await settle();
    membership.resolve({ fileClasses: ['article'] });
    await settle();
    assert.equal(handoffs, 1);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('passive layout and metadata coalesce an owned native handoff during the actual guarded host read', async () => {
  for (const previouslySeen of [false, true]) {
    const read = deferred();
    let attempts = 0,
      transitions = 0,
      proof;
    const f = fixture({
      focused: true,
      watchRoute: async (leaf, file, current) => {
        attempts++;
        proof = current;
        await guardedNoteStore(f.app, file, {
          editorPolicy: 'matching',
          check: () => {
            if (!current()) throw new Error('The active note changed.');
          },
        }).read();
        await leaf.setViewState({ type: 'arbor-watch', state: { file: file.path } });
        return true;
      },
    });
    const readSaved = f.app.vault.read;
    f.app.vault.read = async (file) => {
      const saved = await readSaved(file);
      await read.promise;
      return saved;
    };
    const nativeTransition = f.leaf.setViewState;
    f.leaf.setViewState = async (state) => {
      if (state.type !== 'arbor-watch') return nativeTransition(state);
      transitions++;
      f.leaf.view = { file: f.file };
    };
    try {
      if (previouslySeen) await f.router.route(f.file);
      f.router.register({ registerEvent() {} }, () => {});
      f.events.get('file-open')(f.file);
      await settle();
      assert.equal(attempts, 1);
      assert.equal(transitions, 0);
      assert.equal(proof(), true);
      f.events.get('layout-change')();
      f.metadataEvents.get('changed')(f.file);
      await settle();
      assert.equal(
        proof(),
        true,
        'same-context passive refresh must not invalidate the guarded read',
      );
      assert.equal(attempts, 1);
      read.resolve();
      await settle();
      assert.equal(transitions, 1);
      f.events.get('layout-change')();
      f.metadataEvents.get('changed')(f.file);
      await settle();
      assert.equal(attempts, 1);
      assert.equal(transitions, 1);
    } finally {
      read.resolve();
      f.lifetime.abort();
      f.router.dispose();
    }
  }
});

test('an editor becoming dirty during a coalesced host read refuses once without losing bytes or retrying', async () => {
  const read = deferred();
  let attempts = 0,
    transitions = 0,
    refusal;
  const f = fixture({
    focused: true,
    watchRoute: async (_leaf, file, current) => {
      attempts++;
      await guardedNoteStore(f.app, file, {
        editorPolicy: 'matching',
        check: () => {
          if (!current()) throw new Error('The active note changed.');
        },
      })
        .read()
        .catch((error) => {
          refusal = error;
          throw error;
        });
      transitions++;
      return true;
    },
  });
  const readSaved = f.app.vault.read;
  f.app.vault.read = async (file) => {
    const saved = await readSaved(file);
    await read.promise;
    return saved;
  };
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    const dirty = 'Unsaved editor bytes during read 👩‍💻.';
    f.view.editor.getValue = () => dirty;
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    await settle();
    read.resolve();
    await settle();
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    await settle();
    assert.equal(attempts, 1);
    assert.equal(transitions, 0);
    assert.match(refusal.message, /unsaved source editor content/);
    assert.equal(f.view.editor.getValue(), dirty);
    assert.equal(await readSaved(f.file), 'Saved source bytes.');
    assert.deepEqual(f.calls.modes, []);
  } finally {
    read.resolve();
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('a newer native link replaces the owned handoff and old completion cannot cancel the newer read', async () => {
  const reads = [deferred(), deferred()];
  const proofs = [];
  let transitions = 0,
    readCount = 0;
  const f = fixture({
    focused: true,
    watchRoute: async (leaf, file, current) => {
      proofs.push(current);
      await guardedNoteStore(f.app, file, {
        editorPolicy: 'matching',
        check: () => {
          if (!current()) throw new Error('The active note changed.');
        },
      }).read();
      transitions++;
      leaf.view = { file };
      return true;
    },
  });
  const readSaved = f.app.vault.read;
  f.app.vault.read = async (file) => {
    const turn = readCount++;
    const saved = await readSaved(file);
    await reads[turn].promise;
    return saved;
  };
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    f.events.get('file-open')(f.file);
    await settle();
    assert.equal(proofs.length, 2);
    assert.equal(proofs[0](), false);
    assert.equal(proofs[1](), true);
    reads[0].resolve();
    await settle();
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    await settle();
    assert.equal(proofs.length, 2);
    assert.equal(proofs[1](), true);
    assert.equal(transitions, 0);
    reads[1].resolve();
    await settle();
    assert.equal(transitions, 1);
  } finally {
    reads.forEach((read) => read.resolve());
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('explicit Markdown escape cancels a native handoff already waiting on the guarded host read', async () => {
  const read = deferred();
  let transitions = 0,
    proof;
  const f = fixture({
    focused: true,
    watchRoute: async (_leaf, file, current) => {
      proof = current;
      await guardedNoteStore(f.app, file, {
        editorPolicy: 'matching',
        check: () => {
          if (!current()) throw new Error('The active note changed.');
        },
      }).read();
      transitions++;
      return true;
    },
  });
  const readSaved = f.app.vault.read;
  f.app.vault.read = async (file) => {
    const saved = await readSaved(file);
    await read.promise;
    return saved;
  };
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    await f.router.openMarkdownFile(f.file, f.leaf);
    assert.equal(proof(), false);
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    read.resolve();
    await settle();
    assert.equal(transitions, 0);
    assert.equal(f.view.getMode(), 'source');
    assert.deepEqual(f.calls.modes, ['source']);
  } finally {
    read.resolve();
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('explicit Markdown escape invalidates an older native-open membership request', async () => {
  const membership = deferred();
  let handoffs = 0;
  const f = fixture({
    focused: true,
    explain: () => membership.promise,
    watchRoute: async () => {
      handoffs++;
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    await f.router.openMarkdownFile(f.file, f.leaf);
    membership.resolve({ fileClasses: ['article'] });
    await settle();
    assert.equal(handoffs, 0);
    assert.equal(f.view.getMode(), 'source');
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('handoff current proof rejects changed Fileclass binding while an asynchronous host read is pending', async () => {
  const read = deferred();
  let currentProof,
    handoffs = 0;
  const f = fixture({
    focused: true,
    watchRoute: async (_leaf, _file, current) => {
      currentProof = current;
      await read.promise;
      if (current()) handoffs++;
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    assert.equal(currentProof(), true);
    f.fileclass.settings.fileClassAlias = 'changed-kind';
    assert.equal(currentProof(), false);
    f.events.get('layout-change')();
    f.metadataEvents.get('changed')(f.file);
    await settle();
    assert.equal(currentProof(), false);
    read.resolve();
    await settle();
    assert.equal(handoffs, 0);
    assert.deepEqual(f.calls.modes, []);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('native intent cannot survive a changed active leaf or replacement Markdown view', async () => {
  for (const change of ['leaf', 'view']) {
    const membership = deferred();
    let handoffs = 0;
    const f = fixture({
      focused: true,
      explain: () => membership.promise,
      watchRoute: async () => {
        handoffs++;
        return true;
      },
    });
    try {
      f.router.register({ registerEvent() {} }, () => {});
      f.events.get('file-open')(f.file);
      await settle();
      if (change === 'leaf') f.workspace.activeLeaf = { view: new MarkdownView() };
      else
        f.leaf.view = Object.assign(new MarkdownView(), {
          file: f.file,
          getMode: () => 'source',
          editor: { hasFocus: () => true },
        });
      f.events.get('active-leaf-change')();
      membership.resolve({ fileClasses: ['article'] });
      await settle();
      f.workspace.activeLeaf = f.leaf;
      f.leaf.view = f.view;
      f.events.get('layout-change')();
      await settle();
      assert.equal(handoffs, 0);
      assert.deepEqual(f.calls.modes, []);
    } finally {
      f.lifetime.abort();
      f.router.dispose();
    }
  }
});

test('registered native opens never hand unconfirmed membership to Watch and exhaust bounded retries', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let inspections = 0,
    handoffs = 0;
  const f = fixture({
    focused: true,
    explain: async () => {
      inspections++;
      return null;
    },
    watchRoute: async () => {
      handoffs++;
      return true;
    },
  });
  try {
    f.router.register({ registerEvent() {} }, () => {});
    f.events.get('file-open')(f.file);
    await settle();
    t.mock.timers.tick(250);
    await settle();
    t.mock.timers.tick(750);
    await settle();
    t.mock.timers.tick(5000);
    await settle();
    assert.equal(inspections, 3);
    assert.equal(handoffs, 0);
    assert.deepEqual(f.calls.modes, []);
    assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  } finally {
    f.lifetime.abort();
    f.router.dispose();
  }
});

test('focused source editing never invokes the Watch handoff', async () => {
  const f = fixture({
    focused: true,
    watchRoute: async () => {
      throw new Error('must not route');
    },
  });
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, []);
  f.lifetime.abort();
  f.router.dispose();
});

test('opening waits for reading-position setup before notifying extraction, even when routing overlaps', async () => {
  const positionReady = deferred();
  const f = fixture({ positionShow: () => positionReady.promise });
  const opened = [];
  f.router.register({ registerEvent() {} }, (file) => opened.push(file));
  f.events.get('file-open')(f.file);
  const overlapping = f.router.route(f.file);
  await settle();
  assert.deepEqual(opened, []);
  assert.equal(f.calls.position.length, 1);
  positionReady.resolve();
  await overlapping;
  await settle();
  assert.deepEqual(opened, [f.file]);
  f.lifetime.abort();
  f.router.dispose();
});

test('a focused source editor keeps source mode while receiving native controls', async () => {
  const f = fixture({ focused: true });
  await f.router.route(f.file);
  await f.router.route(f.file);
  assert.deepEqual(f.calls.modes, []);
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  assert.equal(f.calls.show.length, 2);
  f.lifetime.abort();
  f.router.dispose();
});

test('a stale membership result cannot route a file after the leaf changes', async () => {
  const membership = deferred();
  const f = fixture({ explain: () => membership.promise });
  const routing = f.router.route(f.file);
  await settle();
  f.workspace.activeLeaf = { view: new MarkdownView() };
  membership.resolve({ fileClasses: ['article'] });
  await routing;
  assert.deepEqual(f.calls.modes, []);
  assert.deepEqual(f.calls.show, []);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  f.lifetime.abort();
  f.router.dispose();
});

test('a newer routing request wins over an older membership result', async () => {
  const older = deferred();
  let inspections = 0;
  const f = fixture({
    explain: () =>
      ++inspections === 1 ? older.promise : Promise.resolve({ fileClasses: ['article'] }),
  });
  const first = f.router.route(f.file);
  await settle();
  await f.router.route(f.file);
  const before = f.calls.show.length;
  older.resolve({ fileClasses: ['article'] });
  await first;
  assert.equal(f.calls.show.length, before);
  assert.deepEqual(f.calls.modes, ['preview']);
  f.lifetime.abort();
  f.router.dispose();
});

test('new articles retry Fileclass recognition without guessing membership', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let inspections = 0;
  const f = fixture({
    explain: async () => ({ fileClasses: ++inspections === 1 ? [] : ['article'] }),
  });
  await f.router.route(f.file);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  assert.deepEqual(f.calls.modes, []);
  t.mock.timers.tick(250);
  await settle();
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  assert.deepEqual(f.calls.modes, ['preview']);
  f.lifetime.abort();
  f.router.dispose();
});

test('unknown membership retries only twice and leaves native Markdown untouched', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let inspections = 0;
  const f = fixture({
    explain: async () => {
      inspections++;
      throw new Error('Unavailable');
    },
  });
  await f.router.route(f.file);
  t.mock.timers.tick(250);
  await settle();
  t.mock.timers.tick(750);
  await settle();
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(inspections, 3);
  assert.deepEqual(f.calls.modes, []);
  assert.deepEqual(f.calls.show, []);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  f.lifetime.abort();
  f.router.dispose();
});

test('a recognition retry cannot route after the active leaf changes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let inspections = 0;
  const f = fixture({
    explain: async () => {
      inspections++;
      return null;
    },
  });
  await f.router.route(f.file);
  f.workspace.activeLeaf = { view: new MarkdownView() };
  t.mock.timers.tick(250);
  await settle();
  assert.equal(inspections, 1);
  assert.deepEqual(f.calls.modes, []);
  f.lifetime.abort();
  f.router.dispose();
});

test('a host mode transition that finishes in source is retried and confirmed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  const accept = f.leaf.setViewState;
  let transitions = 0;
  f.leaf.setViewState = async (state) => {
    if (++transitions > 1) await accept(state);
  };
  await f.router.route(f.file);
  assert.equal(f.router.hasSeen(f.leaf, f.file), false);
  t.mock.timers.tick(250);
  await settle();
  assert.equal(transitions, 2);
  assert.equal(f.router.hasSeen(f.leaf, f.file), true);
  f.lifetime.abort();
  f.router.dispose();
});

test('unload rejects pending membership and stops routing previously seen articles', async () => {
  const membership = deferred();
  const f = fixture({ explain: () => membership.promise });
  const routing = f.router.route(f.file);
  f.lifetime.abort();
  f.router.dispose();
  membership.resolve({ fileClasses: ['article'] });
  await routing;
  await f.router.route(f.file);
  assert.deepEqual(f.calls.show, []);
  assert.deepEqual(f.calls.modes, []);
  assert.equal(f.calls.disposed, 1);
});

test('routing after unload cannot recreate controls for an already seen article', async () => {
  const f = fixture();
  await f.router.route(f.file);
  const before = f.calls.show.length;
  f.lifetime.abort();
  f.router.dispose();
  await f.router.route(f.file);
  assert.equal(f.calls.show.length, before);
});

test('drain-before-stop disposes capture immediately but leaves the writer alive until writes settle', async () => {
  const lifetime = new AbortController();
  const drain = deferred();
  const calls = [];
  drainPositionBeforeStop(
    { dispose: () => calls.push('dispose') },
    {
      drain: () => {
        calls.push('drain');
        return drain.promise;
      },
    },
    lifetime,
  );
  assert.deepEqual(calls, ['dispose', 'drain']);
  assert.equal(lifetime.signal.aborted, false);
  drain.resolve();
  await settle();
  assert.equal(lifetime.signal.aborted, true);
});
