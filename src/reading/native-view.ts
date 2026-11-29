import type { MarkdownView, TFile, WorkspaceLeaf } from 'obsidian';
import { nextScreenPosition } from './screenful.ts';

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
  previous: HTMLElement;
  next: HTMLElement;
}

/** Page controls shared by an article's native reading and editing modes. */
export class NativeReadingView {
  private readonly controls = new Map<WorkspaceLeaf, ReadingControls>();

  show(leaf: WorkspaceLeaf, view: MarkdownView, file: TFile): void {
    const current = this.controls.get(leaf);
    if (current?.view === view && current.file === file) return;
    this.remove(leaf);
    const previous = view.addAction('chevron-up', 'Previous screenful', () => this.step(leaf, -1));
    const next = view.addAction('chevron-down', 'Next screenful', () => this.step(leaf, 1));
    this.controls.set(leaf, { file, view, previous, next });
  }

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
    const control = this.controls.get(leaf);
    if (!control) return;
    control.previous.remove();
    control.next.remove();
    this.controls.delete(leaf);
  }

  dispose(): void {
    for (const leaf of this.controls.keys()) this.remove(leaf);
  }
}
