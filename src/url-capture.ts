import type { App, TFile } from 'obsidian';
import { parse, stringify } from 'yaml';

type Options = {
  bindingProperty: string;
  articleClass: string;
  isArticle(file: TFile): Promise<boolean>;
  verifyBinding(file: TFile): Promise<void>;
  checkConfiguration?(): void;
};
export type CaptureOutcome =
  | { outcome: 'created' | 'existing'; file: TFile }
  | { outcome: 'conflict'; files: TFile[] }
  | { outcome: 'unconfirmed'; file: TFile; message: string };

export function normalizeCaptureUrl(input: string): string {
  const url = new URL(input.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Enter an HTTP(S) URL without credentials.');
  url.hash = '';
  return url.href;
}

function savedUrl(markdown: string): string | undefined {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!frontmatter) return;
  const data = parse(frontmatter[1]);
  if (!data || typeof data.url !== 'string') return;
  try { return normalizeCaptureUrl(data.url); } catch { return; }
}

function filename(url: string): string {
  const parsed = new URL(url);
  let path = parsed.pathname;
  try { path = decodeURIComponent(path); } catch { /* Keep malformed escapes literal. */ }
  const stem = `${parsed.hostname}${path === '/' ? '' : ` - ${path.replace(/^\/+|\/+$/g, '')}`}`
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-')
    .replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120).replace(/[. ]+$/g, '');
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)
    ? `Saved - ${stem}` : stem || 'Saved article';
}

const saves = new WeakMap<App, Promise<unknown>>();

/** Local serialisation only: no cross-device URL reservation or automatic fetching. */
export function saveArticleUrl(app: App, input: string, options: Options): Promise<CaptureOutcome> {
  const previous = saves.get(app) ?? Promise.resolve();
  const result = previous.catch(() => {}).then(() => save(app, input, options));
  saves.set(app, result);
  void result.finally(() => { if (saves.get(app) === result) saves.delete(app); }).catch(() => {});
  return result;
}

async function save(app: App, input: string, options: Options): Promise<CaptureOutcome> {
  const url = normalizeCaptureUrl(input);
  options.checkConfiguration?.();
  const alias = options.bindingProperty;
  if (!alias || ['__proto__', 'prototype', 'constructor', 'url', 'reading', 'extraction'].includes(alias))
    throw new Error('The Fileclass binding property conflicts with article metadata.');
  if (!options.articleClass.trim()) throw new Error('Configure an article class before saving.');
  const matches: TFile[] = [];
  for (const file of app.vault.getMarkdownFiles()) {
    if (file.path.split('/').some((part) => part === 'Templates' || part.startsWith('.'))) continue;
    if (!await options.isArticle(file)) continue;
    // Read current bytes, not a possibly stale metadata-cache URL. Read/parse failures block saving.
    if (savedUrl(await app.vault.read(file)) === url) matches.push(file);
  }
  if (matches.length > 1) return { outcome: 'conflict', files: matches };
  if (matches.length === 1) {
    const file = matches[0];
    if (app.vault.getAbstractFileByPath(file.path) !== file || !await options.isArticle(file)
      || savedUrl(await app.vault.read(file)) !== url)
      throw new Error('The matching article changed. Save again after it settles.');
    return { outcome: 'existing', file };
  }
  const stem = filename(url);
  const parent = app.fileManager.getNewFileParent(app.workspace.getActiveFile()?.path ?? '', `${stem}.md`);
  if (app.vault.getAbstractFileByPath(parent.path) !== parent)
    throw new Error('The configured new-note folder is unavailable.');
  let name = `${stem}.md`;
  let path = parent.path ? `${parent.path}/${name}` : name;
  let suffix = 2;
  while (app.vault.getAbstractFileByPath(path)) {
    name = `${stem} ${suffix++}.md`;
    path = parent.path ? `${parent.path}/${name}` : name;
  }
  const initial = `---\n${stringify({ [alias]: options.articleClass, url, reading: 'inbox', extraction: 'pending' })}---\n`;
  options.checkConfiguration?.();
  // Never retry an uncertain write: a failed create may already have persisted a note.
  let file: TFile;
  try { file = await app.vault.create(path, initial); }
  catch (error) {
    throw new Error(`Save not confirmed at ${path}; check whether the note exists before retrying. ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    if (await app.vault.read(file) !== initial) throw new Error('Saved content changed before verification.');
    await options.verifyBinding(file);
    if (app.vault.getAbstractFileByPath(file.path) !== file) throw new Error('Saved note identity changed.');
  } catch (error) {
    return { outcome: 'unconfirmed', file, message: error instanceof Error ? error.message : String(error) };
  }
  return { outcome: 'created', file };
}
