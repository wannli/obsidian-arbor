import { errorMessage } from '../platform/async.ts';
import type { App, TFile } from 'obsidian';
import { splitFrontmatter, frontmatterProperties } from '../platform/note/frontmatter.ts';
import { withTimeout } from '../platform/async.ts';
import {
  extractIntoNewArticle,
  ArticleRetrievalUnavailable,
  pendingPlaceholder,
  reextractExistingArticle,
} from './extraction-save.ts';
import type { NewArticleExtractionResult } from './extraction-save.ts';
import type { ArticleGetter } from './extraction.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { normalizeHttpUrl } from '../platform/urls.ts';
import { youtubeFromProperties } from '../platform/youtube.ts';
import { pinFileclass, waitForFileclassMembership } from '../platform/fileclass.ts';

type Result = NewArticleExtractionResult | { outcome: 'skipped'; reason: string };
type Dependencies = {
  app: App;
  getFileclass(): unknown;
  articleClass(): string;
  get: ArticleGetter;
  online(): boolean;
  signal: AbortSignal;
};

/** Save, open, and manual extraction share one identity-bound job per note. */
export class PendingArticleExtractor {
  private readonly jobs = new Map<TFile, Promise<Result>>();
  private readonly dependencies: Dependencies;
  constructor(dependencies: Dependencies) {
    this.dependencies = dependencies;
  }

  run(file: TFile, importedInitial?: string): Promise<Result> {
    const existing = this.jobs.get(file);
    if (existing) return existing;
    const job = this.extract(file, undefined, importedInitial).catch((error: unknown): Result => ({
      outcome: 'conflict',
      reason: errorMessage(error),
    }));
    this.jobs.set(file, job);
    void job.finally(() => {
      if (this.jobs.get(file) === job) this.jobs.delete(file);
    });
    return job;
  }

  refresh(
    file: TFile,
    confirm: (initial: string) => Promise<boolean>,
    current: () => boolean = () => true,
  ): Promise<Result> {
    if (this.jobs.has(file))
      return Promise.resolve({
        outcome: 'skipped',
        reason: 'Article extraction is already in progress.',
      });
    const job = this.extract(file, { confirm, current }).catch((error: unknown): Result => ({
      outcome: 'conflict',
      reason: errorMessage(error),
    }));
    this.jobs.set(file, job);
    void job.finally(() => {
      if (this.jobs.get(file) === job) this.jobs.delete(file);
    });
    return job;
  }

  private async extract(
    file: TFile,
    refresh?: {
      confirm(initial: string): Promise<boolean>;
      current(): boolean;
    },
    importedInitial?: string,
  ): Promise<Result> {
    const { app, getFileclass, articleClass, signal, online } = this.dependencies;
    if (!online())
      return { outcome: 'deferred', reason: 'Offline; existing article text was kept.' };
    const role = articleClass().trim();
    const configuration = pinFileclass(getFileclass, ['explain'], signal);
    const check = () => {
      if (signal.aborted) throw new Error('Extraction cancelled because Arbor unloaded.');
      configuration.check();
      if (refresh && !refresh.current())
        throw new Error('The active article changed; nothing was replaced.');
      if (articleClass().trim() !== role)
        throw new Error('Fileclass or article configuration changed during extraction.');
      if (file.extension !== 'md' || app.vault.getAbstractFileByPath(file.path) !== file)
        throw new Error('The article was deleted or replaced.');
    };
    check();
    const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
    const initial = await store.read();
    const frontmatter = splitFrontmatter(initial);
    if (!frontmatter.exists)
      return { outcome: 'skipped', reason: 'This note is not a pending article.' };
    const data = frontmatterProperties(initial);
    if (youtubeFromProperties(data))
      return {
        outcome: 'skipped',
        reason: 'YouTube destinations use Watch, not article extraction.',
      };
    if (!refresh && data?.extraction !== 'pending')
      return { outcome: 'skipped', reason: 'Only pending articles can be extracted.' };
    if (importedInitial !== undefined && initial !== importedInitial)
      return {
        outcome: 'conflict',
        reason: 'The newly imported article changed; automatic extraction was skipped.',
      };
    // Skip unrelated notes; the shared contract strictly validates eligible placeholders.
    if (data[configuration.bindingProperty] !== role || typeof data.url !== 'string')
      return {
        outcome: 'skipped',
        reason: 'The pending note is not bound to the configured article class with a URL.',
      };
    const url = refresh
      ? normalizeHttpUrl(data.url)
      : pendingPlaceholder(initial, configuration.bindingProperty, role).url;
    // Creation and our own writes can briefly invalidate Fileclass's metadata index.
    const confirmMembership = async () =>
      (await waitForFileclassMembership(configuration, () => file.path, role, {
        milliseconds: 2500,
        interval: 100,
        signal,
        check,
        retryNull: true,
      })) === 'member';
    if (!(await confirmMembership()))
      return {
        outcome: 'conflict',
        reason: 'Fileclass did not confirm article membership; the note remains pending.',
      };
    if (refresh) {
      if (!(await refresh.confirm(initial)))
        return { outcome: 'skipped', reason: 'Re-extraction cancelled.' };
      check();
    }
    const verifiedStore = {
      read: () => store.read(),
      async replaceIfUnchanged(expected: string, replacement: string) {
        check();
        if (!(await confirmMembership()))
          throw new Error('Fileclass no longer confirms article membership; nothing was replaced.');
        return store.replaceIfUnchanged(expected, replacement);
      },
    };
    return (refresh ? reextractExistingArticle : extractIntoNewArticle)(
      {
        initial,
        url,
        bindingProperty: configuration.bindingProperty,
        articleClass: role,
        store: verifiedStore,
        updateImportedTitle: importedInitial !== undefined,
      },
      async (target, accept) => {
        check();
        try {
          return await withTimeout(
            Promise.resolve().then(() => {
              check();
              return this.dependencies.get(target, accept);
            }),
            30_000,
            'Article retrieval timed out; existing text was kept.',
            signal,
          );
        } catch (error) {
          throw new ArticleRetrievalUnavailable(errorMessage(error));
        }
      },
    );
  }
}
