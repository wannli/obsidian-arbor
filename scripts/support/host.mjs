// CDP access is restricted to this repository's synthetic vault.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assertSandboxPath } from '../sandbox-paths.mjs';

export const repository = fileURLToPath(new URL('../../', import.meta.url));
export const sandbox = new URL('../../.sandbox/', import.meta.url);
export async function safe(url) {
  await assertSandboxPath(repository, fileURLToPath(url));
}
export async function assertOwnedSandbox() {
  const marker = new URL('vault/.arbor-sandbox.json', sandbox);
  await safe(marker);
  const identity = JSON.parse(await readFile(marker));
  assert.equal(identity.repository, repository);
  assert.equal(identity.purpose, 'arbor-synthetic-vault');
}

export async function connect({ timeout = 20_000 } = {}) {
  await assertOwnedSandbox();
  const targets = await (
    await fetch('http://127.0.0.1:19223/json/list', {
      signal: AbortSignal.timeout(3_000),
    })
  ).json();
  const target = targets.find((t) => t.url === 'app://obsidian.md/index.html');
  assert.ok(target, 'Open only the repository sandbox with --debug first');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener('open', opened);
      socket.removeEventListener('error', failed);
    };
    const opened = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      socket.close();
      reject(new Error('CDP connection failed'));
    };
    const timer = setTimeout(failed, timeout);
    socket.addEventListener('open', opened, { once: true });
    socket.addEventListener('error', failed, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  const errors = [];
  const rejectPending = () => {
    for (const waiter of pending.values()) waiter.reject(new Error('CDP connection closed'));
    pending.clear();
  };
  socket.addEventListener('close', rejectPending);
  socket.addEventListener('error', rejectPending);
  socket.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    if (event.id) {
      const waiter = pending.get(event.id);
      if (!waiter) return;
      pending.delete(event.id);
      event.error
        ? waiter.reject(new Error(JSON.stringify(event.error)))
        : waiter.resolve(event.result);
    } else if (
      event.method === 'Runtime.exceptionThrown' ||
      (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error')
    ) {
      errors.push(event);
    }
  });
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) {
        reject(new Error('CDP connection closed'));
        return;
      }
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out: ${method}`));
      }, timeout);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      } catch (error) {
        pending.get(id).reject(error);
        pending.delete(id);
      }
    });
  }
  async function evaluate(expression, sessionId) {
    const response = await call(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
    );
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  try {
    assert.equal(
      await evaluate('app.vault.adapter.basePath'),
      fileURLToPath(new URL('vault', sandbox)),
      'Never operate against another vault',
    );
    await call('Page.bringToFront');
    await call('Runtime.enable');
    errors.length = 0;
  } catch (error) {
    socket.close();
    throw error;
  }
  return {
    call,
    evaluate,
    errors,
    async save(name, data) {
      const directory = new URL('evidence/native-reading/', sandbox);
      await safe(directory);
      await mkdir(directory, { recursive: true });
      const path = new URL(name, directory);
      await safe(path);
      await writeFile(path, data);
    },
    async screenshot(name) {
      await call('Page.bringToFront');
      const clip = await evaluate('({x:0,y:0,width:innerWidth,height:innerHeight,scale:1})');
      const image = await call('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
        clip,
      });
      await this.save(name, Buffer.from(image.data, 'base64'));
    },
    close() {
      rejectPending();
      socket.close();
    },
  };
}
