import { Modal, Notice, Plugin, PluginSettingTab, Setting, TFolder } from 'obsidian';
import { createReadingQueues } from './state-host.ts';
import { QueueView, queueViewType } from './queue-view.ts';
import { queueLabels, readingStates } from './reading-state.ts';
import type { App } from 'obsidian';
import { suppliedSchemas } from './schema-bundle.ts';
import { loadSuppliedSchemas, readFileclassConfiguration } from './schema-loading.ts';
import type { SchemaEnvironment, SchemaLoadReport } from './schema-loading.ts';

type PluginHost = { plugins?: { getPlugin?: (id: string) => unknown; plugins?: Record<string, unknown> } };

export default class ArborPlugin extends Plugin {
  private readonly lifetime = new AbortController();
  private loading = false;
  private resultModal?: SchemaResults;

  articleClass = 'article';
  readonly queues = createReadingQueues(this.app, () => this.getFileclass(), () => this.articleClass);

  async onload(): Promise<void> {
    const saved: unknown = await this.loadData();
    if (saved && typeof saved === 'object' && 'articleClass' in saved
      && typeof saved.articleClass === 'string' && saved.articleClass.trim()) this.articleClass = saved.articleClass.trim();
    this.registerView(queueViewType, (leaf) => new QueueView(leaf, this.queues));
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
    this.addSettingTab(new ArborSettings(this.app, this));
  }

  onunload(): void {
    this.lifetime.abort();
    this.resultModal?.close();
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
        if (!value.trim()) return;
        this.arbor.articleClass = value.trim();
        const saved = await this.arbor.loadData() ?? {};
        await this.arbor.saveData({ ...saved, articleClass: this.arbor.articleClass });
        for (const leaf of this.app.workspace.getLeavesOfType(queueViewType)) {
          if (leaf.view instanceof QueueView) leaf.view.scheduleRefresh();
        }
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
    containerEl.createEl('p', { text: 'Initial development build: reading, capture, feeds, and marking are not implemented yet.' });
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
