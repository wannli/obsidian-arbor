import { MarkdownView, setIcon } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { nextScreenPosition } from './screenful.ts';

/** The public preview container surrounds the native scroll surface. */
export function nativeViewport(root: HTMLElement): HTMLElement | undefined {
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
  return elements.find((element) => {
    const style = element.ownerDocument.defaultView?.getComputedStyle(element);
    return !!style && /(auto|scroll)/u.test(style.overflowY)
      && element.clientHeight > 100 && element.scrollHeight > element.clientHeight;
  });
}

export function stepScreen(viewport: HTMLElement, direction: -1 | 1): void {
  viewport.scrollTo({ top: nextScreenPosition(viewport.scrollTop, viewport.clientHeight,
    viewport.scrollHeight, direction), behavior: 'instant' });
}

interface ReadingControls {
  file: TFile;
  view: MarkdownView;
  toggle: HTMLElement;
  previous: HTMLElement;
  next: HTMLElement;
  enabled: boolean;
}

/** Controls are attached to native MarkdownView actions, never a replacement renderer. */
export class NativeReadingView {
  private readonly controls = new Map<WorkspaceLeaf, ReadingControls>();
  private paging = false;

  constructor(private readonly onToggle: () => void) {}

  get pagesEnabled(): boolean { return this.paging; }

  togglePages(): void {
    this.paging = !this.paging;
    for (const control of this.controls.values()) this.update(control);
  }

  show(leaf: WorkspaceLeaf, view: MarkdownView, file: TFile): void {
    const current = this.controls.get(leaf);
    if (current?.view === view && current.file === file) { this.update(current); return; }
    this.remove(leaf);
    const toggle = view.addAction('book-open', 'Toggle page buttons', () => this.onToggle());
    const previous = view.addAction('chevron-up', 'Previous screenful', () => this.step(leaf, -1));
    const next = view.addAction('chevron-down', 'Next screenful', () => this.step(leaf, 1));
    const control = { file, view, toggle, previous, next, enabled: false };
    this.controls.set(leaf, control);
    this.update(control);
  }

  private update(control: ReadingControls): void {
    const enabled = this.paging && control.view.getMode() === 'preview';
    control.enabled = enabled;
    control.previous.toggleAttribute('hidden', !enabled);
    control.next.toggleAttribute('hidden', !enabled);
    control.toggle.setAttribute('aria-pressed', String(this.paging));
    control.toggle.setAttribute('aria-label', this.paging ? 'Hide page buttons' : 'Show page buttons');
    setIcon(control.toggle, this.paging ? 'book-open-check' : 'book-open');
  }

  step(leaf: WorkspaceLeaf, direction: -1 | 1): void {
    const control = this.controls.get(leaf);
    if (!control?.enabled || leaf.view !== control.view || control.view.file !== control.file
      || control.view.getMode() !== 'preview') return;
    const viewport = nativeViewport(control.view.previewMode.containerEl);
    if (viewport) stepScreen(viewport, direction);
  }

  remove(leaf: WorkspaceLeaf): void {
    const control = this.controls.get(leaf);
    if (!control) return;
    control.toggle.remove();
    control.previous.remove();
    control.next.remove();
    this.controls.delete(leaf);
  }

  dispose(): void {
    for (const leaf of this.controls.keys()) this.remove(leaf);
  }
}
