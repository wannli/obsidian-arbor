import { TFile } from 'obsidian';
import type { App } from 'obsidian';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { MAX_BOOKMARK_LENGTH } from '../platform/limits.ts';
import {
  splitFrontmatter,
  frontmatterProperties,
  createFrontmatter,
} from '../platform/note/frontmatter.ts';
import { ReadingPosition } from './position.ts';

import {
  pinFileclass,
  fileclassMembership,
  waitForFileclassMembership,
} from '../platform/fileclass.ts';

function properties(bytes: string): Record<string, unknown> {
  if (!splitFrontmatter(bytes).exists) throw new Error('Article frontmatter is unavailable.');
  return frontmatterProperties(bytes);
}

/** Narrow writes to the supplied Input/Boolean fields, with atomic byte comparisons.
 * Fileclass owns membership and field kinds; unsupported schema changes fail closed.
 * All open source buffers must match saved bytes, including inside Vault.process.
 */
export function createReadingPosition(
  app: App,
  getPlugin: () => unknown,
  articleClass: () => string,
  signal: AbortSignal,
): ReadingPosition<TFile> {
  const session = () => pinFileclass(getPlugin, ['explain', 'listNotes'], signal);
  async function inspect(file: TFile, field?: 'bookmark' | 'dog_ear') {
    const current = session();
    const name = articleClass().trim();
    const path = file.path;
    let explanation = await current.read(() => current.api.explain(path));
    const check = () => {
      current.check();
      if (
        articleClass().trim() !== name ||
        file.path !== path ||
        app.vault.getAbstractFileByPath(file.path) !== file
      )
        throw new Error('Article identity or Fileclass configuration changed.');
    };
    check();
    if (fileclassMembership(explanation, name) !== 'member') {
      // Own position writes can temporarily evict Fileclass's cached explanation.
      // Retry observation only, never the mutation or its saved-byte readback.
      const deadline = Date.now() + 1000;
      const membership = await waitForFileclassMembership(current, () => path, name, {
        milliseconds: 1000,
        interval: 50,
        retryNonmember: true,
        retryNull: true,
        signal,
        check,
      });
      check();
      if (membership !== 'member') throw new Error('Fileclass no longer recognises this article.');
      // Recovery reports membership only; get fresh fields before trusting the schema.
      explanation = await current.read(
        () => current.api.explain(path),
        Math.max(1, deadline - Date.now()),
      );
      check();
    }
    if (fileclassMembership(explanation, name) !== 'member')
      throw new Error('Fileclass no longer recognises this article.');
    if (
      field &&
      !explanation?.fields?.some(
        (item) => item.name === field && item.type === (field === 'bookmark' ? 'Input' : 'Boolean'),
      )
    )
      throw new Error(
        `Fileclass must declare ${field} as ${field === 'bookmark' ? 'Input' : 'Boolean'}.`,
      );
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
      const current = session();
      const name = articleClass().trim();
      const notes = await current.read(() =>
        current.api.listNotes(name, { columns: ['title', 'reading', 'dog_ear'] }),
      );
      if (articleClass().trim() !== name) throw new Error('Fileclass configuration changed.');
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
      if (
        field === 'bookmark'
          ? typeof value !== 'string' || !value.trim() || value.length > MAX_BOOKMARK_LENGTH
          : typeof value !== 'boolean'
      )
        throw new Error('Invalid reading-position field value.');
      const check = await inspect(file, field);
      const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
      const bytes = await store.read();
      if (expectedBytes !== undefined && bytes !== expectedBytes)
        throw new Error('The note changed after position capture; bookmark not written.');
      const values = properties(bytes);
      if (values[field] === value) return;
      if (field === 'dog_ear' && value === false) delete values[field];
      else values[field] = value;
      const replacement =
        (bytes.startsWith('\uFEFF') ? '\uFEFF' : '') +
        createFrontmatter(values) +
        splitFrontmatter(bytes).body;
      // Refresh membership after the read, then keep the same dependency identity through the write.
      await inspect(file, field);
      if (!(await store.replaceIfUnchanged(bytes, replacement)))
        throw new Error('The note changed before saving reading position.');
      const saved = properties(await store.read());
      if (
        field === 'dog_ear' && value === false ? saved[field] !== undefined : saved[field] !== value
      )
        throw new Error(
          'Reading-position write could not be verified. Inspect the note before retrying.',
        );
    },
  });
}
