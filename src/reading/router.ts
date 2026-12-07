import { MarkdownView } from 'obsidian';
import type { App, Plugin, TFile, WorkspaceLeaf } from 'obsidian';
import { isArticle } from './article.ts';
import { fileclassConfigurationIdentity } from '../platform/fileclass.ts';
import type { NativeReadingView } from './native-view.ts';
import type { ReadingPositionView } from './position-view.ts';

/** Owns per-leaf routing choices and rejects stale membership and host transitions. */
export class ReadingRouter {
  private readonly seen = new Map<WorkspaceLeaf, TFile>();
  private readonly markdownChoices = new Map<WorkspaceLeaf, { file: TFile; opening: boolean }>();
  private watchOpen?: { leaf: WorkspaceLeaf; view: MarkdownView; file: TFile };
  private watchHandoff?: {
    leaf: WorkspaceLeaf;
    view: MarkdownView;
    file: TFile;
    current: () => boolean;
  };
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
      const leaf = this.app.workspace.activeLeaf;
      this.pendingOpen = file ? { leaf, file } : undefined;
      this.watchOpen = undefined;
      if (file && leaf?.view instanceof MarkdownView && leaf.view.file === file) {
        const choice = this.markdownChoices.get(leaf);
        if (choice?.file === file && choice.opening) {
          choice.opening = false;
        } else {
          this.markdownChoices.delete(leaf);
          if (this.watchRoute) this.watchOpen = { leaf, view: leaf.view, file };
        }
      }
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
      const file = this.app.workspace.getActiveFile();
      this.pendingOpen = file ? { leaf: this.app.workspace.activeLeaf, file } : undefined;
      void this.route(file);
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
    this.watchOpen = undefined;
    const leaf = this.app.workspace.activeLeaf;
    if (leaf) this.seen.delete(leaf);
    void this.route(this.app.workspace.getActiveFile());
  }

  dispose(): void {
    this.readingTurn++;
    this.reading.dispose();
    this.seen.clear();
    this.markdownChoices.clear();
    this.watchOpen = undefined;
    this.watchHandoff = undefined;
    this.pendingOpen = undefined;
  }

  /** Explicit Watch escape; mark this leaf before native file-open events can reroute it. */
  async openMarkdownFile(file: TFile, leaf: WorkspaceLeaf): Promise<void> {
    if (this.signal.aborted) return;
    const expectsFileOpen = !(leaf.view instanceof MarkdownView) || leaf.view.file !== file;
    this.readingTurn++;
    this.watchOpen = undefined;
    const choice = { file, opening: true };
    this.markdownChoices.set(leaf, choice);
    this.seen.set(leaf, file);
    try {
      await leaf.setViewState({
        type: 'markdown',
        state: { file: file.path, mode: 'source' },
        active: true,
      });
    } catch (error) {
      if (this.markdownChoices.get(leaf) === choice) {
        this.markdownChoices.delete(leaf);
        this.seen.delete(leaf);
      }
      throw error;
    } finally {
      // Cross-view/file opens may announce file-open after this promise settles. Only that
      // event consumes their marker; a same-file native mode change may emit no event at all.
      if (!expectsFileOpen) choice.opening = false;
    }
  }

  async openAsMarkdown(view: MarkdownView): Promise<void> {
    if (this.signal.aborted || !view.file || this.seen.get(view.leaf) !== view.file) return;
    const file = view.file;
    const choice = { file, opening: true };
    this.readingTurn++;
    this.watchOpen = undefined;
    this.markdownChoices.set(view.leaf, choice);
    const state = view.leaf.getViewState();
    try {
      await view.leaf.setViewState({
        ...state,
        state: { ...state.state, file: file.path, mode: 'source' },
      });
    } catch (error) {
      if (this.markdownChoices.get(view.leaf) === choice) this.markdownChoices.delete(view.leaf);
      throw error;
    } finally {
      choice.opening = false;
    }
    if (!this.signal.aborted && view.leaf.view === view && view.file === file)
      this.reading.show(view.leaf, view, file);
  }

  async route(file: TFile | null, attempt = 0): Promise<void> {
    if (this.signal.aborted) return;
    const handoff = this.watchHandoff;
    const active = this.app.workspace.activeLeaf;
    // Join a still-owned native open; consuming its intent must not let a passive refresh
    // invalidate the host's guarded read or issue a second potentially uncertain transition.
    if (
      handoff &&
      !this.watchOpen &&
      handoff.leaf === active &&
      handoff.view === active?.view &&
      handoff.file === file &&
      this.markdownChoices.get(handoff.leaf)?.file !== file &&
      handoff.current()
    )
      return;
    this.positionView.reconcile(
      this.app.workspace.getLeavesOfType('markdown'),
      this.app.workspace.activeLeaf,
    );
    const turn = ++this.readingTurn;
    const leaf = this.app.workspace.activeLeaf;
    if (
      this.watchOpen &&
      (this.watchOpen.leaf !== leaf ||
        this.watchOpen.view !== leaf?.view ||
        this.watchOpen.file !== file)
    )
      this.watchOpen = undefined;
    if (!leaf || !(leaf.view instanceof MarkdownView) || !file || leaf.view.file !== file) return;
    const view = leaf.view;
    const previous = this.seen.get(leaf);
    const nativeOpen =
      this.watchOpen?.leaf === leaf && this.watchOpen.file === file ? this.watchOpen : undefined;
    // Render history preserves native mode, but is not a permanent Watch opt-out on a new link.
    if (previous === file && !nativeOpen) {
      this.reading.show(leaf, view, file);
      await this.positionView.show(leaf, view, file);
      this.notifyOpened(leaf, file);
      return;
    }
    this.reading.remove(leaf);
    const articleClass = this.articleClass();
    let binding: readonly unknown[];
    try {
      binding = fileclassConfigurationIdentity(this.getFileclass);
    } catch {
      return;
    }
    const current = () => {
      try {
        return (
          !this.signal.aborted &&
          turn === this.readingTurn &&
          this.app.workspace.activeLeaf === leaf &&
          leaf.view === view &&
          view.file === file &&
          this.articleClass() === articleClass &&
          fileclassConfigurationIdentity(this.getFileclass).every(
            (value, index) => value === binding[index],
          )
        );
      } catch {
        return false;
      }
    };
    const article = await isArticle(this.getFileclass, file.path, articleClass);
    if (!current()) {
      if (turn === this.readingTurn && this.watchOpen === nativeOpen) this.watchOpen = undefined;
      return;
    }
    const retry = () => {
      if (attempt >= 2) {
        if (this.watchOpen === nativeOpen) this.watchOpen = undefined;
        return;
      }
      setTimeout(
        () => {
          if (
            current() &&
            (this.seen.get(leaf) !== file || (nativeOpen && this.watchOpen === nativeOpen))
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
    // A new native open may autofocus Source. Only that intent may override focus; the host
    // must still prove saved/editor bytes match before replacing it. Refreshes never infer intent.
    if (
      this.markdownChoices.get(leaf)?.file !== file &&
      (nativeOpen || !(view.getMode() === 'source' && view.editor.hasFocus())) &&
      this.watchRoute
    ) {
      if (this.watchOpen === nativeOpen) this.watchOpen = undefined;
      const owned = nativeOpen ? { leaf, view, file, current } : undefined;
      if (owned) this.watchHandoff = owned;
      try {
        if (await this.watchRoute(leaf, file, current)) return;
      } catch {
        // An uncertain/refused handoff stays native; refresh events must not replay it.
        if (current()) this.seen.set(leaf, file);
        return;
      } finally {
        if (owned && this.watchHandoff === owned) this.watchHandoff = undefined;
      }
      if (!current()) return;
    }
    // Non-YouTube links retain the existing per-leaf Markdown mode, including explicit Source.
    if (previous === file) {
      this.reading.show(leaf, view, file);
      await this.positionView.show(leaf, view, file);
      this.notifyOpened(leaf, file);
      return;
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
    if (!current()) return;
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
