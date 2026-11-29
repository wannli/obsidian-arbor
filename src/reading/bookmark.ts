/* A bookmark is a visible-text quotation, not a page number or source offset.
 * Callers supply text flattened from the current note's rendered body, excluding
 * controls and embedded notes. This module does not own DOM provenance or storage.
 */
import { MAX_BOOKMARK_LENGTH } from '../platform/limits.ts';
const MAX_WORDS = 40;
const MIN_DISTINCT_WORDS = 5;

export function normalizeBookmarkText(text: string): string {
  return text.replace(/\s+/gu, ' ');
}

/** Return the first occurrence, matching Reader's deliberately conservative resume. */
export function findBookmark(text: string, bookmark: string): number | undefined {
  const wanted = normalizeBookmarkText(bookmark).trim();
  if (!wanted || wanted.length > MAX_BOOKMARK_LENGTH) return undefined;
  const index = normalizeBookmarkText(text).indexOf(wanted);
  return index < 0 ? undefined : index;
}

/** Choose a bounded whole-word quotation at or after a normalized text offset. */
export function bookmarkAt(text: string, offset: number): string {
  if (!Number.isInteger(offset) || offset < 0 || offset >= text.length) return '';
  // Offsets refer to this normalized string, not the original DOM/source text.
  if (normalizeBookmarkText(text) !== text) return '';
  let start = offset;
  if (start > 0 && text[start - 1] !== ' ' && text[start] !== ' ') {
    const next = text.indexOf(' ', start);
    start = next >= 0 && next + 1 < text.length ? next + 1 : text.lastIndexOf(' ', start - 1) + 1;
  }
  if (text[start] === ' ') start++;
  if (start >= text.length) return '';
  let marker = '';
  let cursor = start;
  for (let count = 0; count < MAX_WORDS && cursor < text.length; count++) {
    const space = text.indexOf(' ', cursor);
    const end = space < 0 ? text.length : space;
    if (end - start > MAX_BOOKMARK_LENGTH) break;
    marker = text.slice(start, end);
    cursor = end + 1;
    if (count >= MIN_DISTINCT_WORDS - 1 && text.indexOf(marker) === text.lastIndexOf(marker)) break;
  }
  return (
    marker ||
    text
      .slice(start, start + MAX_BOOKMARK_LENGTH)
      .trim()
      .replace(/[\uD800-\uDBFF]$/u, '')
  );
}
