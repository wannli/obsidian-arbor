import type { MarkdownView, TFile, WorkspaceLeaf } from 'obsidian';
import { nextScreenPosition } from './screenful.ts';
import { previewInputAllowed } from '../platform/preview-input.ts';

/** The public preview container surrounds the native scroll surface. */
export function nativeViewport(root: HTMLElement): HTMLElement | undefined {
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
  return elements.find((element) => {
    const style = element.ownerDocument.defaultView?.getComputedStyle(element);
    return (
      !!style &&
      /(auto|scroll)/u.test(style.overflowY) &&
      element.clientHeight > 100 &&
      element.scrollHeight > element.clientHeight
    );
  });
}

export function stepScreen(viewport: HTMLElement, direction: -1 | 1): void {
  viewport.scrollTo({
    top: nextScreenPosition(
      viewport.scrollTop,
      viewport.clientHeight,
      viewport.scrollHeight,
      direction,
    ),
    behavior: 'instant',
  });
}

interface ReadingControls {
  file: TFile;
  view: MarkdownView;
  dispose(): void;
}

/** Hardware paging only. Queue policy is supplied by the composition root. */
export class NativeReadingView {
  private readonly controls = new Map<WorkspaceLeaf, ReadingControls>();
  private boundaryBusy = false;
  private readonly boundary: (leaf: WorkspaceLeaf, direction: -1 | 1) => Promise<void>;
  constructor(
    boundary: (leaf: WorkspaceLeaf, direction: -1 | 1) => Promise<void> = async () => {},
  ) {
    this.boundary = boundary;
  }

  show(leaf: WorkspaceLeaf, view: MarkdownView, file: TFile): void {
    const current = this.controls.get(leaf);
    if (current?.view === view && current.file === file) return;
    this.remove(leaf);
    const root = view.containerEl ?? view.contentEl;
    const keydown = (event: KeyboardEvent) => {
      const direction = ['PageDown', 'ArrowDown'].includes(event.key)
        ? 1
        : ['PageUp', 'ArrowUp'].includes(event.key)
          ? -1
          : undefined;
      if (
        !direction ||
        leaf.view !== view ||
        view.file !== file ||
        view.app.workspace.activeLeaf !== leaf ||
        view.getMode() !== 'preview' ||
        !previewInputAllowed(event, root)
      )
        return;
      // Also handles short/image-only articles, where no overflowing viewport exists.
      const viewport =
        nativeViewport(view.previewMode.containerEl) ??
        view.previewMode.containerEl.querySelector<HTMLElement>('.markdown-preview-view') ??
        view.previewMode.containerEl;
      if (viewport.clientHeight <= 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (this.boundaryBusy) return;
      const end = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      const atBoundary = direction === 1 ? viewport.scrollTop >= end - 1 : viewport.scrollTop <= 1;
      if (!atBoundary) {
        stepScreen(viewport, direction);
        return;
      }
      this.boundaryBusy = true;
      void this.boundary(leaf, direction).finally(() => {
        this.boundaryBusy = false;
      });
    };
    // Hardware events can target body when native preview has no focused descendant.
    // This document listener is scoped by active leaf, file identity, preview and input guards.
    root.ownerDocument.addEventListener('keydown', keydown, true);
    this.controls.set(leaf, {
      file,
      view,
      dispose: () => root.ownerDocument.removeEventListener('keydown', keydown, true),
    });
  }

  /** Explicit command compatibility; never mounts on-screen pagination controls. */
  step(leaf: WorkspaceLeaf, direction: -1 | 1): void {
    const control = this.controls.get(leaf);
    if (!control || leaf.view !== control.view || control.view.file !== control.file) return;
    const view = control.view;
    if (view.getMode() === 'source') {
      const source = view.contentEl.querySelector<HTMLElement>('.markdown-source-view');
      const viewport = source && nativeViewport(source);
      if (!viewport) return;
      const { top, left } = view.editor.getScrollInfo();
      view.editor.scrollTo(
        left,
        nextScreenPosition(top, viewport.clientHeight, viewport.scrollHeight, direction),
      );
    } else {
      const viewport = nativeViewport(view.previewMode.containerEl);
      if (viewport) stepScreen(viewport, direction);
    }
  }

  remove(leaf: WorkspaceLeaf): void {
    this.controls.get(leaf)?.dispose();
    this.controls.delete(leaf);
  }
  dispose(): void {
    for (const leaf of this.controls.keys()) this.remove(leaf);
  }
}
