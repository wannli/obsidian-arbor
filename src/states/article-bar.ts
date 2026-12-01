import { Menu } from 'obsidian';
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

/** Generated native-preview attachment. It owns no saved article content. */
export class QueueArticleBar {
  private readonly footer: HTMLElement;
  private readonly topbar: HTMLElement;
  private readonly header: HTMLElement;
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
    const bar = (position: 'topbar' | 'footer') => {
      const el = doc.createElement('div');
      el.className = `arbor-queue-bar arbor-queue-${position}`;
      el.setAttribute('role', 'navigation');
      el.setAttribute('aria-label', `Reading queue (${position === 'topbar' ? 'top' : 'bottom'})`);
      return el;
    };
    this.footer = bar('footer');
    this.topbar = bar('topbar');
    this.header = view.addAction('list-end', 'Article queue actions', (event) => this.menu(event));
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
      this.topbar.remove();
      return;
    }
    const preview = this.view.previewMode.containerEl;
    const viewport = preview.matches('.markdown-preview-view')
      ? preview
      : preview.querySelector('.markdown-preview-view');
    if (!viewport) return;
    const sizer = viewport.querySelector(':scope > .markdown-preview-sizer');
    const nativeHeader = sizer?.querySelector(':scope > .mod-header');
    if (nativeHeader) {
      const metadata = nativeHeader.querySelector(':scope > .metadata-container');
      if (metadata) {
        if (this.topbar.nextElementSibling !== metadata) metadata.before(this.topbar);
      } else if (nativeHeader.lastElementChild !== this.topbar) nativeHeader.append(this.topbar);
    } else {
      // Obsidian virtualizes the header away while reading farther down. Do not
      // attach a fake document start to the first currently rendered section.
      this.topbar.remove();
    }
    const nativeFooter = sizer?.querySelector(':scope > .mod-footer');
    // Reuse the native end-of-document slot, before backlinks and the sizer's trailing
    // reading space. Never move or restyle Markdown sections or native padding.
    if (nativeFooter) {
      if (nativeFooter.firstElementChild !== this.footer) nativeFooter.prepend(this.footer);
    } else {
      const parent = sizer ?? viewport;
      if (parent.lastElementChild !== this.footer) parent.append(this.footer);
    }
  }
  update(context: QueueContext): void {
    this.context = context;
    this.render(this.footer, context);
    this.render(this.topbar, context);
    this.mount();
  }
  private render(bar: HTMLElement, context: QueueContext): void {
    bar.dataset.articlePath = this.file.path;
    bar.replaceChildren();
    const controls = bar.ownerDocument.createElement('div');
    controls.className = 'arbor-queue-actions arbor-queue-controls';
    const button = (
      text: string,
      icon: string,
      click: () => Promise<void>,
      disabled = false,
      iconOnly = false,
    ) => {
      const el = controls.ownerDocument.createElement('button');
      el.textContent = text;
      queueButtonIcon(el, icon, text, iconOnly);
      el.disabled = disabled;
      el.addEventListener('click', () => {
        if (!el.disabled && this.valid() && this.actions.active()) void click();
      });
      controls.append(el);
      return el;
    };
    button(
      'Previous article',
      'chevron-left',
      () => this.actions.previous(),
      context.index <= 0,
      true,
    );
    for (const target of ['later', 'done'] as const) {
      const title = target === 'later' ? 'Later' : 'Done';
      const action = button(
        title,
        queueIcons[target],
        () => this.actions.move(target),
        context.queue === target,
        true,
      );
      const label = action.ownerDocument.createElement('span');
      label.className = 'arbor-queue-action-label';
      label.textContent = title;
      label.setAttribute('aria-hidden', 'true');
      action.append(label);
      if (target === 'later' && (context.queue === 'stream' || context.queue === 'inbox'))
        action.classList.add('mod-cta');
    }
    button(
      this.actions.canDelete ? 'Trash article' : 'Trash article (safe deletion unavailable)',
      'trash-2',
      () => this.actions.move('delete'),
      !this.actions.canDelete,
      true,
    );
    button(
      'Re-extract article',
      'refresh-cw',
      () => this.actions.refresh!(),
      !this.actions.refresh,
      true,
    );
    button('Next article', 'chevron-right', () => this.actions.next(), false, true);
    bar.append(controls);
  }
  private menu(event: MouseEvent): void {
    if (!this.valid() || !this.actions.active() || !this.context) return;
    const queue = this.context.queue;
    const menu = new Menu();
    const add = (title: string, action: () => Promise<void>) =>
      menu.addItem((item) => item.setTitle(title).onClick(action));
    if (queue === 'stream' || queue === 'inbox')
      add('Later & next', () => this.actions.move('later'));
    if (queue !== 'done') add('Done & next', () => this.actions.move('done'));
    else add('Move to Later', () => this.actions.move('later'));
    if (this.actions.canDelete) add('Delete & next', () => this.actions.move('delete'));
    add('Next article', () => this.actions.next());
    add('Previous article', () => this.actions.previous());
    add('Open queue', () => this.actions.queue(queue));
    menu.showAtMouseEvent(event);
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
    this.topbar.remove();
    this.header.remove();
  }
}
