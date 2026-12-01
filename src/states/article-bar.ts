import { Menu } from 'obsidian';
import type { MarkdownView, TFile } from 'obsidian';
import { previewInputAllowed } from '../platform/preview-input.ts';
import { queueButtonIcon, queueIcons } from './queue-icons.ts';
import { queueLabels } from './states.ts';
import type { ReadingState } from './states.ts';
import type { QueueContext } from './session.ts';

interface ArticleActions {
  next(): Promise<void>;
  previous(): Promise<void>;
  move(target: ReadingState | 'delete'): Promise<void>;
  queue(queue: ReadingState): Promise<void>;
  active(): boolean;
  canDelete: boolean;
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
      const parent = sizer ?? viewport;
      const pusher = parent.querySelector(':scope > .markdown-preview-pusher');
      if (pusher) {
        if (pusher.nextElementSibling !== this.topbar) pusher.after(this.topbar);
      } else if (parent.firstElementChild !== this.topbar) parent.prepend(this.topbar);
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
    this.render(this.footer, context, false);
    this.render(this.topbar, context, true);
    this.mount();
  }
  private render(bar: HTMLElement, context: QueueContext, top: boolean): void {
    bar.dataset.articlePath = this.file.path;
    bar.replaceChildren();
    const primary = bar.ownerDocument.createElement('div');
    primary.className = 'arbor-queue-actions';
    const button = (
      parent: HTMLElement,
      text: string,
      click: () => Promise<void>,
      disabled = false,
      icon?: string,
      iconOnly = false,
    ) => {
      const el = parent.ownerDocument.createElement('button');
      el.textContent = text;
      if (icon) queueButtonIcon(el, icon, text, iconOnly);
      el.disabled = disabled;
      el.addEventListener('click', () => {
        if (!el.disabled && this.valid() && this.actions.active()) void click();
      });
      parent.append(el);
      return el;
    };
    if (context.queue === 'stream' || context.queue === 'inbox') {
      button(
        primary,
        'Later',
        () => this.actions.move('later'),
        false,
        queueIcons.later,
      ).classList.add('mod-cta');
    }
    if (context.queue !== 'done')
      button(primary, 'Done', () => this.actions.move('done'), false, queueIcons.done);
    else
      button(primary, 'Move to Later', () => this.actions.move('later'), false, queueIcons.later);
    button(
      primary,
      this.actions.canDelete ? 'Trash article' : 'Trash article (safe deletion unavailable)',
      () => this.actions.move('delete'),
      !this.actions.canDelete,
      'trash-2',
      true,
    );
    const navigation = bar.ownerDocument.createElement('div');
    navigation.className = 'arbor-queue-actions arbor-queue-traversal';
    button(
      navigation,
      top ? 'Previous article' : '← Prev',
      () => this.actions.previous(),
      context.index <= 0,
      top ? 'chevron-left' : undefined,
      top,
    );
    button(
      navigation,
      context.queue === 'later'
        ? `${queueLabels[context.queue]} (${context.index + 1} / ${context.paths.length})`
        : queueLabels[context.queue],
      () => this.actions.queue(context.queue),
      false,
      queueIcons[context.queue],
    );
    button(
      navigation,
      top ? 'Next article' : 'Next →',
      () => this.actions.next(),
      false,
      top ? 'chevron-right' : undefined,
      top,
    );
    bar.append(...(top ? [navigation, primary] : [primary, navigation]));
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
