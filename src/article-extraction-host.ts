import type { App, TFile } from 'obsidian';
import type { CreatedArticleStore } from './article-extraction-save.ts';

/** Binds the save operation to the created TFile, so a rename follows the same file identity. */
export function newArticleVaultStore(app: App, file: TFile): CreatedArticleStore {
  const vault = app.vault;
  const stillSameFile = () => file.extension === 'md' && vault.getAbstractFileByPath(file.path) === file;
  // Do not race a source editor's unsaved buffer. The capture entry point should not open
  // its newly created file until extraction is done. Reading-mode panes do not edit bytes.
  const sourceEditorOpen = () => {
    let open = false;
    app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (view.getViewType() === 'markdown' &&
        (view as typeof view & { file?: TFile; getMode?: () => string }).file === file &&
        (view as typeof view & { getMode?: () => string }).getMode?.() === 'source') open = true;
    });
    return open;
  };
  return {
    async read() {
      if (!stillSameFile() || sourceEditorOpen())
        throw new Error('The article is unavailable or open in a source editor.');
      const bytes = await vault.read(file);
      if (!stillSameFile() || sourceEditorOpen())
        throw new Error('The article changed identity or opened in an editor during inspection.');
      return bytes;
    },
    async replaceIfUnchanged(expected, replacement) {
      if (!stillSameFile() || sourceEditorOpen()) return false;
      const mismatch = new Error('The article changed before the atomic write.');
      try {
        await vault.process(file, (current) => {
          // Vault.process is the public atomic read-modify-write API; abort rather than
          // return the old bytes (which could still generate a file modification event).
          if (!stillSameFile() || sourceEditorOpen() || current !== expected) throw mismatch;
          return replacement;
        });
      } catch (error) {
        if (error === mismatch) return false;
        throw error; // may have written: caller reports uncertainty and never retries
      }
      if (!stillSameFile()) throw new Error('The article changed identity during the write.');
      return true;
    },
  };
}
