import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture, TFile, MarkdownView, Notice, Menu } from './support/queue-host.mjs';
import { visibleText } from '../src/reading/visible-text.ts';
const host = new URL('./support/queue-host.mjs', import.meta.url).href;
const { QueueNavigation, revealQueue, registerStateCommands } = await bundleTest(
  "export {QueueNavigation} from './src/states/navigation.ts'; export {revealQueue, registerStateCommands} from './src/states/commands.ts';",
  { obsidian: `export * from '${host}';` },
);
const settle = () => new Promise((resolve) => setImmediate(resolve));
function fixture(deletePort, reextract) {
  Notice.messages.length = 0;
  const document = documentFixture(
    '<div id="content" tabindex="0"><div class="markdown-preview-view"><div class="markdown-preview-sizer"><div class="mod-header mod-ui"><div class="metadata-container"></div></div><p>Article prose only</p></div></div></div>',
  );
  const files = new Map(['a', 'b', 'c', 'new'].map((p) => [p, new TFile(p)]));
  const rows = ['a', 'b', 'c'].map((path) => ({ path, title: path, state: 'inbox' }));
  const log = [],
    commands = [];
  const contentEl = document.querySelector('#content');
  const view = Object.assign(new MarkdownView(), {
    file: files.get('a'),
    contentEl,
    containerEl: contentEl,
    mode: 'preview',
    getViewType: () => 'markdown',
    getMode() {
      return this.mode;
    },
    previewMode: { containerEl: contentEl.querySelector('.markdown-preview-view') },
    addAction(icon, title, action) {
      const button = document.createElement('button');
      button.setAttribute('aria-label', title);
      button.addEventListener('click', action);
      contentEl.append(button);
      return button;
    },
  });
  const leaf = {
    view,
    async openFile(file) {
      log.push(['open', file.path]);
      view.file = file;
    },
  };
  view.leaf = leaf;
  const app = {
    vault: { getAbstractFileByPath: (path) => files.get(path) },
    workspace: {
      activeLeaf: leaf,
      rootSplit: {},
      getLeavesOfType(type) {
        return type === 'markdown' ? [leaf] : [];
      },
      getMostRecentLeaf() {
        return leaf;
      },
      getLeaf() {
        log.push(['new-tab']);
        return leaf;
      },
      setActiveLeaf(target) {
        this.activeLeaf = target;
      },
      leftSplit: {
        collapse() {
          log.push(['collapse-left']);
        },
      },
      rightSplit: {
        collapse() {
          log.push(['collapse-right']);
        },
      },
    },
  };
  const queues = {
    async entries() {
      return rows.map((r) => ({ ...r }));
    },
    async list(state) {
      return (await this.entries()).filter((r) => r.state === state);
    },
    async move(path, target) {
      log.push(['move', path, target]);
      rows.find((r) => r.path === path).state = target;
      return { outcome: 'saved', path, state: target };
    },
  };
  const navigation = new QueueNavigation(
    app,
    queues,
    async () => {
      log.push(['flush']);
    },
    async (queue) => {
      log.push(['queue', queue]);
    },
    deletePort,
    reextract,
  );
  const plugin = {
    app,
    registerView() {},
    addCommand(c) {
      commands.push(c);
    },
  };
  const button = (label) =>
    [...contentEl.querySelectorAll('button')].find(
      (b) => b.textContent === label || b.getAttribute('aria-label') === label,
    );
  return {
    document,
    files,
    rows,
    log,
    view,
    leaf,
    app,
    queues,
    navigation,
    plugin,
    commands,
    contentEl,
    button,
    close: () => navigation.dispose(),
  };
}

test('confirmed native deletion may replace the active article with EmptyView before advancing', async () => {
  let f;
  f = fixture({
    async delete(path) {
      f.files.delete(path);
      f.rows.splice(
        f.rows.findIndex((row) => row.path === path),
        1,
      );
      f.leaf.view = { getViewType: () => 'empty' };
      return { outcome: 'deleted', path };
    },
  });
  const openFile = f.leaf.openFile.bind(f.leaf);
  f.leaf.openFile = async (file) => {
    f.leaf.view = f.view;
    await openFile(file);
  };
  await f.navigation.triage('delete');
  assert.equal(f.leaf.view, f.view);
  assert.equal(f.view.file, f.files.get('b'));
  f.close();
});

test('staging the same active leaf prevents native tab closure and restores it on blocked trash', async () => {
  for (const blocked of [false, true]) {
    let f;
    f = fixture({
      async delete(path, prepareTrash) {
        const check = await prepareTrash();
        assert.equal(f.leaf.view.getViewType(), 'empty');
        check();
        if (blocked) return { outcome: 'blocked', path, message: 'Native dispatch declined' };
        f.files.delete(path);
        f.rows.splice(
          f.rows.findIndex((row) => row.path === path),
          1,
        );
        return { outcome: 'deleted', path };
      },
    });
    f.leaf.setViewState = async () => {
      f.leaf.view = { getViewType: () => 'empty' };
    };
    const open = f.leaf.openFile.bind(f.leaf);
    f.leaf.openFile = async (file) => {
      f.leaf.view = f.view;
      await open(file);
    };
    await f.navigation.triage('delete');
    assert.equal(f.leaf.view, f.view);
    assert.equal(f.view.file, f.files.get(blocked ? 'a' : 'b'));
    f.close();
  }
});

test('queue opening and traversal explicitly request preview before focus can preserve source mode', async () => {
  const f = fixture(),
    requests = [];
  f.view.mode = 'source';
  const openFile = f.leaf.openFile.bind(f.leaf);
  f.leaf.openFile = async (file, options) => {
    requests.push(options);
    f.view.mode = options?.state?.mode ?? 'source';
    await openFile(file);
  };
  await f.navigation.open('inbox', f.rows, 'a');
  assert.equal(f.view.mode, 'preview');
  await f.navigation.navigate(1);
  assert.equal(f.view.file.path, 'b');
  assert.deepEqual(requests, [
    { state: { mode: 'preview' }, active: true },
    { state: { mode: 'preview' }, active: true },
  ]);
  f.close();
});

test('direct entry uses canonical fallback; triage flushes, confirms, and opens the next article', async () => {
  const f = fixture();
  await f.navigation.triage('later');
  assert.deepEqual(f.log, [['flush'], ['move', 'a', 'later'], ['open', 'b']]);
  await f.navigation.triage('done');
  assert.equal(f.view.file.path, 'c');
  await f.navigation.triage('done');
  assert.deepEqual(f.log.at(-1), ['queue', 'inbox']);
  assert.equal(f.view.file.path, 'c');
  f.close();
});

test('Later Done auto-advances; first Previous stays and final Next reveals current queue', async () => {
  const f = fixture();
  f.rows.forEach((r) => (r.state = 'later'));
  await f.navigation.navigate(-1);
  assert.equal(
    f.log.some((l) => l[0] === 'open' || l[0] === 'queue'),
    false,
  );
  await f.navigation.triage('done');
  assert.equal(f.view.file.path, 'b');
  await f.navigation.navigate(1);
  assert.equal(f.view.file.path, 'c');
  await f.navigation.navigate(1);
  assert.deepEqual(f.log.at(-1), ['queue', 'later']);
  f.close();
});

test('session ignores new arrivals and skips reclassified/deleted neighbours; new-tab modifier is intentional', async () => {
  const f = fixture();
  await f.navigation.open('inbox', [...f.rows], 'a', true);
  assert.ok(f.log.some((l) => l[0] === 'new-tab'));
  f.rows.splice(1, 0, { path: 'new', title: 'New', state: 'inbox' });
  f.rows.find((r) => r.path === 'b').state = 'later';
  await f.navigation.triage('later');
  assert.equal(f.view.file.path, 'c');
  assert.equal((await f.navigation.context()).paths.includes('new'), false);
  f.view.file = f.files.get('new'); // outside the session -> canonical fallback
  assert.deepEqual((await f.navigation.context()).paths, ['new', 'c']);
  f.close();
});

test('neighbours are revalidated after the write; removed candidate cannot strand the traversal', async () => {
  const f = fixture(),
    move = f.queues.move.bind(f.queues);
  f.queues.move = async (...args) => {
    const result = await move(...args);
    f.files.delete('b');
    return result;
  };
  await f.navigation.triage('done');
  assert.equal(f.view.file.path, 'c');
  f.close();
});

test('unconfirmed/error writes never advance or reveal the queue', async () => {
  for (const throws of [false, true]) {
    const f = fixture();
    f.queues.move = async () => {
      if (throws) throw new Error('Blocked');
      return { outcome: 'unconfirmed', message: 'Inspect note' };
    };
    await f.navigation.triage('done');
    assert.equal(f.view.file.path, 'a');
    assert.deepEqual(f.log, [['flush']]);
    assert.match(Notice.messages.at(-1), throws ? /Blocked/u : /Move not confirmed/u);
    f.close();
  }
});

test('state-changing actions serialize; switching article while awaiting flush cannot mutate or navigate', async () => {
  const f = fixture();
  let release;
  const navigation = new QueueNavigation(
    f.app,
    f.queues,
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    async () => {},
  );
  const job = navigation.triage('done');
  await settle();
  await navigation.triage('later'); // locked
  f.view.file = f.files.get('b');
  release();
  await job;
  assert.equal(f.rows[0].state, 'inbox');
  assert.deepEqual(f.log, []);
  navigation.dispose();
  f.close();
});

test('safe-delete capability is optional; blocked/protected-without-move stay, protected-with-move advances', async () => {
  const absent = fixture();
  await absent.navigation.triage('delete');
  assert.equal(absent.view.file.path, 'a');
  assert.match(Notice.messages.at(-1), /not available/u);
  absent.close();
  for (const result of [
    { outcome: 'blocked', message: 'Keep links' },
    { outcome: 'protected', message: 'Retained' },
    { outcome: 'protected', newState: 'later', message: 'Kept in Later' },
    { outcome: 'deleted' },
  ]) {
    const f = fixture({
      async delete() {
        return { path: 'a', ...result };
      },
    });
    await f.navigation.triage('delete');
    assert.equal(
      f.view.file.path,
      result.outcome === 'deleted' || result.newState === 'later' ? 'b' : 'a',
    );
    f.close();
  }
});

test('footer sits before backlinks and native trailing padding, survives replacement and supplies a single header menu', async () => {
  const f = fixture();
  const sizer = f.contentEl.querySelector('.markdown-preview-sizer');
  sizer.style.paddingBottom = '517px';
  const nativeFooter = f.document.createElement('div');
  nativeFooter.className = 'mod-footer mod-ui';
  nativeFooter.innerHTML = '<div class="embedded-backlinks"></div>';
  sizer.append(nativeFooter);
  await f.navigation.refresh();
  const footer = f.contentEl.querySelector('.arbor-queue-footer');
  assert.ok(footer);
  assert.equal(footer.dataset.articlePath, 'a');
  assert.equal(footer.parentElement.className, 'mod-footer mod-ui');
  assert.equal(footer.nextElementSibling.className, 'embedded-backlinks');
  assert.equal(sizer.style.paddingBottom, '517px');
  assert.equal(f.button('Inbox'), undefined);
  for (const [label, icon] of [
    ['Later', 'bookmark'],
    ['Done', 'archive'],
  ]) {
    const button = f.button(label);
    assert.equal(button.textContent, label);
    assert.equal(
      button.querySelector('.arbor-queue-action-label').getAttribute('aria-hidden'),
      'true',
    );
    assert.equal(button.querySelector('svg').dataset.icon, icon);
    assert.equal(button.getAttribute('aria-label'), label);
  }
  assert.equal(f.contentEl.querySelectorAll('[aria-label="Article queue actions"]').length, 1);
  assert.equal(f.button('Trash article (safe deletion unavailable)').disabled, true);
  assert.equal(visibleText(f.view.previewMode.containerEl).text, 'Article prose only');
  f.button('Article queue actions').click();
  assert.deepEqual(
    Menu.latest.items.map((i) => i.title),
    ['Later & next', 'Done & next', 'Next article', 'Previous article', 'Open queue'],
  );
  footer.remove();
  f.contentEl.querySelector('.arbor-queue-topbar').remove();
  sizer.replaceWith(sizer.cloneNode(true));
  await settle();
  assert.equal(footer.parentElement.className, 'mod-footer mod-ui');
  assert.equal(footer.nextElementSibling.className, 'embedded-backlinks');
  f.button('Later').click();
  await settle();
  assert.equal(f.view.file.path, 'b');
  await f.navigation.refresh();
  assert.equal(f.contentEl.querySelectorAll('.arbor-queue-footer').length, 1);
  f.view.mode = 'source';
  await f.navigation.refresh();
  assert.equal(f.contentEl.querySelector('.arbor-queue-footer'), null);
  assert.equal(f.contentEl.querySelector('.arbor-queue-topbar'), null);
  f.close();
  assert.equal(f.contentEl.querySelector('[aria-label="Article queue actions"]'), null);
});

test('both bars use one identical ordered control row without queue indicators in every queue', async () => {
  for (const queue of ['stream', 'inbox', 'later', 'done']) {
    const f = fixture();
    f.rows.forEach((row) => {
      row.state = queue;
    });
    await f.navigation.refresh();
    for (const bar of f.contentEl.querySelectorAll('.arbor-queue-bar')) {
      assert.equal(bar.children.length, 1);
      assert.ok(bar.firstElementChild.classList.contains('arbor-queue-controls'));
      const buttons = [...bar.firstElementChild.children];
      assert.deepEqual(
        buttons.map((b) => b.getAttribute('aria-label')),
        [
          'Previous article',
          'Later',
          'Done',
          'Trash article (safe deletion unavailable)',
          'Re-extract article',
          'Next article',
        ],
      );
      assert.equal(buttons[1].disabled, queue === 'later');
      assert.equal(buttons[2].disabled, queue === 'done');
      assert.equal(bar.textContent, 'LaterDone');
      assert.deepEqual(
        [...bar.querySelectorAll('.arbor-queue-action-label')].map((label) => label.textContent),
        ['Later', 'Done'],
      );
      for (const index of [0, 3, 4, 5]) assert.equal(buttons[index].textContent, '');
      assert.equal(buttons[0].querySelector('svg').dataset.icon, 'chevron-left');
      assert.equal(buttons[4].querySelector('svg').dataset.icon, 'refresh-cw');
      assert.equal(buttons[5].querySelector('svg').dataset.icon, 'chevron-right');
    }
    f.close();
  }
});

test('without backlinks or a native footer, actions follow article content inside the sizer before native padding', async () => {
  const f = fixture();
  const sizer = f.contentEl.querySelector('.markdown-preview-sizer');
  sizer.style.paddingBottom = '517px';
  await f.navigation.refresh();
  const footer = f.contentEl.querySelector('.arbor-queue-footer');
  assert.equal(footer.parentElement, sizer);
  assert.equal(footer.previousElementSibling.tagName, 'P');
  assert.equal(sizer.style.paddingBottom, '517px');
  // Native preview can add its footer later, without replacing the article view.
  sizer.insertAdjacentHTML(
    'beforeend',
    '<div class="mod-footer mod-ui"><div class="embedded-backlinks"></div></div>',
  );
  await settle();
  assert.equal(footer.parentElement.className, 'mod-footer mod-ui');
  assert.equal(footer.nextElementSibling.className, 'embedded-backlinks');
  f.close();
});

test('top bar precedes native properties, puts traversal before triage and survives header replacement', async () => {
  const f = fixture();
  const sizer = f.contentEl.querySelector('.markdown-preview-sizer');
  sizer.insertAdjacentHTML('afterbegin', '<div class="markdown-preview-pusher"></div>');
  await f.navigation.refresh();
  const top = f.contentEl.querySelector('.arbor-queue-topbar');
  assert.equal(top.parentElement.className, 'mod-header mod-ui');
  assert.equal(top.nextElementSibling.className, 'metadata-container');
  assert.equal(top.dataset.articlePath, 'a');
  assert.ok(top.firstElementChild.classList.contains('arbor-queue-controls'));
  assert.deepEqual(
    [...top.firstElementChild.children].map((b) => b.getAttribute('aria-label')),
    [
      'Previous article',
      'Later',
      'Done',
      'Trash article (safe deletion unavailable)',
      'Re-extract article',
      'Next article',
    ],
  );
  assert.equal(top.firstElementChild.firstElementChild.disabled, true);
  assert.equal(top.firstElementChild.children[3].disabled, true);
  assert.equal(visibleText(f.view.previewMode.containerEl).text, 'Article prose only');
  top.remove();
  sizer
    .querySelector('.mod-header')
    .replaceWith(sizer.querySelector('.mod-header').cloneNode(true));
  await settle();
  assert.equal(top.parentElement.className, 'mod-header mod-ui');
  assert.equal(f.contentEl.querySelectorAll('.arbor-queue-topbar').length, 1);
  const header = top.parentElement;
  header.remove();
  await settle();
  assert.equal(f.contentEl.querySelector('.arbor-queue-topbar'), null);
  sizer.prepend(header);
  await settle();
  assert.equal(top.nextElementSibling.className, 'metadata-container');
  top.querySelector('[aria-label="Next article"]').click();
  await settle();
  assert.equal(f.view.file.path, 'b');
  await f.navigation.refresh();
  const nextTop = f.contentEl.querySelector('.arbor-queue-topbar');
  assert.equal(nextTop.dataset.articlePath, 'b');
  assert.equal(nextTop.querySelector('[aria-label="Previous article"]').disabled, false);
  nextTop.querySelector('[aria-label="Later"]').click();
  await settle();
  assert.equal(f.rows.find((r) => r.path === 'b').state, 'later');
  assert.equal(f.view.file.path, 'c');
  f.close();
  assert.equal(f.contentEl.querySelector('.arbor-queue-topbar'), null);
});

test('re-extraction flushes position, shares busy guards and never advances the reading queue', async () => {
  const calls = [];
  let release;
  const f = fixture(undefined, async (file, current) => {
    calls.push([file.path, current()]);
    await new Promise((resolve) => {
      release = resolve;
    });
    assert.equal(current(), true);
  });
  await f.navigation.refresh();
  const buttons = [...f.contentEl.querySelectorAll('[aria-label="Re-extract article"]')];
  assert.equal(buttons.length, 2);
  assert.ok(buttons.every((button) => !button.disabled));
  buttons[0].click();
  await settle();
  buttons[1].click();
  await f.navigation.navigate(1);
  assert.deepEqual(calls, [['a', true]]);
  assert.deepEqual(f.log, [['flush']]);
  release();
  await settle();
  assert.equal(f.view.file.path, 'a');
  assert.equal(f.rows[0].state, 'inbox');
  f.close();
});

test('both article bars share safe trash handling; absent service stays disabled even on synthetic clicks', async () => {
  for (const allowed of [false, true]) {
    const calls = [];
    const f = fixture(
      allowed
        ? {
            async delete(path) {
              calls.push(path);
              return { outcome: 'blocked', message: 'Retained protected article.' };
            },
          }
        : undefined,
    );
    await f.navigation.refresh();
    const trash = [...f.contentEl.querySelectorAll('.arbor-queue-bar button')].filter((b) =>
      b.getAttribute('aria-label')?.startsWith('Trash article'),
    );
    assert.equal(trash.length, 2);
    for (const button of trash) {
      assert.equal(button.disabled, !allowed);
      button.dispatchEvent(new f.document.defaultView.MouseEvent('click'));
      await settle();
    }
    assert.deepEqual(calls, allowed ? ['a', 'a'] : []);
    assert.equal(f.view.file.path, 'a');
    assert.equal(f.rows[0].state, 'inbox');
    f.close();
  }
});

test('preview shortcut guards and both article-hop bindings; command palette actions share navigation', async () => {
  const f = fixture();
  await f.navigation.refresh();
  const press = (key, opts = {}) =>
    f.contentEl.dispatchEvent(
      new f.document.defaultView.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...opts,
      }),
    );
  press('d', { repeat: true });
  press('d', { isComposing: true });
  press('d', { metaKey: true });
  await settle();
  assert.equal(f.view.file.path, 'a');
  press('J');
  await settle();
  assert.equal(f.view.file.path, 'b');
  await f.navigation.refresh();
  press('[');
  await settle();
  assert.equal(f.view.file.path, 'a');
  await f.navigation.refresh();
  press(']');
  await settle();
  assert.equal(f.view.file.path, 'b');
  await f.navigation.refresh();
  press('K');
  await settle();
  assert.equal(f.view.file.path, 'a');
  registerStateCommands(f.plugin, f.queues, f.navigation);
  assert.ok(f.commands.some((c) => c.id === 'triage-done-next'));
  assert.equal(
    f.commands.some((c) => c.id === 'delete-article-next'),
    false,
  );
  await f.commands.find((c) => c.id === 'triage-done-next').callback();
  assert.equal(f.view.file.path, 'b');
  f.close();
});

test('mobile narrow drawer collapses after queue entry, while wide tablet sidedocks stay pinned', async () => {
  for (const width of [600, 1100]) {
    const f = fixture();
    f.document.body.classList.add('is-mobile');
    Object.defineProperty(f.document.defaultView, 'innerWidth', { value: width });
    await f.navigation.open('inbox', f.rows, 'a');
    assert.equal(
      f.log.some((l) => l[0] === 'collapse-left'),
      width < 800,
    );
    assert.equal(f.app.workspace.activeLeaf, f.leaf);
    f.close();
  }
});

test('a stale failed refresh cannot remove a newer footer', async () => {
  const f = fixture();
  let reject;
  const entries = f.queues.entries.bind(f.queues);
  f.queues.entries = () =>
    new Promise((_, no) => {
      reject = no;
    });
  const old = f.navigation.refresh();
  f.queues.entries = entries;
  await f.navigation.refresh();
  assert.ok(f.contentEl.querySelector('.arbor-queue-footer'));
  reject(new Error('Old dependency error'));
  await old;
  assert.ok(f.contentEl.querySelector('.arbor-queue-footer'));
  f.close();
});

test('flush failure and plugin disposal abort queued work before mutation', async () => {
  const f = fixture();
  const fail = new QueueNavigation(
    f.app,
    f.queues,
    async () => {
      throw new Error('Position failed');
    },
    async () => {},
  );
  await fail.triage('done');
  assert.equal(f.rows[0].state, 'inbox');
  assert.match(Notice.messages.at(-1), /Position failed/u);
  fail.dispose();
  let release;
  const stopped = new QueueNavigation(
    f.app,
    f.queues,
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    async () => {},
  );
  const job = stopped.triage('done');
  await settle();
  stopped.dispose();
  release();
  await job;
  assert.equal(f.rows[0].state, 'inbox');
  f.close();
});

test('opening queue uses native sidedock once and preserves a moved existing leaf', async () => {
  const log = [],
    existing = { view: {} };
  let leaves = [];
  const app = {
    workspace: {
      getLeavesOfType() {
        return leaves;
      },
      async ensureSideLeaf(...args) {
        log.push(args);
        leaves = [existing];
        return existing;
      },
      async revealLeaf(leaf) {
        assert.equal(leaf, existing);
      },
    },
  };
  await revealQueue(app);
  await revealQueue(app);
  assert.deepEqual(log, [['arbor-reading-queues', 'left', { active: true, reveal: true }]]);
});
