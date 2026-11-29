import { createServer } from 'node:http';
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
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Native reading check timed out.')); }, 25_000);
    pending.set(id, {
      resolve: (result) => {
        clearTimeout(timer);
        result.exceptionDetails ? reject(new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)) : resolve(result.result.value);
      },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}

let requests = 0;
const html = '<title>Pending extraction proof</title><article><h1>Pending extraction proof</h1><p>' +
  'A synthetic article confirms that saved URL capture and pending-note extraction share safe persistence. '.repeat(12) + '</p></article>';
const server = createServer((request, response) => {
  requests++;
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(html);
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const base = 'http://127.0.0.1:' + server.address().port;
try {
  assert.equal(await evaluate('app.vault.adapter.basePath'), vault, 'Refusing a non-sandbox app.');
  const result = await evaluate(`(async () => {
    const base = ${JSON.stringify(base)};
    let phase = 'initialise';
    const wait = async (fn) => {
      for (let i = 0; i < 100; i++) {
        const result = await fn();
        if (result) return result;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('Pending extraction did not reach the expected state: ' + phase);
    };
    const original = app.workspace.activeLeaf;
    const online = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    const fixtures = [];
    const before = new Set(app.vault.getMarkdownFiles().map(file => file.path));
    let leaf;
    const pending = url => '---\\nkind: article\\nurl: ' + url + '\\nreading: later\\nextraction: pending\\n---\\n';
    const saved = async (suffix, offline) => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: !offline });
      const url = base + '/' + suffix;
      const priorDialogs = new Set(activeDocument.querySelectorAll('.modal'));
      app.commands.executeCommandById('arbor:capture-new-article');
      const dialog = await wait(() => [...activeDocument.querySelectorAll('.modal')].find(el => !priorDialogs.has(el) && el.textContent.includes('Save URL to Inbox')));
      const input = dialog.querySelector('input[type=url]');
      input.value = url;
      input.dispatchEvent(new input.ownerDocument.defaultView.Event('input', { bubbles: true }));
      [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Save').click();
      const file = await wait(() => app.vault.getMarkdownFiles().find(file => !before.has(file.path) &&
        app.metadataCache.getFileCache(file)?.frontmatter?.url === url));
      fixtures.push(file);
      await wait(() => !dialog.isConnected);
      return file;
    };
    const complete = async file => {
      try { await wait(async () => {
        const bytes = await app.vault.read(file);
        if (/extraction: complete/.test(bytes)) return true;
        if (!app.plugins.plugins.arbor.pendingExtraction.jobs.has(file) && bytes.includes('synthetic article confirms'))
          throw new Error('Extraction stopped after saving the body.');
        return false;
      }); }
      catch (error) { throw new Error('Extraction not complete for ' + file.path + ': ' + await app.vault.read(file) + ' Notices: ' + [...activeDocument.querySelectorAll('.notice')].map(el => el.textContent).join('; ')); }
    };
    try {
      leaf = app.workspace.getLeaf('tab');
      app.workspace.setActiveLeaf(leaf);
      phase = 'online save';
      const captured = await saved('save-auto', false);
      await complete(captured);
      phase = 'automatic opening';
      const openFile = await app.vault.create('Pending opening proof ' + Date.now() + '.md', pending(base + '/open-auto'));
      fixtures.push(openFile);
      await leaf.openFile(openFile, { state: { mode: 'source', source: true } });
      await complete(openFile);
      const openFileContent = await app.vault.read(openFile);
      await wait(() => leaf.view.getMode() !== 'source' || leaf.view.editor?.getValue() === openFileContent);
      phase = 'offline save';
      const manual = await saved('manual', true);
      if (!/extraction: pending/.test(await app.vault.read(manual))) throw new Error('Offline capture did not remain pending.');
      phase = 'manual command preparation';
      await wait(() => !app.plugins.plugins.arbor.pendingExtraction.jobs.has(manual));
      leaf = app.workspace.activeLeaf;
      if (leaf.view.file !== manual) throw new Error('Offline capture did not open its saved article.');
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      app.commands.executeCommandById('arbor:extract-current-article');
      await complete(manual);
      for (const file of fixtures) {
        const bytes = await app.vault.read(file);
        if (!bytes.includes('synthetic article confirms')) throw new Error('Saved extraction body missing.');
      }
      return { saveAutomaticallyExtracted: true, openingAutomaticallyExtracted: true,
        offlineSaveStayedPending: true, manualCommandExtracted: true };
    } finally {
      if (online) Object.defineProperty(navigator, 'onLine', online);
      else delete navigator.onLine;
      leaf?.detach();
      if (original) app.workspace.setActiveLeaf(original);
      for (const file of fixtures)
        if (app.vault.getAbstractFileByPath(file.path) === file && !before.has(file.path)) await app.vault.delete(file);
    }
  })()`);
  assert.equal(requests, 3, 'Save/open/manual triggers must retrieve each URL only once.');
  console.log(JSON.stringify({ ...result, requests }));
} finally {
  socket.close();
  await new Promise(resolve => server.close(resolve));
}
