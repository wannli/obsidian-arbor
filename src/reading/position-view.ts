import type { MarkdownView, TFile, WorkspaceLeaf } from 'obsidian';
import { ReadingPositionSession } from './position-session.ts';
import type { ReadingPosition } from './position.ts';

/** Native-preview lifecycle only. Source editing never supplies or restores a position. */
export class ReadingPositionView {
  private readonly sessions = new Map<WorkspaceLeaf, ReadingPositionSession>();
  private readonly entering = new Map<WorkspaceLeaf, { file: TFile }>();
  private readonly showing = new Map<WorkspaceLeaf, { file: TFile; promise: Promise<void> }>();
  private stopped = false;
  private lastShown?: WorkspaceLeaf;
  private readonly position: ReadingPosition<TFile>;
  private readonly report: (error: unknown) => void;
  constructor(position: ReadingPosition<TFile>, report: (error: unknown) => void) {
    this.position = position;
    this.report = report;
  }

  reconcile(leaves: WorkspaceLeaf[], active?: WorkspaceLeaf | null): void {
    if (active !== this.lastShown) this.lastShown = undefined;
    for (const [leaf, session] of this.sessions) {
      if (
        !leaves.includes(leaf) ||
        leaf.view !== session.view ||
        session.view.file !== session.file ||
        session.view.getMode() !== 'preview'
      ) {
        session.stop();
        this.sessions.delete(leaf);
      }
    }
    for (const [leaf, entry] of this.entering) {
      const view = leaf.view as MarkdownView;
      if (
        !leaves.includes(leaf) ||
        view.file !== entry.file ||
        view.getMode?.() !== 'preview' ||
        (active !== leaf && !this.sessions.has(leaf))
      )
        this.entering.delete(leaf);
    }
  }

  show(leaf: WorkspaceLeaf, view: MarkdownView, file: TFile): Promise<void> {
    const ongoing = this.showing.get(leaf);
    if (ongoing?.file === file) return ongoing.promise;
    const promise = this.showOnce(leaf, view, file);
    const entry = { file, promise };
    this.showing.set(leaf, entry);
    const clear = () => {
      if (this.showing.get(leaf) === entry) this.showing.delete(leaf);
    };
    void promise.then(clear, clear);
    return promise;
  }

  private async showOnce(leaf: WorkspaceLeaf, view: MarkdownView, file: TFile): Promise<void> {
    if (this.stopped || view.getMode() !== 'preview') return;
    if (this.sessions.has(leaf)) {
      if (this.lastShown !== leaf) {
        this.lastShown = leaf;
        await this.position
          .enter(file, () => !this.stopped && leaf.view === view && view.file === file)
          .catch(this.report);
      }
      return;
    }
    if (this.entering.get(leaf)?.file === file) return;
    this.lastShown = leaf;
    const entry = { file };
    this.entering.set(leaf, entry);
    const valid = () =>
      !this.stopped &&
      this.entering.get(leaf) === entry &&
      leaf.view === view &&
      view.file === file &&
      view.getMode() === 'preview';
    let interactedBeforeReady = false;
    const earlyInteraction = () => {
      interactedBeforeReady = true;
    };
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
      view.containerEl.addEventListener(event, earlyInteraction, true);
    try {
      // Read the anchor before handoff; pointer writes must not change the position.
      const bookmark = await this.position.bookmark(file);
      if (!valid()) return;
      try {
        await this.position.enter(file, valid);
      } catch (error) {
        this.report(error);
      }
      if (!valid()) return;
      if (!view.previewMode.containerEl.ownerDocument.defaultView) return;
      this.sessions.set(
        leaf,
        new ReadingPositionSession(
          view,
          file,
          this.position,
          bookmark,
          interactedBeforeReady,
          valid,
          this.report,
        ),
      );
    } catch (error) {
      this.report(error);
    } finally {
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
        view.containerEl.removeEventListener(event, earlyInteraction, true);
      // Keep the entry token for live sessions; it also invalidates stale async entries.
      if (!this.sessions.has(leaf) && this.entering.get(leaf) === entry) this.entering.delete(leaf);
    }
  }

  flush(): void {
    for (const session of this.sessions.values()) session.flush();
  }

  reset(): void {
    for (const session of this.sessions.values()) session.stop();
    this.sessions.clear();
    this.entering.clear();
    this.showing.clear();
    this.lastShown = undefined;
  }

  dispose(): void {
    this.stopped = true;
    this.reset();
  }
}
