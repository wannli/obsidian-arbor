import { Lexer } from 'marked';
import { projectInline } from './inline-projection.ts';
import { splitFrontmatter } from '../platform/note/frontmatter.ts';
import { lineOffset } from '../platform/note/offsets.ts';

export interface ClippingSelection {
  snapshot: string;
  /** Bounds of the first paragraph, which owns the native origin link. */
  paragraphFrom: number;
  paragraphTo: number;
  markdown: string;
  text: string;
  /** A plain-text capture with an article-level origin when a paragraph cannot be mapped. */
  articleOnly?: boolean;
}

/** Do not require Markdown block or inline syntax to capture selected source text. */
export function plainClipping(snapshot: string, text: string): ClippingSelection {
  const selected = text.trim();
  if (!selected) throw new Error('Select a passage first.');
  return {
    snapshot,
    paragraphFrom: 0,
    paragraphTo: 0,
    markdown: selected.replace(/([\\`*_{}\[\]<>#+.!|~-])/gu, '\\$1'),
    text: selected,
    articleOnly: true,
  };
}

export const normalizeSelectionText = (text: string): string => text.replace(/\s+/gu, ' ').trim();

/** Public transient projection shared by capture and read-only clipping indicators. */
export function projectClippingText(source: string): {
  text: string;
  starts: number[];
  ends: number[];
} {
  const { text, starts, ends } = projectInline(source);
  return { text, starts, ends };
}

export interface ClippingParagraph {
  from: number;
  to: number;
  content: string;
  id?: string;
  /** A prose-only native blockquote owns a separate trailing block ID line. */
  quoted?: boolean;
  /** Stanzas share one native block identity, but retain individual DOM paragraph offsets. */
  quoteFrom?: number;
  quoteTo?: number;
}

/** Project explicit quote prefixes without treating them as visible quotation text. */
export function projectClippingParagraph(paragraph: ClippingParagraph) {
  if (!paragraph.quoted) return projectInline(paragraph.content);
  let content = '';
  const offsets: number[] = [];
  let at = 0;
  for (const line of paragraph.content.split(/(?<=\n)/u)) {
    const prefix = /^ {0,3}>[ \t]?/u.exec(line)?.[0].length ?? 0;
    for (let unit = prefix; unit < line.length; unit++) {
      if (line[unit] === '\r' && line[unit + 1] === '\n') continue;
      content += line[unit];
      offsets.push(at + unit);
    }
    at += line.length;
  }
  const projected = projectInline(content);
  return {
    text: projected.text,
    starts: projected.starts.map((offset) => offsets[offset]),
    ends: projected.ends.map((offset) => offsets[offset - 1] + 1),
    markdown: (from: number, to: number) =>
      projected
        .markdown(from, to)
        .split(/\r?\n/u)
        .map((line) => `> ${line}`)
        .join('\n'),
  };
}

/** Locate parser-proven prose paragraphs and prose-only blockquotes, excluding YAML and native IDs. */
export function clippingParagraphs(snapshot: string): ClippingParagraph[] {
  const frontmatter = splitFrontmatter(snapshot).contentStart;
  const body = snapshot.slice(frontmatter);
  // Marked normalises line endings. Keep its token offsets mapped to the original bytes.
  let normalized = '';
  const offsets = [frontmatter];
  for (let at = 0; at < body.length;) {
    if (body[at] === '\r') {
      normalized += '\n';
      at += body[at + 1] === '\n' ? 2 : 1;
    } else {
      normalized += body[at];
      at++;
    }
    offsets.push(frontmatter + at);
  }
  let offset = 0;
  const paragraphs: ClippingParagraph[] = [];
  const tokens = Lexer.lex(normalized);
  for (const [index, token] of tokens.entries()) {
    const from = offsets[offset];
    if (normalized.slice(offset, offset + token.raw.length) !== token.raw) return [];
    offset += token.raw.length;
    const quoted = token.type === 'blockquote';
    if (quoted) {
      // Only prose paragraphs: never flatten lists, callouts or nested blocks.
      const children =
        'tokens' in token ? token.tokens?.filter((child) => child.type !== 'space') : [];
      if (
        !children?.length ||
        children.some((child) => child.type !== 'paragraph') ||
        /^>\s*\[!/u.test(token.raw)
      )
        continue;
    } else if (token.type !== 'paragraph') continue;
    const raw = snapshot.slice(from, offsets[offset]).replace(/(?:\r?\n)+$/u, '');
    const block = !quoted ? /(?: |\r?\n)\^([a-zA-Z0-9-]+)$/u.exec(raw) : null;
    // Native blockquote IDs sit outside the quote on their own line.
    let next = index + 1;
    while (tokens[next]?.type === 'space') next++;
    const quoteId =
      quoted && tokens[next]?.type === 'paragraph'
        ? /^\^([a-zA-Z0-9-]+)\s*$/u.exec(tokens[next].raw)
        : null;
    if (
      !quoted &&
      /^\^[a-zA-Z0-9-]+\s*$/u.test(raw) &&
      paragraphs[paragraphs.length - 1]?.quoted &&
      raw.trim() === `^${paragraphs[paragraphs.length - 1]?.id}`
    )
      continue;
    if (quoted) {
      // Parser-approved paragraph boundaries are explicit blank quote lines.
      // Keep every stanza's original bytes, while anchoring the entire native quote.
      const separator = /\r?\n(?: {0,3}>[ \t]*\r?\n)+/gu;
      let at = 0;
      const add = (end: number) => {
        if (end > at)
          paragraphs.push({
            from: from + at,
            to: from + end,
            content: raw.slice(at, end),
            id: quoteId?.[1],
            quoted: true,
            quoteFrom: from,
            quoteTo: from + raw.length,
          });
      };
      for (const gap of raw.matchAll(separator)) {
        add(gap.index);
        at = gap.index + gap[0].length;
      }
      add(raw.length);
      continue;
    }
    paragraphs.push({
      from,
      to: from + raw.length,
      content: block ? raw.slice(0, block.index) : raw,
      id: quoteId?.[1] ?? block?.[1],
      ...(quoted ? { quoted: true } : {}),
    });
  }
  return paragraphs;
}

/** A verified native quote ID is provenance, not an intervening authored block. */
export function clippingParagraphGap(
  snapshot: string,
  previous: ClippingParagraph | undefined,
  next: ClippingParagraph | undefined,
): boolean {
  if (!previous || !next) return false;
  const gap = snapshot.slice(previous.to, next.from).trim();
  return (
    !gap ||
    !!(previous.quoted && previous.id && gap === `^${previous.id}`) ||
    (previous.quoteFrom !== undefined &&
      previous.quoteFrom === next.quoteFrom &&
      /^(?:>\s*)+$/u.test(gap))
  );
}

/** Join only adjacent prose blocks. Unsupported intervening blocks are never silently omitted. */
export function joinClippingParagraphs(parts: ClippingSelection[]): ClippingSelection {
  if (!parts.length) throw new Error('Select a passage first.');
  const first = parts[0];
  const paragraphs = clippingParagraphs(first.snapshot);
  for (let at = 1; at < parts.length; at++) {
    const previous = parts[at - 1],
      next = parts[at];
    if (
      next.snapshot !== first.snapshot ||
      next.paragraphFrom <= previous.paragraphTo ||
      !clippingParagraphGap(
        first.snapshot,
        paragraphs.find((p) => p.from === previous.paragraphFrom),
        paragraphs.find((p) => p.from === next.paragraphFrom),
      )
    )
      throw new Error('Select one continuous passage across ordinary prose paragraphs.');
  }
  return {
    ...first,
    // A blockquote can interrupt prose directly. Keep only the separator needed
    // to leave a quoted block; no extra empty quotation before entering it.
    markdown: parts
      .map((part, at) => {
        if (!at) return part.markdown;
        const previous = paragraphs.find((p) => p.from === parts[at - 1].paragraphFrom);
        const next = paragraphs.find((p) => p.from === part.paragraphFrom);
        const separator =
          previous?.quoteFrom !== undefined && previous.quoteFrom === next?.quoteFrom
            ? '\n> \n'
            : part.markdown.startsWith('> ') && !parts[at - 1].markdown.startsWith('> ')
              ? '\n'
              : '\n\n';
        return separator + part.markdown;
      })
      .join(''),
    text: parts.map((part) => part.text).join('\n\n'),
  };
}

/** Editor offsets are exact; require complete inline syntax rather than saving broken fragments. */
export function editorClipping(snapshot: string, from: number, to: number): ClippingSelection {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to > snapshot.length ||
    to <= from
  )
    throw new Error('Select a passage first.');
  // Whole-line/paragraph selection includes separators in native editors. Ignore
  // only selected boundary whitespace; never absorb content from another block.
  while (from < to && /\s/u.test(snapshot[from]!)) from++;
  while (to > from && /\s/u.test(snapshot[to - 1]!)) to--;
  if (to <= from) throw new Error('Select a passage first.');
  const paragraphs = clippingParagraphs(snapshot).filter((p) => p.from < to && p.to > from);
  const first = paragraphs[0],
    last = paragraphs[paragraphs.length - 1];
  if (
    !first ||
    !last ||
    from < first.from ||
    to > last.to ||
    (to > last.from + last.content.length && to !== last.to)
  )
    throw new Error(
      'Select text within ordinary prose paragraphs. Lists, tables and other blocks are not supported.',
    );
  const parts = paragraphs.map((paragraph) => {
    const start = Math.max(from, paragraph.from),
      end = Math.min(to, paragraph.from + paragraph.content.length);
    if (paragraph.quoted) {
      const projected = projectClippingParagraph(paragraph);
      const fromText = projected.ends.findIndex((offset) => paragraph.from + offset > start);
      let toText = projected.starts.findIndex((offset) => paragraph.from + offset >= end);
      if (toText < 0) toText = projected.text.length;
      if (fromText < 0 || toText <= fromText) throw new Error('Select a passage first.');
      return {
        snapshot,
        paragraphFrom: paragraph.from,
        paragraphTo: paragraph.to,
        markdown: projected.markdown(fromText, toText),
        text: projected.text.slice(fromText, toText),
      };
    }
    const markdown = snapshot.slice(start, end);
    // Compare isolated and enclosing projections. Cutting a delimiter/link must not silently change meaning.
    const projected = projectInline(paragraph.content);
    const before = projectInline(snapshot.slice(paragraph.from, start)).text;
    const after = projectInline(
      snapshot.slice(end, paragraph.from + paragraph.content.length),
    ).text;
    const selected = projectInline(markdown).text;
    if (before + selected + after !== projected.text || !selected.trim())
      throw new Error('Include complete Markdown formatting around the selected words.');
    return {
      snapshot,
      paragraphFrom: paragraph.from,
      paragraphTo: paragraph.to,
      markdown,
      text: selected,
    };
  });
  return joinClippingParagraphs(parts);
}

/** Full rendered-paragraph agreement plus DOM offsets disambiguates repeated words without text search. */
export function previewClipping(
  snapshot: string,
  lineStart: number,
  lineEnd: number,
  rendered: string,
  from: number,
  to: number,
): ClippingSelection {
  const start = lineOffset(snapshot, lineStart),
    end = lineOffset(snapshot, lineEnd + 1);
  const matches = clippingParagraphs(snapshot).filter((p) => p.from >= start && p.to <= end);
  const candidates = matches.flatMap((paragraph) => {
    try {
      const projected = projectClippingParagraph(paragraph);
      return projected.text.trimEnd() === rendered.trimEnd() ? [{ paragraph, projected }] : [];
    } catch {
      return [];
    }
  });
  if (
    candidates.length !== 1 ||
    from < 0 ||
    to > rendered.length ||
    to <= from ||
    !rendered.slice(from, to).trim()
  )
    throw new Error('The rendered selection cannot be mapped uniquely to current Markdown.');
  const { paragraph, projected } = candidates[0];
  // Native rendering can retain the space before a removed block ID. It is not quoted text.
  to = Math.min(to, projected.text.length);
  if (from >= to || !projected.text.slice(from, to).trim())
    throw new Error('Select a passage first.');
  return {
    snapshot,
    paragraphFrom: paragraph.from,
    paragraphTo: paragraph.to,
    markdown: projected.markdown(from, to),
    text: projected.text.slice(from, to),
  };
}

/** Each paragraph retains its own native source section and exact DOM selection offsets. */
export function previewClippingPassage(
  snapshot: string,
  parts: {
    lineStart: number;
    lineEnd: number;
    rendered: string;
    from: number;
    to: number;
  }[],
): ClippingSelection {
  for (const [at, part] of parts.entries()) {
    if (
      (at > 0 && part.rendered.slice(0, part.from).trim()) ||
      (at < parts.length - 1 && part.rendered.slice(part.to).trim())
    )
      throw new Error('Select one continuous passage across ordinary prose paragraphs.');
  }
  return joinClippingParagraphs(
    parts.map((part) =>
      previewClipping(snapshot, part.lineStart, part.lineEnd, part.rendered, part.from, part.to),
    ),
  );
}
