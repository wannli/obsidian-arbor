import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect } from './support/host.mjs';

const host = await connect({ timeout: 30_000 });
let requests = 0;
const server = createServer((_request, response) => {
  requests++;
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(
    '<title>Recovered shortcut article</title><article><h1>Recovered shortcut article</h1><p>' +
      'Synthetic native capture text proves that a source-link note becomes a readable article without opening it. '.repeat(
        12,
      ) +
      '</p></article>',
  );
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const result = await host.evaluate(String.raw`(async () => {
    const base = ${JSON.stringify(base)};
    const id = 'Native capture proof ' + Date.now();
    const original = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    const fixtures = new Map(), folders = [];
    const wait = async (label, check) => {
      for (let i = 0; i < 150; i++) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('Native capture proof timed out: ' + label);
    };
    const create = async (path, body) => {
      const file = await app.vault.create(path, body);
      fixtures.set(file, body);
      return file;
    };
    const snapshot = async file => fixtures.set(file, await app.vault.read(file));
    const plugin = app.plugins.plugins.arbor;
    const alias = plugin.configuration().bindingProperty;
    const role = plugin.articleClass;
    const pending = url => '---\n' + alias + ': ' + JSON.stringify(role) + '\nurl: ' + JSON.stringify(url) + '\nreading: inbox\nextraction: pending\n---\n';
    try {
      for (const path of ['Reading', 'Reading/Inbox']) {
        if (!app.vault.getAbstractFileByPath(path)) { await app.vault.createFolder(path); folders.push(path); }
      }
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
      const link = '[Saved title\nShare label](' + base + '/legacy)';
      const legacy = await create('Reading/Inbox/' + id + '.md', link);
      await wait('offline conversion', async () => /extraction: pending/.test(await app.vault.read(legacy)));
      await snapshot(legacy);
      if (!(await app.vault.read(legacy)).endsWith(link)) throw new Error('Offline capture lost its source link.');
      const authored = await create('Reading/Inbox/' + id + ' authored.md', link + '\nMy own writing.');
      const ordinary = await create(id + ' ordinary.md', link);
      const shortcut = await create(id + ' shortcut.md', pending(base + '/shortcut'));
      await new Promise(resolve => setTimeout(resolve, 600));
      if (await app.vault.read(authored) !== fixtures.get(authored)) throw new Error('Authored text changed.');
      if (await app.vault.read(ordinary) !== fixtures.get(ordinary)) throw new Error('General link note was adopted.');
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      window.dispatchEvent(new Event('online'));
      for (const file of [legacy, shortcut]) {
        await wait('extraction ' + file.path, async () => /extraction: complete/.test(await app.vault.read(file)));
        await snapshot(file);
        if (!(await app.vault.read(file)).includes('Synthetic native capture text')) throw new Error('Extracted text missing.');
        await wait('Fileclass membership', async () => (await app.plugins.plugins.fileclass.api.explain(file.path))?.fileClasses?.includes(role));
        await wait('Inbox membership', async () => (await plugin.queues.list('inbox')).some(entry => entry.path === file.path));
      }
      // Restart, not another arrival event, must recover an offline typed capture too.
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
      const startup = await create(id + ' startup.md', pending(base + '/startup'));
      await new Promise(resolve => setTimeout(resolve, 600));
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      await app.plugins.disablePlugin('arbor');
      await app.plugins.enablePlugin('arbor');
      await wait('startup recovery', async () => /extraction: complete/.test(await app.vault.read(startup)));
      await snapshot(startup);
      await new Promise(resolve => setTimeout(resolve, 800));
      return { offlineSourcePreserved: true, legacyRecoveredInPlace: true, folderIndependentShortcut: true,
        restartRecovery: true, articleAndInboxMembership: true, authoredAndGeneralLinksPreserved: true };
    } finally {
      if (original) Object.defineProperty(navigator, 'onLine', original); else delete navigator.onLine;
      for (const [file, bytes] of fixtures) {
        if (app.vault.getAbstractFileByPath(file.path) !== file) throw new Error('Fixture identity changed: ' + file.path);
        if (await app.vault.read(file) !== bytes) throw new Error('Fixture changed before cleanup: ' + file.path);
        await app.vault.delete(file);
      }
      for (const path of folders.reverse()) {
        const folder = app.vault.getAbstractFileByPath(path);
        if (folder?.children?.length === 0) await app.vault.delete(folder, true);
      }
    }
  })()`);
  assert.equal(requests, 3, 'Each eligible article must retrieve exactly once.');
  assert.equal(host.errors.length, 0, 'No host exceptions.');
  const evidence = { ...result, requests, cleanupVerified: true };
  await host.save('native-capture.json', JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence));
} finally {
  host.close();
  await new Promise((resolve) => server.close(resolve));
}
