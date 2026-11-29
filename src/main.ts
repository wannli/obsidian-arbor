import { MarkdownView, Modal, Notice, Plugin, PluginSettingTab, Setting, TFolder, getFrontMatterInfo, parseYaml, requestUrl } from 'obsidian';
import { registerClipping } from './clipping-host.ts';
import { registerClippingHighlights } from './clipping-highlight-host.ts';
import { TypedNoteUI } from './typed-note-ui.ts';
import type { App, TFile, WorkspaceLeaf } from 'obsidian';
import { registerArticleCapture } from './article-capture-command.ts';
import { registerArticleExtraction } from './article-extraction-command.ts';
import { PendingArticleExtractor } from './pending-article-extraction.ts';
import { FeedHost } from './feed-host.ts';
import { isArticle } from './reading/article.ts';
import { NativeReadingView } from './reading/native-view.ts';
import { createReadingPosition } from './reading/position-host.ts';
import { ReadingPositionView } from './reading/position-view.ts';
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
  private readonly reading = new NativeReadingView();
  private readonly positionLifetime = new AbortController();
  private readonly position = createReadingPosition(this.app, () => this.getFileclass(), () => this.articleClass, this.positionLifetime.signal);
  private readonly positionView = new ReadingPositionView(this.position,
    (error) => { if (!this.lifetime.signal.aborted) new Notice(`Arbor reading position: ${error instanceof Error ? error.message : String(error)}`); });
  private readonly seen = new Map<WorkspaceLeaf, TFile>();
  private readingTurn = 0;
  private pendingExtraction?: PendingArticleExtractor;
  private clippingHighlights?: ReturnType<typeof registerClippingHighlights>;

  articleClass = 'article';
  clippingClass = 'clipping';
  linkPassageByDefault = true;
  readonly queues = createReadingQueues(this.app, () => this.getFileclass(), () => this.articleClass);
  private readonly feeds = new FeedHost(this.app, () => this.getFileclass(), () => this.articleClass,
    async (url) => { const result = await requestUrl({ url, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }, throw: false });
      return { status: result.status, text: result.text }; }, this.lifetime.signal);
  private saving = Promise.resolve();

  async onload(): Promise<void> {
    const saved: unknown = await this.loadData();
    if (this.lifetime.signal.aborted) return;
    if (saved && typeof saved === 'object') {
      if ('linkPassageByDefault' in saved && typeof saved.linkPassageByDefault === 'boolean') this.linkPassageByDefault = saved.linkPassageByDefault;
      if ('clippingClass' in saved && typeof saved.clippingClass === 'string' && saved.clippingClass.trim()) this.clippingClass = saved.clippingClass.trim();
      if ('articleClass' in saved && typeof saved.articleClass === 'string' && saved.articleClass.trim()) {
        this.articleClass = saved.articleClass.trim();
      }
    }
    this.registerView(queueViewType, (leaf) => new QueueView(leaf, this.queues));
    this.pendingExtraction = new PendingArticleExtractor({
      app: this.app, getFileclass: this.getFileclass, articleClass: () => this.articleClass,
      signal: this.lifetime.signal, online: () => navigator.onLine !== false,
      get: async (url, accept) => {
        const response = await requestUrl({ url, headers: { Accept: accept }, throw: false });
        return { text: response.text, status: response.status, headers: response.headers };
      },
    });
    registerArticleCapture(this, this.getFileclass, () => this.articleClass,
      (file) => { void this.extractPending(file, true); });
    this.addCommand({ id: 'return-to-dog-ear', name: 'Return to dog-ear', callback: () => this.returnToDogEar() });
    this.registerObsidianProtocolHandler('arbor', (params) => {
      if (params.view === 'dog-ear' && (!params.vault || params.vault === this.app.vault.getName())) void this.returnToDogEar();
    });
    this.addCommand({ id: 'extract-current-article', name: 'Extract current article', callback: () => {
      const file = this.app.workspace.getActiveFile();
      if (!file) { new Notice('Open a pending article first.'); return; }
      void this.extractPending(file, false);
    } });
    registerArticleExtraction(this, this.getFileclass, () => this.articleClass);
    const notes = new TypedNoteUI(this.app, this.getFileclass, () => this.clippingClass, this.lifetime.signal, () => this.clippingHighlights?.refresh());
    this.clippingHighlights = registerClippingHighlights(this, this.getFileclass, () => this.clippingClass, this.lifetime.signal, path => { void notes.edit(path); });
    registerClipping(this, this.getFileclass, () => this.clippingClass, () => this.articleClass, async file => {
      const info = getFrontMatterInfo(await this.app.vault.read(file));
      const properties = info.exists ? parseYaml(info.frontmatter) : {};
      if (properties?.reading !== 'stream') return;
      const result = await this.queues.move(file.path, 'later');
      if (result.outcome !== 'saved') throw new Error(`Stream retention was not confirmed: ${result.message}`);
    }, this.lifetime.signal, { open: (source, selection, guard) => { void notes.link(source, selection, guard, this.linkPassageByDefault); } });
    this.addCommand({ id: 'add-feed', name: 'Add feed subscription', callback: () => new AddFeedModal(this.app, this.feeds).open() });
    this.addCommand({ id: 'refresh-feeds', name: 'Refresh feeds', callback: () => { void this.refreshFeeds(); } });
    this.addCommand({ id: 'open-reading-queues' , name: 'Open reading queues', callback: async () => {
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
    this.addCommand({ id: 'open-as-markdown', name: 'Open article as Markdown source',
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!view?.file || view.getMode() !== 'preview' || this.seen.get(view.leaf) !== view.file) return false;
        if (!checking) void this.openAsMarkdown(view);
        return true;
      } });
    this.registerEvent(this.app.workspace.on('file-open', (file) => {
      void this.route(file);
      if (file) void this.extractPending(file, true);
    }));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => { void this.route(this.app.workspace.getActiveFile()); }));
    this.registerEvent(this.app.workspace.on('layout-change', () => { void this.route(this.app.workspace.getActiveFile()); }));
    this.registerEvent(this.app.metadataCache.on('changed', (file) => {
      if (this.app.workspace.activeLeaf?.view instanceof MarkdownView
        && this.app.workspace.activeLeaf.view.file === file && this.seen.get(this.app.workspace.activeLeaf) !== file) {
        void this.route(file);
      }
    }));
    this.app.workspace.onLayoutReady(() => {
      if (this.lifetime.signal.aborted) return;
      const file = this.app.workspace.getActiveFile();
      void this.route(file);
      if (file) void this.extractPending(file, true);
    });
    this.addSettingTab(new ArborSettings(this.app, this));
  }

  onunload(): void {
    // Obsidian's unload hook is synchronous. Drain already-captured writes without
    // starting new sessions; process termination can still interrupt this best effort.
    this.clippingHighlights?.dispose();
    this.positionView.dispose();
    void this.position.drain().catch(() => {}).finally(() => this.positionLifetime.abort());
    this.lifetime.abort();
    this.readingTurn++;
    this.reading.dispose();
    this.seen.clear();
    this.resultModal?.close();
  }

  private async returnToDogEar(): Promise<void> {
    try {
      this.positionView.flush();
      const target = await this.position.target();
      if (this.lifetime.signal.aborted) return;
      if (target.outcome === 'ambiguous') {
        new Notice(`Multiple dog-eared articles; choose one to open explicitly: ${target.paths.join(', ')}`, 10000);
        return;
      }
      if (target.outcome === 'empty') { new Notice('No dog-eared article or Inbox article found.'); return; }
      const file = this.app.vault.getFileByPath(target.path);
      if (!file || !await isArticle(this.getFileclass, file.path, this.articleClass)) throw new Error('The return article is no longer available.');
      if (!this.lifetime.signal.aborted) await this.app.workspace.getLeaf(false).openFile(file);
    } catch (error) {
      if (!this.lifetime.signal.aborted) new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async extractPending(file: TFile, automatic: boolean): Promise<void> {
    const result = await this.pendingExtraction?.run(file);
    if (!result || this.lifetime.signal.aborted) return;
    if (!automatic || ['complete', 'failed', 'uncertain'].includes(result.outcome))
      new Notice(`Arbor: ${file.path} — ${result.outcome}${'reason' in result ? `: ${result.reason}` : ''}`);
  }

  setLinkPassageByDefault(value: boolean): Promise<void> {
    this.linkPassageByDefault = value;
    return this.saveSettings({ linkPassageByDefault: value });
  }

  private saveSettings(patch: Record<string, unknown>): Promise<void> {
    this.saving = this.saving.catch(() => {}).then(async () => {
      const saved: unknown = await this.loadData();
      await this.saveData({ ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}), ...patch });
    });
    return this.saving;
  }

  async setClippingClass(name: string): Promise<void> {
    if (!name.trim()) return;
    this.clippingClass = name.trim();
    this.clippingHighlights?.refresh();
    await this.saveSettings({ clippingClass: this.clippingClass });
  }

  async setArticleClass(name: string): Promise<void> {
    if (!name.trim()) return;
    this.positionView.reset();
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
    this.reading.show(view.leaf, view, view.file);
  }

  private async route(file: TFile | null, attempt = 0): Promise<void> {
    this.positionView.reconcile(this.app.workspace.getLeavesOfType('markdown'), this.app.workspace.activeLeaf);
    const turn = ++this.readingTurn;
    const leaf = this.app.workspace.activeLeaf;
    if (!leaf || !(leaf.view instanceof MarkdownView) || !file || leaf.view.file !== file) return;
    const view = leaf.view;
    const previous = this.seen.get(leaf);
    // A source-mode choice remains in force for this file in this leaf.
    if (previous === file) {
      this.reading.show(leaf, view, file);
      void this.positionView.show(leaf, view, file);
      return;
    }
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
    // Confirmed articles get controls even when the host keeps a focused editor open.
    this.reading.show(leaf, view, file);
    if (view.getMode() === 'source' && view.editor.hasFocus()) {
      this.seen.set(leaf, file);
      return;
    }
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
    void this.positionView.show(leaf, view, file);
  }

  private getFileclass = (): unknown => {
    const plugins = (this.app as App & PluginHost).plugins;
    return typeof plugins?.getPlugin === 'function'
      ? plugins.getPlugin('fileclass') : plugins?.plugins?.fileclass;
  };

  configuration(): { folder: string; bindingProperty: string } {
    return readFileclassConfiguration(this.getFileclass);
  }

  addFeedDialog(): void { new AddFeedModal(this.app, this.feeds).open(); }
  async refreshFeeds(): Promise<void> {
    const notice = new Notice('Arbor: refreshing feeds…', 0);
    try {
      const report = await this.feeds.refresh();
      new Notice(`Arbor: ${report.imported} imported, ${report.existing} existing, ${report.suppressed} suppressed, ${report.conflicts.length} conflicts, ${report.failures.length} failures.`);
      if (report.conflicts.length || report.failures.length) new FeedResults(this.app, report.conflicts, report.failures).open();
    } catch (error) { new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`); }
    finally { notice.hide(); }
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

class AddFeedModal extends Modal {
  private url = '';
  private busy = false;
  constructor(app: App, private readonly feeds: FeedHost) { super(app); }
  onOpen(): void {
    this.setTitle('Add feed');
    new Setting(this.contentEl).setName('RSS or Atom URL')
      .addText((text) => text.setPlaceholder('https://example.org/feed.xml').onChange((url) => { this.url = url; }));
    new Setting(this.contentEl).addButton((button) => button.setButtonText('Save subscription').setCta().onClick(async () => {
      if (this.busy) return;
      this.busy = true;
      button.setDisabled(true);
      try {
        const result = await this.feeds.add(this.url);
        new Notice(`Arbor: ${result.created ? 'Saved' : 'Already subscribed'} — ${result.file.path}.`);
        this.close();
      } catch (error) { new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`); }
      finally { this.busy = false; button.setDisabled(false); }
    }));
    this.contentEl.createEl('p', { text: 'Adding does not fetch or import. Use Refresh feeds explicitly.' });
  }
  onClose(): void { this.contentEl.empty(); }
}

class FeedResults extends Modal {
  constructor(app: App, private readonly conflicts: string[], private readonly failures: string[]) { super(app); }
  onOpen(): void {
    this.setTitle('Feed refresh issues');
    for (const [title, items] of [['Duplicate article URLs', this.conflicts], ['Failures', this.failures]] as const) {
      if (!items.length) continue;
      this.contentEl.createEl('h3', { text: title });
      const list = this.contentEl.createEl('ul');
      for (const item of items) list.createEl('li', { text: item });
    }
  }
  onClose(): void { this.contentEl.empty(); }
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
    new Setting(containerEl).setName('Marking').setHeading();
    new Setting(containerEl).setName('Clipping class').setDesc('Fileclass used by Keep clipping. This does not reclassify existing notes.')
      .addText(text => text.setValue(this.arbor.clippingClass).onChange(value => this.arbor.setClippingClass(value)));
    new Setting(containerEl).setName('Feeds').setHeading();
    new Setting(containerEl).setName('Add subscription').setDesc('Save a feed URL locally. No network request until Refresh feeds.')
      .addButton((button) => button.setButtonText('Add feed').onClick(() => this.arbor.addFeedDialog()));
    new Setting(containerEl).setName('Refresh feeds').setDesc('Explicitly fetch enabled RSS/Atom subscriptions and import recent entries.')
      .addButton((button) => button.setButtonText('Refresh').onClick(() => { void this.arbor.refreshFeeds(); }));
    new Setting(containerEl).setName('Supplied schemas').setHeading();
    let description: string;
    try {
      const config = this.arbor.configuration();
      description = `Create twelve supplied schemas (article, feed, clipping and nine minimal semantic types) in ${config.folder}/. Existing paths stay untouched. Fileclass binding property: ${config.bindingProperty}.`;
    } catch (error) { description = error instanceof Error ? error.message : String(error); }
    new Setting(containerEl).setName('Link passages by default').setDesc('Initial source-link choice for Link or create note. Each operation can override it; existing destinations remain unchanged.')
      .addToggle(toggle => toggle.setValue(this.arbor.linkPassageByDefault).onChange(value => this.arbor.setLinkPassageByDefault(value)));
    new Setting(containerEl).setName('Load Fileclass schemas').setDesc(description)
      .addButton((button) => button.setButtonText('Load').setTooltip('Load supplied Fileclass schemas').setCta().onClick(async () => {
        button.setDisabled(true);
        try { await this.arbor.loadSchemas(); } finally { button.setDisabled(false); }
      }));
    containerEl.createEl('p', { text: 'This action never changes Fileclass settings or Automatic Note Mover rules. Other installed plugins, including Fileclass Canvas automation, can react to new schema files using their existing configuration.' });
    containerEl.createEl('p', { text: 'Native reading mode is the article default when Fileclass confirms membership. Previous and Next screenful buttons work in both reading and editing modes on each article. Save URL to Inbox and the external-link context menu save automatically named articles, then attempt extraction online. Empty pending articles are also extracted when opened; Extract current article starts the same operation explicitly. Existing URL matches stay unchanged. Native reading saves text-anchor bookmarks and a dog-ear return pointer. Use Return to dog-ear to resume, or obsidian://arbor?vault=VAULT&view=dog-ear with the vault name URL-encoded. Keep clipping saves a supported prose passage from reading mode or the editor as an independent typed note. Link or create note finds typed destinations by name or alias or explicitly creates one. Passage pills show saved note-owned relationships and contextual editing. Feed expiry/deletion is not implemented yet.' });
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
