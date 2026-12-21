import { MarkdownView, TFile } from 'obsidian';
import type { App, Plugin, WorkspaceLeaf } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import { notify } from '../platform/notice.ts';
import { QueueSession, followingPaths } from './session.ts';
import type { ArticleDeletePort, QueueContext } from './session.ts';
import type { QueueEntry, ReadingQueues, ReadingState } from './states.ts';
import { QueueArticleBar } from './article-bar.ts';

interface LeafSession {
  file?: TFile;
  session: QueueSession;
  bar?: QueueArticleBar;
}

/** Owns queue traversal, not Markdown routing, rendering or position persistence. */
export class QueueNavigation {
  private readonly leaves = new Map<WorkspaceLeaf, LeafSession>();
  private busy = false;
  private stopped = false;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private readonly app: App,
    private readonly queues: ReadingQueues<TFile>,
    private readonly flush: () => void | Promise<void>,
    private readonly reveal: (queue?: ReadingState) => Promise<void>,
    readonly deletePort?: ArticleDeletePort,
    private readonly reextract?: (file: TFile, current: () => boolean) => Promise<void>,
  ) {}

  register(plugin: Plugin): void {
    const refresh = () => this.scheduleRefresh();
    plugin.registerEvent(this.app.workspace.on('file-open', refresh));
    plugin.registerEvent(this.app.workspace.on('active-leaf-change', refresh));
    plugin.registerEvent(this.app.workspace.on('layout-change', refresh));
    plugin.registerEvent(this.app.metadataCache.on('changed', refresh));
    plugin.registerEvent(this.app.metadataCache.on('resolved', refresh));
    plugin.registerEvent(this.app.workspace.on('fileclass:indexed' as 'layout-change', refresh));
    plugin.registerEvent(this.app.vault.on('delete', refresh));
    plugin.registerEvent(this.app.vault.on('rename', refresh));
    this.app.workspace.onLayoutReady(refresh);
    plugin.register(() => this.dispose());
  }

  reset(): void {
    this.generation++;
    for (const entry of this.leaves.values()) entry.bar?.dispose();
    this.leaves.clear();
    this.scheduleRefresh();
  }
  dispose(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.reset();
  }
  scheduleRefresh(): void {
    if (this.stopped) return;
    // Invalidate pending reads immediately, rather than after the debounce.
    this.generation++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.refresh();
    }, 50);
  }
  private entry(leaf: WorkspaceLeaf): LeafSession {
    let entry = this.leaves.get(leaf);
    if (!entry) {
      entry = { session: new QueueSession() };
      this.leaves.set(leaf, entry);
    }
    return entry;
  }
  private active(
    leaf?: WorkspaceLeaf,
  ): { leaf: WorkspaceLeaf; view: MarkdownView; file: TFile } | undefined {
    const target = leaf ?? this.app.workspace.activeLeaf;
    if (
      !target ||
      !(target.view instanceof MarkdownView) ||
      !target.view.file ||
      target.view.getMode() !== 'preview'
    )
      return;
    return { leaf: target, view: target.view, file: target.view.file };
  }
  private valid(current: { leaf: WorkspaceLeaf; view: MarkdownView; file: TFile }): boolean {
    return (
      !this.stopped &&
      current.leaf.view === current.view &&
      current.view.file === current.file &&
      current.view.getMode() === 'preview' &&
      this.app.workspace.activeLeaf === current.leaf
    );
  }

  /** Queue rows use the root reading leaf, never the sidedock itself. */
  async open(
    queue: ReadingState,
    entries: QueueEntry[],
    path: string,
    newTab = false,
    filter = '',
  ): Promise<void> {
    if (this.stopped || this.busy) return;
    this.busy = true;
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) throw new Error('The article no longer exists.');
      await this.flush();
      if (this.stopped) return;
      const leaf = newTab
        ? this.app.workspace.getLeaf('tab')
        : (this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit) ??
          this.app.workspace.getLeaf('tab'));
      await leaf.openFile(file, { state: { mode: 'preview' }, active: true });
      if (this.stopped) return;
      const entry = this.entry(leaf);
      if (entry.file !== file) {
        entry.bar?.dispose();
        entry.bar = undefined;
      }
      entry.session.start(queue, entries, path, filter);
      entry.file = file;
      this.app.workspace.setActiveLeaf(leaf, { focus: true });
      // On mobile these are native drawers. Desktop sidedocks remain pinned.
      const doc = leaf.view.containerEl.ownerDocument;
      if (
        doc.body.classList.contains('is-mobile') &&
        (doc.body.classList.contains('is-phone') || (doc.defaultView?.innerWidth ?? 1024) < 800)
      ) {
        this.app.workspace.leftSplit.collapse();
        this.app.workspace.rightSplit.collapse();
      }
      this.scheduleRefresh();
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      this.busy = false;
    }
  }

  async refreshArticle(leaf?: WorkspaceLeaf): Promise<void> {
    if (!this.reextract || this.busy || this.stopped) return;
    const current = this.active(leaf);
    if (!current || !this.valid(current)) return;
    this.busy = true;
    try {
      await this.flush();
      if (this.valid(current)) await this.reextract(current.file, () => this.valid(current));
    } catch (error) {
      if (!this.stopped) notify(errorMessage(error));
    } finally {
      this.busy = false;
      this.scheduleRefresh();
    }
  }

  async context(leaf?: WorkspaceLeaf): Promise<QueueContext | undefined> {
    const current = this.active(leaf);
    if (!current) return;
    const entries = await this.queues.entries();
    if (!this.valid(current)) return;
    return this.entry(current.leaf).session.context(current.file.path, entries);
  }

  async navigate(direction: -1 | 1, leaf?: WorkspaceLeaf): Promise<void> {
    await this.act(undefined, direction, leaf);
  }
  async triage(target: ReadingState | 'delete', leaf?: WorkspaceLeaf): Promise<void> {
    await this.act(target, 1, leaf);
  }

  private async act(
    target: ReadingState | 'delete' | undefined,
    direction: -1 | 1,
    leaf?: WorkspaceLeaf,
  ): Promise<void> {
    if (this.busy || this.stopped) return;
    const current = this.active(leaf);
    if (!current || !this.valid(current)) return;
    this.busy = true;
    let staged = false;
    try {
      const entries = await this.queues.entries();
      if (!this.valid(current)) return;
      const entry = this.entry(current.leaf);
      const context = entry.session.context(current.file.path, entries);
      if (!context) return;
      if (target === context.queue) return;
      const candidates = followingPaths(context, direction);
      // Flush before any state mutation or navigation. The composition root also drains writes.
      await this.flush();
      if (!this.valid(current)) return;
      const sourcePath = current.file.path;
      let deleted = false;
      const canContinue = () =>
        this.valid(current) ||
        (deleted &&
          !this.stopped &&
          this.app.workspace.activeLeaf === current.leaf &&
          current.leaf.view.getViewType() === 'empty' &&
          this.app.vault.getAbstractFileByPath(sourcePath) !== current.file);
      if (target === 'delete') {
        if (!this.deletePort) {
          notify('Safe article deletion is not available yet.');
          return;
        }
        const result = await this.deletePort.delete(sourcePath, async () => {
          if (!this.valid(current)) throw new Error('The active article changed before Trash.');
          staged = true;
          await current.leaf.setViewState({ type: 'empty' }, { history: false });
          const check = () => {
            if (
              this.stopped ||
              this.app.workspace.activeLeaf !== current.leaf ||
              current.leaf.view.getViewType() !== 'empty'
            )
              throw new Error('The reading pane changed before Trash.');
          };
          check();
          return check;
        });
        deleted = result.outcome === 'deleted' && result.path === sourcePath;
        if (
          result.outcome === 'blocked' ||
          (result.outcome === 'protected' &&
            (!result.newState || result.newState === context.queue))
        ) {
          notify(result.message);
          return;
        }
        if (result.outcome === 'protected') notify(result.message);
      } else if (target) {
        const result = await this.queues.move(current.file.path, target);
        if (result.outcome !== 'saved') {
          notify(`Move not confirmed: ${result.message}`);
          return;
        }
      }
      // Native trash can legitimately replace this same active leaf with EmptyView.
      // Never reuse a different/retargeted leaf or steal focus back from the user.
      if (!canContinue()) return;
      // Revalidate neighbours after mutation/Sync. Never trust old path membership.
      const live = await this.queues.list(context.queue);
      if (!canContinue()) return;
      for (const path of candidates) {
        if (!live.some((e) => e.path === path)) continue;
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) continue;
        await current.leaf.openFile(file, { state: { mode: 'preview' }, active: true });
        this.app.workspace.setActiveLeaf(current.leaf, { focus: true });
        this.scheduleRefresh();
        return;
      }
      if (direction === 1) await this.reveal(context.queue);
    } catch (error) {
      if (!this.stopped) notify(errorMessage(error));
    } finally {
      // A failed/uncertain dispatch that kept the original file must not strand its tab.
      if (
        staged &&
        !this.stopped &&
        this.app.workspace.activeLeaf === current.leaf &&
        current.leaf.view.getViewType() === 'empty' &&
        this.app.vault.getAbstractFileByPath(current.file.path) === current.file
      ) {
        try {
          await current.leaf.openFile(current.file, { state: { mode: 'preview' }, active: true });
        } catch (error) {
          notify(errorMessage(error));
        }
      }
      this.busy = false;
      this.scheduleRefresh();
    }
  }

  async refresh(): Promise<void> {
    if (this.stopped || this.busy) return;
    const generation = ++this.generation;
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const [leaf, entry] of this.leaves) {
      const current = this.active(leaf);
      if (!leaves.includes(leaf) || !current || (entry.file && entry.file !== current.file)) {
        entry.bar?.dispose();
        entry.bar = undefined;
        // Navigating outside the snapshot invalidates it in context() below.
        if (!leaves.includes(leaf) || !current) this.leaves.delete(leaf);
      }
    }
    const current = this.active();
    if (!current) return;
    try {
      const entries = await this.queues.entries();
      if (generation !== this.generation || !this.valid(current)) return;
      const entry = this.entry(current.leaf);
      const context = entry.session.context(current.file.path, entries);
      if (!context) {
        entry.bar?.dispose();
        entry.bar = undefined;
        return;
      }
      entry.file = current.file;
      entry.bar ??= new QueueArticleBar(current.view, current.file, {
        next: () => this.navigate(1, current.leaf),
        previous: () => this.navigate(-1, current.leaf),
        move: (target) => this.triage(target, current.leaf),
        queue: async (queue) => {
          try {
            await this.reveal(queue);
          } catch (error) {
            notify(errorMessage(error));
          }
        },
        active: () => this.valid(current),
        canDelete: !!this.deletePort,
        refresh: this.reextract ? () => this.refreshArticle(current.leaf) : undefined,
      });
      entry.bar.update(context);
    } catch {
      if (generation !== this.generation || !this.valid(current)) return;
      // Dependency errors must not leave actionable stale queue chrome.
      const entry = this.leaves.get(current.leaf);
      entry?.bar?.dispose();
      if (entry) entry.bar = undefined;
    }
  }
}
