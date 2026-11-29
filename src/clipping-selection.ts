import { Lexer } from 'marked';
import type { Token } from 'marked';
import { decodeHTML } from 'entities';

export interface ClippingSelection {
  snapshot: string;
  paragraphFrom: number;
  paragraphTo: number;
  markdown: string;
  text: string;
}

export const normalizeSelectionText = (text: string): string => text.replace(/\s+/gu, ' ').trim();

interface Piece { text: string; markdown(from: number, to: number): string }

/** Deliberately bounded prose support: no embeds, HTML, reference links or generated Markdown. */
function inline(source: string): Piece {
  if (/\[\[|%%|==|\$|\[\^/u.test(source)) throw new Error('This paragraph contains unsupported inline syntax.');
  const children: Piece[] = Lexer.lexInline(source).map((token: Token): Piece => {
    if (['em', 'strong', 'del', 'link'].includes(token.type) && 'tokens' in token && token.tokens) {
      const raw = token as Token & { text: string; href?: string };
      const inner = inline(raw.text);
      if (token.type === 'link' && (!raw.href || !/^(https?:|mailto:)/iu.test(raw.href)
        || !/^\[/u.test(token.raw) || !/\]\(/u.test(token.raw)))
        throw new Error('Relative, native and reference links are not supported in this clipping slice.');
      const marker = token.type === 'strong' ? '**' : token.type === 'em' ? '*' : '~~';
      return { text: inner.text, markdown: (from, to) => {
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
    return { text, markdown: (from, to) => {
      const selected = text.slice(from, to);
      if (token.type === 'codespan') {
        const delimiter = '`'.repeat(Math.max(1, ...Array.from(selected.matchAll(/`+/gu), match => match[0].length + 1)));
        return `${delimiter} ${selected} ${delimiter}`;
      }
      return selected.replace(/[\\`*_[\]<>~!]/gu, '\\$&');
    } };
  });
  return { text: children.map(child => child.text).join(''), markdown: (from, to) => {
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
  let offset = frontmatter;
  const paragraphs = [];
  for (const token of Lexer.lex(body)) {
    const from = offset;
    offset += token.raw.length;
    if (token.type !== 'paragraph') continue;
    const raw = token.raw.replace(/\r?\n$/u, '');
    const block = /(?: |\r?\n)\^([a-zA-Z0-9-]+)$/u.exec(raw);
    paragraphs.push({ from, to: from + raw.length, content: block ? raw.slice(0, block.index) : raw, id: block?.[1] });
  }
  return paragraphs;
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
  const paragraph = clippingParagraphs(snapshot).find(p => from >= p.from && to <= p.from + p.content.length);
  if (!paragraph) throw new Error('Select text within one ordinary prose paragraph. Lists, tables and multi-paragraph selections are not supported yet.');
  const markdown = snapshot.slice(from, to);
  // Compare isolated and enclosing projections. Cutting a delimiter/link must not silently change meaning.
  const projected = inline(paragraph.content);
  const before = inline(snapshot.slice(paragraph.from, from)).text;
  const after = inline(snapshot.slice(to, paragraph.from + paragraph.content.length)).text;
  const selected = inline(markdown).text;
  if (before + selected + after !== projected.text || !selected.trim())
    throw new Error('Include complete Markdown formatting around the selected words.');
  return { snapshot, paragraphFrom: paragraph.from, paragraphTo: paragraph.to, markdown, text: selected };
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
      return projected.text === rendered ? [{ paragraph, projected }] : [];
    } catch { return []; }
  });
  if (candidates.length !== 1 || from < 0 || to > rendered.length || to <= from || !rendered.slice(from, to).trim())
    throw new Error('The rendered selection cannot be mapped uniquely to current Markdown.');
  const { paragraph, projected } = candidates[0];
  return { snapshot, paragraphFrom: paragraph.from, paragraphTo: paragraph.to,
    markdown: projected.markdown(from, to), text: rendered.slice(from, to) };
}
