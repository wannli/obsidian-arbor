import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const result = await build({
  stdin: { contents: "export {QueueView} from './src/queue-view.ts'; export {Menu} from 'obsidian';", resolveDir: root },
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{ name: 'queue-test-host', setup(builder) {
    builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'test' }));
    builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `
      const document = {activeElement: null};
      class Element {
        constructor(tag = 'div', opts = {}) { this.tag = tag; this.children = []; this.dataset = {}; this.attributes = opts.attr ?? {}; this.ownText = opts.text ?? ''; this.ownerDocument = document; this.listeners = {}; }
        createEl(tag, opts) { const child = new Element(tag, opts); this.children.push(child); return child; }
        createDiv(opts) { return this.createEl('div', opts); }
        empty() { this.children = []; this.ownText = ''; }
        set textContent(text) { this.ownText = text; this.children = []; }
        get textContent() { return this.ownText + this.children.map(c => c.textContent).join(''); }
        setAttribute(key, value) { this.attributes[key] = value; }
        addEventListener(name, callback) { this.listeners[name] = callback; }
        contains(el) { return this === el || this.children.some(c => c.contains(el)); }
        querySelectorAll(tag) { return this.children.flatMap(c => [...(c.tag === tag ? [c] : []), ...c.querySelectorAll(tag)]); }
        focus() { document.activeElement = this; }
      }
      export class ItemView {
        constructor(leaf) { this.app = leaf.app; this.contentEl = new Element(); this.events = []; }
        registerEvent(ref) { this.events.push(ref); }
        async setState() {}
      }
      export class Setting {
        constructor(el) { this.el = el.createDiv(); this.nameEl = this.el.createDiv(); }
        setName(text) { this.nameEl.textContent = text; return this; }
        setDesc(text) { this.el.createEl('small', {text}); return this; }
        addDropdown(callback) {
          const selectEl = this.el.createEl('select');
          const dropdown = { selectEl, addOption: () => dropdown, setValue: v => {selectEl.value = v; return dropdown;}, onChange: f => {selectEl.change = f; return dropdown;} };
          callback(dropdown); return this;
        }
        addButton(callback) {
          const buttonEl = this.el.createEl('button');
          const button = {buttonEl, setIcon: () => button, setTooltip: v => {buttonEl.tooltip = v; return button;}, setDisabled: v => {buttonEl.disabled = v; return button;}, onClick: f => {buttonEl.click = f; return button;}};
          callback(button); return this;
        }
      }
      export class Menu {
        static latest;
        constructor() {this.items = []; Menu.latest = this;}
        addItem(callback) { const item = {setTitle: v => {item.title = v; return item;}, setChecked: v => {item.checked = v; return item;}, setDisabled: v => {item.disabled = v; return item;}, onClick: f => {item.click = f; return item;}}; callback(item); this.items.push(item); return this; }
        showAtMouseEvent() {}
      }
    ` }));
  } }],
});
const { QueueView, Menu } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
const settle = () => new Promise((resolve) => setImmediate(resolve));
function fixture() {
  let state = 'inbox';
  const opened = [];
  const events = [];
  const on = (name, callback) => { const ref = { name, callback }; events.push(ref); return ref; };
  const app = { metadataCache: { on }, vault: { on }, workspace: { on, requestSaveLayout() {},
    async openLinkText(...args) { opened.push(args); } } };
  const queues = { async list(queue) { return queue === state ? [{ path: 'Article.md', title: 'An article', state }] : []; },
    async move(path, target) { state = target; return { outcome: 'saved', path, state }; } };
  const view = new QueueView({ app }, queues);
  return { view, queues, events, opened, getState: () => state };
}

test('selector switches lists; native move menu shares the state operation; opening uses host navigation', async () => {
  const f = fixture();
  await f.view.onOpen(); await settle();
  const content = f.view.contentEl;
  assert.match(content.textContent, /An article/u);
  const link = content.querySelectorAll('a')[0];
  link.listeners.click({ preventDefault() {}, ctrlKey: true });
  await settle();
  assert.deepEqual(f.opened, [['Article.md', '', true]]);
  content.querySelectorAll('button').find(b => b.tooltip?.startsWith('Move ')).click({});
  assert.deepEqual(Menu.latest.items.map(i => i.title), ['Stream', 'Inbox', 'Later', 'Done']);
  assert.equal(Menu.latest.items[1].disabled, true);
  await Menu.latest.items[2].click();
  assert.equal(f.getState(), 'later');
  assert.match(content.textContent, /No articles in Inbox/u);
  await content.querySelectorAll('select')[0].change('later'); await settle();
  assert.match(content.textContent, /An article/u);
  assert.deepEqual(f.view.getState(), { queue: 'later' });
  await f.view.onClose();
});

test('restored queue state, empty lists and dependency errors are distinct', async () => {
  const f = fixture();
  await f.view.setState({ queue: 'stream' }, {});
  await f.view.onOpen(); await settle();
  assert.match(f.view.contentEl.textContent, /No articles in Stream/u);
  f.queues.list = async () => { throw new Error('Enable Fileclass'); };
  await f.view.refresh();
  assert.match(f.view.contentEl.textContent, /Enable Fileclass/u);
  assert.doesNotMatch(f.view.contentEl.textContent, /No articles/u);
  await f.view.onClose();
});

test('late list results cannot overwrite a newer queue or a closed pane', async () => {
  const f = fixture();
  const pending = [];
  f.queues.list = () => new Promise(resolve => pending.push(resolve));
  await f.view.onOpen();
  const newer = f.view.refresh();
  pending[1]([{ path: 'New.md', title: 'New', state: 'inbox' }]); await newer;
  pending[0]([{ path: 'Old.md', title: 'Old', state: 'inbox' }]); await settle();
  assert.match(f.view.contentEl.textContent, /New/u);
  assert.doesNotMatch(f.view.contentEl.textContent, /Old/u);
  const last = f.view.refresh();
  await f.view.onClose();
  pending[2]([{ path: 'Closed.md', title: 'Closed', state: 'inbox' }]); await last;
  assert.doesNotMatch(f.view.contentEl.textContent, /Closed/u);
});

test('unconfirmed writes show feedback rather than success and never navigate', async () => {
  const f = fixture();
  f.queues.move = async () => ({ outcome: 'unconfirmed', path: 'Article.md', message: 'Check the note.' });
  await f.view.onOpen(); await settle();
  f.view.contentEl.querySelectorAll('button').find(b => b.tooltip?.startsWith('Move ')).click({});
  await Menu.latest.items[3].click();
  assert.match(f.view.contentEl.textContent, /Move not confirmed: Check the note/u);
  assert.deepEqual(f.opened, []);
  await f.view.onClose();
});
