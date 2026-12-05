import { TFile } from 'obsidian';
import { parseDocument } from 'yaml';
import type { App } from 'obsidian';
import { guardedNoteStore, sameFile } from '../platform/note/guarded-store.ts';
import { pinFileclass, fileclassMembership } from '../platform/fileclass.ts';
import { MAX_BOOKMARK_LENGTH } from '../platform/limits.ts';
import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';

const MAX_PLAYBACK_SECONDS = 7 * 24 * 60 * 60;
type Patch = { playback_seconds?: number; bookmark?: string; title?: string };

export function createWatchStore(
  app: App,
  getPlugin: () => unknown,
  articleClass: () => string,
  signal: AbortSignal,
) {
  function inspect(file: TFile, required?: ('playback_seconds' | 'bookmark' | 'title')[]) {
    const current = pinFileclass(getPlugin, ['explain'], signal);
    const className = articleClass().trim();
    const path = file.path;
    const check = () => {
      current.check();
      if (articleClass().trim() !== className || file.path !== path || !sameFile(app, file))
        throw new Error('Article identity or Fileclass configuration changed.');
    };
    return current
      .read(() => current.api.explain(path))
      .then((explanation) => {
        check();
        if (!(file instanceof TFile) || file.extension !== 'md')
          throw new Error('Article file is unavailable.');
        if (fileclassMembership(explanation, className) !== 'member')
          throw new Error('Fileclass no longer recognises this article.');
        for (const name of required ?? []) {
          const kind = name === 'playback_seconds' ? 'Number' : 'Input';
          if (!explanation?.fields?.some((field) => field.name === name && field.type === kind))
            throw new Error(
              `Fileclass must declare ${name} as ${kind}; update the article schema before saving.`,
            );
        }
        return check;
      });
  }
  function parsed(bytes: string, check: () => void) {
    check();
    const values = frontmatterProperties(bytes);
    const seconds = values.playback_seconds;
    if (
      seconds !== undefined &&
      (typeof seconds !== 'number' ||
        !Number.isFinite(seconds) ||
        seconds < 0 ||
        seconds > MAX_PLAYBACK_SECONDS)
    )
      throw new Error(
        'Saved playback_seconds must be a finite number from 0 through 604800; fix the note value before continuing.',
      );
    return {
      bytes,
      values,
      seconds: seconds as number | undefined,
      bookmark: typeof values.bookmark === 'string' ? values.bookmark : undefined,
    };
  }
  return {
    async read(file: TFile) {
      const check = await inspect(file);
      const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
      const bytes = await store.read();
      const result = parsed(bytes, check);
      return { snapshot: result.bytes, seconds: result.seconds, bookmark: result.bookmark };
    },
    async save(file: TFile, snapshot: string, patch: Patch): Promise<string> {
      const keys = Object.keys(patch);
      if (
        !keys.length ||
        keys.some((key) => !['playback_seconds', 'bookmark', 'title'].includes(key))
      )
        throw new Error('Invalid watch progress patch.');
      if (
        'playback_seconds' in patch &&
        (typeof patch.playback_seconds !== 'number' ||
          !Number.isFinite(patch.playback_seconds) ||
          patch.playback_seconds < 0 ||
          patch.playback_seconds > MAX_PLAYBACK_SECONDS)
      )
        throw new Error('Invalid playback_seconds; use a finite value from 0 through 604800.');
      if (
        'bookmark' in patch &&
        (typeof patch.bookmark !== 'string' ||
          !patch.bookmark.trim() ||
          patch.bookmark.length > MAX_BOOKMARK_LENGTH)
      )
        throw new Error('Invalid bookmark; use nonempty text up to 256 characters.');
      if (
        'title' in patch &&
        (typeof patch.title !== 'string' || !patch.title.trim() || patch.title.length > 512)
      )
        throw new Error('Invalid title; use nonblank text up to 512 characters.');
      const required: ('playback_seconds' | 'bookmark' | 'title')[] = [];
      if ('playback_seconds' in patch) required.push('playback_seconds');
      if ('bookmark' in patch) required.push('bookmark');
      if ('title' in patch) required.push('title');
      const check = await inspect(file, required);
      const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
      const before = await store.read();
      if (before !== snapshot)
        throw new Error('The note changed after watch progress capture; progress was not written.');
      const frontmatter = splitFrontmatter(before);
      const document = parseDocument(frontmatter.yaml, { uniqueKeys: true });
      if (document.errors.length) throw new Error('Invalid or duplicate YAML properties.');
      if ('playback_seconds' in patch)
        document.set('playback_seconds', Math.floor(patch.playback_seconds!));
      if ('bookmark' in patch) document.set('bookmark', patch.bookmark);
      if ('title' in patch) document.set('title', patch.title);
      const newline = frontmatter.prefix.includes('\r\n') ? '\r\n' : '\n';
      const yaml = document.toString().replace(/\n/gu, newline);
      const replacement =
        (before.startsWith('\uFEFF') ? '\uFEFF' : '') +
        `---${newline}${yaml}---${newline}` +
        frontmatter.body;
      await inspect(file, required);
      if (!(await store.replaceIfUnchanged(before, replacement)))
        throw new Error(
          'The note changed before saving watch progress; no progress was overwritten.',
        );
      const saved = await store.read();
      if (saved !== replacement)
        throw new Error('Watch progress could not be verified. Inspect the note before retrying.');
      const confirmed = frontmatterProperties(saved);
      if (
        ('playback_seconds' in patch &&
          confirmed.playback_seconds !== Math.floor(patch.playback_seconds!)) ||
        ('bookmark' in patch && confirmed.bookmark !== patch.bookmark) ||
        ('title' in patch && confirmed.title !== patch.title)
      )
        throw new Error('Watch progress could not be verified. Inspect the note before retrying.');
      return saved;
    },
  };
}
