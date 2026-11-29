import type { MarkdownView, TFile } from 'obsidian';
import { nativeViewport } from './native-view.ts';
import type { ReadingPosition } from './position.ts';
import { captureVisibleBookmark, restoreVisibleBookmark } from './visible-text.ts';

/** Owns one native preview's listeners, restore retries and captured-write drain. */
export class ReadingPositionSession {
  readonly view: MarkdownView;
  readonly file: TFile;
  stop: () => void = () => {};
  flush: () => void = () => {};

  constructor(view: MarkdownView, file: TFile, position: ReadingPosition<TFile>,
    bookmark: string | undefined, interactedBeforeReady: boolean, valid: () => boolean,
    report: (error: unknown) => void) {
    this.view = view;
    this.file = file;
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
        if (saved) void position.save(file, saved.bookmark, saved.bytes).catch(report);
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
      this.stop = stop;
      this.flush = flush;
      tryRestore();
  }
}
