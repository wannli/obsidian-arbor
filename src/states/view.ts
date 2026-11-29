import { errorMessage } from '../platform/async.ts';
import { ItemView, Menu, Setting } from 'obsidian';
import type { TFile, WorkspaceLeaf } from 'obsidian';
import { isReadingState, queueLabels, readingStates } from './states.ts';
import type { ReadingQueues, ReadingState } from './states.ts';

export const queueViewType = 'arbor-reading-queues';

export class QueueView extends ItemView {
  private queue: ReadingState = 'inbox';
  private generation = 0;
  private closed = true;
  private timer?: ReturnType<typeof setTimeout>;
  private moving = false;
  private status?: HTMLElement;
  private rows?: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly queues: ReadingQueues<TFile>,
  ) {
    super(leaf);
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
    this.draw();
    this.registerEvent(this.app.metadataCache.on('changed', () => this.scheduleRefresh()));
    this.registerEvent(this.app.metadataCache.on('resolved', () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on('rename', () => this.scheduleRefresh()));
    this.registerEvent(this.app.vault.on('delete', () => this.scheduleRefresh()));
    // Fileclass emits this documented workspace event after rebuilding membership.
    this.registerEvent(
      this.app.workspace.on('fileclass:indexed' as 'layout-change', () => this.scheduleRefresh()),
    );
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.scheduleRefresh()));
  }

  async onClose(): Promise<void> {
    this.closed = true;
    this.generation++;
    clearTimeout(this.timer);
  }

  private draw(): void {
    this.contentEl.empty();
    new Setting(this.contentEl)
      .setName('Queue')
      .addDropdown((dropdown) => {
        for (const state of readingStates) dropdown.addOption(state, queueLabels[state]);
        dropdown.setValue(this.queue).onChange((value) => {
          if (!isReadingState(value)) return;
          this.queue = value;
          this.app.workspace.requestSaveLayout();
          if (this.status) this.status.textContent = '';
          void this.refresh();
        });
        dropdown.selectEl.setAttribute('aria-label', 'Reading queue');
      })
      .addButton((button) =>
        button
          .setIcon('refresh-cw')
          .setTooltip('Refresh queue')
          .onClick(() => {
            void this.refresh();
          }),
      );
    this.status = this.contentEl.createDiv({ attr: { role: 'status', 'aria-live': 'polite' } });
    this.rows = this.contentEl.createDiv();
    void this.refresh();
  }

  scheduleRefresh(): void {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.refresh();
    }, 150);
  }

  async refresh(): Promise<void> {
    if (this.closed || !this.rows) return;
    const generation = ++this.generation;
    const state = this.queue;
    try {
      const entries = await this.queues.list(state);
      if (this.closed || generation !== this.generation) return;
      const focusedPath = this.contentEl.contains(this.contentEl.ownerDocument.activeElement)
        ? (this.contentEl.ownerDocument.activeElement as HTMLElement)?.dataset.articlePath
        : undefined;
      this.rows.empty();
      if (!entries.length)
        this.rows.createEl('p', { text: `No articles in ${queueLabels[state]}.` });
      for (const entry of entries) {
        const row = new Setting(this.rows).setDesc(entry.path);
        const link = row.nameEl.createEl('a', {
          text: entry.title,
          href: entry.path,
          cls: 'internal-link',
        });
        link.dataset.articlePath = entry.path;
        link.addEventListener('click', (event) => {
          event.preventDefault();
          void this.app.workspace
            .openLinkText(entry.path, '', event.ctrlKey || event.metaKey)
            .catch((error: unknown) => this.showError(error));
        });
        row.addButton((button) => {
          button
            .setIcon('arrow-right-left')
            .setTooltip(`Move ${entry.title} to another queue`)
            .setDisabled(this.moving);
          button.buttonEl.dataset.articlePath = entry.path;
          button.onClick((event) => {
            const menu = new Menu();
            for (const target of readingStates) {
              menu.addItem((item) =>
                item
                  .setTitle(queueLabels[target])
                  .setChecked(target === state)
                  .setDisabled(target === state || this.moving)
                  .onClick(() => this.move(entry.path, target)),
              );
            }
            menu.showAtMouseEvent(event);
          });
        });
      }
      if (focusedPath) {
        const links = Array.from(this.rows.querySelectorAll<HTMLAnchorElement>('a'));
        (links.find((link) => link.dataset.articlePath === focusedPath) ?? links[0])?.focus();
      }
    } catch (error) {
      if (!this.closed && generation === this.generation) {
        this.rows.empty();
        this.rows.createEl('p', { text: errorMessage(error), attr: { role: 'alert' } });
      }
    }
  }

  private showError(error: unknown): void {
    if (!this.closed && this.status) this.status.textContent = errorMessage(error);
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
