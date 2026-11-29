import { mkdir, copyFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { assertDevBranch } from './sandbox-source.mjs';

const root = new URL('../', import.meta.url);
if (process.argv.includes('--sandbox')) assertDevBranch(fileURLToPath(root));
await mkdir(new URL('dist/', root), { recursive: true });
await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2020',
  external: ['obsidian', '@codemirror/state', '@codemirror/view'],
  loader: { '.md': 'text' },
  logLevel: 'info',
});
for (const name of ['manifest.json', 'styles.css']) {
  await copyFile(new URL(name, root), new URL(`dist/${name}`, root));
}
