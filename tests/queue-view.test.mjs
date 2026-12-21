import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { bundleTest } from './support/bundle.mjs';
import { documentFixture, Menu } from './support/queue-host.mjs';
const host = new URL('./support/queue-host.mjs', import.meta.url).href;
const { QueueView } = await bundleTest("export {QueueView} from './src/states/view.ts';", {
  obsidian: `export * from '${host}';`,
});
const settle = () => new Promise((resolve) => setImmediate(resolve));
function fixture(watchPort) {
  let state = 'inbox',
    activePath = 'Article.md';
  const opened = [],
    events = [],
    scrolled = [];
  const document = documentFixture();
  const contentEl = document.querySelector('#content');
  document.defaultView.HTMLElement.prototype.getClientRects = function () {
    return this.closest('[hidden]') ? [] : [this.getBoundingClientRect()];
  };
  document.defaultView.HTMLElement.prototype.scrollIntoView = function (options) {
    scrolled.push({ path: this.dataset.articlePath, options });
  };
  const on = (name, callback) => {
    const ref = { name, callback };
    events.push(ref);
    return ref;
  };
  const app = {
    metadataCache: { on },
    vault: { on },
    workspace: {
      on,
      rootSplit: {},
      requestSaveLayout() {},
      getMostRecentLeaf() {
        return { view: { file: activePath ? { path: activePath } : null } };
      },
    },
  };
  const queues = {
    async entries() {
      return [
        {
          path: 'Article.md',
          title: 'An article',
          state,
          published: '2026-11-27',
          feed: '[[Feeds/Example|Example]]',
          bookmark: 'Some prose',
          extraction: 'failed',
        },
      ];
    },
    async move(path, target) {
      state = target;
      return { outcome: 'saved', path, state };
    },
  };
  const navigation = {
    async open(...args) {
      opened.push(args);
    },
  };
  const view = new QueueView({ app, contentEl }, queues, navigation, watchPort);
  const button = (text) =>
    [...contentEl.querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') ?? b.textContent).startsWith(text),
    );
  const key = (name) =>
    view.scope.bindings
      .find((b) => b.key === name)
      ?.callback(new document.defaultView.KeyboardEvent('keydown', { key: name }));
  return {
    document,
    app,
    view,
    queues,
    navigation,
    events,
    opened,
    contentEl,
    button,
    key,
    getState: () => state,
    scrolled,
    setActivePath: (path) => {
      activePath = path;
    },
    emit: (name) => {
      const event = events.find((event) => event.name === name);
      assert.ok(event, `Missing event listener: ${name}`);
      event.callback();
    },
  };
}

test('sidebar initially follows the open article across queues and reveals it without taking focus', async () => {
  const f = fixture();
  f.queues.entries = async () => [
    { path: 'A.md', title: 'A', state: 'inbox' },
    { path: 'B.md', title: 'B', state: 'later' },
    { path: 'C.md', title: 'C', state: 'later' },
  ];
  f.setActivePath('C.md');
  const article = f.document.createElement('textarea');
  f.document.body.append(article);
  article.focus();
  await f.view.onOpen();
  await settle();
  assert.equal(f.view.getState().queue, 'later');
  assert.equal(f.button('Later').getAttribute('aria-pressed'), 'true');
  assert.equal(f.contentEl.querySelector('[aria-current="true"]').dataset.articlePath, 'C.md');
  assert.equal(f.contentEl.querySelector('a[tabindex="0"]').dataset.articlePath, 'C.md');
  assert.deepEqual(f.scrolled, [
    { path: 'C.md', options: { block: 'nearest', inline: 'nearest' } },
  ]);
  assert.equal(f.document.activeElement, article);
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('same-leaf file-open and tab switches follow the actual article, not just metadata refresh', async () => {
  const f = fixture();
  f.queues.entries = async () => [
    { path: 'A.md', title: 'A', state: 'inbox' },
    { path: 'B.md', title: 'B', state: 'stream' },
    { path: 'C.md', title: 'C', state: 'done' },
  ];
  f.setActivePath('A.md');
  await f.view.onOpen();
  await settle();
  f.setActivePath('B.md');
  f.emit('file-open');
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal(f.view.getState().queue, 'stream');
  assert.equal(f.scrolled.at(-1).path, 'B.md');
  f.setActivePath('C.md');
  f.emit('active-leaf-change');
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal(f.view.getState().queue, 'done');
  assert.equal(f.scrolled.at(-1).path, 'C.md');
  assert.equal(f.contentEl.querySelector('[aria-current="true"]').dataset.articlePath, 'C.md');
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('background refresh leaves deliberate queue browsing alone; a newly active article resumes following', async () => {
  const f = fixture();
  f.queues.entries = async () => [
    { path: 'A.md', title: 'A', state: 'inbox' },
    { path: 'B.md', title: 'B', state: 'later' },
  ];
  f.setActivePath('A.md');
  await f.view.onOpen();
  await settle();
  f.button('Later').click();
  await settle();
  const count = f.scrolled.length;
  await f.view.refresh();
  assert.equal(f.view.getState().queue, 'later');
  assert.equal(f.scrolled.length, count);
  f.setActivePath('Unrelated.md');
  await f.view.refresh();
  assert.equal(f.view.getState().queue, 'later');
  assert.equal(f.contentEl.querySelector('[aria-current="true"]'), null);
  f.setActivePath('A.md');
  await f.view.refresh();
  assert.equal(f.view.getState().queue, 'inbox');
  assert.equal(f.scrolled.at(-1).path, 'A.md');
  await f.view.onClose();
});

test('an active article leaf wins over a stale most-recent root leaf', async () => {
  const f = fixture();
  f.queues.entries = async () => [
    { path: 'Article.md', title: 'Root article', state: 'inbox' },
    { path: 'Popout.md', title: 'Popout article', state: 'done' },
  ];
  f.app.workspace.activeLeaf = { view: { file: { path: 'Popout.md' } } };
  await f.view.onOpen();
  await settle();
  assert.equal(f.view.getState().queue, 'done');
  assert.equal(f.contentEl.querySelector('[aria-current="true"]').dataset.articlePath, 'Popout.md');
  assert.equal(f.scrolled.at(-1).path, 'Popout.md');
  await f.view.onClose();
});

test('metadata redraw preserves sidebar scroll and a deliberately browsed keyboard cursor', async () => {
  const f = fixture();
  f.queues.entries = async () => [
    { path: 'Article.md', title: 'A', state: 'inbox' },
    { path: 'B.md', title: 'B', state: 'inbox' },
  ];
  await f.view.onOpen();
  await settle();
  f.key('j');
  f.contentEl.scrollTop = 250;
  const count = f.scrolled.length;
  await f.view.refresh();
  assert.equal(f.document.activeElement.textContent, 'B');
  assert.equal(f.contentEl.scrollTop, 250);
  assert.equal(f.scrolled.length, count);
  assert.equal(
    f.contentEl.querySelector('[aria-current="true"]').dataset.articlePath,
    'Article.md',
  );
  await f.view.onClose();
});

test('a collapsed sidebar defers revealing the current article until native layout becomes visible', async () => {
  const f = fixture();
  f.contentEl.hidden = true;
  await f.view.onOpen();
  await settle();
  assert.deepEqual(f.scrolled, []);
  f.contentEl.hidden = false;
  f.view.onResize();
  assert.equal(f.scrolled.at(-1).path, 'Article.md');
  f.view.onResize();
  assert.equal(f.scrolled.length, 1, 'Ordinary pane resize must not reset user scroll');
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('compact list uses its pane width, quiet titles and metadata inside the title column', async () => {
  const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /container: arbor-queue-list \/ inline-size/);
  assert.match(css, /@container arbor-queue-list \(min-width: 32em\)/);
  assert.doesNotMatch(css, /@media \(max-width: 600px\)/);
  assert.match(
    css,
    /\.arbor-queue-title > a \{\s*color: var\(--text-normal\);\s*text-decoration: none;/,
  );
  const f = fixture();
  await f.view.onOpen();
  await settle();
  const title = f.contentEl.querySelector('.arbor-queue-title');
  assert.ok(title.querySelector('a'));
  assert.ok(title.querySelector('.arbor-queue-meta'));
  assert.match(title.textContent, /An article.*Example.*27 Nov/s);
  await f.view.onClose();
});

test('Watch shows unfinished video destinations, excludes completed rows and does not navigate on selection', async () => {
  const f = fixture();
  const videos = [
    {
      path: 'video.md',
      title: 'Video',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      state: 'done',
      author: 'Creator',
      playbackSeconds: 42,
    },
    {
      path: 'no-state.md',
      title: 'Untitled video',
      url: 'https://www.youtube.com/watch?v=abcdefghijk',
    },
  ];
  f.queues.watchEntries = async () => videos;
  await f.view.onOpen();
  await settle();
  f.button('Watch').click();
  await settle();
  assert.equal(f.view.getState().queue, 'watch');
  assert.equal(f.contentEl.querySelectorAll('.arbor-queue-row').length, 1);
  assert.ok(f.contentEl.querySelector('[data-article-path="no-state.md"]'));
  assert.equal(f.contentEl.querySelector('[data-article-path="video.md"]'), null);
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('Watch shows Cached only for available local videos and omits Opened when resume time is shown', async () => {
  let cached = true;
  const f = fixture({
    activePath: () => undefined,
    open: async () => {},
    cached: (entry) => cached && entry.path === 'Video.md',
  });
  f.setActivePath('Unrelated.md');
  f.queues.watchEntries = async () => [
    {
      path: 'Video.md',
      title: 'Video',
      url: 'https://youtu.be/CUNVluN4aXo',
      playbackSeconds: 42,
      bookmark: 'Some saved transcript prose',
    },
    {
      path: 'Uncached.md',
      title: 'Uncached',
      url: 'https://youtu.be/abcdefghijk',
      bookmark: 'Some saved transcript prose',
    },
    {
      path: 'Zero.md',
      title: 'Zero',
      url: 'https://youtu.be/abcdefghijl',
      playbackSeconds: 0,
      bookmark: 'Some saved transcript prose',
    },
    {
      path: 'Invalid.md',
      title: 'Invalid',
      url: 'https://youtu.be/abcdefghijm',
      playbackSeconds: NaN,
      bookmark: 'Some saved transcript prose',
    },
  ];
  await f.view.setState({ queue: 'watch', watchPath: 'Video.md' }, {});
  await f.view.onOpen();
  await settle();
  const meta = (path) =>
    f.contentEl.querySelector(`[data-article-path="${path}"] .arbor-queue-meta`)?.textContent;
  assert.equal(meta('Video.md'), 'Resume at 0:42 · Cached');
  assert.equal(meta('Uncached.md'), 'Opened');
  assert.equal(meta('Zero.md'), 'Resume at 0:00');
  assert.equal(meta('Invalid.md'), 'Opened');
  cached = false;
  f.emit('delete');
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(meta('Video.md'), 'Resume at 0:42');
  for (const event of ['create', 'modify']) {
    cached = true;
    f.emit(event);
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(meta('Video.md'), 'Resume at 0:42 · Cached');
    cached = false;
    await f.view.refresh();
  }
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('explicit Done moves the active video from Watch into Archive and restoring it returns it to Watch', async () => {
  let state = 'later';
  const f = fixture({ activePath: () => 'Video.md', open: async () => {} });
  f.setActivePath('Video.md');
  f.queues.watchEntries = async () => [
    { path: 'Video.md', title: 'Video', url: 'https://youtu.be/CUNVluN4aXo', state },
  ];
  f.queues.entries = async () =>
    state === 'done' ? [{ path: 'Video.md', title: 'Video', state }] : [];
  await f.view.onOpen();
  await settle();
  assert.equal(f.view.getState().queue, 'watch');
  state = 'done';
  f.emit('changed');
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal(f.view.getState().queue, 'done');
  assert.ok(f.contentEl.querySelector('[data-article-path="Video.md"][aria-current="true"]'));
  f.button('Watch').click();
  await settle();
  assert.equal(f.contentEl.querySelector('[data-article-path="Video.md"]'), null);
  state = 'later';
  f.emit('changed');
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal(f.view.getState().queue, 'watch');
  assert.ok(f.contentEl.querySelector('[data-article-path="Video.md"]'));
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('Watch suppresses only its selected-row stripe while retaining aria-current and ordinary queue styling', async () => {
  const f = fixture();
  f.queues.watchEntries = async () => [
    { path: 'Video.md', title: 'Video', url: 'https://youtu.be/CUNVluN4aXo' },
  ];
  await f.view.onOpen();
  await settle();
  assert.equal(f.contentEl.dataset.queue, 'inbox');
  f.button('Watch').click();
  await settle();
  assert.equal(f.contentEl.dataset.queue, 'watch');
  await f.view.setState({ queue: 'watch', watchPath: 'Video.md' }, {});
  await settle();
  assert.equal(f.contentEl.querySelector('[aria-current="true"]').dataset.articlePath, 'Video.md');
  const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /\.arbor-queue-view:not\(\[data-queue='watch'\]\)\s+\.arbor-queue-row\[aria-current='true'\]/u,
  );
  assert.doesNotMatch(css, /^\.arbor-queue-row\[aria-current='true'\]/mu);
  f.button('Inbox').click();
  await settle();
  assert.equal(f.contentEl.dataset.queue, 'inbox');
  await f.view.onClose();
});

test('Watch auto-follow, pressed state, keyboard open and browsing cursor are stable across refresh', async () => {
  const opened = [];
  let active = 'video.md';
  const port = {
    async open(...args) {
      opened.push(args);
    },
    activePath() {
      return active;
    },
  };
  const f = fixture(port);
  f.queues.entries = async () => [];
  f.queues.watchEntries = async () => [
    { path: 'video.md', title: 'Video', url: 'https://youtube.com/watch?v=abcdefghijk' },
    { path: 'other.md', title: 'Other', url: 'https://youtube.com/watch?v=abcdefghijl' },
  ];
  await f.view.onOpen();
  await settle();
  assert.equal(f.view.getState().queue, 'watch');
  assert.equal(f.button('Watch').getAttribute('aria-pressed'), 'true');
  assert.equal(f.contentEl.querySelector('a[tabindex="0"]').textContent, 'Video');
  active = undefined;
  f.key('j');
  assert.equal(f.view.getState().watchPath, 'other.md');
  await f.view.refresh();
  assert.equal(f.document.activeElement.textContent, 'Other');
  f.key('Enter');
  await settle();
  assert.deepEqual(opened, [['other.md', false]]);
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('restored Watch selection and scroll apply after rows load in the reopened view', async () => {
  const f = fixture();
  f.queues.entries = async () => [];
  f.queues.watchEntries = async () => [
    { path: 'first.md', title: 'First', url: 'https://youtube.com/watch?v=abcdefghijk' },
    { path: 'remembered.md', title: 'Remembered', url: 'https://youtube.com/watch?v=abcdefghijl' },
  ];
  await f.view.setState({ queue: 'watch', watchPath: 'remembered.md', watchScroll: 800 }, {});
  await f.view.onOpen();
  await settle();
  assert.equal(f.view.getState().queue, 'watch');
  assert.equal(f.view.getState().watchPath, 'remembered.md');
  assert.equal(f.button('Watch').getAttribute('aria-pressed'), 'true');
  assert.equal(f.contentEl.scrollTop, 800);
  assert.equal(
    f.contentEl.querySelector('[aria-current="true"]').dataset.articlePath,
    'remembered.md',
  );
  await f.view.onClose();
});

test('host View.open lifecycle mounts and loads the queue without invoking article navigation', async () => {
  const f = fixture();
  await f.view.open(f.document.body);
  await settle();
  assert.ok(
    f.contentEl.querySelector('.arbor-queue-tabs'),
    'Host opening must call onOpen and render the queue',
  );
  assert.equal(f.view._loaded, true);
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});

test('segmented tabs have counts, metadata, direct triage and active article; open captures snapshot', async () => {
  const f = fixture();
  await f.view.onOpen();
  await settle();
  assert.deepEqual(
    [...f.contentEl.querySelectorAll('.arbor-queue-tabs button')].map((b) =>
      b.getAttribute('aria-label'),
    ),
    ['Inbox', 'Watch', 'Stream', 'Later (0)', 'Done'],
  );
  const tabs = [...f.contentEl.querySelectorAll('.arbor-queue-tabs button')];
  assert.deepEqual(
    tabs.map((tab) => tab.querySelector('svg').dataset.icon),
    ['inbox', 'play', 'waves', 'bookmark', 'archive'],
  );
  assert.deepEqual(
    tabs.map((tab) => tab.textContent),
    ['', '', '', '0', ''],
  );
  for (const tab of tabs) {
    assert.equal(tab.dataset.tooltip, tab.getAttribute('aria-label'));
    assert.equal(tab.querySelector('.arbor-queue-icon').getAttribute('aria-hidden'), 'true');
  }
  assert.equal(f.contentEl.querySelector('.arbor-queue-refresh'), null);
  assert.match(f.contentEl.textContent, /Example · 27 Nov · Opened · Extraction failed/u);
  assert.equal(f.contentEl.querySelector('.arbor-queue-row').getAttribute('aria-current'), 'true');
  f.contentEl.querySelector('a').dispatchEvent(
    new f.document.defaultView.MouseEvent('click', {
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
  await settle();
  assert.equal(f.opened[0][0], 'inbox');
  assert.equal(f.opened[0][1][0].path, 'Article.md');
  assert.deepEqual(f.opened[0].slice(2), ['Article.md', true]);
  const heading = f.contentEl.querySelector('.arbor-queue-row-heading');
  assert.equal(heading.querySelector('a').textContent, 'An article');
  const actions = [...heading.querySelectorAll('button')];
  assert.deepEqual(
    actions.map((button) => button.querySelector('svg').dataset.icon),
    ['bookmark', 'archive', 'trash-2', 'ellipsis'],
  );
  assert.deepEqual(
    actions.map((button) => button.textContent),
    ['', '', '', ''],
  );
  assert.deepEqual(
    actions.map((button) => button.getAttribute('aria-label')),
    [
      'Later: An article',
      'Done: An article',
      'Trash: An article (safe deletion unavailable)',
      'Article actions: An article',
    ],
  );
  f.button('Watch').click();
  await settle();
  f.button('Later').click(); // tab, not triage
  await settle();
  assert.match(f.contentEl.textContent, /No articles in Later/u);
  f.button('Inbox').click();
  await settle();
  [...f.contentEl.querySelectorAll('.arbor-queue-actions button')]
    .find((b) => b.getAttribute('aria-label').startsWith('Later:'))
    .click();
  await settle();
  assert.equal(f.getState(), 'later');
  assert.equal(f.button('Later').getAttribute('aria-label'), 'Later (1)');
  assert.equal(f.button('Later').textContent, '1');
  assert.equal(f.view.getState().queue, 'later');
  assert.ok(f.contentEl.querySelector('[aria-current="true"]'));
  assert.equal(f.opened.length, 1);
  await f.view.onClose();
});

test('sidebar row padding and metadata open the article without hijacking links or actions', async () => {
  const f = fixture();
  await f.view.onOpen();
  await settle();
  const row = f.contentEl.querySelector('.arbor-queue-row');
  const click = (target, options = {}) =>
    target.dispatchEvent(
      new f.document.defaultView.MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        ...options,
      }),
    );
  click(row);
  click(row.querySelector('.arbor-queue-meta'), { metaKey: true });
  click(row.querySelector('a'));
  assert.deepEqual(
    f.opened.map((args) => args.at(-1)),
    [false, true, false],
  );
  assert.equal(f.opened.length, 3, 'Link clicks must not open the row twice');
  click(row.querySelector('.arbor-queue-overflow svg'));
  assert.equal(f.opened.length, 3, 'Action icons must not open the row');
  const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.arbor-queue-row \{[^}]*cursor: pointer;/);
  await f.view.onClose();
});

test('native move menu and unconfirmed write feedback never claim success or navigate', async () => {
  const f = fixture();
  f.queues.move = async () => ({ outcome: 'unconfirmed', message: 'Check the note.' });
  await f.view.onOpen();
  await settle();
  f.button('Article actions').click();
  assert.deepEqual(
    Menu.latest.items.map((i) => i.title),
    ['Inbox', 'Stream', 'Later', 'Done', 'Trash (safe deletion unavailable)'],
  );
  assert.equal(Menu.latest.items[0].disabled, true);
  await Menu.latest.items[3].click();
  assert.match(f.contentEl.textContent, /Move not confirmed: Check the note/u);
  assert.deepEqual(f.opened, []);
  assert.equal(f.button('Trash').disabled, true);
  assert.equal(Menu.latest.items[4].disabled, true);
  await f.view.onClose();
});

test('Watch rows expose their normal actions menu and route Trash clicks and x through the shared service', async () => {
  for (const allowed of [false, true]) {
    const watchOpens = [];
    const f = fixture({
        activePath: () => undefined,
        open: async (...args) => {
          watchOpens.push(args);
        },
      }),
      calls = [];
    f.setActivePath('Unrelated.md');
    f.queues.watchEntries = async () => [
      { path: 'Video.md', title: 'Video', url: 'https://youtu.be/CUNVluN4aXo', state: 'later' },
    ];
    if (allowed)
      f.navigation.deletePort = {
        async delete(path) {
          calls.push(path);
          return { outcome: 'blocked', message: 'Inspect the note before retrying.' };
        },
      };
    await f.view.setState({ queue: 'watch', watchPath: 'Video.md' }, {});
    await f.view.onOpen();
    await settle();
    const menu = f.button('Article actions');
    assert.ok(menu, 'Watch must expose the same overflow menu as ordinary rows');
    menu.click();
    assert.equal(
      Menu.latest.items.find((item) => item.title === 'Later').checked,
      true,
      'use the video actual state, not the Watch list placeholder',
    );
    assert.equal(Menu.latest.items.at(-1).disabled, !allowed);
    assert.equal(f.button('Trash').disabled, !allowed);
    f.button('Trash').click();
    await settle();
    f.key('x');
    await settle();
    assert.deepEqual(calls, allowed ? ['Video.md', 'Video.md'] : []);
    assert.deepEqual(f.opened, []);
    assert.deepEqual(watchOpens, [], 'Watch actions must not also open the video');
    if (allowed) assert.match(f.contentEl.textContent, /Inspect the note before retrying/);
    await f.view.onClose();
  }
});

test('sidebar trash uses only the supplied safe-delete service and never opens the row', async () => {
  for (const allowed of [false, true]) {
    const f = fixture(),
      calls = [];
    if (allowed)
      f.navigation.deletePort = {
        async delete(path) {
          calls.push(path);
          return { outcome: 'blocked', message: 'Article has protected annotations.' };
        },
      };
    await f.view.onOpen();
    await settle();
    const trash = f.button('Trash');
    assert.equal(trash.disabled, !allowed);
    trash.dispatchEvent(new f.document.defaultView.MouseEvent('click'));
    await settle();
    assert.deepEqual(calls, allowed ? ['Article.md'] : []);
    assert.deepEqual(f.opened, []);
    if (allowed) assert.match(f.contentEl.textContent, /protected annotations/u);
    else assert.match(trash.dataset.tooltip, /unavailable/u);
    f.button('Article actions').click();
    assert.equal(Menu.latest.items.at(-1).disabled, !allowed);
    assert.ok(f.contentEl.querySelector('.arbor-queue-title > a'));
    assert.ok(f.contentEl.querySelector('.arbor-queue-overflow'));
    await f.view.onClose();
  }
});

test('restored state, empty queues and dependency errors remain distinct', async () => {
  const f = fixture();
  f.setActivePath('Unrelated.md');
  await f.view.setState({ queue: 'stream' }, {});
  await f.view.onOpen();
  await settle();
  assert.match(f.contentEl.textContent, /No articles in Stream/u);
  f.queues.entries = async () => {
    throw new Error('Enable Fileclass');
  };
  await f.view.refresh();
  assert.match(f.contentEl.textContent, /Enable Fileclass/u);
  assert.doesNotMatch(f.contentEl.textContent, /No articles/u);
  await f.view.onClose();
});

test('late reads cannot overwrite a newer queue or closed pane', async () => {
  const f = fixture(),
    pending = [];
  f.queues.entries = () => new Promise((resolve) => pending.push(resolve));
  await f.view.onOpen();
  const newer = f.view.refresh();
  pending[1]([{ path: 'New.md', title: 'New', state: 'inbox' }]);
  await newer;
  pending[0]([{ path: 'Old.md', title: 'Old', state: 'inbox' }]);
  await settle();
  assert.match(f.contentEl.textContent, /New/u);
  assert.doesNotMatch(f.contentEl.textContent, /Old/u);
  const last = f.view.refresh();
  await f.view.onClose();
  pending[2]([{ path: 'Closed.md', title: 'Closed', state: 'inbox' }]);
  await last;
  assert.doesNotMatch(f.contentEl.textContent, /Closed/u);
});

test('scoped list keys retain next-row cursor after triage, switch tabs and protect inputs', async () => {
  const f = fixture();
  const entries = ['A', 'B', 'C'].map((title) => ({ path: `${title}.md`, title, state: 'inbox' }));
  f.queues.entries = async () => entries.map((e) => ({ ...e }));
  f.queues.move = async (path) => {
    entries.splice(
      entries.findIndex((e) => e.path === path),
      1,
    );
    return { outcome: 'saved' };
  };
  await f.view.onOpen();
  await settle();
  f.key('j');
  assert.equal(f.document.activeElement.textContent, 'B');
  f.key('d');
  await settle();
  assert.equal(f.document.activeElement.textContent, 'C');
  f.key('Enter');
  await settle();
  assert.equal(f.opened[0][2], 'C.md');
  f.key('g');
  f.key('g');
  assert.equal(f.document.activeElement.textContent, 'A');
  const input = f.document.createElement('input');
  f.contentEl.append(input);
  input.focus();
  f.key('d');
  await settle();
  assert.equal(entries.length, 2);
  input.blur();
  f.key('3');
  await settle();
  assert.equal(f.view.getState().queue, 'stream');
  f.key('1');
  await settle();
  assert.equal(f.view.getState().queue, 'inbox');
  f.key('4');
  await settle();
  assert.equal(f.view.getState().queue, 'later');
  await f.view.onClose();
});

test('source and edition narrow a queue, support legacy feeds and keep an empty selection scoped', async () => {
  const f = fixture();
  f.setActivePath(undefined);
  let rows = [
    { path: 'A.md', sourceId: 'nrc', editionId: 'nrc/21' },
    { path: 'B.md', sourceId: 'nrc', editionId: 'nrc/22' },
    { path: 'C.md', sourceId: 'other', editionId: 'other/21' },
    { path: 'D.md', feed: '[[Feeds/Example]]' },
    { path: 'E.md' },
  ];
  f.queues.entries = async () => rows.map((r) => ({ ...r, title: r.path, state: 'inbox' }));
  await f.view.onOpen();
  await settle();
  const [source, edition] = f.contentEl.querySelectorAll('select');
  const change = async (el, value) => {
    el.value = value;
    el.dispatchEvent(new f.document.defaultView.Event('change'));
    await settle();
  };
  const count = () => f.contentEl.querySelectorAll('.arbor-queue-row').length;
  assert.equal(count(), 5);
  assert.equal(edition.hidden, true);
  await change(source, 'nrc');
  assert.equal(count(), 2);
  assert.equal(edition.options.length, 3);
  await change(edition, 'nrc/21');
  assert.equal(count(), 1);
  f.key('Enter');
  await settle();
  assert.deepEqual(
    f.opened[0][1].map((r) => r.path),
    ['A.md'],
  );
  rows = rows.slice(1);
  await f.view.refresh();
  assert.equal(count(), 0);
  await change(source, '[[Feeds/Example]]');
  assert.equal(count(), 1);
  assert.equal(edition.hidden, true);
  await change(source, '');
  assert.equal(count(), 4);
  await f.view.onClose();
});
