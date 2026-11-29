import { clippingParagraphs } from './selection.ts';
import type { ClippingSelection } from './selection.ts';
import { clippingHighlights, clippingQuotation } from './highlights/derive.ts';

export interface PassageReference {
  link: string;
  blockId: string;
  quotation: string;
}

/** Ordinary Markdown footnotes contain a native note link, source link and quotation snapshot.
 * The citation is a separate paragraph: selected words and inline formatting are never replaced.
 */
export function addPassageReference(
  selection: ClippingSelection,
  link: string,
  id: string,
): string {
  if (!/^[a-zA-Z0-9-]+$/u.test(id) || /[\r\n]/u.test(link))
    throw new Error('Invalid native reference.');
  const paragraphs = clippingParagraphs(selection.snapshot);
  const start = paragraphs.findIndex(
    (p) => p.from === selection.paragraphFrom && p.to === selection.paragraphTo,
  );
  const first = paragraphs[start],
    last = paragraphs[start + selection.markdown.split(/\r?\n[ \t]*\r?\n/u).length - 1];
  if (!first || !last) throw new Error('The selected passage is stale.');
  const blockId = first.id ?? id;
  if (
    selection.snapshot.includes(`[^${id}]`) ||
    Array.from(selection.snapshot.matchAll(new RegExp(`\\^${blockId}(?=\\s|$)`, 'gu'))).length !==
      (first.id ? 1 : 0)
  )
    throw new Error('The source reference or paragraph ID is occupied or ambiguous.');
  let anchored =
    selection.snapshot.slice(0, first.to) +
    (first.id ? '' : ` ^${blockId}`) +
    selection.snapshot.slice(first.to);
  // Partial selections with repeated words cannot later be distinguished by an ID plus quotation.
  // Refuse now rather than save a reference that would later highlight an arbitrary occurrence.
  const ranges = clippingHighlights(anchored, [
    { path: 'destination', blockId, quotation: selection.text },
  ]);
  if (ranges.length !== selection.markdown.split(/\r?\n[ \t]*\r?\n/u).length)
    throw new Error(
      'This passage cannot be anchored uniquely. Select a longer passage or use Keep clipping.',
    );
  const end = last.to + (first.id ? 0 : blockId.length + 2);
  anchored = anchored.slice(0, end) + `\n\n[^${id}]` + anchored.slice(end);
  const quote = selection.markdown
    .split(/\r?\n/u)
    .map((line) => `    > ${line}`)
    .join('\n');
  return `${anchored}\n\n[^${id}]: ${link} ([passage](#^${blockId}))\n\n${quote}\n`;
}

/** Parse only the exact native citation shape that this operation writes; never recover by note name. */
export function passageReferences(snapshot: string): PassageReference[] {
  const references: PassageReference[] = [];
  const definition =
    /^\[\^([a-zA-Z0-9-]+)\]: (.+) \(\[passage\]\(#\^([a-zA-Z0-9-]+)\)\)\r?\n\r?\n((?:    >[^\n]*(?:\n|$))+)/gmu;
  const matches = [...snapshot.matchAll(definition)];
  const paragraphs = clippingParagraphs(snapshot);
  for (const match of matches) {
    if (
      matches.filter((other) => other[1] === match[1]).length !== 1 ||
      !paragraphs.some((paragraph) => paragraph.from === match.index) ||
      paragraphs.filter((paragraph) => paragraph.content.trim() === `[^${match[1]}]`).length !== 1
    )
      continue;
    const quotation = clippingQuotation(match[4].replace(/^ {4}/gmu, ''));
    if (quotation) references.push({ link: match[2], blockId: match[3], quotation });
  }
  return references;
}
