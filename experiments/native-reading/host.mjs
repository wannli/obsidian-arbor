// THROWAWAY native-host feasibility harness. Not part of the Arbor plugin.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assertSandboxPath } from '../../scripts/sandbox-paths.mjs';

export const repository = fileURLToPath(new URL('../../', import.meta.url));
export const sandbox = new URL('../../.sandbox/', import.meta.url);
export async function safe(url) { await assertSandboxPath(repository, fileURLToPath(url)); }
export async function assertOwnedSandbox() {
  const marker = new URL('vault/.arbor-sandbox.json', sandbox);
  await safe(marker);
  assert.equal(JSON.parse(await readFile(marker)).repository, repository);
}
export async function connect() {
  await assertOwnedSandbox();
  const targets = await (await fetch('http://127.0.0.1:19223/json/list')).json();
  const target = targets.find(t => t.url === 'app://obsidian.md/index.html');
  assert.ok(target, 'Open only the repository sandbox with --debug first');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    if (event.id) {
      const waiter = pending.get(event.id);
      if (!waiter) return;
      pending.delete(event.id);
      event.error ? waiter.reject(new Error(JSON.stringify(event.error))) : waiter.resolve(event.result);
    } else if (event.method === 'Runtime.exceptionThrown' || (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error')) {
      errors.push(event);
    }
  });
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 20000);
      pending.set(id, { resolve: value => { clearTimeout(timeout); resolve(value); }, reject: error => { clearTimeout(timeout); reject(error); } });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  assert.equal(await evaluate('app.vault.adapter.basePath'), fileURLToPath(new URL('vault', sandbox)), 'Never operate against another vault');
  await call('Page.bringToFront');
  await call('Runtime.enable');
  errors.length = 0;
  return {
    call, evaluate, errors,
    async save(name, data) {
      const directory = new URL('evidence/native-reading/', sandbox);
      await safe(directory); await mkdir(directory, { recursive: true });
      const path = new URL(name, directory); await safe(path); await writeFile(path, data);
    },
    async screenshot(name) {
      await call('Page.bringToFront');
      const clip = await evaluate('({x:0,y:0,width:innerWidth,height:innerHeight,scale:1})');
      const image = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, clip });
      await this.save(name, Buffer.from(image.data, 'base64'));
    },
    close() { socket.close(); },
  };
}
