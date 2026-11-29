import type { App, TFile } from 'obsidian';
import { parseDocument } from 'yaml';
import { extractIntoNewArticle, ArticleRetrievalUnavailable } from './article-extraction-save.ts';
import type { NewArticleExtractionResult } from './article-extraction-save.ts';
import type { ArticleGetter } from './article-extraction.ts';
import { pendingArticleVaultStore } from './article-extraction-host.ts';
import { readFileclassConfiguration } from './schema-loading.ts';

type Result = NewArticleExtractionResult | { outcome: 'skipped'; reason: string };
type Dependencies = {
  app: App;
  getFileclass(): unknown;
  articleClass(): string;
  get: ArticleGetter;
  online(): boolean;
  signal: AbortSignal;
};

async function bounded<T>(operation: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Article inspection or retrieval timed out.')), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

/** Save, open, and manual extraction share one identity-bound job per note. */
export class PendingArticleExtractor {
  private readonly jobs = new Map<TFile, Promise<Result>>();
  private readonly dependencies: Dependencies;
  constructor(dependencies: Dependencies) { this.dependencies = dependencies; }

  run(file: TFile): Promise<Result> {
    const existing = this.jobs.get(file);
    if (existing) return existing;
    const job = this.extract(file).catch((error: unknown): Result => ({
      outcome: 'conflict', reason: error instanceof Error ? error.message : String(error),
    }));
    this.jobs.set(file, job);
    void job.finally(() => { if (this.jobs.get(file) === job) this.jobs.delete(file); });
    return job;
  }

  private async extract(file: TFile): Promise<Result> {
    const { app, getFileclass, articleClass, signal, online } = this.dependencies;
    if (!online()) return { outcome: 'deferred', reason: 'Offline; the article remains pending.' };
    const token = getFileclass();
    const role = articleClass().trim();
    const configuration = readFileclassConfiguration(getFileclass);
    const api = (token as { api?: { explain?: (path: string) => Promise<{ fileClasses?: unknown } | null> } })?.api;
    const check = () => {
      if (signal.aborted) throw new Error('Extraction cancelled because Arbor unloaded.');
      const current = readFileclassConfiguration(getFileclass);
      if (getFileclass() !== token || (token as { api?: unknown })?.api !== api || articleClass().trim() !== role ||
        current.bindingProperty !== configuration.bindingProperty || current.folder !== configuration.folder)
        throw new Error('Fileclass or article configuration changed during extraction.');
      if (file.extension !== 'md' || app.vault.getAbstractFileByPath(file.path) !== file)
        throw new Error('The article was deleted or replaced.');
    };
    check();
    const store = pendingArticleVaultStore(app, file, check);
    const initial = await store.read();
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(initial);
    if (!match) return { outcome: 'skipped', reason: 'This note is not a pending article.' };
    const parsed = parseDocument(match[1], { uniqueKeys: true });
    if (parsed.errors.length) throw new Error('The article has invalid or duplicate YAML properties.');
    const data = parsed.toJS();
    if (data?.extraction !== 'pending') return { outcome: 'skipped', reason: 'Only pending articles can be extracted.' };
    if (initial.slice(match[0].length).trim())
      return { outcome: 'conflict', reason: 'The article contains writing; nothing was replaced.' };
    if (data[configuration.bindingProperty] !== role || typeof data.url !== 'string')
      return { outcome: 'skipped', reason: 'The pending note is not bound to the configured article class with a URL.' };
    const url = new URL(data.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error('An HTTP(S) URL without credentials is required.');
    if (!api?.explain) throw new Error('Fileclass public explanation API is unavailable.');
    // Creation and our own writes can briefly invalidate Fileclass's metadata index.
    const confirmMembership = async () => {
      const deadline = Date.now() + 2500;
      do {
        check();
        const explanation = await bounded(api.explain!(file.path), Math.max(1, deadline - Date.now()));
        check();
        if (Array.isArray(explanation?.fileClasses)) return explanation.fileClasses.includes(role);
        if (Date.now() >= deadline) return false;
        await new Promise((resolve) => setTimeout(resolve, 100));
      } while (true);
    };
    if (!await confirmMembership()) return { outcome: 'conflict', reason: 'Fileclass did not confirm article membership; the note remains pending.' };
    const verifiedStore = {
      read: () => store.read(),
      async replaceIfUnchanged(expected: string, replacement: string) {
        check();
        if (!await confirmMembership())
          throw new Error('Fileclass no longer confirms article membership; nothing was replaced.');
        return store.replaceIfUnchanged(expected, replacement);
      },
    };
    return extractIntoNewArticle({ initial, url: data.url, bindingProperty: configuration.bindingProperty, articleClass: role, store: verifiedStore },
      async (target, accept) => {
        check();
        try { return await bounded(this.dependencies.get(target, accept), 30_000); }
        catch (error) { throw new ArticleRetrievalUnavailable(error instanceof Error ? error.message : String(error)); }
      });
  }
}
