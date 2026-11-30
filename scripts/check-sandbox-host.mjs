import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { connect } from './support/host.mjs';
import { assertSandboxPath } from './sandbox-paths.mjs';

const args = process.argv.slice(2);
assert.ok(
  args.length === 0 || (args.length === 1 && args[0] === '--occupied'),
  'Only --occupied is accepted; the sandbox target cannot be overridden',
);
const occupiedOnly = args[0] === '--occupied';
const schemaNames = [
  'article',
  'feed',
  'clipping',
  'person',
  'entity',
  'location',
  'topic',
  'claim',
  'ground',
  'warrant',
  'backing',
  'question',
];
const repository = fileURLToPath(new URL('../', import.meta.url));
const safe = (url) => assertSandboxPath(repository, fileURLToPath(url));
const root = new URL('../.sandbox/', import.meta.url);
const vault = fileURLToPath(new URL('vault', root));
const evidence = new URL('evidence/', root);
await safe(new URL('vault/', root));
await safe(evidence);
const host = await connect({ timeout: 15_000 });
const { call, evaluate, errors } = host;
async function digest(path) {
  const url = new URL(`vault/${path}`, root);
  await safe(url);
  return createHash('sha256')
    .update(await readFile(url))
    .digest('hex');
}
async function saveEvidence(name, data) {
  const url = new URL(name, evidence);
  await safe(url);
  await writeFile(url, data);
}

let settingsSession;
let verified = false;
const settingsIdentity = `__arborSandboxCheck${randomUUID().replaceAll('-', '')}`;
try {
  // No command, UI, or property mutation is allowed until the active target proves its identity.
  assert.equal(await evaluate('app.vault.adapter.basePath'), vault, 'Refusing a non-sandbox vault');
  const markerPath = new URL('vault/.arbor-sandbox.json', root);
  await safe(markerPath);
  const marker = JSON.parse(await readFile(markerPath));
  assert.equal(marker.purpose, 'arbor-synthetic-vault');
  assert.equal(marker.repository, fileURLToPath(new URL('../', import.meta.url)));
  verified = true;
  await evaluate('app.setting.close(); void 0;');
  await call('Page.bringToFront');
  const focused = await evaluate(`new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); window.removeEventListener('focus', changed); window.removeEventListener('focusin', changed); };
    const check = () => { if (activeDocument === document) { cleanup(); resolve(true); } };
    const changed = () => queueMicrotask(check);
    const timer = setTimeout(() => { cleanup(); reject(new Error('Sandbox vault document did not gain native focus')); }, 3000);
    window.addEventListener('focus', changed);
    window.addEventListener('focusin', changed);
    window.focus();
    check();
  })`);
  assert.equal(focused, true, 'Native dialogs must target the focused sandbox vault document');
  await call('Runtime.enable');
  errors.length = 0;
  await evaluate(`for (const modal of [...document.querySelectorAll('.modal')]) {
    if (modal.querySelector('.modal-title')?.textContent === 'Supplied Fileclass schemas') {
      [...modal.querySelectorAll('button')].find(button => button.textContent.trim() === 'Close')?.click();
    }
  }`);
  const initial = JSON.parse(
    await evaluate(`(async () => JSON.stringify({
    title: document.title, plugins: Object.keys(app.plugins.plugins),
    api: app.plugins.plugins.fileclass?.api?.version,
    classes: await app.plugins.plugins.fileclass?.api?.listFileClasses(),
    command: !!app.commands.commands['arbor:load-supplied-schemas'],
    relationshipBase: !!app.vault.getAbstractFileByPath('arbor-relationships.base'),
  }))()`),
  );
  assert.ok(
    initial.plugins.includes('fileclass') && initial.plugins.includes('arbor'),
    'Trust only this synthetic vault and enable its two plugins first',
  );
  assert.equal(initial.api, '1.1');
  assert.equal(initial.command, true);
  if (occupiedOnly) {
    assert.deepEqual(initial.classes.map(({ name }) => name).sort(), [...schemaNames].sort());
    assert.equal(
      initial.relationshipBase,
      true,
      'Occupied proof requires the existing native Base too.',
    );
  } else {
    assert.deepEqual(
      initial.classes,
      [],
      'Fresh proof requires an empty class folder. Existing definitions are never deleted; use --occupied for a nondestructive repeat.',
    );
    assert.equal(
      initial.relationshipBase,
      false,
      'Fresh proof requires an unoccupied native Base path. Existing assets are never deleted.',
    );
  }
  const protectedPaths = [
    'Welcome.md',
    'Example article.md',
    'Example feed.md',
    'Example clipping.md',
    '.obsidian/plugins/fileclass/data.json',
    '.obsidian/community-plugins.json',
    '.obsidian/plugins/arbor/main.js',
    '.obsidian/plugins/arbor/manifest.json',
    ...(occupiedOnly
      ? ['arbor-relationships.base', ...schemaNames.map((name) => `Classes/${name}.md`)]
      : []),
  ];
  const before = Object.fromEntries(
    await Promise.all(protectedPaths.map(async (path) => [path, await digest(path)])),
  );
  const waitForResults = (trigger) => `new Promise((resolve, reject) => {
    const previous = new Set(document.querySelectorAll('.modal'));
    const timer = setTimeout(() => { observer.disconnect(); reject(new Error('No schema result modal')); }, 10000);
    const finish = () => {
      const modal = [...document.querySelectorAll('.modal')].find(el => !previous.has(el) && el.querySelector('.modal-title')?.textContent === 'Supplied Fileclass schemas');
      if (!modal) return;
      clearTimeout(timer); observer.disconnect(); resolve(modal.textContent);
    };
    const observer = new MutationObserver(finish);
    observer.observe(document.body, { subtree: true, childList: true });
    try { ${trigger} } catch (error) {
      clearTimeout(timer); observer.disconnect(); reject(error);
    }
    finish();
  })`;
  const runCommand = waitForResults(
    `if (!app.commands.executeCommandById('arbor:load-supplied-schemas')) throw new Error('Arbor command unavailable');`,
  );
  const closeResults = `for (const modal of [...document.querySelectorAll('.modal')]) {
    if (modal.querySelector('.modal-title')?.textContent === 'Supplied Fileclass schemas') {
      [...modal.querySelectorAll('button')].find(button => button.textContent.trim() === 'Close')?.click();
    }
  }`;
  const first = await evaluate(runCommand);
  const firstOutcome = occupiedOnly
    ? /occupied path left untouched/gu
    : /Created and recognised by Fileclass/gu;
  assert.equal(
    (first.match(firstOutcome) || []).length,
    schemaNames.length + (occupiedOnly ? 1 : 0),
    first,
  );
  if (!occupiedOnly)
    assert.equal((first.match(/Created and readback verified/gu) || []).length, 1, first);
  const relationshipBaseHash = await digest('arbor-relationships.base');
  const recognition = JSON.parse(
    await evaluate(`(async () => {
    const api = app.plugins.plugins.fileclass.api;
    return JSON.stringify({classes: await api.listFileClasses(),
      schemas: await Promise.all(${JSON.stringify(schemaNames)}.map(name => api.getSchema(name))),
      bindings: await Promise.all(['Example article.md','Example feed.md','Example clipping.md'].map(path => api.explain(path)))});
  })()`),
  );
  assert.deepEqual(
    recognition.schemas.map(({ name, fields }) => [name, fields.length]),
    [
      ['article', 10],
      ['feed', 6],
      ['clipping', 3],
      ...schemaNames.slice(3).map((name) => [name, 0]),
    ],
  );
  assert.deepEqual(
    recognition.bindings.map(({ fileClasses }) => fileClasses),
    [['article'], ['feed'], ['clipping']],
  );
  await safe(evidence);
  await mkdir(evidence, { recursive: true });
  const screenshot = async (name, sessionId) => {
    const result = await call('Page.captureScreenshot', { format: 'png' }, sessionId);
    await saveEvidence(name, Buffer.from(result.data, 'base64'));
  };
  await screenshot(occupiedOnly ? 'schemas-occupied-desktop.png' : 'schemas-created-desktop.png');
  const schemaHashes = Object.fromEntries(
    await Promise.all(schemaNames.map(async (name) => [name, await digest(`Classes/${name}.md`)])),
  );
  await evaluate(`(async () => {
    await app.plugins.unloadPlugin('arbor');
    if ([...document.querySelectorAll('.modal-title')].some(el => el.textContent === 'Supplied Fileclass schemas')) {
      throw new Error('Arbor result modal survived plugin unload');
    }
    await app.plugins.loadPlugin('arbor');
  })()`);
  const repeated = await evaluate(runCommand);
  assert.equal(
    (repeated.match(/occupied path left untouched/gu) || []).length,
    schemaNames.length + 1,
    repeated,
  );
  for (const [name, hash] of Object.entries(schemaHashes))
    assert.equal(await digest(`Classes/${name}.md`), hash);
  await call('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await screenshot('schemas-occupied-narrow-desktop.png');
  await evaluate(`${closeResults}; app.setting.open(); app.setting.openTabById('arbor'); void 0;`);
  // Current Obsidian may put Settings in a native popout rather than the vault document.
  const separateSettings = await evaluate(
    'app.setting.activeTab.containerEl.ownerDocument !== document',
  );
  if (separateSettings) {
    // Mark only the verified app's Settings window; a title alone is not vault identity.
    await evaluate(`app.setting.win[${JSON.stringify(settingsIdentity)}] = true; void 0;`);
    const { targetInfos } = await call('Target.getTargets');
    for (const candidate of targetInfos.filter(({ title }) => title.startsWith('Settings -'))) {
      const { sessionId } = await call('Target.attachToTarget', {
        targetId: candidate.targetId,
        flatten: true,
      });
      if (await evaluate(`globalThis[${JSON.stringify(settingsIdentity)}] === true`, sessionId)) {
        settingsSession = sessionId;
        break;
      }
      await call('Target.detachFromTarget', { sessionId });
    }
    assert.ok(settingsSession, 'Only the verified sandbox Settings popout may be inspected');
    await call('Page.bringToFront', {}, settingsSession);
    await call('Runtime.enable', {}, settingsSession);
    await call(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 1, mobile: false },
      settingsSession,
    );
  }
  const settings = await evaluate(
    `document.querySelector('.vertical-tab-content')?.textContent || document.body.textContent`,
    settingsSession,
  );
  assert.match(settings, /Load Fileclass schemas/u);
  assert.match(settings, /binding property: kind/u);
  await screenshot('settings-narrow-desktop.png', settingsSession);
  const settingsResult = await evaluate(
    waitForResults(`
    const button = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Load' && el.getAttribute('aria-label') === 'Load supplied Fileclass schemas');
    if (!button) throw new Error('Native settings action unavailable');
    button.click();
  `),
    settingsSession,
  );
  assert.equal(
    (settingsResult.match(/occupied path left untouched/gu) || []).length,
    schemaNames.length + 1,
    settingsResult,
  );
  await evaluate(closeResults, settingsSession);
  if (settingsSession) await call('Emulation.clearDeviceMetricsOverride', {}, settingsSession);
  await call('Emulation.clearDeviceMetricsOverride');
  for (const [path, hash] of Object.entries(before))
    assert.equal(await digest(path), hash, `Preserve ${path}`);
  assert.equal(
    await digest('arbor-relationships.base'),
    relationshipBaseHash,
    'Preserve native relationship Base',
  );
  assert.deepEqual(errors, [], 'No app exceptions or console.error during the exercised actions');
  const report = {
    date: new Date().toISOString(),
    mode: occupiedOnly ? 'occupied-only' : 'fresh-creation',
    vault,
    initial,
    first,
    repeated,
    settingsResult,
    settingsInNativePopout: separateSettings,
    modalUnloadCleanup: true,
    recognition,
    relationshipBaseHash,
    protectedHashes: before,
    consoleErrors: errors,
    limits:
      'Desktop Obsidian only. Narrow desktop emulation is not iOS, Android, Boox, touch, or e-ink proof.',
  };
  await saveEvidence(
    occupiedOnly ? 'host-check-occupied.json' : 'host-check.json',
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log(
    `PASS (${occupiedOnly ? 'occupied-only repeat' : 'fresh creation without Fileclass restart'}): native command/settings actions, kind binding, occupied paths preserved, modal unload cleanup, desktop/narrow screenshots, protected files unchanged, no errors during actions.`,
  );
  console.log(`Evidence: ${fileURLToPath(evidence)}`);
} finally {
  if (verified) {
    await evaluate(`delete app.setting.win?.[${JSON.stringify(settingsIdentity)}]; void 0;`).catch(
      () => {},
    );
    if (settingsSession)
      await call('Emulation.clearDeviceMetricsOverride', {}, settingsSession).catch(() => {});
    await call('Emulation.clearDeviceMetricsOverride').catch(() => {});
  }
  host.close();
}
