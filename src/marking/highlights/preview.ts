import { clippingSegments } from './derive.ts';
import { renderNotePills } from './note-pills.ts';
import type { NotePillProvider } from './note-pills.ts';
import type { ClippingHighlight } from './derive.ts';

/** Native rendering removes a block ID but can retain its separating whitespace. */
export function sameClippingParagraphText(rendered: string | null, source: string): boolean {
  return rendered !== null && rendered.trimEnd() === source.trimEnd();
}

export function hasClippingSelection(element: HTMLElement): boolean {
  const selection = element.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed) return false;
  for (let at = 0; at < selection.rangeCount; at++)
    if (selection.getRangeAt(at).intersectsNode(element)) return true;
  return false;
}

/** Decorate only exact native paragraph text. Preserve inline nodes, links and native text selection. */
export function decorateClippingParagraph(
  paragraph: HTMLElement,
  ranges: readonly ClippingHighlight[],
  open: (paths: string[], newTab: boolean) => void,
  pills?: NotePillProvider,
): () => void {
  if (hasClippingSelection(paragraph)) return () => {};
  if (
    !ranges.length ||
    !sameClippingParagraphText(paragraph.textContent, ranges[0].paragraphText) ||
    paragraph.closest('.internal-embed, .markdown-embed, .metadata-container') ||
    paragraph.querySelector(
      'img, input, button, .internal-embed, .math, .footnote-ref, [aria-hidden="true"]',
    )
  )
    return () => {};
  const textNodes: { node: Text; from: number; to: number }[] = [];
  const walker = paragraph.ownerDocument.createTreeWalker(paragraph, 4);
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    textNodes.push({ node: text, from: offset, to: offset + text.length });
    offset += text.length;
  }
  const segments = clippingSegments(
    ranges.map((range) => ({ from: range.textFrom, to: range.textTo, paths: range.paths })),
  );
  const marks: HTMLElement[] = [];
  const ends = new Map<HTMLElement, number>();
  const controls: HTMLElement[] = [];
  for (const segment of [...segments].reverse()) {
    for (const entry of [...textNodes].reverse()) {
      const from = Math.max(0, segment.from - entry.from),
        to = Math.min(entry.to - entry.from, segment.to - entry.from);
      if (to <= from) continue;
      if (to < entry.node.length) entry.node.splitText(to);
      const selected = from ? entry.node.splitText(from) : entry.node;
      const mark = paragraph.ownerDocument.createElement('span');
      mark.className = 'arbor-clipped';
      mark.dataset.arborClippings = JSON.stringify(segment.paths);
      // Do not create nested links or steal the source's own hyperlink behavior.
      const linked = !!selected.parentElement?.closest('a');
      if (!linked) {
        mark.setAttribute('role', 'link');
        mark.tabIndex = 0;
      }
      mark.title = linked
        ? 'Clipped passage; this link keeps its original destination'
        : 'Open clipping';
      mark.setAttribute(
        'aria-label',
        segment.paths.length === 1
          ? 'Open clipping'
          : `Choose from ${segment.paths.length} clippings`,
      );
      const activate = (event: MouseEvent | KeyboardEvent) => {
        if (linked || (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Enter'))
          return;
        const selection = paragraph.ownerDocument.getSelection();
        if (selection && !selection.isCollapsed) return;
        event.preventDefault();
        event.stopPropagation();
        open(segment.paths, event.ctrlKey || event.metaKey || event.shiftKey);
      };
      mark.addEventListener('click', activate);
      mark.addEventListener('keydown', activate);
      selected.replaceWith(mark);
      mark.appendChild(selected);
      marks.push(mark);
      ends.set(mark, Math.min(entry.to, segment.to));
    }
  }
  if (pills) {
    const owners = new Map<number, Set<string>>();
    for (const range of ranges) {
      const paths = owners.get(range.textTo) ?? new Set<string>();
      for (const path of range.pillPaths ?? []) paths.add(path);
      owners.set(range.textTo, paths);
    }
    for (const [end, paths] of owners) {
      const mark = marks.find((mark) => ends.get(mark) === end);
      if (!mark || !paths.size) continue;
      const element = renderNotePills(paragraph.ownerDocument, [...paths], pills);
      if (!element.childElementCount) continue;
      // Do not nest controls inside a native source hyperlink.
      (mark.closest('a') ?? mark).after(element);
      controls.push(element);
    }
  }
  return () => {
    controls.forEach((control) => control.remove());
    for (const mark of marks) if (mark.parentNode) mark.replaceWith(...Array.from(mark.childNodes));
  };
}
