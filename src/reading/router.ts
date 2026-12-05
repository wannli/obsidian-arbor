import { MarkdownView } from 'obsidian';
import type { App, Plugin, TFile, WorkspaceLeaf } from 'obsidian';
import { isArticle } from './article.ts';
import type { NativeReadingView } from './native-view.ts';
import type { ReadingPositionView } from './position-view.ts';

/** Owns per-leaf routing choices and rejects stale membership and host transitions. */
export class ReadingRouter {
  private readonly seen = new Map<WorkspaceLeaf, TFile>();
  private readingTurn = 0;
  private opened: (file: TFile) => void = () => {};
  private pendingOpen?: { leaf: WorkspaceLeaf | null; file: TFile };

  constructor(
    private readonly app: App,
    private readonly getFileclass: () => unknown,
    private readonly articleClass: () => string,
    private readonly signal: AbortSignal,
    private readonly reading: Pick<NativeReadingView, 'show' | 'remove' | 'dispose'>,
    private readonly positionView: Pick<ReadingPositionView, 'reconcile' | 'show'>,
    private readonly watchRoute?: (
      leaf: WorkspaceLeaf,
      file: TFile,
      current: () => boolean,
    ) => Promise<boolean>,
  ) {}

  register(plugin: Plugin, opened: (file: TFile) => void): void {
    this.opened = opened;
    const open = (file: TFile | null) => {
      this.pendingOpen = file ? { leaf: this.app.workspace.activeLeaf, file } : undefined;
      void this.route(file);
    };
    plugin.registerEvent(this.app.workspace.on('file-open', open));
    plugin.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        void this.route(this.app.workspace.getActiveFile());
      }),
    );
    plugin.registerEvent(
      this.app.workspace.on('layout-change', () => {
        void this.route(this.app.workspace.getActiveFile());
      }),
    );
    plugin.registerEvent(
      this.app.metadataCache.on('changed', (file) => {
        if (
          this.app.workspace.activeLeaf?.view instanceof MarkdownView &&
          this.app.workspace.activeLeaf.view.file === file &&
          this.seen.get(this.app.workspace.activeLeaf) !== file
        ) {
          void this.route(file);
        }
      }),
    );
    this.app.workspace.onLayoutReady(() => {
      if (this.signal.aborted) return;
      open(this.app.workspace.getActiveFile());
    });
  }

  private notifyOpened(leaf: WorkspaceLeaf, file: TFile): void {
    if (
      !this.signal.aborted &&
      this.pendingOpen?.leaf === leaf &&
      this.pendingOpen.file === file &&
      this.app.workspace.activeLeaf === leaf &&
      (leaf.view as MarkdownView).file === file
    ) {
      this.pendingOpen = undefined;
      this.opened(file);
    }
  }

  hasSeen(leaf: WorkspaceLeaf, file: TFile): boolean {
    return this.seen.get(leaf) === file;
  }

  articleClassChanged(): void {
    const leaf = this.app.workspace.activeLeaf;
    if (leaf) this.seen.delete(leaf);
    void this.route(this.app.workspace.getActiveFile());
  }

  dispose(): void {
    this.readingTurn++;
    this.reading.dispose();
    this.seen.clear();
    this.pendingOpen = undefined;
  }

  /** Explicit Watch escape; mark this leaf before native file-open events can reroute it. */
  async openMarkdownFile(file: TFile, leaf: WorkspaceLeaf): Promise<void> {
    if (this.signal.aborted) return;
    this.seen.set(leaf, file);
    try {
      await leaf.setViewState({
        type: 'markdown',
        state: { file: file.path, mode: 'source' },
        active: true,
      });
    } catch (error) {
      this.seen.delete(leaf);
      throw error;
    }
  }

  async openAsMarkdown(view: MarkdownView): Promise<void> {
    if (!view.file || this.seen.get(view.leaf) !== view.file) return;
    const state = view.leaf.getViewState();
    await view.leaf.setViewState({
      ...state,
      state: { ...state.state, file: view.file.path, mode: 'source' },
    });
    this.reading.show(view.leaf, view, view.file);
  }

  async route(file: TFile | null, attempt = 0): Promise<void> {
    if (this.signal.aborted) return;
    this.positionView.reconcile(
      this.app.workspace.getLeavesOfType('markdown'),
      this.app.workspace.activeLeaf,
    );
    const turn = ++this.readingTurn;
    const leaf = this.app.workspace.activeLeaf;
    if (!leaf || !(leaf.view instanceof MarkdownView) || !file || leaf.view.file !== file) return;
    const view = leaf.view;
    const previous = this.seen.get(leaf);
    // A source-mode choice remains in force for this file in this leaf.
    if (previous === file) {
      this.reading.show(leaf, view, file);
      await this.positionView.show(leaf, view, file);
      this.notifyOpened(leaf, file);
      return;
    }
    this.reading.remove(leaf);
    const article = await isArticle(this.getFileclass, file.path, this.articleClass());
    if (
      this.signal.aborted ||
      turn !== this.readingTurn ||
      this.app.workspace.activeLeaf !== leaf ||
      leaf.view !== view ||
      view.file !== file
    )
      return;
    const retry = () => {
      if (attempt >= 2) return;
      setTimeout(
        () => {
          if (
            !this.signal.aborted &&
            this.app.workspace.activeLeaf === leaf &&
            leaf.view === view &&
            view.file === file &&
            this.seen.get(leaf) !== file
          ) {
            void this.route(file, attempt + 1);
          }
        },
        attempt === 0 ? 250 : 750,
      );
    };
    // New files can open before Fileclass finishes indexing their binding.
    if (!article) {
      retry();
      return;
    }
    const current = () =>
      !this.signal.aborted &&
      turn === this.readingTurn &&
      this.app.workspace.activeLeaf === leaf &&
      leaf.view === view &&
      view.file === file;
    // Only confirmed articles route; deliberate focused editing stays native. The callback
    // rechecks its source snapshot before replacing this leaf with the Watch view.
    if (!(view.getMode() === 'source' && view.editor.hasFocus()) && this.watchRoute) {
      try {
        if (await this.watchRoute(leaf, file, current)) return;
      } catch {
        // Keep native Markdown accessible when the host declines the handoff.
        return;
      }
      if (!current()) return;
    }
    // Confirmed articles get controls even when the host keeps a focused editor open.
    this.reading.show(leaf, view, file);
    if (view.getMode() === 'source' && view.editor.hasFocus()) {
      this.seen.set(leaf, file);
      this.notifyOpened(leaf, file);
      return;
    }
    if (view.getMode() !== 'preview') {
      const state = leaf.getViewState();
      try {
        await leaf.setViewState({
          ...state,
          state: { ...state.state, file: file.path, mode: 'preview' },
        });
      } catch {
        return; /* Keep the host's Markdown view if it declines a mode switch. */
      }
    }
    if (
      this.signal.aborted ||
      turn !== this.readingTurn ||
      this.app.workspace.activeLeaf !== leaf ||
      leaf.view !== view ||
      view.file !== file
    )
      return;
    // Obsidian may accept a preview request while a prior openFile transition is still
    // in flight, then finish that older transition in source mode. Confirm the outcome.
    if (view.getMode() !== 'preview') {
      retry();
      return;
    }
    this.seen.set(leaf, file);
    this.reading.show(leaf, view, file);
    // Opening may write dog_ear. Extraction must inspect the note only after that settles.
    await this.positionView.show(leaf, view, file);
    this.notifyOpened(leaf, file);
  }
}
