import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  stdin: { contents: "export {registerArticleExtraction} from './src/article-extraction-command.ts'; export {Modal, requests} from 'obsidian';", resolveDir: fileURLToPath(new URL('../', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  plugins: [{ name: 'extraction-host', setup(builder) {
    builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'host' }));
    builder.onLoad({ filter: /.*/, namespace: 'host' }, () => ({ contents: `
      export let requests = 0;
      export function requestUrl() { requests++; throw new Error('No network allowed in this check'); }
      export class Notice {}
      export class Modal {
        static latest;
        constructor(app) { this.app = app; this.settings = []; this.contentEl = { settings: this.settings, createEl() {}, empty() {} }; Modal.latest = this; }
        setTitle(title) { this.title = title; }
        open() { this.onOpen(); }
        close() { this.onClose(); }
      }
      export class Setting {
        constructor(el) { el.settings.push(this); }
        setName(name) { this.name = name; return this; }
        setDesc() { return this; }
        addText(callback) {
          const text = { setPlaceholder: () => text, onChange: change => { this.change = change; return text; } };
          callback(text); return this;
        }
        addButton(callback) {
          const button = { setButtonText: () => button, setCta: () => button, setDisabled: () => button,
            onClick: click => { this.click = click; return button; } };
          callback(button); return this;
        }
      }
    ` }));
  } }],
});
const host = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('explicit extraction remains independently registered and opening its dialog does not fetch', () => {
  const commands = [];
  host.registerArticleExtraction({ app: {}, addCommand: command => commands.push(command) }, () => null, () => 'article');
  assert.equal(commands[0].id, 'capture-and-extract-new-article');
  assert.notEqual(commands[0].id, 'capture-new-article', 'offline URL capture retains its own command');
  commands[0].callback();
  assert.deepEqual(host.Modal.latest.settings.filter(setting => setting.change).map(setting => setting.name), ['Article URL', 'New note name']);
  assert.equal(host.requests, 0);
});
