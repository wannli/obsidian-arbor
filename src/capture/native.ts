import type { App, Plugin, TFile } from 'obsidian';
import {
  createFrontmatter,
  frontmatterProperties,
  splitFrontmatter,
} from '../platform/note/frontmatter.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { pinFileclass } from '../platform/fileclass.ts';
import { errorMessage } from '../platform/async.ts';
import { pendingPlaceholder } from './extraction-save.ts';
import { sourceLink } from './source-link.ts';
export { sourceLink } from './source-link.ts';

type Dependencies = {
  app: App;
  getFileclass(): unknown;
  articleClass(): string;
  signal: AbortSignal;
  extract(file: TFile): Promise<void>;
};

/** Recover native captures without moving notes or making folders a type system. */
export class NativeArticleCapture {
  private readonly jobs = new Map<TFile, Promise<void>>();
  private readonly dependencies: Dependencies;
  constructor(dependencies: Dependencies) {
    this.dependencies = dependencies;
  }

  run(file: TFile): Promise<void> {
    const existing = this.jobs.get(file);
    if (existing) return existing;
    const job = this.recover(file);
    this.jobs.set(file, job);
    void job
      .finally(() => {
        if (this.jobs.get(file) === job) this.jobs.delete(file);
      })
      .catch(() => {});
    return job;
  }

  private async recover(file: TFile): Promise<void> {
    const { app, getFileclass, articleClass, signal, extract } = this.dependencies;
    if (
      file.extension !== 'md' ||
      file.path.split('/').some((part) => part === 'Templates' || part.startsWith('.'))
    )
      return;
    const path = file.path;
    const role = articleClass().trim();
    const configuration = pinFileclass(getFileclass, ['getSchema', 'explain'], signal);
    const check = () => {
      configuration.check();
      if (signal.aborted || articleClass().trim() !== role || file.path !== path)
        throw new Error('Native capture configuration changed or Arbor unloaded.');
    };
    const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
    let initial = await store.read();
    const properties = frontmatterProperties(initial);
    // Feed refresh/open owns feed-summary replacement; this is not old-feed backfill.
    if (properties.feed !== undefined) return;
    if (!splitFrontmatter(initial).exists) {
      // Compatibility adapter only: ordinary link notes elsewhere stay ordinary notes.
      if (file.path.split('/').slice(0, -1).join('/') !== 'Reading/Inbox') return;
      const url = sourceLink(initial);
      if (!url) return;
      if (!role || !(await configuration.read(() => configuration.api.getSchema(role))))
        throw new Error('Load the configured article schema before recovering native captures.');
      // Never reclassify a note already bound by Fileclass through other rules.
      const membership = await configuration.read(() => configuration.api.explain(file.path));
      if (membership !== null) return;
      check();
      const alias = configuration.bindingProperty;
      if (['url', 'reading', 'extraction', 'title'].includes(alias))
        throw new Error('The Fileclass binding property conflicts with capture metadata.');
      const replacement =
        createFrontmatter({
          [alias]: role,
          url,
          reading: 'inbox',
          extraction: 'pending',
          title: file.basename,
        }) + initial;
      if (!(await store.replaceIfUnchanged(initial, replacement))) return;
      initial = replacement;
    } else if (
      properties[configuration.bindingProperty] !== role ||
      properties.extraction !== 'pending'
    ) {
      return;
    }
    // Fail closed on populated, malformed or mismatched placeholders before scheduling I/O.
    try {
      pendingPlaceholder(initial, configuration.bindingProperty, role);
    } catch {
      return;
    }
    check();
    await extract(file);
  }
}

/** One debounced event queue, two active jobs, and no polling or failed-item retries. */
export function registerNativeArticleCapture(
  plugin: Plugin,
  dependencies: Dependencies,
  report: (message: string) => void,
): void {
  const { app, signal } = dependencies;
  const capture = new NativeArticleCapture(dependencies);
  const waiting = new Map<TFile, ReturnType<typeof setTimeout>>();
  const ready = new Set<TFile>();
  const active = new Set<TFile>();
  const failures = new Map<TFile, string>();
  const candidate = (file: TFile) =>
    file.extension === 'md' &&
    (file.path.startsWith('Reading/Inbox/') ||
      app.metadataCache.getFileCache(file)?.frontmatter?.extraction === 'pending');
  const pump = () => {
    if (signal.aborted) return;
    for (const file of ready) {
      if (active.size >= 2) break;
      if (active.has(file)) continue;
      ready.delete(file);
      active.add(file);
      void capture
        .run(file)
        .catch((error) => {
          if (signal.aborted) return;
          const message = errorMessage(error);
          if (failures.get(file) !== message) report(`${file.path} — ${message}`);
          failures.set(file, message);
        })
        .finally(() => {
          active.delete(file);
          pump();
        });
    }
  };
  const schedule = (file: TFile) => {
    if (signal.aborted || active.has(file) || !candidate(file)) return;
    clearTimeout(waiting.get(file));
    waiting.set(
      file,
      setTimeout(() => {
        waiting.delete(file);
        ready.add(file);
        pump();
      }, 350),
    );
  };
  const scan = () => {
    for (const file of app.vault.getMarkdownFiles()) schedule(file);
  };
  plugin.registerEvent(
    app.vault.on('create', (file) => {
      if ('extension' in file) schedule(file as TFile);
    }),
  );
  plugin.registerEvent(app.metadataCache.on('changed', schedule));
  plugin.registerEvent(
    app.vault.on('rename', (file) => {
      if ('extension' in file) schedule(file as TFile);
    }),
  );
  plugin.registerEvent(
    app.vault.on('delete', (file) => {
      const note = file as TFile;
      clearTimeout(waiting.get(note));
      waiting.delete(note);
      ready.delete(note);
      failures.delete(note);
    }),
  );
  // Deliberate lifecycle triggers recover captures synced while closed or saved offline.
  app.workspace.onLayoutReady(() => {
    if (!signal.aborted) scan();
  });
  if (typeof window !== 'undefined') plugin.registerDomEvent(window, 'online', scan);
  signal.addEventListener(
    'abort',
    () => {
      for (const timer of waiting.values()) clearTimeout(timer);
      waiting.clear();
      ready.clear();
      failures.clear();
    },
    { once: true },
  );
}
