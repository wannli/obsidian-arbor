import { Lexer } from 'marked';
import type { Token } from 'marked';
import { decodeHTML } from 'entities';

export interface ClippingSelection {
  snapshot: string;
  /** Bounds of the first paragraph, which owns the native origin link. */
  paragraphFrom: number;
  paragraphTo: number;
  markdown: string;
  text: string;
}

export const normalizeSelectionText = (text: string): string => text.replace(/\s+/gu, ' ').trim();

interface Piece { text: string; starts: number[]; ends: number[]; markdown(from: number, to: number): string }

/** Public transient projection shared by capture and read-only clipping indicators. */
export function projectClippingText(source: string): { text: string; starts: number[]; ends: number[] } {
  const { text, starts, ends } = inline(source);
  return { text, starts, ends };
}

function literalMap(raw: string, base: number): { text: string; starts: number[]; ends: number[] } {
  let text = '';
  const starts: number[] = [], ends: number[] = [];
  for (let at = 0; at < raw.length;) {
    const entity = /^&(?:#x[\da-f]+|#\d+|[a-z][a-z\d]+);/iu.exec(raw.slice(at))?.[0];
    const piece = entity ?? String.fromCodePoint(raw.codePointAt(at)!);
    const decoded = entity ? decodeHTML(entity) : piece;
    text += decoded;
    for (let unit = 0; unit < decoded.length; unit++) { starts.push(base + at); ends.push(base + at + piece.length); }
    at += piece.length;
  }
  return { text, starts, ends };
}

/** Deliberately bounded prose support: no embeds, HTML, reference links or generated Markdown. */
function inline(source: string): Piece {
  if (/\[\[|%%|==|\$|\[\^/u.test(source)) throw new Error('This paragraph contains unsupported inline syntax.');
  let cursor = 0;
  const children: Piece[] = Lexer.lexInline(source).map((token: Token): Piece => {
    const base = source.indexOf(token.raw, cursor);
    if (base !== cursor) throw new Error('Inline source offsets could not be verified.');
    cursor += token.raw.length;
    if (['em', 'strong', 'del', 'link'].includes(token.type) && 'tokens' in token && token.tokens) {
      const raw = token as Token & { text: string; href?: string };
      const inner = inline(raw.text);
      if (token.type === 'link' && (!raw.href || !/^(https?:|mailto:)/iu.test(raw.href)
        || !/^\[/u.test(token.raw) || !/\]\(/u.test(token.raw)))
        throw new Error('Relative, native and reference links are not supported in this clipping slice.');
      const marker = token.type === 'strong' ? '**' : token.type === 'em' ? '*' : '~~';
      const contentAt = token.raw.indexOf(raw.text);
      if (contentAt < 0) throw new Error('Inline source offsets could not be verified.');
      return { text: inner.text, starts: inner.starts.map(at => base + contentAt + at),
        ends: inner.ends.map(at => base + contentAt + at), markdown: (from, to) => {
        const quote = inner.markdown(from, to);
        if (token.type === 'link') return `[${quote}](${raw.href!.replace(/[\s()<>]/gu, c => encodeURIComponent(c).replace(/[()]/gu, c => '%' + c.charCodeAt(0).toString(16)))})`;
        const parts = /^(\s*)([\s\S]*?)(\s*)$/u.exec(quote)!;
        return parts[1] + marker + parts[2] + marker + parts[3];
      } };
    }
    if (token.type !== 'text' && token.type !== 'escape' && token.type !== 'codespan')
      throw new Error('This paragraph contains unsupported rendered content.');
    if (token.type === 'text' && /[\[\]]/u.test(token.raw)) throw new Error('Unresolved or reference-link syntax is not supported.');
    const text: string = token.type === 'codespan' ? String(token.text) : decodeHTML(token.type === 'escape' ? String(token.text) : token.raw);
    const mapped = token.type === 'escape'
      ? { text, starts: Array(text.length).fill(base) as number[], ends: Array(text.length).fill(base + token.raw.length) as number[] }
      : token.type === 'codespan'
        ? (() => {
          const delimiter = /^`+/u.exec(token.raw)![0].length;
          const start = token.raw.indexOf(text, delimiter);
          if (start < 0) throw new Error('Normalized inline code cannot be mapped safely.');
          return { text, starts: Array.from({ length: text.length }, (_, at) => base + start + at),
            ends: Array.from({ length: text.length }, (_, at) => base + start + at + 1) };
        })() : literalMap(token.raw, base);
    return { ...mapped, markdown: (from, to) => {
      const selected = text.slice(from, to);
      if (token.type === 'codespan') {
        const delimiter = '`'.repeat(Math.max(1, ...Array.from(selected.matchAll(/`+/gu), match => match[0].length + 1)));
        return `${delimiter} ${selected} ${delimiter}`;
      }
      return selected.replace(/[\\`*_[\]<>~!]/gu, '\\$&');
    } };
  });
  return { text: children.map(child => child.text).join(''), starts: children.flatMap(child => child.starts),
    ends: children.flatMap(child => child.ends), markdown: (from, to) => {
    let offset = 0;
    return children.map(child => {
      const start = Math.max(0, from - offset), end = Math.min(child.text.length, to - offset);
      offset += child.text.length;
      return end > start ? child.markdown(start, end) : '';
    }).join('');
  } };
}

/** Locate a parser-proven top-level paragraph, excluding YAML and its optional native block ID. */
export function clippingParagraphs(snapshot: string): { from: number; to: number; content: string; id?: string }[] {
  const frontmatter = /^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u.exec(snapshot)?.[0].length ?? 0;
  const body = snapshot.slice(frontmatter);
  // Marked normalises line endings. Keep its token offsets mapped to the original bytes.
  let normalized = '';
  const offsets = [frontmatter];
  for (let at = 0; at < body.length;) {
    if (body[at] === '\r') { normalized += '\n'; at += body[at + 1] === '\n' ? 2 : 1; }
    else { normalized += body[at]; at++; }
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
    paragraphs.push({ from, to: from + raw.length, content: block ? raw.slice(0, block.index) : raw, id: block?.[1] });
  }
  return paragraphs;
}

/** Join only adjacent ordinary paragraphs. Unsupported intervening blocks are never silently omitted. */
function joinClippingParagraphs(parts: ClippingSelection[]): ClippingSelection {
  if (!parts.length) throw new Error('Select a passage first.');
  const first = parts[0];
  for (let at = 1; at < parts.length; at++) {
    const previous = parts[at - 1], next = parts[at];
    if (next.snapshot !== first.snapshot || next.paragraphFrom <= previous.paragraphTo
      || first.snapshot.slice(previous.paragraphTo, next.paragraphFrom).trim())
      throw new Error('Select one continuous passage across ordinary prose paragraphs.');
  }
  return { ...first, markdown: parts.map(part => part.markdown).join('\n\n'), text: parts.map(part => part.text).join('\n\n') };
}

/** Editor offsets are exact; require complete inline syntax rather than saving broken fragments. */
export function editorClipping(snapshot: string, from: number, to: number): ClippingSelection {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > snapshot.length || to <= from)
    throw new Error('Select a passage first.');
  // Whole-line/paragraph selection includes separators in native editors. Ignore
  // only selected boundary whitespace; never absorb content from another block.
  while (from < to && /\s/u.test(snapshot[from]!)) from++;
  while (to > from && /\s/u.test(snapshot[to - 1]!)) to--;
  if (to <= from) throw new Error('Select a passage first.');
  const paragraphs = clippingParagraphs(snapshot).filter(p => p.from < to && p.to > from);
  const first = paragraphs[0], last = paragraphs[paragraphs.length - 1];
  if (!first || !last || from < first.from || to > last.to
    || (to > last.from + last.content.length && to !== last.to))
    throw new Error('Select text within ordinary prose paragraphs. Lists, tables and other blocks are not supported.');
  const parts = paragraphs.map(paragraph => {
    const start = Math.max(from, paragraph.from), end = Math.min(to, paragraph.from + paragraph.content.length);
    const markdown = snapshot.slice(start, end);
    // Compare isolated and enclosing projections. Cutting a delimiter/link must not silently change meaning.
    const projected = inline(paragraph.content);
    const before = inline(snapshot.slice(paragraph.from, start)).text;
    const after = inline(snapshot.slice(end, paragraph.from + paragraph.content.length)).text;
    const selected = inline(markdown).text;
    if (before + selected + after !== projected.text || !selected.trim())
      throw new Error('Include complete Markdown formatting around the selected words.');
    return { snapshot, paragraphFrom: paragraph.from, paragraphTo: paragraph.to, markdown, text: selected };
  });
  return joinClippingParagraphs(parts);
}

/** Full rendered-paragraph agreement plus DOM offsets disambiguates repeated words without text search. */
export function previewClipping(snapshot: string, lineStart: number, lineEnd: number,
  rendered: string, from: number, to: number): ClippingSelection {
  const lineOffset = (line: number) => snapshot.split('\n').slice(0, line).reduce((sum, value) => sum + value.length + 1, 0);
  const start = lineOffset(lineStart), end = lineOffset(lineEnd + 1);
  const matches = clippingParagraphs(snapshot).filter(p => p.from >= start && p.to <= end);
  const candidates = matches.flatMap(paragraph => {
    try {
      const projected = inline(paragraph.content);
      return projected.text.trimEnd() === rendered.trimEnd() ? [{ paragraph, projected }] : [];
    } catch { return []; }
  });
  if (candidates.length !== 1 || from < 0 || to > rendered.length || to <= from || !rendered.slice(from, to).trim())
    throw new Error('The rendered selection cannot be mapped uniquely to current Markdown.');
  const { paragraph, projected } = candidates[0];
  // Native rendering can retain the space before a removed block ID. It is not quoted text.
  to = Math.min(to, projected.text.length);
  if (from >= to || !projected.text.slice(from, to).trim()) throw new Error('Select a passage first.');
  return { snapshot, paragraphFrom: paragraph.from, paragraphTo: paragraph.to,
    markdown: projected.markdown(from, to), text: projected.text.slice(from, to) };
}

/** Each paragraph retains its own native source section and exact DOM selection offsets. */
export function previewClippingPassage(snapshot: string, parts: {
  lineStart: number; lineEnd: number; rendered: string; from: number; to: number;
}[]): ClippingSelection {
  for (const [at, part] of parts.entries()) {
    if ((at > 0 && part.rendered.slice(0, part.from).trim())
      || (at < parts.length - 1 && part.rendered.slice(part.to).trim()))
      throw new Error('Select one continuous passage across ordinary prose paragraphs.');
  }
  return joinClippingParagraphs(parts.map(part => previewClipping(snapshot, part.lineStart, part.lineEnd, part.rendered, part.from, part.to)));
}
