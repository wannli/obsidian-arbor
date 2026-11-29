import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assertSandboxPath } from './sandbox-paths.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const markerPath = new URL('../.sandbox/vault/.arbor-sandbox.json', import.meta.url);
await assertSandboxPath(repository, fileURLToPath(markerPath));
const marker = JSON.parse(await readFile(markerPath, 'utf8'));
assert.equal(marker.repository, repository);
assert.equal(marker.purpose, 'arbor-synthetic-vault');
const vault = fileURLToPath(new URL('../.sandbox/vault', import.meta.url));
const targets = await (await fetch('http://127.0.0.1:19223/json/list', {
  signal: AbortSignal.timeout(3_000),
})).json();
const target = targets.find(({ url }) => url === 'app://obsidian.md/index.html');
assert.ok(target, 'Open only the repository-owned sandbox with --debug first.');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let sequence = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const event = JSON.parse(data);
  const request = pending.get(event.id);
  if (!request) return;
  pending.delete(event.id);
  event.error ? request.reject(new Error(JSON.stringify(event.error))) : request.resolve(event.result);
});
function evaluate(expression) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Native reading check timed out.')); }, 12_000);
    pending.set(id, {
      resolve: (result) => {
        clearTimeout(timer);
        result.exceptionDetails ? reject(new Error(result.exceptionDetails.text)) : resolve(result.result.value);
      },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}
try {
  assert.equal(await evaluate('app.vault.adapter.basePath'), vault, 'Refusing a non-sandbox app.');
  const result = await evaluate(`(async () => {
    const original = app.workspace.activeLeaf;
    const arbor = app.plugins.plugins.arbor;
    const alias = app.plugins.plugins.fileclass?.settings?.fileClassAlias;
    if (!arbor || !alias || !/^[-\\w]+$/.test(alias)) throw new Error('Fixture plugins are unavailable.');
    const path = 'Arbor button proof ' + Date.now() + '.md';
    if (app.vault.getAbstractFileByPath(path)) throw new Error('Synthetic fixture path occupied.');
    const markdown = '---\\n' + alias + ': ' + JSON.stringify(arbor.articleClass) + '\\n---\\n\\n' +
      Array.from({ length: 160 }, (_, i) => 'Paragraph ' + i + ' ' + 'reading passage '.repeat(22)).join('\\n\\n');
    const file = await app.vault.create(path, markdown);
    let leaf;
    try {
      leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(file);
      const waitFor = async (check) => {
        for (let i = 0; i < 40; i++) {
          const value = check();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error('The new article did not enter native reading mode with rendered text.');
      };
      const view = await waitFor(() => leaf.view?.file === file && leaf.view.getMode?.() === 'preview'
        && leaf.view.previewMode?.containerEl?.textContent?.length > 100 ? leaf.view : null);
      const root = view.previewMode.containerEl;
      const actions = () => [...view.containerEl.querySelectorAll('[aria-label]')];
      const button = (name) => actions().find((element) => element.getAttribute('aria-label') === name);
      await waitFor(() => button('Show page buttons') || button('Hide page buttons'));
      const enabledBefore = !!button('Hide page buttons');
      if (!enabledBefore) button('Show page buttons').click();
      try {
        const viewport = await waitFor(() => [root, ...root.querySelectorAll('*')].find((element) =>
          /auto|scroll/.test(getComputedStyle(element).overflowY)
          && element.clientHeight > 100 && element.scrollHeight > element.clientHeight));
        let next = 0, previous = 0;
        for (let i = 0; i < 35; i++) {
          const before = viewport.scrollTop, end = viewport.scrollHeight - viewport.clientHeight;
          button('Next screenful')?.click();
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (before < end - 2 && viewport.scrollTop <= before)
            throw new Error('Next screenful stopped before the end of the article.');
          next++;
        }
        for (let i = 0; i < 35; i++) {
          const before = viewport.scrollTop;
          button('Previous screenful')?.click();
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (before > 2 && viewport.scrollTop >= before)
            throw new Error('Previous screenful did not move back.');
          previous++;
        }
        return { next, previous, finalTop: viewport.scrollTop, mode: view.getMode() };
      } finally { if (!enabledBefore) button('Hide page buttons')?.click(); }
    } finally {
      const wasActive = app.workspace.activeLeaf === leaf;
      leaf?.detach();
      if (wasActive && original) app.workspace.setActiveLeaf(original);
      if (app.vault.getAbstractFileByPath(file.path) === file && file.path === path)
        await app.vault.delete(file);
    }
  })()`);
  console.log(JSON.stringify(result));
} finally { socket.close(); }
