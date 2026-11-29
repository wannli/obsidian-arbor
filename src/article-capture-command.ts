import { Modal, Notice, Setting } from 'obsidian';
import type { Plugin, TFile } from 'obsidian';
import { readFileclassConfiguration } from './schema-loading.ts';
import { normalizeCaptureUrl, saveArticleUrl } from './url-capture.ts';

async function verifyArticleBinding(plugin: Plugin, file: TFile, getFileclass: () => unknown,
  token: unknown, alias: string, articleClass: string, getArticleClass: () => string): Promise<void> {
  const api = (token as { api?: { explain?: (path: string) => Promise<{ fileClasses?: string[] }> } })?.api;
  if (typeof api?.explain !== 'function') throw new Error('Fileclass public explanation API is unavailable.');
  const deadline = Date.now() + 2500;
  do {
    if (getFileclass() !== token || readFileclassConfiguration(getFileclass).bindingProperty !== alias ||
      getArticleClass().trim() !== articleClass ||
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

/** Both host entry points share the same local save queue and never request the website. */
export function registerArticleCapture(plugin: Plugin, getFileclass: () => unknown,
  getArticleClass: () => string, onSaved: (file: TFile) => void = () => {}): void {
  const save = async (url: string, open: boolean): Promise<boolean> => {
    try {
      normalizeCaptureUrl(url);
      const token = getFileclass();
      const articleClass = getArticleClass().trim();
      const { bindingProperty } = readFileclassConfiguration(getFileclass);
      const api = (token as { api?: {
        getSchema?: (name: string) => Promise<unknown>;
        explain?: (path: string) => Promise<{ fileClasses?: unknown } | null>;
      } })?.api;
      if (!articleClass || !api?.getSchema || !api.explain || !await api.getSchema(articleClass))
        throw new Error('Load the configured article Fileclass schema before saving.');
      const check = () => {
        if (getFileclass() !== token || getArticleClass().trim() !== articleClass
          || readFileclassConfiguration(getFileclass).bindingProperty !== bindingProperty)
          throw new Error('Fileclass configuration changed. Save again after it settles.');
      };
      check();
      const result = await saveArticleUrl(plugin.app, url, {
        bindingProperty, articleClass, checkConfiguration: check,
        isArticle: async (file) => {
          check();
          const explanation = await api.explain!(file.path);
          check();
          if (plugin.app.vault.getAbstractFileByPath(file.path) !== file)
            throw new Error(`The note changed during Fileclass inspection: ${file.path}.`);
          // Fileclass returns null for existing schema definitions and untyped notes.
          if (explanation === null) return false;
          if (!Array.isArray(explanation?.fileClasses)) throw new Error(`Fileclass membership is unknown for ${file.path}.`);
          return explanation.fileClasses.includes(articleClass);
        },
        verifyBinding: (file) => verifyArticleBinding(plugin, file, getFileclass, token,
          bindingProperty, articleClass, getArticleClass),
      });
      if (result.outcome === 'conflict') {
        new Notice(`Arbor: multiple articles already use this URL: ${result.files.map((file) => file.path).join(', ')}. Nothing changed.`, 10000);
        return false;
      }
      if (result.outcome === 'unconfirmed') {
        new Notice(`Arbor: saved ${result.file.path}, but verification is unconfirmed: ${result.message}. The note was kept.`, 10000);
        return true;
      }
      new Notice(`Arbor: ${result.outcome === 'existing' ? 'Already saved' : 'Saved to Inbox'} — ${result.file.path}`);
      onSaved(result.file);
      if (open) {
        try { await plugin.app.workspace.getLeaf(false).openFile(result.file); }
        catch { new Notice(`Arbor: ${result.file.path} is saved, but could not be opened.`); }
      }
      return true;
    } catch (error) {
      new Notice(`Arbor: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };
  plugin.addCommand({ id: 'capture-new-article', name: 'Save URL to Inbox',
    callback: () => new CaptureArticleModal(plugin, (url) => save(url, true)).open() });
  plugin.registerEvent(plugin.app.workspace.on('url-menu', (menu, url) => {
    try { normalizeCaptureUrl(url); } catch { return; }
    menu.addItem((item) => item.setTitle('Save link to Inbox').setIcon('inbox')
      .onClick(() => { void save(url, false); }));
  }));
}

class CaptureArticleModal extends Modal {
  private url = '';
  private busy = false;
  constructor(plugin: Plugin, private readonly save: (url: string) => Promise<boolean>) {
    super(plugin.app);
  }
  onOpen(): void {
    this.setTitle('Save URL to Inbox');
    new Setting(this.contentEl).setName('URL')
      .addText((text) => {
        text.setPlaceholder('https://example.org/article').onChange((value) => { this.url = value; });
        text.inputEl.type = 'url';
        text.inputEl.setAttribute('aria-label', 'Article URL');
        text.inputEl.focus();
      });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('Cancel').onClick(() => { if (!this.busy) this.close(); }))
      .addButton((button) => button.setButtonText('Save').setCta().onClick(async () => {
        if (this.busy) return;
        this.busy = true;
        button.setDisabled(true);
        try { if (await this.save(this.url)) this.close(); }
        finally { this.busy = false; button.setDisabled(false); }
      }));
    this.contentEl.createEl('p', { text: 'Save the URL as an article with an automatic filename. Extraction is attempted when online. Offline saves remain pending.' });
  }
  onClose(): void { this.contentEl.empty(); }
}
