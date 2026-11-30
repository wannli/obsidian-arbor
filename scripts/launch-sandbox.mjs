import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSandboxPath } from './sandbox-paths.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const sandbox = join(repository, '.sandbox');
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--debug')) {
  throw new Error(
    'Only --debug is accepted; this command opens only the repository-owned sandbox.',
  );
}
const markerPath = join(sandbox, 'vault/.arbor-sandbox.json');
await assertSandboxPath(repository, markerPath);
const marker = JSON.parse(await readFile(markerPath));
if (marker.purpose !== 'arbor-synthetic-vault' || marker.repository !== repository) {
  throw new Error('Run sandbox:setup first; refusing an unowned sandbox.');
}
for (const name of ['profile', 'home', 'config', 'cache', 'data']) {
  const path = join(sandbox, name);
  await assertSandboxPath(repository, path);
  await mkdir(path, { recursive: true });
}
const registryPath = join(sandbox, 'profile/obsidian.json');
await assertSandboxPath(repository, registryPath);
const registry = JSON.parse(await readFile(registryPath));
const registered = Object.values(registry.vaults ?? {});
if (registered.length !== 1 || registered[0]?.path !== join(sandbox, 'vault')) {
  throw new Error(
    'Sandbox profile must reference only its repository-owned vault; refusing a changed vault registry.',
  );
}
const flags = [`--user-data-dir=${join(sandbox, 'profile')}`];
if (args[0] === '--debug')
  flags.push('--remote-debugging-port=19223', '--remote-debugging-address=127.0.0.1');
const child = spawn(process.env.OBSIDIAN_BIN || 'obsidian', flags, {
  stdio: 'inherit',
  env: {
    ...process.env,
    HOME: join(sandbox, 'home'),
    XDG_CONFIG_HOME: join(sandbox, 'config'),
    XDG_CACHE_HOME: join(sandbox, 'cache'),
    XDG_DATA_HOME: join(sandbox, 'data'),
  },
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
