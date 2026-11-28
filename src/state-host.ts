import { getFrontMatterInfo, parseYaml, TFile } from 'obsidian';
import type { App } from 'obsidian';
import { ReadingQueues } from './reading-state.ts';

interface FileclassStateApi {
  version: string;
  getSchema(name: string): Promise<unknown>;
  listNotes(name: string, options: { columns: string[] }): Promise<{ path: string; values: Record<string, unknown> }[]>;
  explain(path: string): Promise<{ fileClasses: string[] } | null>;
  setValue(path: string, field: string, value: string): Promise<{ ok: boolean; message?: string }>;
}

/** Uses Fileclass's public membership and validated field writer, never a hard-coded alias. */
export function createReadingQueues(app: App, getPlugin: () => unknown, articleClass: () => string): ReadingQueues<TFile> {
  function api(): FileclassStateApi {
    const candidate = (getPlugin() as { api?: Partial<FileclassStateApi> } | null)?.api;
    if (!candidate || typeof candidate.version !== 'string' || !/^1\.\d+(?:\.\d+)?(?:-[\w.-]+)?(?:\+[\w.-]+)?$/u.test(candidate.version)
      || typeof candidate.getSchema !== 'function' || typeof candidate.listNotes !== 'function'
      || typeof candidate.explain !== 'function' || typeof candidate.setValue !== 'function') {
      throw new Error('Enable Fileclass with public API v1 to manage reading queues.');
    }
    return candidate as FileclassStateApi;
  }
  return new ReadingQueues({
    async articles() {
      const current = api();
      const name = articleClass();
      if (!await current.getSchema(name)) throw new Error(`Fileclass schema “${name}” is not available. Check Arbor settings.`);
      return current.listNotes(name, { columns: ['title', 'reading'] });
    },
    resolve(path) {
      const file = app.vault.getAbstractFileByPath(path);
      return file instanceof TFile && file.extension === 'md' ? file : null;
    },
    path: (file) => file.path,
    async isArticle(file) {
      const explanation = await api().explain(file.path);
      return explanation?.fileClasses.includes(articleClass()) ?? false;
    },
    async setState(file, state) {
      // Recheck after the async membership inspection: other plugins can move or reclassify notes.
      const current = api();
      const explanation = await current.explain(file.path);
      if (!explanation?.fileClasses.includes(articleClass())) throw new Error('The note is no longer recognised as an article.');
      if (api() !== current) throw new Error('Fileclass changed before the state write.');
      if (app.vault.getAbstractFileByPath(file.path) !== file) throw new Error('The note was deleted or replaced before the state write.');
      const result = await current.setValue(file.path, 'reading', state);
      if (!result.ok) throw new Error(result.message || 'Fileclass did not confirm the state change.');
    },
    async read(file) {
      if (app.vault.getAbstractFileByPath(file.path) !== file) throw new Error('The saved note identity could not be verified.');
      const content = await app.vault.read(file);
      const info = getFrontMatterInfo(content);
      if (!info.exists) return {};
      const parsed: unknown = parseYaml(info.frontmatter);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    },
  });
}
