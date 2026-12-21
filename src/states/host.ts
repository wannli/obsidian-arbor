import { TFile } from 'obsidian';
import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import type { App } from 'obsidian';
import { ReadingQueues } from './states.ts';

import { pinFileclass, fileclassMembership } from '../platform/fileclass.ts';

/** Uses Fileclass's public membership and validated field writer, never a hard-coded alias. */
export function createReadingQueues(
  app: App,
  getPlugin: () => unknown,
  articleClass: () => string,
): ReadingQueues<TFile> {
  const session = () => pinFileclass(getPlugin, ['getSchema', 'listNotes', 'explain', 'setValue']);
  return new ReadingQueues({
    async articles() {
      const current = session();
      const name = articleClass().trim();
      if (!(await current.read(() => current.api.getSchema(name))))
        throw new Error(`Fileclass schema “${name}” is not available. Check Arbor settings.`);
      const notes = await current.read(() =>
        current.api.listNotes(name, {
          columns: [
            'title',
            'reading',
            'published',
            'feed',
            'articles_source',
            'articles_edition',
            'articles_sequence',
            'edition',
            'bookmark',
            'extraction',
            'error',
            'url',
            'source',
            'author',
            'playback_seconds',
            'video_cache_status',
            'video_cache_error',
          ],
        }),
      );
      if (articleClass().trim() !== name) throw new Error('Article class changed during lookup.');
      return notes;
    },
    resolve(path) {
      const file = app.vault.getAbstractFileByPath(path);
      return file instanceof TFile && file.extension === 'md' ? file : null;
    },
    path: (file) => file.path,
    async isArticle(file) {
      const current = session();
      const name = articleClass().trim();
      const explanation = await current.read(() => current.api.explain(file.path));
      return articleClass().trim() === name && fileclassMembership(explanation, name) === 'member';
    },
    async setState(file, state) {
      // Recheck after the async membership inspection: other plugins can move or reclassify notes.
      const current = session();
      const name = articleClass().trim(),
        path = file.path;
      const explanation = await current.read(() => current.api.explain(path));
      if (fileclassMembership(explanation, name) !== 'member')
        throw new Error('The note is no longer recognised as an article.');
      current.check();
      if (articleClass().trim() !== name || file.path !== path)
        throw new Error('Article configuration or path changed before the state write.');
      if (app.vault.getAbstractFileByPath(file.path) !== file)
        throw new Error('The note was deleted or replaced before the state write.');
      const result = await current.api.setValue(file.path, 'reading', state);
      if (!result.ok)
        throw new Error(result.message || 'Fileclass did not confirm the state change.');
    },
    async read(file) {
      if (app.vault.getAbstractFileByPath(file.path) !== file)
        throw new Error('The saved note identity could not be verified.');
      const content = await app.vault.read(file);
      return frontmatterProperties(content);
    },
  });
}
