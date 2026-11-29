import type { App, TFile } from 'obsidian';
import { stringify } from 'yaml';
import { extractIntoNewArticle } from './article-extraction-save.ts';
import type { ArticleGetter } from './article-extraction.ts';
import { newArticleVaultStore } from './article-extraction-host.ts';

/** Explicitly named, create-only manual article; this is not bulk/native/offline capture. */
export async function captureNewArticle(
  app: App, input: { url: string; filename: string; bindingProperty: string; articleClass: string }, get: ArticleGetter,
  verifyBinding: (file: TFile) => Promise<void>,
): Promise<{ file: TFile; result: Awaited<ReturnType<typeof extractIntoNewArticle>> }> {
  const normalized = new URL(input.url.trim());
  if (!['http:', 'https:'].includes(normalized.protocol) || normalized.username || normalized.password)
    throw new Error('Enter an HTTP(S) URL without credentials.');
  const name = input.filename.trim();
  if (!name || name === '.' || name === '..' || /[\\/:\r\n\0]/.test(name) ||
    name.startsWith('.') || name.endsWith('.') || name.endsWith(' ') || name.includes('..') ||
    /\.md$/i.test(name))
    throw new Error('Enter a new note name without a path or .md extension.');
  const alias = input.bindingProperty;
  if (!input.articleClass?.trim()) throw new Error('Configure an article Fileclass role before capturing.');
  if (!alias || ['__proto__', 'prototype', 'constructor', 'url', 'reading', 'extraction'].includes(alias))
    throw new Error('The Fileclass binding property conflicts with article metadata.');
  const parent = app.fileManager.getNewFileParent(app.workspace.getActiveFile()?.path ?? '', `${name}.md`);
  if (app.vault.getAbstractFileByPath(parent.path) !== parent)
    throw new Error('The configured new-note folder is unavailable.');
  const path = parent.path ? `${parent.path}/${name}.md` : `${name}.md`;
  if (app.vault.getAbstractFileByPath(path)) throw new Error('That article filename is already occupied.');
  const initial = `---\n${stringify({ [alias]: input.articleClass, url: normalized.href, reading: 'inbox', extraction: 'pending' })}---\n`;
  // Vault.create rejects occupied paths; do not overwrite a late competing creation.
  const file = await app.vault.create(path, initial);
  // The verifier must use Fileclass's public explanation API. Failure retains this pending note.
  try { await verifyBinding(file); }
  catch (error) {
    throw new Error(`Created ${file.path}, but Fileclass recognition was not verified; no extraction ran: ${error instanceof Error ? error.message : String(error)}`);
  }
  const result = await extractIntoNewArticle({
    initial, url: normalized.href, bindingProperty: alias, articleClass: input.articleClass,
    store: newArticleVaultStore(app, file),
  }, get);
  return { file, result };
}
