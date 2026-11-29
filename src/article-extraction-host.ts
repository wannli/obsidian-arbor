import type { App, TFile, Editor } from 'obsidian';
import type { CreatedArticleStore } from './article-extraction-save.ts';

/** Newly captured articles retain the stricter no-source-editor contract. */
export function newArticleVaultStore(app: App, file: TFile): CreatedArticleStore {
  return articleVaultStore(app, file, false, () => {});
}

/** Existing empty pending notes permit editors only when every buffer matches the saved bytes. */
export function pendingArticleVaultStore(app: App, file: TFile, check: () => void): CreatedArticleStore {
  return articleVaultStore(app, file, true, check);
}

function articleVaultStore(app: App, file: TFile, allowEditing: boolean, check: () => void): CreatedArticleStore {
  const vault = app.vault;
  const stillSameFile = () => file.extension === 'md' && vault.getAbstractFileByPath(file.path) === file;
  const editors = (): (Editor | undefined)[] => {
    const result: (Editor | undefined)[] = [];
    app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view as typeof leaf.view & { file?: TFile; getMode?: () => string; editor?: Editor };
      if (view.getViewType() === 'markdown' && view.file === file && view.getMode?.() === 'source')
        result.push(view.editor);
    });
    return result;
  };
  const matches = (bytes: string) => editors().every((editor) => allowEditing && editor?.getValue() === bytes);
  return {
    async read() {
      check();
      if (!stillSameFile() || (!allowEditing && editors().length))
        throw new Error('The article is unavailable or open in a source editor.');
      const bytes = await vault.read(file);
      check();
      if (!stillSameFile() || !matches(bytes))
        throw new Error('The article changed identity or has unsaved source editor content.');
      return bytes;
    },
    async replaceIfUnchanged(expected, replacement) {
      check();
      if (!stillSameFile() || !matches(expected)) return false;
      const mismatch = new Error('The article changed before the atomic write.');
      try {
        await vault.process(file, (current) => {
          check();
          if (!stillSameFile() || !matches(expected) || current !== expected) throw mismatch;
          return replacement;
        });
      } catch (error) {
        if (error === mismatch) return false;
        throw error;
      }
      check();
      if (!stillSameFile()) throw new Error('The article changed identity during the write.');
      // Let Obsidian propagate its own vault write into native editors before a second write.
      // Never set editor text ourselves or advance completion over a divergent buffer.
      if (allowEditing) {
        const deadline = Date.now() + 1500;
        while (!matches(replacement)) {
          if (!stillSameFile() || Date.now() >= deadline || editors().some((editor) =>
            !editor || ![expected, replacement].includes(editor.getValue())))
            throw new Error('The saved article could not be confirmed in every open editor.');
          await new Promise((resolve) => setTimeout(resolve, 25));
          check();
        }
      }
      return true;
    },
  };
}
