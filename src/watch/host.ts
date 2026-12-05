import { TFile } from 'obsidian';
import type { App, Plugin, WorkspaceLeaf } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import { notify } from '../platform/notice.ts';
import { articleTitle } from '../platform/article-order.ts';
import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { httpGet } from '../platform/http.ts';
import { youtubeFromProperties } from '../platform/youtube.ts';
import { createWatchStore } from './store.ts';
import { createWatchMetadata } from './metadata.ts';
import { WatchView, watchViewType } from './view.ts';
import type { WatchServices, WatchSegment } from './view.ts';

interface Actions {
  flush(): Promise<void>;
  back(): Promise<void>;
  markdown(file: TFile, leaf: WorkspaceLeaf): Promise<void>;
  done(file: TFile): Promise<string>;
  segments(snapshot: string): WatchSegment[];
  clip: WatchServices['clip'];
}

/** Owns host routing only; main composes the existing state and marking operations. */
export class WatchHost {
  private readonly store;
  private readonly metadata;
  constructor(
    private readonly app: App,
    getFileclass: () => unknown,
    articleClass: () => string,
    private readonly signal: AbortSignal,
    private readonly actions: Actions,
  ) {
    this.store = createWatchStore(app, getFileclass, articleClass, signal);
    this.metadata = createWatchMetadata({
      get: async (url, accept) => {
        const response = await httpGet(url, accept ?? 'application/json');
        return { body: response.text, status: response.status };
      },
      read: async (path) => {
        const file = this.file(path);
        const saved = await this.store.read(file);
        return { ...frontmatterProperties(saved.snapshot), snapshot: saved.snapshot };
      },
      saveTitle: async (path, snapshot, title) => {
        await this.store.save(this.file(path), snapshot, { title });
      },
      signal,
    });
  }
  private file(path: string): TFile {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== 'md')
      throw new Error('The saved video note is unavailable.');
    return file;
  }
  register(plugin: Plugin): void {
    plugin.registerView(
      watchViewType,
      (leaf) =>
        new WatchView(leaf, {
          read: async (file) => {
            let saved = await this.store.read(file);
            let properties = frontmatterProperties(saved.snapshot);
            let destination = youtubeFromProperties(properties);
            if (!destination)
              throw new Error(
                'This note no longer has a YouTube destination. Open Markdown to inspect it.',
              );
            if (navigator.onLine !== false) {
              await this.title({
                path: file.path,
                title: articleTitle(file.path, properties.title),
                url: destination.url,
              });
              saved = await this.store.read(file);
              properties = frontmatterProperties(saved.snapshot);
              destination = youtubeFromProperties(properties);
              if (!destination)
                throw new Error('The source destination changed. Open Markdown to inspect it.');
            }
            return {
              ...saved,
              seconds: saved.seconds ?? destination.seconds,
              title: articleTitle(file.path, properties.title),
              destination,
              segments: this.actions.segments(saved.snapshot),
            };
          },
          save: (file, snapshot, patch) => this.store.save(file, snapshot, patch),
          clip: this.actions.clip,
          back: this.actions.back,
          markdown: this.actions.markdown,
          done: this.actions.done,
        }),
    );
    plugin.registerEvent(
      this.app.vault.on('delete', (file) => {
        for (const leaf of this.app.workspace.getLeavesOfType(watchViewType)) {
          const view = leaf.view;
          if (view instanceof WatchView && view.file === file)
            void view.setState({ file: file.path }, { history: false });
        }
      }),
    );
  }
  readonly activePath = (): string | undefined => {
    const active = this.app.workspace.activeLeaf;
    if (active?.view instanceof WatchView) return active.view.file?.path;
    if (active?.view.getViewType() === 'arbor-reading-queues') {
      const view = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view;
      if (view instanceof WatchView) return view.file?.path;
    }
    return undefined;
  };
  readonly title = async (entry: {
    path: string;
    title: string;
    url: string;
  }): Promise<string | undefined> => {
    if (this.signal.aborted || navigator.onLine === false) return;
    try {
      return await this.metadata.title(entry);
    } catch (error) {
      if (!this.signal.aborted) notify(`Video title not saved: ${errorMessage(error)}`);
      return undefined;
    }
  };
  readonly open = async (path: string, newTab = false): Promise<void> => {
    try {
      const file = this.file(path);
      const saved = await this.store.read(file);
      if (!youtubeFromProperties(frontmatterProperties(saved.snapshot)))
        throw new Error('The YouTube destination changed. Refresh Watch.');
      await this.actions.flush();
      if (this.signal.aborted) return;
      const leaf = newTab
        ? this.app.workspace.getLeaf('tab')
        : (this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit) ??
          this.app.workspace.getLeaf('tab'));
      // Refocusing the selected video must not restart its player or race an in-flight clipping.
      if (leaf.view instanceof WatchView && leaf.view.file === file)
        await leaf.view.refreshIfChanged();
      else
        await leaf.setViewState({ type: watchViewType, state: { file: file.path }, active: true });
      if (this.signal.aborted) return;
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      const document = leaf.view.containerEl.ownerDocument;
      if (
        document.body.classList.contains('is-mobile') &&
        (document.body.classList.contains('is-phone') ||
          (document.defaultView?.innerWidth ?? 1024) < 800)
      ) {
        this.app.workspace.leftSplit.collapse();
        this.app.workspace.rightSplit.collapse();
      }
    } catch (error) {
      if (!this.signal.aborted) notify(errorMessage(error));
    }
  };
  async route(leaf: WorkspaceLeaf, file: TFile, current: () => boolean): Promise<boolean> {
    const store = guardedNoteStore(this.app, file, {
      editorPolicy: 'matching',
      check: () => {
        if (this.signal.aborted || !current()) throw new Error('The active note changed.');
      },
    });
    const snapshot = await store.read();
    if (!youtubeFromProperties(frontmatterProperties(snapshot))) return false;
    if (!current()) return true;
    await leaf.setViewState({ type: watchViewType, state: { file: file.path }, active: true });
    return true;
  }
}
