import { Lexer } from 'marked';
import { clippingParagraphs, normalizeSelectionText, projectClippingText } from './clipping-selection.ts';

export interface ClippingReference {
  path: string;
  blockId: string;
  quotation: string;
}
export interface ClippingHighlight {
  /** Absolute source offsets for editor decorations, excluding formatting delimiters where possible. */
  from: number;
  to: number;
  paragraphFrom: number;
  paragraphTo: number;
  paragraphText: string;
  /** Offsets in the unnormalised rendered paragraph. */
  textFrom: number;
  textTo: number;
  paths: string[];
}

/** The first top-level quotation is the snapshot. Personal prose and later quotations are not indexed. */
export function clippingQuotation(body: string): string | undefined {
  const quote = Lexer.lex(body).find(token => token.type === 'blockquote');
  if (!quote || !('tokens' in quote) || !quote.tokens) return;
  const tokens = quote.tokens.filter(token => token.type !== 'space');
  if (tokens.length !== 1 || tokens[0].type !== 'paragraph' || !('text' in tokens[0])) return;
  try { return normalizeSelectionText(projectClippingText(String(tokens[0].text)).text) || undefined; }
  catch { return; }
}

function normalizedMap(text: string): { text: string; starts: number[]; ends: number[] } {
  let normalized = '';
  const starts: number[] = [], ends: number[] = [];
  for (let at = 0; at < text.length; at++) {
    if (/\s/u.test(text[at])) {
      if (!normalized) continue;
      if (normalized.endsWith(' ')) { ends[ends.length - 1] = at + 1; continue; }
      normalized += ' ';
    } else normalized += text[at];
    starts.push(at); ends.push(at + 1);
  }
  if (normalized.endsWith(' ')) { normalized = normalized.slice(0, -1); starts.pop(); ends.pop(); }
  return { text: normalized, starts, ends };
}

/** Derive indicators only from a unique quoted passage inside its unique referenced source paragraph. */
export function clippingHighlights(snapshot: string, clippings: readonly ClippingReference[]): ClippingHighlight[] {
  if (!clippings.length) return [];
  const paragraphs = clippingParagraphs(snapshot);
  const result = new Map<string, ClippingHighlight>();
  const projected = new Map<number, ReturnType<typeof projectClippingText> | null>();
  for (const clipping of clippings) {
    if (!/^[a-zA-Z0-9-]+$/u.test(clipping.blockId)) continue;
    const candidates = paragraphs.filter(paragraph => paragraph.id === clipping.blockId);
    if (candidates.length !== 1 || Array.from(snapshot.matchAll(new RegExp(`\\^${clipping.blockId}(?=\\s|$)`, 'gu'))).length !== 1) continue;
    const paragraph = candidates[0];
    if (!projected.has(paragraph.from)) {
      try { projected.set(paragraph.from, projectClippingText(paragraph.content)); }
      catch { projected.set(paragraph.from, null); }
    }
    const projection = projected.get(paragraph.from);
    if (!projection) continue;
    const normalized = normalizedMap(projection.text);
    const quote = normalizeSelectionText(clipping.quotation);
    if (!quote) continue;
    const at = normalized.text.indexOf(quote);
    if (at < 0 || normalized.text.indexOf(quote, at + 1) >= 0) continue;
    const textFrom = normalized.starts[at], textTo = normalized.ends[at + quote.length - 1];
    const from = paragraph.from + projection.starts[textFrom], to = paragraph.from + projection.ends[textTo - 1];
    if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) continue;
    const key = `${from}:${to}`;
    const existing = result.get(key);
    if (existing) { if (!existing.paths.includes(clipping.path)) existing.paths.push(clipping.path); }
    else result.set(key, { from, to, paragraphFrom: paragraph.from, paragraphTo: paragraph.to,
      paragraphText: projection.text, textFrom, textTo, paths: [clipping.path] });
  }
  return [...result.values()].sort((a, b) => a.from - b.from || a.to - b.to);
}

/** Split overlapping passages into unambiguous click targets while retaining every matching clipping. */
export function clippingSegments<T extends { from: number; to: number; paths: string[] }>(ranges: readonly T[]): { from: number; to: number; paths: string[] }[] {
  const events = ranges.filter(range => range.to > range.from).flatMap(range => range.paths.flatMap(path => [
    { at: range.from, path, delta: 1 }, { at: range.to, path, delta: -1 },
  ])).sort((a, b) => a.at - b.at);
  const segments: { from: number; to: number; paths: string[] }[] = [];
  const active = new Map<string, number>();
  let from = events[0]?.at ?? 0;
  for (let cursor = 0; cursor < events.length;) {
    const to = events[cursor].at;
    if (to > from && active.size) {
      const paths = [...active.keys()].sort();
      const previous = segments[segments.length - 1];
      if (previous?.to === from && JSON.stringify(previous.paths) === JSON.stringify(paths)) previous.to = to;
      else segments.push({ from, to, paths });
    }
    while (cursor < events.length && events[cursor].at === to) {
      const event = events[cursor++], count = (active.get(event.path) ?? 0) + event.delta;
      if (count) active.set(event.path, count); else active.delete(event.path);
    }
    from = to;
  }
  return segments;
}
