import { errorMessage } from '../platform/async.ts';
import { MAX_BOOKMARK_LENGTH } from '../platform/limits.ts';
import { articleTimestamp } from '../platform/article-order.ts';
import { previewInputAllowed } from '../platform/preview-input.ts';
import { ItemView, Menu, Scope, setTooltip } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { isReadingState, queueLabels } from './states.ts';
import type { QueueEntry, ReadingQueues, ReadingState } from './states.ts';
import type { QueueNavigation } from './navigation.ts';

import { queueButtonIcon, queueIcons } from './queue-icons.ts';

export const queueViewType = 'arbor-reading-queues';
const queueOrder = ['inbox', 'stream', 'later', 'done'] as const;

function sourceName(value: unknown): string {
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== 'string') return '';
  const link = /^\[\[([^\]]+)\]\]$/u.exec(text);
  return link ? link[1]!.split('|').pop()!.split('/').pop()!.replace(/\.md$/u, '') : text;
}

export class QueueView extends ItemView {
  private queue: ReadingState = 'inbox';
  private generation = 0;
  private closed = true;
  private timer?: ReturnType<typeof setTimeout>;
  private moving = false;
  private status?: HTMLElement;
  private rows?: HTMLElement;
  private tabs = new Map<ReadingState, HTMLButtonElement>();
  private entries: QueueEntry[] = [];
  private cursor = 0;
  private previousG = 0;
  private followedArticle?: string;
  private revealPending = false;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly queues: ReadingQueues<TFile>,
    private readonly queueNavigation: Pick<QueueNavigation, 'open' | 'deletePort'>,
  ) {
    super(leaf);
    this.scope ??= new Scope(this.app.scope);
    const bind = (key: string, action: () => void, modifiers: 'Shift'[] = []) => {
      this.scope!.register(modifiers, key, (event) => {
        if (!previewInputAllowed(event, this.contentEl)) return;
        action();
        return false;
      });
    };
    bind('j', () => this.select(this.cursor + 1));
    bind('ArrowDown', () => this.select(this.cursor + 1));
    bind('k', () => this.select(this.cursor - 1));
    bind('ArrowUp', () => this.select(this.cursor - 1));
    bind('g', () => {
      const now = Date.now();
      if (now - this.previousG < 600) this.select(0);
      this.previousG = now;
    });
    bind('G', () => this.select(this.entries.length - 1), ['Shift']);
    for (const key of ['Enter', 'o'])
      bind(key, () => {
        const entry = this.entries[this.cursor];
        if (entry) void this.openArticle(entry);
      });
    bind('l', () => this.moveSelected('later'));
    bind('d', () => this.moveSelected('done'));
    bind('x', () => {
      const entry = this.entries[this.cursor];
      if (entry && this.queueNavigation.deletePort) void this.remove(entry.path);
    });
    queueOrder.forEach((state, i) => bind(String(i + 1), () => this.choose(state)));
    const cycle = (direction: number) =>
      this.choose(queueOrder[(queueOrder.indexOf(this.queue) + direction + 4) % 4]!);
    bind('h', () => cycle(-1));
    bind('[', () => cycle(-1));
    bind(']', () => cycle(1));
    bind('r', () => {
      void this.refresh();
    });
  }
  getViewType(): string {
    return queueViewType;
  }
  getDisplayText(): string {
    return 'Reading queues';
  }
  getIcon(): string {
    return 'list';
  }
  getState(): Record<string, unknown> {
    return { queue: this.queue };
  }
  async setState(
    state: { queue?: unknown },
    result: Parameters<ItemView['setState']>[1],
  ): Promise<void> {
    if (isReadingState(state.queue)) this.queue = state.queue;
    await super.setState(state, result);
    if (!this.closed) this.draw();
  }
  async onOpen(): Promise<void> {
    this.closed = false;
    this.contentEl.classList.add('arbor-queue-view');
    this.contentEl.tabIndex = 0;
    this.draw();
    this.registerEvent(this.app.metadataCache.on('changed', () => this.scheduleRefresh()));
    this.registerEvent(this.app.metadataCache.on('resolved', () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on('rename', () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on('delete', () => this.scheduleRefresh()));
    this.registerEvent(
      this.app.workspace.on('fileclass:indexed' as 'layout-change', () => this.scheduleRefresh()),
    );
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.scheduleRefresh()));
    this.registerEvent(this.app.workspace.on('file-open', () => this.scheduleRefresh()));
  }
  async onClose(): Promise<void> {
    this.closed = true;
    this.generation++;
    clearTimeout(this.timer);
  }
  onResize(): void {
    this.revealCurrent();
  }
  private revealCurrent(): void {
    if (this.closed || !this.revealPending) return;
    const row = this.rows?.querySelector<HTMLElement>('[aria-current="true"]');
    // A collapsed native sidebar has no layout yet. Reveal when it is shown,
    // rather than marking a hidden scrollIntoView call as a successful reveal.
    if (!row?.getClientRects().length) return;
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.revealPending = false;
  }
  private choose(state: ReadingState): void {
    this.queue = state;
    this.cursor = 0;
    this.app.workspace.requestSaveLayout();
    if (this.status) this.status.textContent = '';
    void this.refresh();
  }
  private draw(): void {
    this.contentEl.empty();
    this.tabs.clear();
    const tabs = this.contentEl.createDiv({
      cls: 'arbor-queue-tabs',
      attr: { role: 'group', 'aria-label': 'Reading queue' },
    });
    for (const state of queueOrder) {
      const tab = tabs.createEl('button');
      queueButtonIcon(tab, queueIcons[state], queueLabels[state], true);
      if (state === 'later')
        tab.createEl('span', { cls: 'arbor-queue-count', attr: { 'aria-hidden': 'true' } });
      tab.addEventListener('click', () => this.choose(state));
      this.tabs.set(state, tab);
    }
    this.status = this.contentEl.createDiv({ attr: { role: 'status', 'aria-live': 'polite' } });
    this.rows = this.contentEl.createDiv({ cls: 'arbor-queue-rows' });
    void this.refresh();
  }
  scheduleRefresh(): void {
    if (this.closed) return;
    this.generation++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.refresh();
    }, 150);
  }
  async refresh(): Promise<void> {
    if (this.closed || !this.rows) return;
    const generation = ++this.generation;
    try {
      const all = await this.queues.entries();
      if (this.closed || generation !== this.generation) return;
      const activeView = this.app.workspace.activeLeaf?.view;
      const articleView =
        activeView && 'file' in activeView
          ? activeView
          : this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view;
      const filePath =
        articleView && 'file' in articleView ? (articleView.file as TFile | null)?.path : undefined;
      const current = all.find((entry) => entry.path === filePath);
      const identity = current ? `${current.path}\0${current.state}` : undefined;
      const follow = identity !== this.followedArticle;
      this.followedArticle = identity;
      if (follow) this.revealPending = Boolean(current);
      // Follow actual article/state changes, not every background redraw: readers
      // can still browse another queue without a metadata event snapping it back.
      if (follow && current && this.queue !== current.state) {
        this.queue = current.state;
        this.app.workspace.requestSaveLayout();
      }
      const state = this.queue;
      const scrollTop = this.contentEl.scrollTop;
      const entries = all.filter((e) => e.state === state);
      const selectedPath = this.entries[this.cursor]?.path;
      const focused = this.rows.contains(this.contentEl.ownerDocument.activeElement);
      this.entries = entries;
      const keptIndex = entries.findIndex(
        (e) => e.path === (follow && current ? current.path : selectedPath),
      );
      this.cursor =
        keptIndex >= 0 ? keptIndex : Math.min(this.cursor, Math.max(0, entries.length - 1));
      for (const [queue, tab] of this.tabs) {
        const label =
          queue === 'later'
            ? `Later (${all.filter((e) => e.state === queue).length})`
            : queueLabels[queue];
        const count = tab.querySelector('.arbor-queue-count');
        if (count) count.textContent = String(all.filter((e) => e.state === 'later').length);
        tab.setAttribute('aria-label', label);
        setTooltip(tab, label);
        tab.setAttribute('aria-pressed', String(queue === state));
      }
      this.rows.empty();
      if (!entries.length)
        this.rows.createEl('p', { text: `No articles in ${queueLabels[state]}.` });
      for (const [index, entry] of entries.entries()) {
        const row = this.rows.createDiv({ cls: 'arbor-queue-row' });
        row.dataset.articlePath = entry.path;
        row.addEventListener('click', (event) => {
          if ((event.target as Element).closest('a, button')) return;
          this.cursor = index;
          void this.openArticle(entry, event.ctrlKey || event.metaKey);
        });
        if (filePath === entry.path) row.setAttribute('aria-current', 'true');
        const heading = row.createDiv({ cls: 'arbor-queue-row-heading' });
        const title = heading.createDiv({ cls: 'arbor-queue-title' });
        const link = title.createEl('a', {
          text: entry.title,
          href: entry.path,
          cls: 'internal-link',
          attr: { title: entry.path },
        });
        link.dataset.articlePath = entry.path;
        link.tabIndex = index === this.cursor ? 0 : -1;
        link.addEventListener('focus', () => {
          this.cursor = index;
        });
        link.addEventListener('click', (event) => {
          event.preventDefault();
          this.cursor = index;
          void this.openArticle(entry, event.ctrlKey || event.metaKey);
        });
        const meta: string[] = [];
        const feed = sourceName(entry.feed);
        if (feed) meta.push(feed);
        const timestamp = articleTimestamp(entry.path, entry.published);
        if (timestamp)
          meta.push(
            new Date(timestamp).toLocaleDateString('en-GB', {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            }),
          );
        const bookmark =
          typeof entry.bookmark === 'string' ? entry.bookmark.replace(/\s+/gu, ' ').trim() : '';
        if (bookmark && bookmark.length <= MAX_BOOKMARK_LENGTH) meta.push('Opened');
        if (entry.extraction === 'failed') meta.push('Extraction failed');
        else if (entry.extraction === 'pending') meta.push('Pending extraction');
        if (meta.length) title.createDiv({ text: meta.join(' · '), cls: 'arbor-queue-meta' });
        const actions = heading.createDiv({ cls: 'arbor-queue-actions' });
        const action = (
          label: string,
          icon: string,
          click: (event: MouseEvent) => void,
          disabled = false,
        ) => {
          const button = actions.createEl('button', { cls: 'clickable-icon' });
          queueButtonIcon(button, icon, `${label}: ${entry.title}`, true);
          button.disabled = this.moving || disabled;
          button.setAttribute('aria-label', `${label}: ${entry.title}`);
          button.addEventListener('click', (event) => {
            if (button.disabled) return;
            this.cursor = index;
            click(event);
          });
          return button;
        };
        if (state === 'stream' || state === 'inbox')
          action('Later', queueIcons.later, () => {
            void this.move(entry.path, 'later');
          });
        if (state !== 'done')
          action('Done', queueIcons.done, () => {
            void this.move(entry.path, 'done');
          });
        const trash = action(
          'Trash',
          'trash-2',
          () => {
            void this.remove(entry.path);
          },
          !this.queueNavigation.deletePort,
        );
        if (!this.queueNavigation.deletePort)
          setTooltip(trash, `Trash: ${entry.title} (safe deletion unavailable)`);
        action('Article actions', 'ellipsis', (event) => {
          const menu = new Menu();
          for (const target of queueOrder)
            menu.addItem((item) =>
              item
                .setTitle(queueLabels[target])
                .setIcon(queueIcons[target])
                .setChecked(target === state)
                .setDisabled(target === state || this.moving)
                .onClick(() => this.move(entry.path, target)),
            );
          menu.addItem((item) =>
            item
              .setTitle(
                this.queueNavigation.deletePort ? 'Trash' : 'Trash (safe deletion unavailable)',
              )
              .setIcon('trash-2')
              .setDisabled(!this.queueNavigation.deletePort || this.moving)
              .onClick(() => this.remove(entry.path)),
          );
          menu.showAtMouseEvent(event);
        }).classList.add('arbor-queue-overflow');
      }
      this.contentEl.scrollTop = scrollTop;
      if (focused) this.select(this.cursor);
      this.revealCurrent();
    } catch (error) {
      if (!this.closed && generation === this.generation) {
        this.entries = [];
        this.rows.empty();
        this.rows.createEl('p', { text: errorMessage(error), attr: { role: 'alert' } });
      }
    }
  }
  private select(index: number): void {
    this.cursor = Math.max(0, Math.min(index, this.entries.length - 1));
    const links = this.rows?.querySelectorAll<HTMLAnchorElement>('a');
    links?.forEach((link, i) => {
      link.tabIndex = i === this.cursor ? 0 : -1;
    });
    links?.[this.cursor]?.focus();
  }
  private openArticle(entry: QueueEntry, newTab = false): Promise<void> {
    return this.queueNavigation.open(this.queue, this.entries, entry.path, newTab);
  }
  private moveSelected(state: ReadingState): void {
    const entry = this.entries[this.cursor];
    if (entry) void this.move(entry.path, state);
  }
  private showError(error: unknown): void {
    if (!this.closed && this.status) this.status.textContent = errorMessage(error);
  }
  private async remove(path: string): Promise<void> {
    if (!this.queueNavigation.deletePort || this.moving || this.closed) return;
    this.moving = true;
    try {
      const result = await this.queueNavigation.deletePort.delete(path);
      if (result.outcome !== 'deleted') this.showError(result.message);
    } catch (error) {
      this.showError(error);
    } finally {
      this.moving = false;
      await this.refresh();
    }
  }
  private async move(path: string, target: ReadingState): Promise<void> {
    if (this.moving || this.closed) return;
    this.moving = true;
    try {
      const result = await this.queues.move(path, target);
      if (!this.closed && this.status)
        this.status.textContent =
          result.outcome === 'saved'
            ? `Moved to ${queueLabels[target]}.`
            : `Move not confirmed: ${result.message}`;
    } catch (error) {
      this.showError(error);
    } finally {
      this.moving = false;
      await this.refresh();
    }
  }
}
