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

/** Locate a parser-proven top-level paragraph, excluding YAML and its optional native block ID. */
export function clippingParagraphs(
  snapshot: string,
): { from: number; to: number; content: string; id?: string }[] {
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
  const paragraphs = [];
  for (const token of Lexer.lex(normalized)) {
    const from = offsets[offset];
    if (normalized.slice(offset, offset + token.raw.length) !== token.raw) return [];
    offset += token.raw.length;
    if (token.type !== 'paragraph') continue;
    const raw = snapshot.slice(from, offsets[offset]).replace(/\r?\n$/u, '');
    const block = /(?: |\r?\n)\^([a-zA-Z0-9-]+)$/u.exec(raw);
    paragraphs.push({
      from,
      to: from + raw.length,
      content: block ? raw.slice(0, block.index) : raw,
      id: block?.[1],
    });
  }
  return paragraphs;
}

/** Join only adjacent ordinary paragraphs. Unsupported intervening blocks are never silently omitted. */
export function joinClippingParagraphs(parts: ClippingSelection[]): ClippingSelection {
  if (!parts.length) throw new Error('Select a passage first.');
  const first = parts[0];
  for (let at = 1; at < parts.length; at++) {
    const previous = parts[at - 1],
      next = parts[at];
    if (
      next.snapshot !== first.snapshot ||
      next.paragraphFrom <= previous.paragraphTo ||
      first.snapshot.slice(previous.paragraphTo, next.paragraphFrom).trim()
    )
      throw new Error('Select one continuous passage across ordinary prose paragraphs.');
  }
  return {
    ...first,
    markdown: parts.map((part) => part.markdown).join('\n\n'),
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
      const projected = projectInline(paragraph.content);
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
