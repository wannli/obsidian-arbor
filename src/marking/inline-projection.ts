import { Lexer } from 'marked';
import type { Token } from 'marked';
import { decodeHTML } from 'entities';

interface Piece {
  text: string;
  starts: number[];
  ends: number[];
  markdown(from: number, to: number): string;
}

function literalMap(raw: string, base: number): { text: string; starts: number[]; ends: number[] } {
  let text = '';
  const starts: number[] = [],
    ends: number[] = [];
  for (let at = 0; at < raw.length;) {
    const entity = /^&(?:#x[\da-f]+|#\d+|[a-z][a-z\d]+);/iu.exec(raw.slice(at))?.[0];
    const piece = entity ?? String.fromCodePoint(raw.codePointAt(at)!);
    const decoded = entity ? decodeHTML(entity) : piece;
    text += decoded;
    for (let unit = 0; unit < decoded.length; unit++) {
      starts.push(base + at);
      ends.push(base + at + piece.length);
    }
    at += piece.length;
  }
  return { text, starts, ends };
}

/** Deliberately bounded prose support: no embeds, HTML, reference links or generated Markdown. */
export function projectInline(source: string): Piece {
  if (/\[\[|%%|==|\$|\[\^/u.test(source))
    throw new Error('This paragraph contains unsupported inline syntax.');
  let cursor = 0;
  const children: Piece[] = Lexer.lexInline(source).map((token: Token): Piece => {
    const base = source.indexOf(token.raw, cursor);
    if (base !== cursor) throw new Error('Inline source offsets could not be verified.');
    cursor += token.raw.length;
    return ['em', 'strong', 'del', 'link'].includes(token.type) && 'tokens' in token && token.tokens
      ? projectFormattedToken(token, base)
      : projectLiteralToken(token, base);
  });
  return joinPieces(children);
}

function projectFormattedToken(token: Token, base: number): Piece {
  const raw = token as Token & { text: string; href?: string };
  const inner = projectInline(raw.text);
  if (
    token.type === 'link' &&
    (!raw.href ||
      !/^(https?:|mailto:)/iu.test(raw.href) ||
      !/^\[/u.test(token.raw) ||
      !/\]\(/u.test(token.raw))
  )
    throw new Error(
      'Relative, native and reference links are not supported in this clipping slice.',
    );
  const marker = token.type === 'strong' ? '**' : token.type === 'em' ? '*' : '~~';
  const contentAt = token.raw.indexOf(raw.text);
  if (contentAt < 0) throw new Error('Inline source offsets could not be verified.');
  return {
    text: inner.text,
    starts: inner.starts.map((at) => base + contentAt + at),
    ends: inner.ends.map((at) => base + contentAt + at),
    markdown: (from, to) => {
      const quote = inner.markdown(from, to);
      if (token.type === 'link')
        return `[${quote}](${raw.href!.replace(/[\s()<>]/gu, (c) => encodeURIComponent(c).replace(/[()]/gu, (c) => '%' + c.charCodeAt(0).toString(16)))})`;
      const parts = /^(\s*)([\s\S]*?)(\s*)$/u.exec(quote)!;
      return parts[1] + marker + parts[2] + marker + parts[3];
    },
  };
}

function projectLiteralToken(token: Token, base: number): Piece {
  if (token.type === 'br')
    return {
      text: '\n',
      starts: [base],
      ends: [base + token.raw.length],
      markdown: () => '  \n',
    };
  if (token.type !== 'text' && token.type !== 'escape' && token.type !== 'codespan')
    throw new Error('This paragraph contains unsupported rendered content.');
  if (token.type === 'text' && /[\[\]]/u.test(token.raw))
    throw new Error('Unresolved or reference-link syntax is not supported.');
  const text: string =
    token.type === 'codespan'
      ? String(token.text)
      : decodeHTML(token.type === 'escape' ? String(token.text) : token.raw);
  const mapped =
    token.type === 'escape'
      ? {
          text,
          starts: Array(text.length).fill(base) as number[],
          ends: Array(text.length).fill(base + token.raw.length) as number[],
        }
      : token.type === 'codespan'
        ? (() => {
            const delimiter = /^`+/u.exec(token.raw)![0].length;
            const start = token.raw.indexOf(text, delimiter);
            if (start < 0) throw new Error('Normalized inline code cannot be mapped safely.');
            return {
              text,
              starts: Array.from({ length: text.length }, (_, at) => base + start + at),
              ends: Array.from({ length: text.length }, (_, at) => base + start + at + 1),
            };
          })()
        : literalMap(token.raw, base);
  return {
    ...mapped,
    markdown: (from, to) => {
      const selected = text.slice(from, to);
      if (token.type === 'codespan') {
        const delimiter = '`'.repeat(
          Math.max(1, ...Array.from(selected.matchAll(/`+/gu), (match) => match[0].length + 1)),
        );
        return `${delimiter} ${selected} ${delimiter}`;
      }
      return selected.replace(/[\\`*_[\]<>~!]/gu, '\\$&');
    },
  };
}

function joinPieces(children: Piece[]): Piece {
  return {
    text: children.map((child) => child.text).join(''),
    starts: children.flatMap((child) => child.starts),
    ends: children.flatMap((child) => child.ends),
    markdown: (from, to) => {
      let offset = 0;
      return children
        .map((child) => {
          const start = Math.max(0, from - offset),
            end = Math.min(child.text.length, to - offset);
          offset += child.text.length;
          return end > start ? child.markdown(start, end) : '';
        })
        .join('');
    },
  };
}
