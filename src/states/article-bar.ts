import { setTooltip } from 'obsidian';
import type { MarkdownView, TFile } from 'obsidian';
import { previewInputAllowed } from '../platform/preview-input.ts';
import { queueButtonIcon, queueIcons } from './queue-icons.ts';
import type { ReadingState } from './states.ts';
import type { QueueContext } from './session.ts';

interface ArticleActions {
  next(): Promise<void>;
  previous(): Promise<void>;
  move(target: ReadingState | 'delete'): Promise<void>;
  queue(queue: ReadingState): Promise<void>;
  active(): boolean;
  canDelete: boolean;
  refresh?(): Promise<void>;
}
interface Control {
  label: string;
  icon: string;
  action(): Promise<void>;
  disabled: boolean;
  visibleLabel?: string;
}

/** Native top actions and an end-of-article attachment; no saved-content mutations. */
export class QueueArticleBar {
  private readonly footer: HTMLElement;
  private readonly header: HTMLElement[] = [];
  private headerParent?: HTMLElement;
  private readonly observer: MutationObserver;
  private context?: QueueContext;
  private disposed = false;
  private readonly root: HTMLElement;
  constructor(
    private readonly view: MarkdownView,
    private readonly file: TFile,
    private readonly actions: ArticleActions,
  ) {
    this.root = view.containerEl;
    const doc = this.root.ownerDocument;
    this.footer = doc.createElement('div');
    this.footer.className = 'arbor-queue-bar arbor-queue-footer';
    this.footer.setAttribute('role', 'navigation');
    this.footer.setAttribute('aria-label', 'Reading queue (bottom)');
    this.root.addEventListener('keydown', this.keydown, true);
    const Observer = doc.defaultView!.MutationObserver;
    this.observer = new Observer(() => this.mount());
    this.observer.observe(view.contentEl, { childList: true, subtree: true });
  }
  private valid(): boolean {
    return !this.disposed && this.view.file === this.file && this.view.getMode() === 'preview';
  }
  private mount(): void {
    if (!this.valid()) {
      this.footer.remove();
      this.removeHeader();
      return;
    }
    const preview = this.view.previewMode.containerEl;
    const viewport = preview.matches('.markdown-preview-view')
      ? preview
      : preview.querySelector('.markdown-preview-view');
    if (!viewport) return;
    const sizer = viewport.querySelector(':scope > .markdown-preview-sizer');
    const nativeFooter = sizer?.querySelector(':scope > .mod-footer');
    // Native end-of-document slot, before backlinks and trailing reading space.
    if (nativeFooter) {
      if (nativeFooter.firstElementChild !== this.footer) nativeFooter.prepend(this.footer);
    } else {
      const parent = sizer ?? viewport;
      if (parent.lastElementChild !== this.footer) parent.append(this.footer);
    }
  }
  private controls(context: QueueContext): Control[] {
    return [
      {
        label: 'Previous article',
        icon: 'chevron-left',
        action: () => this.actions.previous(),
        disabled: context.index <= 0,
      },
      {
        label: 'Later',
        icon: queueIcons.later,
        action: () => this.actions.move('later'),
        disabled: context.queue === 'later',
        visibleLabel: 'Later',
      },
      {
        label: 'Done',
        icon: queueIcons.done,
        action: () => this.actions.move('done'),
        disabled: context.queue === 'done',
        visibleLabel: 'Done',
      },
      {
        label: this.actions.canDelete
          ? 'Trash article'
          : 'Trash article (safe deletion unavailable)',
        icon: 'trash-2',
        action: () => this.actions.move('delete'),
        disabled: !this.actions.canDelete,
      },
      {
        label: 'Re-extract article',
        icon: 'refresh-cw',
        action: () => this.actions.refresh!(),
        disabled: !this.actions.refresh,
      },
      {
        label: 'Next article',
        icon: 'chevron-right',
        action: () => this.actions.next(),
        disabled: false,
      },
    ];
  }
  private invoke(index: number): void {
    if (!this.valid() || !this.actions.active() || !this.context) return;
    const control = this.controls(this.context)[index];
    if (control && !control.disabled) void control.action();
  }
  update(context: QueueContext): void {
    this.context = context;
    const specs = this.controls(context);
    // Obsidian's addAction prepends. Register right-to-left so the native
    // floating strip has the same Previous → Next order as the footer.
    for (const [index, control] of [...specs.entries()].reverse()) {
      if (this.header[index]) continue;
      const button = this.view.addAction(control.icon, control.label, (event) => {
        if (event.button === 0) this.invoke(index);
      });
      this.header[index] = button;
      button.classList.add('arbor-queue-native-action');
      if (index === 0 || index === specs.length - 1)
        button.classList.add('arbor-queue-native-traversal');
      this.headerParent = button.parentElement ?? undefined;
      this.headerParent?.classList.add('arbor-queue-native-actions');
    }
    for (const [index, control] of specs.entries()) {
      const button = this.header[index]!;
      button.dataset.articlePath = this.file.path;
      setTooltip(button, control.label);
      button.setAttribute('aria-disabled', String(control.disabled));
      button.toggleAttribute('disabled', control.disabled);
      button.tabIndex = control.disabled ? -1 : 0;
    }
    this.renderFooter(specs, context);
    this.mount();
  }
  private renderFooter(specs: Control[], context: QueueContext): void {
    this.footer.dataset.articlePath = this.file.path;
    this.footer.replaceChildren();
    const controls = this.footer.ownerDocument.createElement('div');
    controls.className = 'arbor-queue-actions arbor-queue-controls';
    for (const [index, control] of specs.entries()) {
      const button = controls.ownerDocument.createElement('button');
      queueButtonIcon(button, control.icon, control.label, true);
      button.disabled = control.disabled;
      button.addEventListener('click', (event) => {
        if (event.button === 0) this.invoke(index);
      });
      if (control.visibleLabel) {
        const label = button.ownerDocument.createElement('span');
        label.className = 'arbor-queue-action-label';
        label.textContent = control.visibleLabel;
        label.setAttribute('aria-hidden', 'true');
        button.append(label);
      }
      if (control.label === 'Later' && (context.queue === 'stream' || context.queue === 'inbox'))
        button.classList.add('mod-cta');
      controls.append(button);
    }
    this.footer.append(controls);
  }
  private removeHeader(): void {
    for (const button of this.header) button.remove();
    this.header.length = 0;
    this.headerParent?.classList.remove('arbor-queue-native-actions');
    this.headerParent = undefined;
  }
  private readonly keydown = (event: KeyboardEvent): void => {
    if (
      !this.valid() ||
      !this.actions.active() ||
      !this.context ||
      !previewInputAllowed(event, this.root)
    )
      return;
    const queue = this.context.queue;
    const action =
      event.key === 'J' || event.key === ']'
        ? () => this.actions.next()
        : event.key === 'K' || event.key === '['
          ? () => this.actions.previous()
          : ['q', 'b'].includes(event.key)
            ? () => this.actions.queue(queue)
            : event.key === 'l' && (queue === 'inbox' || queue === 'stream')
              ? () => this.actions.move('later')
              : event.key === 'd' && queue !== 'done'
                ? () => this.actions.move('done')
                : event.key === 'x' && this.actions.canDelete
                  ? () => this.actions.move('delete')
                  : undefined;
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    void action();
  };
  dispose(): void {
    this.disposed = true;
    this.observer.disconnect();
    this.root.removeEventListener('keydown', this.keydown, true);
    this.footer.remove();
    this.removeHeader();
  }
}
