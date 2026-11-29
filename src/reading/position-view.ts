import type { MarkdownView, TFile, WorkspaceLeaf } from 'obsidian';
import { nativeViewport } from './native-view.ts';
import type { ReadingPosition } from './position.ts';
import { captureVisibleBookmark, restoreVisibleBookmark } from './visible-text.ts';

interface Session {
  leaf: WorkspaceLeaf;
  view: MarkdownView;
  file: TFile;
  stop(): void;
  flush(): void;
}

/** Native-preview lifecycle only. Source editing never supplies or restores a position. */
export class ReadingPositionView {
  private readonly sessions = new Map<WorkspaceLeaf, Session>();
  private readonly entering = new Map<WorkspaceLeaf, { file: TFile }>();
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
      if (!leaves.includes(leaf) || leaf.view !== session.view || session.view.file !== session.file
        || session.view.getMode() !== 'preview') {
        session.stop(); this.sessions.delete(leaf);
      }
    }
    for (const [leaf, entry] of this.entering) {
      const view = leaf.view as MarkdownView;
      if (!leaves.includes(leaf) || view.file !== entry.file || view.getMode?.() !== 'preview'
        || (active !== leaf && !this.sessions.has(leaf))) this.entering.delete(leaf);
    }
  }

  async show(leaf: WorkspaceLeaf, view: MarkdownView, file: TFile): Promise<void> {
    if (this.stopped || view.getMode() !== 'preview') return;
    if (this.sessions.has(leaf)) {
      if (this.lastShown !== leaf) {
        this.lastShown = leaf;
        await this.position.enter(file, () => !this.stopped && leaf.view === view && view.file === file).catch(this.report);
      }
      return;
    }
    if (this.entering.get(leaf)?.file === file) return;
    this.lastShown = leaf;
    const entry = { file };
    this.entering.set(leaf, entry);
    const valid = () => !this.stopped && this.entering.get(leaf) === entry
      && leaf.view === view && view.file === file && view.getMode() === 'preview';
    let interactedBeforeReady = false;
    const earlyInteraction = () => { interactedBeforeReady = true; };
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) view.containerEl.addEventListener(event, earlyInteraction, true);
    try {
      // Read the anchor before handoff; pointer writes must not change the position.
      const bookmark = await this.position.bookmark(file);
      if (!valid()) return;
      try { await this.position.enter(file, valid); } catch (error) { this.report(error); }
      if (!valid()) return;
      const root = view.previewMode.containerEl;
      const interactionRoot = view.containerEl;
      const doc = root.ownerDocument;
      const win = doc.defaultView;
      if (!win) return;
      let viewport: HTMLElement | undefined;
      let pending: { bookmark: string; bytes: string } | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let restoring = !interactedBeforeReady;
      let interacted = interactedBeforeReady;
      let closed = false;
      const deadline = Date.now() + 1500;
      const flush = () => {
        clearTimeout(timer); timer = undefined;
        const saved = pending; pending = undefined;
        if (saved) void this.position.save(file, saved.bookmark, saved.bytes).catch(this.report);
      };
      const scroll = () => {
        if (closed || restoring || !interacted || !valid() || !viewport) return;
        const selection = doc.getSelection();
        if (selection && !selection.isCollapsed) return;
        const marker = captureVisibleBookmark(root, viewport);
        if (marker) pending = { bookmark: marker, bytes: view.getViewData() };
        clearTimeout(timer);
        timer = setTimeout(flush, 300);
      };
      const interact = () => { interacted = true; restoring = false; };
      const visibility = () => { if (doc.visibilityState === 'hidden') flush(); };
      const stop = () => {
        if (closed) return;
        closed = true;
        flush(); clearTimeout(retryTimer);
        viewport?.removeEventListener('scroll', scroll);
        observer.disconnect();
        for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) interactionRoot.removeEventListener(event, interact, true);
        doc.removeEventListener('visibilitychange', visibility);
        win.removeEventListener('pagehide', flush);
      };
      let retryTimer: ReturnType<typeof setTimeout> | undefined;
      // A native subpath/line reveal takes precedence over a bookmark, including citations.
      const ephemeral = view.getEphemeralState();
      const explicitReveal = !!(ephemeral?.subpath || typeof ephemeral?.line === 'number');
      const tryRestore = () => {
        if (closed || !valid()) return;
        const next = nativeViewport(root);
        if (next !== viewport) {
          viewport?.removeEventListener('scroll', scroll);
          viewport = next;
          viewport?.addEventListener('scroll', scroll);
        }
        if (interacted) { restoring = false; return; }
        if (viewport && bookmark && !explicitReveal) restoreVisibleBookmark(root, viewport, bookmark);
        if (Date.now() >= deadline) {
          // Restore-generated scrolls cannot become a new save until a real interaction.
          restoring = false;
          return;
        }
        clearTimeout(retryTimer);
        retryTimer = setTimeout(tryRestore, 100);
      };
      const observer = new win.MutationObserver(() => {
        // Native renders can replace their scroll surface after metadata/body updates.
        if (Date.now() < deadline || !viewport?.isConnected) tryRestore();
      });
      observer.observe(root, { childList: true, subtree: true });
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) interactionRoot.addEventListener(event, interact, true);
      doc.addEventListener('visibilitychange', visibility);
      win.addEventListener('pagehide', flush);
      this.sessions.set(leaf, { leaf, view, file, stop, flush });
      tryRestore();
    } catch (error) { this.report(error); }
    finally {
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) view.containerEl.removeEventListener(event, earlyInteraction, true);
      // Keep the entry token for live sessions; it also invalidates stale async entries.
      if (!this.sessions.has(leaf) && this.entering.get(leaf) === entry) this.entering.delete(leaf);
    }
  }

  flush(): void { for (const session of this.sessions.values()) session.flush(); }

  reset(): void {
    for (const session of this.sessions.values()) session.stop();
    this.sessions.clear(); this.entering.clear(); this.lastShown = undefined;
  }

  dispose(): void {
    this.stopped = true;
    this.reset();
  }
}
