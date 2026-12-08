import type { App, TFile, Editor } from 'obsidian';
import { delay } from '../async.ts';

export interface GuardedNoteStore {
  read(): Promise<string>;
  /** False means a known conflict prevented the write. An exception may mean an uncertain write. */
  replaceIfUnchanged(expected: string, replacement: string): Promise<boolean>;
}

/** Resolve the host's configured location without creating folders or adopting a stale parent. */
export function configuredNewNotePath(app: App, sourcePath: string, name: string): string {
  const parent = app.fileManager.getNewFileParent(sourcePath, `${name}.md`);
  if (app.vault.getAbstractFileByPath(parent.path) !== parent)
    throw new Error('The new-note folder is unavailable.');
  const folder = parent.path.replace(/\/+$/u, '');
  return folder ? `${folder}/${name}.md` : `${name}.md`;
}

export function sameFile(app: App, file: TFile): boolean {
  return file.extension === 'md' && app.vault.getAbstractFileByPath(file.path) === file;
}

/** Guarded writes retain exact bytes, file identity and explicit open-editor policies. */
export function guardedNoteStore(
  app: App,
  file: TFile,
  options: {
    editorPolicy: 'forbid' | 'matching';
    check?: () => void;
    /** Precommit-only readiness guard; own writes may legitimately change readiness afterward. */
    beforeCommit?: () => void;
  },
): GuardedNoteStore {
  const check = options.check ?? (() => {});
  const allowEditing = options.editorPolicy === 'matching';
  const editors = (): (Editor | undefined)[] => {
    const result: (Editor | undefined)[] = [];
    app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view as typeof leaf.view & {
        file?: TFile;
        getMode?: () => string;
        editor?: Editor;
      };
      if (
        view.getViewType() === 'markdown' &&
        view.file === file &&
        view.getMode?.() === 'source'
      ) {
        result.push(view.editor);
      }
    });
    return result;
  };
  const matches = (bytes: string) =>
    editors().every((editor) => allowEditing && editor?.getValue() === bytes);
  return {
    async read() {
      check();
      if (!sameFile(app, file) || (!allowEditing && editors().length)) {
        throw new Error('The note is unavailable or open in a source editor.');
      }
      const bytes = await app.vault.read(file);
      check();
      if (!sameFile(app, file) || !matches(bytes)) {
        throw new Error('The note changed identity or has unsaved source editor content.');
      }
      return bytes;
    },
    async replaceIfUnchanged(expected, replacement) {
      check();
      if (!sameFile(app, file) || !matches(expected)) return false;
      const mismatch = new Error('The note changed before the atomic write.');
      try {
        await app.vault.process(file, (current) => {
          check();
          if (!sameFile(app, file) || !matches(expected) || current !== expected) throw mismatch;
          options.beforeCommit?.();
          return replacement;
        });
      } catch (error) {
        if (error === mismatch) return false;
        throw error;
      }
      check();
      if (!sameFile(app, file) || (await app.vault.read(file)) !== replacement) {
        throw new Error('The saved note could not be confirmed after the write.');
      }
      check();
      if (!sameFile(app, file)) throw new Error('The note changed identity during readback.');
      // Let the host propagate its own write. Never replace editor text or repeat a write.
      if (allowEditing) {
        const deadline = Date.now() + 1500;
        while (!matches(replacement)) {
          if (
            !sameFile(app, file) ||
            Date.now() >= deadline ||
            editors().some(
              (editor) => !editor || ![expected, replacement].includes(editor.getValue()),
            )
          ) {
            throw new Error('The saved note could not be confirmed in every open editor.');
          }
          await delay(25);
          check();
        }
      } else if (!matches(replacement)) {
        throw new Error('A source editor opened during the write. Inspect the saved note.');
      }
      return true;
    },
  };
}
