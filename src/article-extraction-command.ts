import { Modal, Notice, Setting, requestUrl } from 'obsidian';
import type { Plugin, TFile } from 'obsidian';
import { readFileclassConfiguration } from './schema-loading.ts';
import { captureNewArticle } from './article-capture.ts';

async function verifyArticleBinding(plugin: Plugin, file: TFile, getFileclass: () => unknown,
  token: unknown, alias: string, articleClass: string, getArticleClass: () => string): Promise<void> {
  const api = (token as { api?: { explain?: (path: string) => Promise<{ fileClasses?: string[] }> } })?.api;
  if (typeof api?.explain !== 'function') throw new Error('Fileclass public explanation API is unavailable.');
  const deadline = Date.now() + 2500;
  do {
    if (getFileclass() !== token || readFileclassConfiguration(getFileclass).bindingProperty !== alias ||
      getArticleClass() !== articleClass ||
      plugin.app.vault.getAbstractFileByPath(file.path) !== file)
      throw new Error('Fileclass configuration or the created note changed.');
    const explanation = await api.explain(file.path);
    if (getFileclass() !== token || plugin.app.vault.getAbstractFileByPath(file.path) !== file)
      throw new Error('Fileclass or the created note changed during recognition.');
    if (explanation?.fileClasses?.includes(articleClass)) return;
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (true);
  throw new Error('Fileclass did not recognise the article within 2.5 seconds.');
}

/** Explicit create-and-extract flow, separate from offline URL saving. */
export function registerArticleExtraction(plugin: Plugin, getFileclass: () => unknown,
  getArticleClass: () => string): void {
  plugin.addCommand({ id: 'capture-and-extract-new-article', name: 'Create and extract new article URL',
    callback: () => new CaptureArticleModal(plugin, getFileclass, getArticleClass).open() });
}

class CaptureArticleModal extends Modal {
  private url = '';
  private filename = '';
  private busy = false;
  constructor(private readonly plugin: Plugin, private readonly getFileclass: () => unknown,
    private readonly getArticleClass: () => string) {
    super(plugin.app);
  }
  onOpen(): void {
    this.setTitle('Capture new article');
    new Setting(this.contentEl).setName('Article URL')
      .addText((text) => text.setPlaceholder('https://example.org/article').onChange((value) => { this.url = value; }));
    new Setting(this.contentEl).setName('New note name')
      .setDesc('Choose a unique filename without .md. Existing notes are never changed.')
      .addText((text) => text.setPlaceholder('Article title').onChange((value) => { this.filename = value; }));
    new Setting(this.contentEl).addButton((button) => button.setButtonText('Create and extract').setCta()
      .onClick(async () => {
        if (this.busy) return;
        this.busy = true;
        button.setDisabled(true);
        try {
          const token = this.getFileclass();
          const articleClass = this.getArticleClass().trim();
          if (!articleClass) throw new Error('Configure an article class before capturing.');
          const { bindingProperty } = readFileclassConfiguration(this.getFileclass);
          const api = (token as { api?: { getSchema?: (name: string) => Promise<unknown> } })?.api;
          if (!api?.getSchema || !await api.getSchema(articleClass))
            throw new Error(`Load the ${articleClass} Fileclass schema before capturing.`);
          const { file, result } = await captureNewArticle(this.plugin.app,
            { url: this.url, filename: this.filename, bindingProperty, articleClass },
            async (url, accept) => {
              const response = await requestUrl({ url, headers: { Accept: accept }, throw: false });
              return { text: response.text, status: response.status, headers: response.headers };
            },
            (file) => verifyArticleBinding(this.plugin, file, this.getFileclass, token, bindingProperty,
              articleClass, this.getArticleClass));
          new Notice(`Arbor: ${file.path} — ${result.outcome}${'reason' in result ? `: ${result.reason}` : ''}`);
          this.close();
        } catch (error) {
          new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
          this.busy = false;
          button.setDisabled(false);
        }
      }));
    this.contentEl.createEl('p', { text: 'This first slice creates a new, explicitly named article. It does not scan for duplicate URLs or replace existing notes.' });
  }
  onClose(): void { this.contentEl.empty(); }
}
