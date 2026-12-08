import { TFile } from 'obsidian';
import { parseDocument } from 'yaml';
import { lexer, walkTokens } from 'marked';
import type { Token } from 'marked';
import type { App } from 'obsidian';
import { guardedNoteStore, sameFile } from '../platform/note/guarded-store.ts';
import {
  pinFileclass,
  fileclassMembership,
  waitForFileclassMembership,
} from '../platform/fileclass.ts';
import { MAX_BOOKMARK_LENGTH } from '../platform/limits.ts';
import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import { cacheMetadataOnlyChange } from '../platform/note/watch-cache-metadata.ts';
import { youtubeFromProperties } from '../platform/youtube.ts';
import { transcriptTime } from './transcript.ts';

const MAX_PLAYBACK_SECONDS = 7 * 24 * 60 * 60;
type Patch = { playback_seconds?: number; bookmark?: string; title?: string };
const MAX_TRANSCRIPT_BYTES = 1024 * 1024;

/** Caption output is literal paragraph text, not an executable Markdown document. */
function validateTranscript(markdown: string): void {
  if (
    typeof markdown !== 'string' ||
    !markdown.trim() ||
    markdown.length > MAX_TRANSCRIPT_BYTES ||
    new TextEncoder().encode(markdown).byteLength > MAX_TRANSCRIPT_BYTES ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(markdown)
  )
    throw new Error('Invalid transcript markdown; use nonempty text up to 1 MiB.');
  // Strip escaped punctuation before checking Obsidian-only active link syntax.
  const active = markdown.replace(/\\[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/gu, '');
  const safe = (tokens: Token[]): boolean =>
    tokens.every((token) => {
      if (
        !['paragraph', 'space', 'text', 'strong', 'em', 'del', 'escape', 'br'].includes(token.type)
      )
        return false;
      return !('tokens' in token) || !token.tokens || safe(token.tokens);
    });
  if (active.includes('[[') || !safe(lexer(markdown)))
    throw new Error('Unsafe transcript markdown; import escaped literal caption paragraphs only.');
}

function transcriptContent(body: string): { heading: boolean; timed: boolean } {
  let heading = false;
  let timed = transcriptTime(body) !== undefined;
  walkTokens(lexer(body), (token) => {
    if (
      token.type === 'heading' &&
      /^transcript\b/iu.test(token.text.replace(/[*_`]/gu, '').trim())
    )
      heading = true;
    if (token.type === 'paragraph') {
      const paragraph = token.raw.replace(/^\[(\d+(?::\d{1,2})?:\d{2})\](?=\s|$)/u, '$1');
      timed ||= transcriptTime(paragraph) !== undefined;
    }
  });
  return { heading, timed };
}

export function createWatchStore(
  app: App,
  getPlugin: () => unknown,
  articleClass: () => string,
  signal: AbortSignal,
) {
  function inspect(
    file: TFile,
    required?: ('playback_seconds' | 'bookmark' | 'title')[],
    snapshotCheck?: (bindingProperty: string, className: string) => void,
  ) {
    const current = pinFileclass(getPlugin, ['explain'], signal);
    const className = articleClass().trim();
    const path = file.path;
    const check = () => {
      current.check();
      if (articleClass().trim() !== className || file.path !== path || !sameFile(app, file))
        throw new Error('Article identity or Fileclass configuration changed.');
      snapshotCheck?.(current.bindingProperty, className);
    };
    return current
      .read(() => current.api.explain(path))
      .then(async (explanation) => {
        check();
        if (!(file instanceof TFile) || file.extension !== 'md')
          throw new Error('Article file is unavailable.');
        if (fileclassMembership(explanation, className) !== 'member') {
          // An own write can temporarily evict Fileclass's cached explanation.
          // Retry observation only, never the guarded mutation or its readback.
          const deadline = Date.now() + 1000;
          const membership = await waitForFileclassMembership(current, () => path, className, {
            milliseconds: 1000,
            interval: 50,
            retryNonmember: true,
            retryNull: true,
            signal,
            check,
          });
          check();
          if (membership !== 'member')
            throw new Error('Fileclass no longer recognises this article.');
          // The helper reports membership, not fields. Require a fresh full
          // explanation before trusting either membership or schema support.
          explanation = await current.read(
            () => current.api.explain(path),
            Math.max(1, deadline - Date.now()),
          );
          check();
        }
        if (fileclassMembership(explanation, className) !== 'member')
          throw new Error('Fileclass no longer recognises this article.');
        for (const name of required ?? []) {
          const kind = name === 'playback_seconds' ? 'Number' : 'Input';
          if (!explanation?.fields?.some((field) => field.name === name && field.type === kind))
            throw new Error(
              `Fileclass must declare ${name} as ${kind}; update the article schema before saving.`,
            );
        }
        return {
          check,
          playbackSupported: !!explanation?.fields?.some(
            (field) => field.name === 'playback_seconds' && field.type === 'Number',
          ),
        };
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
      const { check, playbackSupported } = await inspect(file);
      const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
      const bytes = await store.read();
      const result = parsed(bytes, check);
      return {
        snapshot: result.bytes,
        seconds: result.seconds,
        bookmark: result.bookmark,
        playbackSupported,
      };
    },
    async appendTranscript(
      file: TFile,
      snapshot: string,
      videoId: string,
      markdown: string,
    ): Promise<string> {
      validateTranscript(markdown);
      if (typeof videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/u.test(videoId))
        throw new Error('Invalid transcript video ID.');
      const verifySource = (bindingProperty: string, className: string) => {
        const values = frontmatterProperties(snapshot);
        const binding = values[bindingProperty];
        if (
          binding !== className &&
          !(
            Array.isArray(binding) &&
            binding.every((name) => typeof name === 'string') &&
            binding.includes(className)
          )
        )
          throw new Error('The saved note is no longer bound to the article Fileclass.');
        const destination = youtubeFromProperties(values);
        if (destination?.kind !== 'video' || destination.videoId !== videoId)
          throw new Error('The saved article source no longer matches this transcript video.');
      };
      // This synchronous source check also runs inside guardedNoteStore's CAS.
      // CAS requires current bytes === snapshot, so cached Fileclass membership
      // cannot authorize a note whose saved binding or source has changed.
      const { check } = await inspect(file, undefined, verifySource);
      const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
      const before = await store.read();
      if (before !== snapshot && !cacheMetadataOnlyChange(snapshot, before))
        throw new Error('The note changed after transcript capture; nothing was appended.');
      const body = splitFrontmatter(before).body;
      const existing = transcriptContent(body);
      if (existing.heading || existing.timed)
        throw new Error('This article already contains a transcript; nothing was appended.');
      const newline = before.includes('\r\n') ? '\r\n' : '\n';
      const separator = before.endsWith(newline + newline)
        ? ''
        : before.endsWith(newline)
          ? newline
          : newline + newline;
      const replacement =
        before + separator + `## Transcript${newline}${newline}` + markdown + newline;
      if (!transcriptContent(splitFrontmatter(replacement).body).heading)
        throw new Error('Close the existing Markdown block before appending a transcript section.');
      await inspect(file, undefined, verifySource);
      const conflict = new Error(
        'The note changed before appending the transcript; nothing was appended.',
      );
      try {
        if (!(await store.replaceIfUnchanged(before, replacement))) throw conflict;
        const saved = await store.read();
        if (saved !== replacement) throw new Error('Transcript readback did not match.');
        return saved;
      } catch (error) {
        if (error === conflict) throw error;
        throw new Error(
          `Transcript save is uncertain. Inspect the note before retrying; do not retry automatically. ${error instanceof Error ? error.message : ''}`,
        );
      }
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
      const { check } = await inspect(file, required);
      const store = guardedNoteStore(app, file, { editorPolicy: 'matching', check });
      const before = await store.read();
      if (before !== snapshot && !cacheMetadataOnlyChange(snapshot, before))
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
