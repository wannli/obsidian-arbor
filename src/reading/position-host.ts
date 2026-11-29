import { getFrontMatterInfo, parseYaml, stringifyYaml, TFile } from 'obsidian';
import type { App } from 'obsidian';
import { pendingArticleVaultStore } from '../article-extraction-host.ts';
import { ReadingPosition } from './position.ts';

interface PositionApi {
  version: string;
  explain(path: string): Promise<{ fileClasses: string[]; fields: { name: string; type: string }[] } | null>;
  listNotes(name: string, options: { columns: string[] }): Promise<{ path: string; values: Record<string, unknown> }[]>;
}

function properties(bytes: string): Record<string, unknown> {
  const info = getFrontMatterInfo(bytes);
  if (!info.exists) throw new Error('Article frontmatter is unavailable.');
  const parsed: unknown = parseYaml(info.frontmatter);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Article frontmatter is not a mapping.');
  return parsed as Record<string, unknown>;
}

/** Narrow writes to the supplied Input/Boolean fields, with atomic byte comparisons.
 * Fileclass owns membership and field kinds; unsupported schema changes fail closed.
 * All open source buffers must match saved bytes, including inside Vault.process.
 */
export function createReadingPosition(app: App, getPlugin: () => unknown, articleClass: () => string,
  signal: AbortSignal): ReadingPosition<TFile> {
  function api(): PositionApi {
    const api = (getPlugin() as { api?: Partial<PositionApi> } | null)?.api;
    if (signal.aborted) throw new Error('Reading position is stopped.');
    if (!api || typeof api.version !== 'string' || !/^1\.\d+(?:\.\d+)?(?:-[\w.-]+)?(?:\+[\w.-]+)?$/u.test(api.version)
      || typeof api.explain !== 'function' || typeof api.listNotes !== 'function')
      throw new Error('Enable Fileclass public API v1 to save reading position.');
    return api as PositionApi;
  }
  async function inspect(file: TFile, field?: 'bookmark' | 'dog_ear') {
    const current = api();
    const name = articleClass();
    const path = file.path;
    const explanation = await current.explain(path);
    const check = () => {
      if (api() !== current || articleClass() !== name || file.path !== path || app.vault.getAbstractFileByPath(file.path) !== file)
        throw new Error('Article identity or Fileclass configuration changed.');
    };
    check();
    if (!explanation?.fileClasses.includes(name)) throw new Error('Fileclass no longer recognises this article.');
    if (field && !explanation.fields.some((item) => item.name === field && item.type === (field === 'bookmark' ? 'Input' : 'Boolean')))
      throw new Error(`Fileclass must declare ${field} as ${field === 'bookmark' ? 'Input' : 'Boolean'}.`);
    return check;
  }
  return new ReadingPosition({
    async read(file) {
      const check = await inspect(file);
      const bytes = await app.vault.read(file);
      check();
      return properties(bytes);
    },
    async list() {
      const current = api();
      const name = articleClass();
      const notes = await current.listNotes(name, { columns: ['title', 'reading', 'dog_ear'] });
      if (api() !== current || articleClass() !== name) throw new Error('Fileclass configuration changed.');
      const live = [];
      for (const note of notes) {
        const file = app.vault.getAbstractFileByPath(note.path);
        if (!(file instanceof TFile) || file.extension !== 'md') continue;
        // Indexed rows may lag a handoff. Read actual saved properties for decisions.
        const check = await inspect(file);
        const bytes = await app.vault.read(file);
        check();
        live.push({ path: file.path, values: properties(bytes) });
      }
      return live;
    },
    resolve(path) {
      const file = app.vault.getAbstractFileByPath(path);
      return file instanceof TFile && file.extension === 'md' ? file : null;
    },
    async write(file, field, value, expectedBytes) {
      if (field === 'bookmark' ? typeof value !== 'string' || !value.trim() || value.length > 256 : typeof value !== 'boolean')
        throw new Error('Invalid reading-position field value.');
      const check = await inspect(file, field);
      const store = pendingArticleVaultStore(app, file, check);
      const bytes = await store.read();
      if (expectedBytes !== undefined && bytes !== expectedBytes) throw new Error('The note changed after position capture; bookmark not written.');
      const values = properties(bytes);
      if (values[field] === value) return;
      if (field === 'dog_ear' && value === false) delete values[field];
      else values[field] = value;
      const info = getFrontMatterInfo(bytes);
      const replacement = `---\n${stringifyYaml(values)}---\n${bytes.slice(info.contentStart)}`;
      // Refresh membership after the read, then keep the same dependency identity through the write.
      await inspect(file, field);
      if (!await store.replaceIfUnchanged(bytes, replacement)) throw new Error('The note changed before saving reading position.');
      const saved = properties(await store.read());
      if (field === 'dog_ear' && value === false ? saved[field] !== undefined : saved[field] !== value)
        throw new Error('Reading-position write could not be verified. Inspect the note before retrying.');
    },
  });
}
