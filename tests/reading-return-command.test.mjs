import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleTest } from './support/bundle.mjs';
import { stringify } from 'yaml';

const { Arbor, Notice, TFile, flushPositionBeforeNavigation } = await bundleTest(
  "export {default as Arbor} from './src/main.ts'; export {Notice, TFile} from 'obsidian'; export {flushPositionBeforeNavigation} from './src/reading/commands.ts';",
  {
    external: ['file:*'],
    loader: { '.md': 'text' },
    banner: {
      js: `import {createRequire} from 'node:module'; const require = createRequire(${JSON.stringify(new URL('../package.json', import.meta.url).href)});`,
    },
    obsidian: `
      export {parse as parseYaml, stringify as stringifyYaml} from ${JSON.stringify(new URL('../node_modules/yaml/dist/index.js', import.meta.url).href)};
      export {TFile, MarkdownView, Notice, parseLinktext} from ${JSON.stringify(new URL('./support/obsidian.mjs', import.meta.url).href)};
      export class TFolder {}
      export const Platform = {isDesktopApp: false};

      export class MarkdownRenderChild {}
      export class SuggestModal {}
      export class AbstractInputSuggest {}
      export const editorInfoField = {};

      export class Modal {}
      export class ItemView {}
      export {setIcon, setTooltip} from ${JSON.stringify(new URL('./support/queue-host.mjs', import.meta.url).href)};
      export class Menu {}
      export class Scope {}
      export class Setting {}
      export class PluginSettingTab {}

      export function requestUrl() { throw Error('Return must not fetch'); }
      export function getFrontMatterInfo(text) {
        const match = text.match(/^---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/);
        return {exists: !!match, frontmatter: match?.[1] ?? '', contentStart: match?.[0].length ?? 0};
      }
      export class Plugin {
        commands = new Map(); protocols = new Map();
        constructor(app) { this.app = app; }
        async loadData() { return {}; }
        addCommand(command) { this.commands.set(command.id, command); }
        registerObsidianProtocolHandler(name, handler) { this.protocols.set(name, handler); }
        registerEvent() {} registerView() {} addSettingTab() {}
        registerMarkdownPostProcessor() {} registerEditorExtension() {} register() {}
      }
    `,
  },
);

async function fixture(values) {
  Notice.messages.length = 0;
  const files = values.map((value, index) => ({
    file: new TFile(`${index}.md`),
    bytes: `---\n${stringify({ kind: 'article', ...value })}---\nArticle body.\n`,
  }));
  const opened = [];
  const revealed = [];
  const fileclass = {
    settings: { classFilesPath: 'Classes', fileClassAlias: 'kind' },
    api: {
      version: '1.1',
      async listFileClasses() {
        return [];
      },
      async getSchema() {
        return {};
      },
      async listNotes() {
        return files.map(({ file }) => ({ path: file.path, values: {} }));
      },
      async explain() {
        return { fileClasses: ['article'], fields: [] };
      },
    },
  };
  const app = {
    plugins: { getPlugin: () => fileclass },
    workspace: {
      getLeavesOfType: () => [],
      async ensureSideLeaf(type, side) {
        revealed.push([type, side]);
        return { view: {} };
      },
      async revealLeaf() {
        revealed.push(['reveal']);
      },
      getActiveFile: () => null,
      on: () => ({}),
      onLayoutReady() {},
      getLeaf: () => ({
        async openFile(file) {
          opened.push(file.path);
        },
      }),
    },
    metadataCache: { on: () => ({}) },
    vault: {
      on: () => ({}),
      getName: () => 'Synthetic Vault',
      getAbstractFileByPath: (path) => files.find(({ file }) => file.path === path)?.file ?? null,
      getFileByPath: (path) => files.find(({ file }) => file.path === path)?.file ?? null,
      read: async (file) => files.find((row) => row.file === file).bytes,
    },
  };
  const plugin = new Arbor(app);
  await plugin.onload();
  return { plugin, opened, revealed, files, notices: Notice.messages };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('queue navigation waits for position writes without inheriting an already-reported failure', async () => {
  const calls = [];
  await flushPositionBeforeNavigation(
    {
      flush() {
        calls.push('flush');
      },
    },
    {
      async drain() {
        calls.push('drain');
        throw new Error('Deleted prior article');
      },
    },
  );
  assert.deepEqual(calls, ['flush', 'drain']);
  await assert.rejects(
    flushPositionBeforeNavigation(
      {
        flush() {
          throw new Error('Capture unavailable');
        },
      },
      { async drain() {} },
    ),
    /Capture unavailable/,
  );
});

test('production registers deletion only through the composed safe-delete service', async () => {
  const f = await fixture([{ reading: 'inbox' }]);
  assert.ok(f.plugin.commands.has('delete-article-next'));
  f.plugin.onunload();
});

test('registered return command opens the dog-ear without changing article bytes or fetching', async () => {
  const f = await fixture([
    { dog_ear: true, reading: 'stream', bookmark: 'Article body.' },
    { reading: 'inbox' },
  ]);
  const before = f.files.map((row) => row.bytes);
  await f.plugin.commands.get('open-dog-ear').callback();
  await f.plugin.commands.get('return-to-dog-ear').callback();
  assert.deepEqual(f.opened, ['0.md', '0.md']);
  assert.deepEqual(
    f.files.map((row) => row.bytes),
    before,
  );
  f.plugin.onunload();
});

test('registered vault-aware URI ignores other vaults and opens the same return target', async () => {
  const f = await fixture([
    { reading: 'inbox', published: '2026-01-01' },
    { reading: 'inbox', published: '2026-02-01' },
  ]);
  const handler = f.plugin.protocols.get('arbor');
  handler({ vault: 'Other', view: 'dog-ear' });
  await settle();
  assert.deepEqual(f.opened, []);
  handler({ vault: 'Synthetic Vault', view: 'dog-ear' });
  await settle();
  assert.deepEqual(f.opened, ['1.md']);
  f.plugin.onunload();
});

test('vault-aware reading-list URI reveals a reading list without opening an article', async () => {
  const f = await fixture([{ reading: 'inbox' }]);
  const handler = f.plugin.protocols.get('arbor');
  handler({ vault: 'Other', view: 'list', queue: 'later' });
  await settle();
  assert.deepEqual(f.revealed, []);
  handler({ vault: 'Synthetic Vault', view: 'list', queue: 'later' });
  await settle();
  assert.deepEqual(f.revealed, [['arbor-reading-queues', 'left'], ['reveal']]);
  assert.deepEqual(f.opened, []);
  f.plugin.onunload();
});

test('ambiguous and empty returns show an explanation without opening or rewriting a note', async () => {
  const multiple = await fixture([{ dog_ear: true }, { dog_ear: true }]);
  await multiple.plugin.commands.get('return-to-dog-ear').callback();
  assert.deepEqual(multiple.opened, []);
  assert.match(multiple.notices.at(-1), /Multiple dog-eared articles/u);
  multiple.plugin.onunload();
  const empty = await fixture([{ reading: 'done' }]);
  await empty.plugin.commands.get('return-to-dog-ear').callback();
  assert.deepEqual(empty.opened, []);
  assert.match(empty.notices.at(-1), /No dog-eared article/u);
  empty.plugin.onunload();
});
