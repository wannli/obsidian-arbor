// THROWAWAY: create-only synthetic fixtures and a separate proof plugin, never a production install.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { safe, sandbox, assertOwnedSandbox } from './host.mjs';

await assertOwnedSandbox();
const folder = new URL('vault/_Arbor proof/', sandbox);
await safe(folder); await mkdir(folder, { recursive: true });
const paragraphs = [];
for (let number = 1; number <= 180; number++) {
  const id = String(number).padStart(3, '0');
  paragraphs.push(`PROOF_P${id} This is synthetic paragraph ${number}, with a distinctive passage about patient reading and stable source references. Its **formatted quotation** contains ordinary words, *emphasis*, and an [internal link](Target.md). The final words remain reachable through a layout change. ^p${id}`);
  if (number === 20) paragraphs.push('The same words occur twice. ^duplicate-one');
  if (number === 30) paragraphs.push('![[Embedded#Snippet]]');
  if (number === 40) paragraphs.push('> [!note] Native callout\n> Callout text belongs to this article, not a separate document.');
  if (number === 50) paragraphs.push('![Tall synthetic image](tall.svg)');
  if (number === 60) paragraphs.push('```text\n' + Array.from({length: 90}, (_, i) => `LONG_CODE_${i} ` + 'wide code '.repeat(20)).join('\n') + '\n```');
  if (number === 70) paragraphs.push('| Left | ' + 'Wide column | '.repeat(12) + '\n| --- | ' + '--- | '.repeat(12) + '\n| row | ' + 'A deliberately wide table cell | '.repeat(12));
  if (number === 110) paragraphs.push('The same words occur twice. ^duplicate-two');
  if (number === 130) paragraphs.push('Ambiguous echo and ambiguous echo belong in one paragraph. ^ambiguous');
}
const fixtures = {
  'Article.md': '---\nkind: article\n---\n\n# Native reading feasibility fixture\n\nA local-only article with a footnote.[^proof]\n\n' + paragraphs.join('\n\n') + '\n\nEND_OF_NATIVE_READING_FIXTURE is the final readable paragraph. ^last-proof\n\n[^proof]: Native footnote text is generated reading content.\n',
  'Target.md': '# Native target\n\nA native link reached this separate fixture file.\n\n[[_Arbor proof/Article#^p073|Return to passage 73]]\n',
  'Embedded.md': '# Embedded fixture\n\n## Snippet\n\nFOREIGN_EMBED_QUOTATION belongs only to the embedded note. ^embedded-proof\n',
  'Backlink witness.md': '---\nkind: clipping\norigin: "[[_Arbor proof/Article#^p073]]"\n---\n\n[[_Arbor proof/Article#^p073|A real native paragraph citation]]\n',
  'tall.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="1800"><rect width="640" height="1800" fill="#eee"/><text x="30" y="80" font-size="30">Synthetic tall image: top</text><text x="30" y="1740" font-size="30">Synthetic tall image: bottom</text></svg>\n',
};
for (const [name, text] of Object.entries(fixtures)) {
  const path = new URL(encodeURIComponent(name), folder); await safe(path);
  try { await writeFile(path, text, { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; if (await readFile(path, 'utf8') !== text) throw new Error(`Refusing changed fixture: ${name}`); }
}
const plugin = new URL('vault/.obsidian/plugins/arbor-native-reading-proof/', sandbox);
await safe(plugin); await mkdir(plugin, { recursive: true });
for (const name of ['main.js', 'manifest.json', 'styles.css']) await safe(new URL(name, plugin));
await build({ entryPoints: [new URL('main.ts', import.meta.url).pathname], outfile: new URL('main.js', plugin).pathname,
  bundle: true, platform: 'browser', format: 'cjs', target: 'es2020', external: ['obsidian'] });
await writeFile(new URL('manifest.json', plugin), JSON.stringify({ id: 'arbor-native-reading-proof', name: 'Arbor native reading PROOF — throwaway', version: '0.0.1', minAppVersion: '1.12.7', isDesktopOnly: false, description: 'Isolated native-reading feasibility experiment; not an Arbor feature.', author: 'wannli' }, null, 2) + '\n');
await writeFile(new URL('styles.css', plugin), await readFile(new URL('styles.css', import.meta.url)));
console.log('Prepared only _Arbor proof/ fixtures and the separate, disabled-by-default proof plugin inside .sandbox/vault/. Production Arbor was not modified.');
