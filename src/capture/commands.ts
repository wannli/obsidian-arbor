import { errorMessage } from '../platform/async.ts';
import { Modal, Setting } from 'obsidian';
import { notify } from '../platform/notice.ts';
import type { Plugin, TFile } from 'obsidian';
import {
  pinFileclass,
  fileclassMembership,
  waitForFileclassMembership,
} from '../platform/fileclass.ts';
import { normalizeCaptureUrl, saveArticleUrl } from './url.ts';

/** Both host entry points share the same local save queue and never request the website. */
export function registerArticleCapture(
  plugin: Plugin,
  getFileclass: () => unknown,
  getArticleClass: () => string,
  onSaved: (file: TFile) => void = () => {},
): void {
  const save = async (url: string, open: boolean): Promise<boolean> => {
    try {
      normalizeCaptureUrl(url);
      const articleClass = getArticleClass().trim();
      const session = pinFileclass(getFileclass, ['getSchema', 'explain']);
      const { api, bindingProperty } = session;
      if (!articleClass || !(await session.read(() => api.getSchema(articleClass))))
        throw new Error('Load the configured article Fileclass schema before saving.');
      const check = () => {
        session.check();
        if (getArticleClass().trim() !== articleClass)
          throw new Error('Fileclass configuration changed. Save again after it settles.');
      };
      check();
      const result = await saveArticleUrl(plugin.app, url, {
        bindingProperty,
        articleClass,
        checkConfiguration: check,
        isArticle: async (file) => {
          check();
          const path = file.path;
          const explanation = await session.read(() => api.explain(path));
          check();
          if (file.path !== path || plugin.app.vault.getAbstractFileByPath(path) !== file)
            throw new Error(`The note changed during Fileclass inspection: ${file.path}.`);
          // Fileclass returns null for existing schema definitions and untyped notes.
          const membership = fileclassMembership(explanation, articleClass);
          if (membership === 'unknown')
            throw new Error(`Fileclass membership is unknown for ${file.path}.`);
          return membership === 'member';
        },
        verifyBinding: async (file) => {
          const verify = () => {
            check();
            if (plugin.app.vault.getAbstractFileByPath(file.path) !== file)
              throw new Error('The created note changed during recognition.');
          };
          if (
            (await waitForFileclassMembership(session, () => file.path, articleClass, {
              milliseconds: 2500,
              check: verify,
              retryNonmember: true,
            })) !== 'member'
          )
            throw new Error('Fileclass did not recognise the article within 2.5 seconds.');
        },
      });
      if (result.outcome === 'conflict') {
        notify(
          `multiple articles already use this URL: ${result.files.map((file) => file.path).join(', ')}. Nothing changed.`,
          10000,
        );
        return false;
      }
      if (result.outcome === 'unconfirmed') {
        notify(
          `saved ${result.file.path}, but verification is unconfirmed: ${result.message}. The note was kept.`,
          10000,
        );
        return true;
      }
      notify(
        `${result.outcome === 'existing' ? 'Already saved' : 'Saved to Inbox'} — ${result.file.path}`,
      );
      onSaved(result.file);
      if (open) {
        try {
          await plugin.app.workspace.getLeaf(false).openFile(result.file);
        } catch {
          notify(`${result.file.path} is saved, but could not be opened.`);
        }
      }
      return true;
    } catch (error) {
      notify(errorMessage(error));
      return false;
    }
  };
  plugin.addCommand({
    id: 'capture-new-article',
    name: 'Save URL to Inbox',
    callback: () => new CaptureArticleModal(plugin, (url) => save(url, true)).open(),
  });
  plugin.registerEvent(
    plugin.app.workspace.on('url-menu', (menu, url) => {
      try {
        normalizeCaptureUrl(url);
      } catch {
        return;
      }
      menu.addItem((item) =>
        item
          .setTitle('Save link to Inbox')
          .setIcon('inbox')
          .onClick(() => {
            void save(url, false);
          }),
      );
    }),
  );
}

class CaptureArticleModal extends Modal {
  private url = '';
  private busy = false;
  constructor(
    plugin: Plugin,
    private readonly save: (url: string) => Promise<boolean>,
  ) {
    super(plugin.app);
  }
  onOpen(): void {
    this.setTitle('Save URL to Inbox');
    new Setting(this.contentEl).setName('URL').addText((text) => {
      text.setPlaceholder('https://example.org/article').onChange((value) => {
        this.url = value;
      });
      text.inputEl.type = 'url';
      text.inputEl.setAttribute('aria-label', 'Article URL');
      text.inputEl.focus();
    });
    new Setting(this.contentEl)
      .addButton((button) =>
        button.setButtonText('Cancel').onClick(() => {
          if (!this.busy) this.close();
        }),
      )
      .addButton((button) =>
        button
          .setButtonText('Save')
          .setCta()
          .onClick(async () => {
            if (this.busy) return;
            this.busy = true;
            button.setDisabled(true);
            try {
              if (await this.save(this.url)) this.close();
            } finally {
              this.busy = false;
              button.setDisabled(false);
            }
          }),
      );
    this.contentEl.createEl('p', {
      text: 'Save the URL as an article with an automatic filename. Extraction is attempted when online. Offline saves remain pending.',
    });
  }
  onClose(): void {
    this.contentEl.empty();
  }
}
