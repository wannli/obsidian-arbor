import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  stdin: { contents: "export {registerArticleCapture} from './src/article-capture-command.ts'; export {Modal, Notice} from 'obsidian';", resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  plugins: [{ name: 'capture-host', setup(builder) {
    builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'host' }));
    builder.onLoad({ filter: /.*/, namespace: 'host' }, () => ({ contents: `
      export class Notice { static messages = []; constructor(text) { Notice.messages.push(text); } }
      export class Modal {
        static latest;
        constructor(app) { this.app = app; this.settings = []; this.contentEl = { settings: this.settings, createEl() {}, empty() {} }; Modal.latest = this; }
        setTitle(title) { this.title = title; }
        open() { this.onOpen(); }
        close() { this.closed = true; this.onClose(); }
      }
      export class Setting {
        constructor(el) { this.buttons = []; el.settings.push(this); }
        setName(name) { this.name = name; return this; }
        addText(callback) {
          const text = { inputEl: { setAttribute() {}, focus() {} }, setPlaceholder: () => text,
            onChange: change => { this.change = change; return text; } };
          callback(text); return this;
        }
        addButton(callback) {
          const button = { setButtonText: title => { button.title = title; return button; },
            setCta: () => button, setDisabled: () => button, onClick: click => { button.click = click; return button; } };
          callback(button); this.buttons.push(button); return this;
        }
      }
    ` }));
  } }],
});
const { registerArticleCapture, Modal, Notice } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

function fixture(explain = async () => ({ fileClasses: ['essay'] }), onSaved = () => {}) {
  Notice.messages = [];
  const files = new Map();
  const root = { path: '' };
  const opened = [];
  const events = [];
  const commands = [];
  const token = { settings: { classFilesPath: 'Schemas', fileClassAlias: 'kind' }, api: {
    version: '1.1', listFileClasses: async () => [], getSchema: async () => ({}),
    explain,
  } };
  const plugin = {
    addCommand: command => commands.push(command), registerEvent: event => events.push(event),
    app: {
      workspace: {
        on: (name, callback) => ({ name, callback }), getActiveFile: () => ({ path: 'Reading.md' }),
        getLeaf: () => ({ openFile: async file => opened.push(file.path) }),
      },
      fileManager: { getNewFileParent: () => root },
      vault: {
        getMarkdownFiles: () => [...files.values()],
        getAbstractFileByPath: path => path === '' ? root : files.get(path),
        read: async file => file.content,
        create: async (path, content) => { const file = { path, content }; files.set(path, file); return file; },
      },
    },
  };
  registerArticleCapture(plugin, () => token, () => 'essay', onSaved);
  return { files, opened, events, commands };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
function linkMenu(f, url) {
  const items = [];
  f.events.find(event => event.name === 'url-menu').callback({ addItem(callback) {
    const item = { setTitle: title => { item.title = title; return item; }, setIcon: () => item,
      onClick: click => { item.click = click; return item; } };
    callback(item); items.push(item);
  } }, url);
  return items;
}

test('manual capture asks only for a URL and opens the automatically named saved article', async () => {
  const f = fixture();
  f.commands[0].callback();
  const modal = Modal.latest;
  assert.equal(modal.title, 'Save URL to Inbox');
  assert.deepEqual(modal.settings.filter(setting => setting.change).map(setting => setting.name), ['URL']);
  modal.settings[0].change('https://example.org/article');
  await modal.settings.flatMap(setting => setting.buttons).find(button => button.title === 'Save').click();
  assert.equal(modal.closed, true);
  assert.deepEqual(f.opened, ['example.org - article.md']);
  assert.match(f.files.get('example.org - article.md').content, /extraction: pending/);
});

test('save-link immediately saves without a dialog or navigation and does not fetch', async () => {
  const f = fixture();
  const modal = Modal.latest;
  const items = linkMenu(f, 'https://example.org/article');
  assert.equal(items[0].title, 'Save link to Inbox');
  items[0].click();
  await settle();
  assert.equal(Modal.latest, modal);
  assert.deepEqual(f.opened, []);
  assert.equal(f.files.size, 1);
  assert.match(Notice.messages.at(-1), /Saved to Inbox/);
  items[0].click();
  await settle();
  assert.equal(f.files.size, 1);
  assert.match(Notice.messages.at(-1), /Already saved/);
});

test('unsupported links have no save action; invalid manual input keeps the dialog open', async () => {
  const f = fixture();
  assert.deepEqual(linkMenu(f, 'obsidian://open?vault=Other'), []);
  f.commands[0].callback();
  const modal = Modal.latest;
  modal.settings[0].change('not a URL');
  await modal.settings.flatMap(setting => setting.buttons).find(button => button.title === 'Save').click();
  assert.notEqual(modal.closed, true);
  assert.equal(f.files.size, 0);
  assert.ok(Notice.messages.length);
});

test('schema definitions and untyped notes do not block URL capture when Fileclass explains them as null', async () => {
  const f = fixture(async path => path.startsWith('Classes/') || path === 'Welcome.md' ? null : { fileClasses: ['essay'] });
  f.files.set('Classes/clipping.md', { path: 'Classes/clipping.md', content: 'Schema definition' });
  f.files.set('Welcome.md', { path: 'Welcome.md', content: 'Untyped note' });
  f.commands[0].callback();
  const modal = Modal.latest;
  modal.settings[0].change('https://example.org/article');
  await modal.settings.flatMap(setting => setting.buttons).find(button => button.title === 'Save').click();
  assert.equal(modal.closed, true, Notice.messages.join('\n'));
  assert.deepEqual(f.opened, ['example.org - article.md']);
  assert.equal(f.files.get('Classes/clipping.md').content, 'Schema definition');
  assert.equal(f.files.get('Welcome.md').content, 'Untyped note');
});

test('malformed membership responses still block a potentially duplicate URL save', async () => {
  const f = fixture(async () => ({}));
  f.files.set('Existing.md', { path: 'Existing.md', content: 'Existing article' });
  f.commands[0].callback();
  const modal = Modal.latest;
  modal.settings[0].change('https://example.org/article');
  await modal.settings.flatMap(setting => setting.buttons).find(button => button.title === 'Save').click();
  assert.notEqual(modal.closed, true);
  assert.equal(f.files.size, 1);
  assert.match(Notice.messages.at(-1), /membership is unknown/);
});

test('successful manual and link saves hand the saved identity to the shared extraction hook', async () => {
  const triggered = [];
  const f = fixture(undefined, file => triggered.push(file));
  f.commands[0].callback();
  const modal = Modal.latest;
  modal.settings[0].change('https://example.org/article');
  await modal.settings.flatMap(setting => setting.buttons).find(button => button.title === 'Save').click();
  assert.equal(triggered[0], f.files.get('example.org - article.md'));
  linkMenu(f, 'https://example.org/article')[0].click(); await settle();
  assert.equal(triggered.length, 2); assert.equal(triggered[1], triggered[0]);
  assert.equal(f.files.size, 1);
});

test('cancelling manual capture creates nothing', () => {
  const f = fixture();
  f.commands[0].callback();
  const modal = Modal.latest;
  modal.settings.flatMap(setting => setting.buttons).find(button => button.title === 'Cancel').click();
  assert.equal(modal.closed, true);
  assert.equal(f.files.size, 0);
});
