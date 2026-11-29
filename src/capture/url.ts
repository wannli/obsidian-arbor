import type { App, TFile } from 'obsidian';
import {
  createFrontmatter,
  frontmatterProperties,
  reservedProperty,
} from '../platform/note/frontmatter.ts';
import { freeNotePath, sanitizeNoteName } from '../platform/note/filenames.ts';
import { articleIdentityUrl } from '../platform/urls.ts';
import { errorMessage, SerialQueue } from '../platform/async.ts';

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
  return articleIdentityUrl(input);
}

function savedUrl(markdown: string): string | undefined {
  const data = frontmatterProperties(markdown);
  if (typeof data.url !== 'string') return;
  try {
    return normalizeCaptureUrl(data.url);
  } catch {
    return;
  }
}

function filename(url: string): string {
  const parsed = new URL(url);
  let path = parsed.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* Keep malformed escapes literal. */
  }
  return sanitizeNoteName(
    `${parsed.hostname}${path === '/' ? '' : ` - ${path.replace(/^\/+|\/+$/g, '')}`}`,
    {
      maxLength: 120,
      fallback: 'Saved article',
      reservedPrefix: 'Saved -',
    },
  );
}

const saves = new WeakMap<App, SerialQueue>();

/** Local serialisation only: no cross-device URL reservation or automatic fetching. */
export function saveArticleUrl(app: App, input: string, options: Options): Promise<CaptureOutcome> {
  let queue = saves.get(app);
  if (!queue) {
    queue = new SerialQueue();
    saves.set(app, queue);
  }
  return queue.run(() => save(app, input, options));
}

async function save(app: App, input: string, options: Options): Promise<CaptureOutcome> {
  const url = normalizeCaptureUrl(input);
  options.checkConfiguration?.();
  const alias = options.bindingProperty;
  if (!alias || reservedProperty(alias) || ['url', 'reading', 'extraction'].includes(alias))
    throw new Error('The Fileclass binding property conflicts with article metadata.');
  if (!options.articleClass.trim()) throw new Error('Configure an article class before saving.');
  const matches: TFile[] = [];
  for (const file of app.vault.getMarkdownFiles()) {
    if (file.path.split('/').some((part) => part === 'Templates' || part.startsWith('.'))) continue;
    if (!(await options.isArticle(file))) continue;
    // Read current bytes, not a possibly stale metadata-cache URL. Read/parse failures block saving.
    if (savedUrl(await app.vault.read(file)) === url) matches.push(file);
  }
  if (matches.length > 1) return { outcome: 'conflict', files: matches };
  if (matches.length === 1) {
    const file = matches[0];
    if (
      app.vault.getAbstractFileByPath(file.path) !== file ||
      !(await options.isArticle(file)) ||
      savedUrl(await app.vault.read(file)) !== url
    )
      throw new Error('The matching article changed. Save again after it settles.');
    return { outcome: 'existing', file };
  }
  const stem = filename(url);
  const parent = app.fileManager.getNewFileParent(
    app.workspace.getActiveFile()?.path ?? '',
    `${stem}.md`,
  );
  if (app.vault.getAbstractFileByPath(parent.path) !== parent)
    throw new Error('The configured new-note folder is unavailable.');
  const path = freeNotePath(
    stem,
    (name) => `${parent.path ? `${parent.path}/` : ''}${name}.md`,
    (candidate) => !!app.vault.getAbstractFileByPath(candidate),
  );
  const initial = createFrontmatter({
    [alias]: options.articleClass,
    url,
    reading: 'inbox',
    extraction: 'pending',
  });
  options.checkConfiguration?.();
  // Never retry an uncertain write: a failed create may already have persisted a note.
  let file: TFile;
  try {
    file = await app.vault.create(path, initial);
  } catch (error) {
    throw new Error(
      `Save not confirmed at ${path}; check whether the note exists before retrying. ${errorMessage(error)}`,
    );
  }
  try {
    if ((await app.vault.read(file)) !== initial)
      throw new Error('Saved content changed before verification.');
    await options.verifyBinding(file);
    if (app.vault.getAbstractFileByPath(file.path) !== file)
      throw new Error('Saved note identity changed.');
  } catch (error) {
    return { outcome: 'unconfirmed', file, message: errorMessage(error) };
  }
  return { outcome: 'created', file };
}
