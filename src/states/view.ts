import { errorMessage } from '../platform/async.ts';
import { MAX_BOOKMARK_LENGTH } from '../platform/limits.ts';
import { articleTimestamp, articleTitle } from '../platform/article-order.ts';
import { previewInputAllowed } from '../platform/preview-input.ts';
import { youtubeDestination } from '../platform/youtube.ts';
import { ItemView, Menu, Scope, setTooltip } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { isReadingState, queueLabels } from './states.ts';
import type { QueueEntry, ReadingQueues, ReadingState, WatchEntry } from './states.ts';
import type { QueueNavigation } from './navigation.ts';

import { queueButtonIcon, queueIcons } from './queue-icons.ts';

export const queueViewType = 'arbor-reading-queues';
const queueOrder = ['inbox', 'stream', 'later', 'done'] as const;
const choiceOrder: QueueChoice[] = ['inbox', 'watch', 'stream', 'later', 'done'];
export type QueueChoice = ReadingState | 'watch';
export interface WatchPort {
  open(path: string, newTab?: boolean): Promise<void>;
  activePath(): string | undefined;
  title?(entry: WatchEntry): Promise<string | undefined>;
  cached?(entry: WatchEntry): boolean;
  cache?(path: string): Promise<void>;
}

function sourceName(value: unknown): string {
  const text = Array.isArray(value) ? value[0] : value;
  if (typeof text !== 'string') return '';
  const link = /^\[\[([^\]]+)\]\]$/u.exec(text);
  return link ? link[1]!.split('|').pop()!.split('/').pop()!.replace(/\.md$/u, '') : text;
}

function origin(entry: QueueEntry): string {
  const feed = Array.isArray(entry.feed) ? entry.feed[0] : entry.feed;
  return entry.sourceId || (typeof feed === 'string' ? feed : '');
}

function choices(
  select: HTMLSelectElement,
  values: Map<string, string>,
  label: string,
  selected: string,
) {
  const options = [['', label] as const, ...values.entries()];
  if (
    options.length !== select.options.length ||
    options.some(
      ([value, text], i) =>
        select.options[i]?.value !== value || select.options[i]?.textContent !== text,
    )
  ) {
    select.replaceChildren();
    for (const [value, text] of options) {
      const option = select.ownerDocument.createElement('option');
      option.value = value;
      option.textContent = text;
      select.append(option);
    }
  }
  select.value = selected;
}

export class QueueView extends ItemView {
  private queue: QueueChoice = 'inbox';
  private generation = 0;
  private closed = true;
  private timer?: ReturnType<typeof setTimeout>;
  private moving = false;
  private status?: HTMLElement;
  private rows?: HTMLElement;
  private filters?: HTMLElement;
  private sourceSelect?: HTMLSelectElement;
  private editionSelect?: HTMLSelectElement;
  private selections = new Map<ReadingState, { source: string; edition: string }>();
  private scopeKey = '';
  private tabs = new Map<QueueChoice, HTMLButtonElement>();
  private entries: (QueueEntry | WatchEntry)[] = [];
  private cursor = 0;
  private previousG = 0;
  private followedArticle?: string;
  private watchPath?: string;
  private watchScroll = 0;
  private pendingWatchScroll?: number;
  private watchAnchor?: { path: string; offset: number };
  private watchTitles = new Map<string, string>();
  private revealPending = false;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly queues: ReadingQueues<TFile>,
    private readonly queueNavigation: Pick<QueueNavigation, 'open' | 'deletePort'>,
    private readonly watchPort?: WatchPort,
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
    this.contentEl.addEventListener('scroll', () => {
      if (this.queue !== 'watch') return;
      this.watchScroll = this.contentEl.scrollTop;
      this.captureWatchAnchor();
      this.app.workspace.requestSaveLayout();
    });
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
    choiceOrder.forEach((state, i) => bind(String(i + 1), () => this.choose(state)));
    const cycle = (direction: number) => {
      this.choose(
        choiceOrder[
          (choiceOrder.indexOf(this.queue) + direction + choiceOrder.length) % choiceOrder.length
        ]!,
      );
    };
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
    return { queue: this.queue, watchPath: this.watchPath, watchScroll: this.watchScroll };
  }
  async setState(
    state: { queue?: unknown; watchPath?: unknown; watchScroll?: unknown },
    result: Parameters<ItemView['setState']>[1],
  ): Promise<void> {
    if (isReadingState(state.queue) || state.queue === 'watch') this.queue = state.queue;
    if (typeof state.watchPath === 'string') this.watchPath = state.watchPath;
    if (typeof state.watchScroll === 'number') {
      this.watchScroll = state.watchScroll;
      if (this.queue === 'watch') this.pendingWatchScroll = state.watchScroll;
    }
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
    this.registerEvent(this.app.vault.on('create', () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on('modify', () => this.scheduleRefresh()));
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
  private choose(state: QueueChoice): void {
    if (this.queue === 'watch') this.watchScroll = this.contentEl.scrollTop;
    this.queue = state;
    if (state === 'watch') this.contentEl.scrollTop = this.watchScroll;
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
    for (const state of choiceOrder) {
      const tab = tabs.createEl('button');
      queueButtonIcon(
        tab,
        state === 'watch' ? 'play' : queueIcons[state],
        state === 'watch' ? 'Watch' : queueLabels[state],
        true,
      );
      if (state === 'later')
        tab.createEl('span', { cls: 'arbor-queue-count', attr: { 'aria-hidden': 'true' } });
      tab.addEventListener('click', () => this.choose(state));
      this.tabs.set(state, tab);
    }
    this.filters = this.contentEl.createDiv({ cls: 'arbor-queue-filters' });
    const source = (this.sourceSelect = this.filters.createEl('select', {
      cls: 'dropdown',
      attr: { 'aria-label': 'Source' },
    }));
    const edition = (this.editionSelect = this.filters.createEl('select', {
      cls: 'dropdown',
      attr: { 'aria-label': 'Edition or feed batch' },
    }));
    const change = (reset: boolean) => {
      if (this.queue === 'watch') return;
      this.selections.set(this.queue, {
        source: source.value,
        edition: reset ? '' : edition.value,
      });
      this.cursor = 0;
      void this.refresh();
    };
    source.addEventListener('change', () => change(true));
    edition.addEventListener('change', () => change(false));
    this.status = this.contentEl.createDiv({ attr: { role: 'status', 'aria-live': 'polite' } });
    this.rows = this.contentEl.createDiv({ cls: 'arbor-queue-rows' });
    void this.refresh();
  }
  private filterRows(state: ReadingState, rows: QueueEntry[]): QueueEntry[] {
    const sourceSelect = this.sourceSelect;
    const editionSelect = this.editionSelect;
    if (!sourceSelect || !editionSelect || !this.filters) return rows;
    const sources = new Map<string, string>();
    for (const row of rows) {
      const key = origin(row);
      if (key) sources.set(key, row.sourceId || sourceName(row.feed));
    }
    const selected = this.selections.get(state);
    const source = selected?.source ?? '';
    if (source && !sources.has(source)) sources.set(source, sourceName(source));
    const subset = source ? rows.filter((row) => origin(row) === source) : rows;
    const editions = new Map<string, string>();
    if (source)
      for (const row of subset) {
        if (row.editionId)
          editions.set(
            row.editionId,
            row.editionId.startsWith(source + '/')
              ? row.editionId.slice(source.length + 1)
              : row.editionId,
          );
      }
    const edition = selected?.edition ?? '';
    if (edition && !editions.has(edition)) editions.set(edition, edition.slice(source.length + 1));
    this.selections.set(state, { source, edition });
    this.scopeKey = source ? JSON.stringify([source, edition]) : '';
    this.filters.hidden = !sources.size;
    choices(
      sourceSelect,
      new Map([...sources].sort((a, b) => a[1].localeCompare(b[1]))),
      'All sources',
      source,
    );
    editionSelect.hidden = !editions.size;
    choices(editionSelect, editions, 'All editions', edition);
    return edition ? subset.filter((row) => row.editionId === edition) : subset;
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
      const watchEntries: WatchEntry[] = this.queues.watchEntries
        ? (await this.queues.watchEntries()).filter((entry) => entry.state !== 'done')
        : [];
      if (this.closed || generation !== this.generation) return;
      const activeView = this.app.workspace.activeLeaf?.view;
      const articleView =
        activeView && 'file' in activeView
          ? activeView
          : this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view;
      const filePath =
        articleView && 'file' in articleView ? (articleView.file as TFile | null)?.path : undefined;
      const current = all.find((entry) => entry.path === filePath);
      const activeWatchPath = this.watchPort?.activePath();
      const activeWatch = watchEntries.find((entry) => entry.path === activeWatchPath);
      const identity = activeWatch
        ? `watch\0${activeWatch.path}`
        : current
          ? `${current.path}\0${current.state}`
          : undefined;
      const follow = identity !== this.followedArticle;
      this.followedArticle = identity;
      if (follow) this.revealPending = Boolean(current || activeWatch);
      // Follow actual article/state changes, not every background redraw: readers
      // can still browse another queue without a metadata event snapping it back.
      if (follow && activeWatch && this.queue !== 'watch') {
        this.queue = 'watch';
        this.app.workspace.requestSaveLayout();
      } else if (follow && current && this.queue !== current.state) {
        this.queue = current.state;
        this.app.workspace.requestSaveLayout();
      }
      const watching = this.queue === 'watch';
      if (watching && this.filters) this.filters.hidden = true;
      this.contentEl.dataset.queue = this.queue;
      const state: ReadingState = watching ? 'inbox' : (this.queue as ReadingState);
      const scrollTop = this.contentEl.scrollTop;
      const anchor = watching ? this.captureWatchAnchor() : undefined;
      const entries: (QueueEntry | WatchEntry)[] = watching
        ? watchEntries.map((entry) => ({
            ...entry,
            title:
              entry.title === articleTitle(entry.path, undefined)
                ? (this.watchTitles.get(entry.path) ?? entry.title)
                : entry.title,
          }))
        : this.filterRows(
            state,
            all.filter((e) => e.state === state),
          );
      const selectedPath = watching
        ? (this.watchPath ?? (follow ? activeWatch?.path : undefined) ?? activeWatch?.path)
        : this.entries[this.cursor]?.path;
      const focused = this.rows.contains(this.contentEl.ownerDocument.activeElement);
      this.entries = entries;
      const keptIndex = entries.findIndex(
        (e) =>
          e.path ===
          (watching && follow && activeWatch
            ? activeWatch.path
            : follow && current
              ? current.path
              : selectedPath),
      );
      this.cursor =
        keptIndex >= 0 ? keptIndex : Math.min(this.cursor, Math.max(0, entries.length - 1));
      if (watching && follow && activeWatch) this.watchPath = activeWatch.path;
      for (const [queue, tab] of this.tabs) {
        const label =
          queue === 'watch'
            ? 'Watch'
            : queue === 'later'
              ? `Later (${all.filter((e) => e.state === queue).length})`
              : queueLabels[queue as ReadingState];
        const count = tab.querySelector('.arbor-queue-count');
        if (count) count.textContent = String(all.filter((e) => e.state === 'later').length);
        tab.setAttribute('aria-label', label);
        setTooltip(tab, label);
        tab.setAttribute('aria-pressed', String(queue === this.queue));
      }
      this.rows.empty();
      if (!entries.length)
        this.rows.createEl('p', {
          text:
            !watching && this.scopeKey
              ? 'No matching articles. Choose All sources to reset.'
              : `No articles in ${watching ? 'Watch' : queueLabels[state]}.`,
        });
      for (const [index, entry] of entries.entries()) {
        const row = this.rows.createDiv({ cls: 'arbor-queue-row' });
        row.dataset.articlePath = entry.path;
        row.addEventListener('click', (event) => {
          if ((event.target as Element).closest('a, button')) return;
          this.cursor = index;
          if (watching) {
            this.watchPath = entry.path;
            this.app.workspace.requestSaveLayout();
            if (this.watchPort)
              void this.watchPort.open(entry.path, event.ctrlKey || event.metaKey);
          } else void this.openArticle(entry, event.ctrlKey || event.metaKey);
        });
        if ((watching ? selectedPath : filePath) === entry.path)
          row.setAttribute('aria-current', 'true');
        const heading = row.createDiv({ cls: 'arbor-queue-row-heading' });
        const title = heading.createDiv({ cls: 'arbor-queue-title' });
        const link = title.createEl('a', {
          text: entry.title,
          href: entry.path,
          cls: 'internal-link',
          attr: { title: entry.path },
        });
        link.dataset.articlePath = entry.path;
        if (watching) link.dataset.watchTitlePath = entry.path;
        link.tabIndex = index === this.cursor ? 0 : -1;
        link.addEventListener('focus', () => {
          this.cursor = index;
        });
        link.addEventListener('click', (event) => {
          event.preventDefault();
          this.cursor = index;
          if (watching) {
            this.watchPath = entry.path;
            this.app.workspace.requestSaveLayout();
            if (this.watchPort)
              void this.watchPort.open(entry.path, event.ctrlKey || event.metaKey);
          } else void this.openArticle(entry, event.ctrlKey || event.metaKey);
        });
        const meta: string[] = [];
        let hasResume = false;
        if (watching) {
          const video = entry as WatchEntry;
          if (typeof video.author === 'string' && video.author) meta.push(video.author);
          if (
            typeof video.playbackSeconds === 'number' &&
            Number.isFinite(video.playbackSeconds) &&
            video.playbackSeconds >= 0 &&
            video.playbackSeconds <= 604800
          ) {
            hasResume = true;
            const seconds = Math.floor(video.playbackSeconds);
            meta.push(
              `Resume at ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
            );
          }
          if (this.watchPort?.cached?.(video)) meta.push('Cached');
          else {
            const cacheLabel = {
              queued: 'Cache queued',
              downloading: 'Downloading',
              encoding: 'Encoding',
              failed: 'Cache failed',
              cached: 'Awaiting video sync',
            };
            if (
              typeof video.cacheStatus === 'string' &&
              Object.prototype.hasOwnProperty.call(cacheLabel, video.cacheStatus)
            )
              meta.push(cacheLabel[video.cacheStatus as keyof typeof cacheLabel]);
          }
          if (video.state === 'done') meta.push('Done');
        }
        const feed =
          !watching && ('sourceId' in entry || 'feed' in entry)
            ? entry.sourceId || sourceName(entry.feed)
            : '';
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
          'bookmark' in entry && typeof entry.bookmark === 'string'
            ? entry.bookmark.replace(/\s+/gu, ' ').trim()
            : '';
        if (!hasResume && bookmark && bookmark.length <= MAX_BOOKMARK_LENGTH) meta.push('Opened');
        if ('extraction' in entry && entry.extraction === 'failed') meta.push('Extraction failed');
        else if ('extraction' in entry && entry.extraction === 'pending')
          meta.push('Pending extraction');
        if (meta.length) {
          const metadata = title.createDiv({ text: meta.join(' · '), cls: 'arbor-queue-meta' });
          const video = entry as WatchEntry;
          if (watching && video.cacheStatus === 'failed' && typeof video.cacheError === 'string')
            metadata.setAttribute('title', video.cacheError.slice(0, 512));
        }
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
        if (!watching && (state === 'stream' || state === 'inbox'))
          action('Later', queueIcons.later, () => {
            void this.move(entry.path, 'later');
          });
        if (!watching && state !== 'done')
          action('Done', queueIcons.done, () => {
            void this.move(entry.path, 'done');
          });
        const entryState = watching ? (entry as WatchEntry).state : state;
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
          if (
            watching &&
            this.watchPort?.cache &&
            youtubeDestination((entry as WatchEntry).url)?.kind === 'video'
          )
            menu.addItem((item) =>
              item
                .setTitle('Cache video')
                .setIcon('download')
                .setDisabled(this.moving)
                .onClick(() => this.watchPort?.cache?.(entry.path)),
            );
          for (const target of queueOrder)
            menu.addItem((item) =>
              item
                .setTitle(queueLabels[target])
                .setIcon(queueIcons[target])
                .setChecked(target === entryState)
                .setDisabled(target === entryState || this.moving)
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
      if (watching) {
        if (this.pendingWatchScroll !== undefined) {
          this.contentEl.scrollTop = this.pendingWatchScroll;
          this.watchScroll = this.pendingWatchScroll;
          this.pendingWatchScroll = undefined;
          this.captureWatchAnchor();
        } else {
          this.restoreWatchAnchor(anchor, scrollTop);
          this.watchScroll = this.contentEl.scrollTop;
        }
        this.enrichWatchTitles(watchEntries.slice(0, 20), generation);
      } else this.contentEl.scrollTop = scrollTop;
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
  private captureWatchAnchor(): { path: string; offset: number } | undefined {
    const pane = this.contentEl.getBoundingClientRect();
    const visible = [...(this.rows?.querySelectorAll<HTMLElement>('.arbor-queue-row') ?? [])].find(
      (row) => {
        const rect = row.getBoundingClientRect();
        return rect.bottom > pane.top && rect.top < pane.bottom;
      },
    );
    if (!visible) return this.watchAnchor;
    this.watchAnchor = {
      path: visible.dataset.articlePath!,
      offset: visible.getBoundingClientRect().top - pane.top,
    };
    return this.watchAnchor;
  }
  private restoreWatchAnchor(
    anchor: { path: string; offset: number } | undefined,
    scrollTop: number,
  ): void {
    this.contentEl.scrollTop = scrollTop;
    if (!anchor) return;
    const pane = this.contentEl.getBoundingClientRect();
    const row = [...(this.rows?.querySelectorAll<HTMLElement>('.arbor-queue-row') ?? [])].find(
      (candidate) => candidate.dataset.articlePath === anchor.path,
    );
    if (row) this.contentEl.scrollTop += row.getBoundingClientRect().top - pane.top - anchor.offset;
  }

  private enrichWatchTitles(entries: WatchEntry[], generation: number): void {
    if (!this.watchPort?.title) return;
    const run = async (slice: WatchEntry[]) => {
      for (const entry of slice) {
        if (this.closed || generation !== this.generation) return;
        try {
          const title = await this.watchPort!.title!(entry);
          if (!title || this.closed || generation !== this.generation) continue;
          this.watchTitles.set(entry.path, title);
          const link = [
            ...(this.rows?.querySelectorAll<HTMLAnchorElement>('a[data-watch-title-path]') ?? []),
          ].find((candidate) => candidate.dataset.watchTitlePath === entry.path);
          if (link) {
            link.textContent = title;
            link.setAttribute('aria-label', title);
          }
        } catch {
          /* Keep the fallback title and continue enriching other rows. */
        }
      }
    };
    for (let i = 0; i < 3; i++) void run(entries.filter((_, index) => index % 3 === i));
  }

  private select(index: number): void {
    this.cursor = Math.max(0, Math.min(index, this.entries.length - 1));
    if (this.queue === 'watch') {
      const selected = this.entries[this.cursor];
      if (selected) this.watchPath = selected.path;
      this.app.workspace.requestSaveLayout();
    }
    const links = this.rows?.querySelectorAll<HTMLAnchorElement>('a');
    links?.forEach((link, i) => {
      link.tabIndex = i === this.cursor ? 0 : -1;
    });
    links?.[this.cursor]?.focus();
  }
  private openArticle(entry: QueueEntry | WatchEntry, newTab = false): Promise<void> {
    if (this.queue === 'watch') {
      this.watchPath = entry.path;
      this.app.workspace.requestSaveLayout();
      return this.watchPort?.open(entry.path, newTab) ?? Promise.resolve();
    }
    if (!('state' in entry) || !isReadingState(entry.state)) return Promise.resolve();
    return this.queueNavigation.open(
      this.queue,
      this.entries.filter(
        (candidate): candidate is QueueEntry =>
          'state' in candidate && isReadingState(candidate.state),
      ),
      entry.path,
      newTab,
      ...(this.scopeKey ? ([this.scopeKey] as const) : ([] as const)),
    );
  }
  private moveSelected(state: ReadingState): void {
    const entry = this.entries[this.cursor];
    if (entry && this.queue !== 'watch') void this.move(entry.path, state);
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
