import { MarkdownView, Modal, Notice, Plugin, PluginSettingTab, Setting, TFolder } from 'obsidian';
import type { App, TFile, WorkspaceLeaf } from 'obsidian';
import { registerArticleCapture } from './article-capture-command.ts';
import { isArticle } from './reading/article.ts';
import { NativeReadingView } from './reading/native-view.ts';
import { createReadingQueues } from './state-host.ts';
import { QueueView, queueViewType } from './queue-view.ts';
import { queueLabels, readingStates } from './reading-state.ts';
import { suppliedSchemas } from './schema-bundle.ts';
import { loadSuppliedSchemas, readFileclassConfiguration } from './schema-loading.ts';
import type { SchemaEnvironment, SchemaLoadReport } from './schema-loading.ts';

type PluginHost = { plugins?: { getPlugin?: (id: string) => unknown; plugins?: Record<string, unknown> } };

export default class ArborPlugin extends Plugin {
  private readonly lifetime = new AbortController();
  private loading = false;
  private resultModal?: SchemaResults;
  private readonly reading = new NativeReadingView(() => { void this.togglePageButtons(); });
  private readonly seen = new Map<WorkspaceLeaf, TFile>();
  private readingTurn = 0;

  articleClass = 'article';
  readonly queues = createReadingQueues(this.app, () => this.getFileclass(), () => this.articleClass);
  private saving = Promise.resolve();

  async onload(): Promise<void> {
    const saved: unknown = await this.loadData();
    if (this.lifetime.signal.aborted) return;
    if (saved && typeof saved === 'object') {
      if ('articleClass' in saved && typeof saved.articleClass === 'string' && saved.articleClass.trim()) {
        this.articleClass = saved.articleClass.trim();
      }
      if ('pageButtons' in saved && saved.pageButtons === true) this.reading.togglePages();
    }
    this.registerView(queueViewType, (leaf) => new QueueView(leaf, this.queues));
    registerArticleCapture(this, this.getFileclass, () => this.articleClass);
    this.addCommand({ id: 'open-reading-queues', name: 'Open reading queues', callback: async () => {
      const leaf = this.app.workspace.getLeavesOfType(queueViewType)[0] ?? this.app.workspace.getLeaf(true);
      if (leaf.view.getViewType() !== queueViewType) await leaf.setViewState({ type: queueViewType, active: true });
      await this.app.workspace.revealLeaf(leaf);
    } });
    for (const state of readingStates) this.addCommand({
      id: `move-to-${state}`, name: `Move article to ${queueLabels[state]}`,
      callback: async () => {
        const file = this.app.workspace.getActiveFile();
        if (!file) { new Notice('Open an article first.'); return; }
        try {
          const result = await this.queues.move(file.path, state);
          new Notice(result.outcome === 'saved' ? `Moved to ${queueLabels[state]}.` : `Move not confirmed: ${result.message}`);
        } catch (error) { new Notice(error instanceof Error ? error.message : String(error)); }
      },
    });
    this.addCommand({ id: 'load-supplied-schemas', name: 'Load supplied Fileclass schemas',
      callback: () => this.loadSchemas() });
    this.addCommand({ id: 'toggle-page-buttons', name: 'Toggle reading page buttons',
      callback: () => this.togglePageButtons() });
    this.addCommand({ id: 'open-as-markdown', name: 'Open article as Markdown source',
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!view?.file || view.getMode() !== 'preview' || this.seen.get(view.leaf) !== view.file) return false;
        if (!checking) void this.openAsMarkdown(view);
        return true;
      } });
    this.registerEvent(this.app.workspace.on('file-open', (file) => { void this.route(file); }));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => { void this.route(this.app.workspace.getActiveFile()); }));
    this.registerEvent(this.app.metadataCache.on('changed', (file) => {
      if (this.app.workspace.activeLeaf?.view instanceof MarkdownView
        && this.app.workspace.activeLeaf.view.file === file && this.seen.get(this.app.workspace.activeLeaf) !== file) {
        void this.route(file);
      }
    }));
    this.app.workspace.onLayoutReady(() => { if (!this.lifetime.signal.aborted) void this.route(this.app.workspace.getActiveFile()); });
    this.addSettingTab(new ArborSettings(this.app, this));
  }

  onunload(): void {
    this.lifetime.abort();
    this.readingTurn++;
    this.reading.dispose();
    this.seen.clear();
    this.resultModal?.close();
  }

  private saveSettings(patch: Record<string, unknown>): Promise<void> {
    this.saving = this.saving.catch(() => {}).then(async () => {
      const saved: unknown = await this.loadData();
      await this.saveData({ ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}), ...patch });
    });
    return this.saving;
  }

  private async togglePageButtons(): Promise<void> {
    this.reading.togglePages();
    await this.saveSettings({ pageButtons: this.reading.pagesEnabled });
  }

  async setArticleClass(name: string): Promise<void> {
    if (!name.trim()) return;
    this.articleClass = name.trim();
    await this.saveSettings({ articleClass: this.articleClass });
    for (const leaf of this.app.workspace.getLeavesOfType(queueViewType)) {
      if (leaf.view instanceof QueueView) leaf.view.scheduleRefresh();
    }
    const leaf = this.app.workspace.activeLeaf;
    if (leaf) this.seen.delete(leaf);
    void this.route(this.app.workspace.getActiveFile());
  }

  private async openAsMarkdown(view: MarkdownView): Promise<void> {
    if (!view.file || this.seen.get(view.leaf) !== view.file) return;
    const state = view.leaf.getViewState();
    await view.leaf.setViewState({ ...state, state: { ...state.state, file: view.file.path, mode: 'source' } });
    this.reading.remove(view.leaf);
  }

  private async route(file: TFile | null, attempt = 0): Promise<void> {
    const turn = ++this.readingTurn;
    const leaf = this.app.workspace.activeLeaf;
    if (!leaf || !(leaf.view instanceof MarkdownView) || !file || leaf.view.file !== file) return;
    const view = leaf.view;
    const previous = this.seen.get(leaf);
    // A source-mode choice remains in force for this file in this leaf.
    if (previous === file && view.getMode() === 'source') { this.reading.remove(leaf); return; }
    if (previous === file && view.getMode() === 'preview') { this.reading.show(leaf, view, file); return; }
    this.reading.remove(leaf);
    const article = await isArticle(this.getFileclass, file.path, this.articleClass);
    if (this.lifetime.signal.aborted || turn !== this.readingTurn
      || this.app.workspace.activeLeaf !== leaf || leaf.view !== view || view.file !== file) return;
    const retry = () => {
      if (attempt >= 2) return;
      setTimeout(() => {
        if (!this.lifetime.signal.aborted && this.app.workspace.activeLeaf === leaf
          && leaf.view === view && view.file === file && this.seen.get(leaf) !== file) {
          void this.route(file, attempt + 1);
        }
      }, attempt === 0 ? 250 : 750);
    };
    // New files can open before Fileclass finishes indexing their binding.
    if (!article) { retry(); return; }
    // A newly opened source editor can briefly take focus. Do not override it.
    if (view.getMode() === 'source' && view.editor.hasFocus()) { retry(); return; }
    if (view.getMode() !== 'preview') {
      const state = leaf.getViewState();
      try { await leaf.setViewState({ ...state, state: { ...state.state, file: file.path, mode: 'preview' } }); }
      catch { return; /* Keep the host's Markdown view if it declines a mode switch. */ }
    }
    if (this.lifetime.signal.aborted || turn !== this.readingTurn
      || this.app.workspace.activeLeaf !== leaf || leaf.view !== view || view.file !== file) return;
    // Obsidian may accept a preview request while a prior openFile transition is still
    // in flight, then finish that older transition in source mode. Confirm the outcome.
    if (view.getMode() !== 'preview') { retry(); return; }
    this.seen.set(leaf, file);
    this.reading.show(leaf, view, file);
  }

  private getFileclass = (): unknown => {
    const plugins = (this.app as App & PluginHost).plugins;
    return typeof plugins?.getPlugin === 'function'
      ? plugins.getPlugin('fileclass') : plugins?.plugins?.fileclass;
  };

  configuration(): { folder: string; bindingProperty: string } {
    return readFileclassConfiguration(this.getFileclass);
  }

  async loadSchemas(): Promise<void> {
    if (this.loading || this.lifetime.signal.aborted) return;
    this.loading = true;
    const environment: SchemaEnvironment = {
      getFileclass: this.getFileclass,
      vault: {
        kind: async (path) => {
          const entry = this.app.vault.getAbstractFileByPath(path);
          return entry ? entry instanceof TFolder ? 'folder' : 'file' : null;
        },
        createFolder: async (path) => { await this.app.vault.createFolder(path); },
        create: async (path, markdown) => { await this.app.vault.create(path, markdown); },
      },
    };
    const notice = new Notice('Arbor: loading supplied schemas…', 0);
    try {
      const report = await loadSuppliedSchemas(environment, suppliedSchemas(), this.lifetime.signal);
      if (!this.lifetime.signal.aborted) {
        this.resultModal?.close();
        const modal = new SchemaResults(this.app, report, () => {
          if (this.resultModal === modal) this.resultModal = undefined;
        });
        this.resultModal = modal;
        modal.open();
      }
    } catch (error) {
      if (!this.lifetime.signal.aborted) new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      notice.hide();
      this.loading = false;
    }
  }
}

class ArborSettings extends PluginSettingTab {
  private readonly arbor: ArborPlugin;
  constructor(app: App, plugin: ArborPlugin) { super(app, plugin); this.arbor = plugin; }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName('Reading queues').setHeading();
    new Setting(containerEl).setName('Article class').setDesc('Fileclass membership used for reading queues. This does not reclassify notes.')
      .addText((text) => text.setValue(this.arbor.articleClass).onChange(async (value) => {
        await this.arbor.setArticleClass(value);
      }));
    new Setting(containerEl).setName('Supplied schemas').setHeading();
    let description: string;
    try {
      const config = this.arbor.configuration();
      description = `Create article.md, feed.md, and clipping.md in ${config.folder}/. Existing paths stay untouched. Fileclass binding property: ${config.bindingProperty}.`;
    } catch (error) { description = error instanceof Error ? error.message : String(error); }
    new Setting(containerEl).setName('Load Fileclass schemas').setDesc(description)
      .addButton((button) => button.setButtonText('Load').setTooltip('Load supplied Fileclass schemas').setCta().onClick(async () => {
        button.setDisabled(true);
        try { await this.arbor.loadSchemas(); } finally { button.setDisabled(false); }
      }));
    containerEl.createEl('p', { text: 'This action never changes Fileclass settings or Automatic Note Mover rules. Other installed plugins, including Fileclass Canvas automation, can react to new schema files using their existing configuration.' });
    containerEl.createEl('p', { text: 'Native reading mode is the article default when Fileclass confirms membership. Toggle vertical screenful buttons with the reading command or pane action. Manual capture creates a new, explicitly named article only. Position persistence, dog-ear, feeds, and marking are not implemented yet.' });
  }
}

class SchemaResults extends Modal {
  private readonly report: SchemaLoadReport;
  private readonly closed: () => void;
  constructor(app: App, report: SchemaLoadReport, closed: () => void) {
    super(app);
    this.report = report;
    this.closed = closed;
  }

  onOpen(): void {
    this.setTitle('Supplied Fileclass schemas');
    if (this.report.error) this.contentEl.createEl('p', { text: this.report.error });
    const list = this.contentEl.createEl('ul');
    for (const file of this.report.files) {
      const outcome = file.outcome === 'created'
        ? file.ready ? 'Created and recognised by Fileclass' : 'Created; recognition unconfirmed'
        : file.outcome === 'occupied' ? 'Not loaded: occupied path left untouched' : 'Not loaded: write failed';
      list.createEl('li', { text: `${file.path}: ${outcome}${file.message ? `. ${file.message}` : ''}` });
    }
    this.contentEl.createEl('p', { text: 'No existing files were overwritten or rolled back. Other plugins may react according to their own configuration.' });
    new Setting(this.contentEl).addButton((button) => button.setButtonText('Close').onClick(() => this.close()));
  }

  onClose(): void {
    this.contentEl.empty();
    this.closed();
  }
}
