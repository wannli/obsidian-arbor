import { bookmarkAt, findBookmark } from './bookmark.ts';

const EXCLUDED =
  '.metadata-container, .frontmatter, .internal-embed, .markdown-embed, .arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar, button, script, style, [aria-hidden="true"]';
const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th';
interface Point {
  node: Text;
  offset: number;
}

/** Map normalized rendered text back to DOM positions, never embedded-note text. */
export function visibleText(root: HTMLElement): { text: string; points: Point[] } {
  const walker = root.ownerDocument.createTreeWalker(root, 5); // elements and text (including explicit <br>)
  let text = '';
  const points: Point[] = [];
  let previousBlock: Element | null = null;
  const visibility = new WeakMap<Element, boolean>();
  const visible = (element: Element): boolean => {
    const cached = visibility.get(element);
    if (cached !== undefined) return cached;
    const style = root.ownerDocument.defaultView?.getComputedStyle(element);
    const result =
      !element.matches(EXCLUDED) &&
      !element.hasAttribute('hidden') &&
      style?.display !== 'none' &&
      style?.visibility !== 'hidden' &&
      (element === root || !element.parentElement || visible(element.parentElement));
    visibility.set(element, result);
    return result;
  };
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 1) {
      if (
        (node as Element).tagName === 'BR' &&
        visible(node as Element) &&
        text &&
        !text.endsWith(' ')
      ) {
        text += ' ';
        points.push(points[points.length - 1]!);
      }
      continue;
    }
    const parent = node.parentElement;
    if (!parent || !visible(parent)) continue;
    const block = parent.closest(BLOCK);
    if (block !== previousBlock && text && !text.endsWith(' ')) {
      text += ' ';
      points.push({ node: node as Text, offset: 0 });
    }
    previousBlock = block;
    for (let offset = 0; offset < (node.nodeValue?.length ?? 0); offset++) {
      const character = node.nodeValue![offset]!;
      if (/\s/u.test(character)) {
        if (text.endsWith(' ')) continue;
        text += ' ';
      } else text += character;
      points.push({ node: node as Text, offset });
      // Bound traversal and per-character mapping for unexpectedly large native renders.
      if (text.length >= 1_000_000) return { text, points };
    }
  }
  return { text, points };
}

function rectangle(point: Point): DOMRect | undefined {
  const range = point.node.ownerDocument.createRange();
  range.setStart(point.node, point.offset);
  range.setEnd(point.node, Math.min(point.offset + 1, point.node.length));
  const rect = range.getBoundingClientRect();
  return rect.width || rect.height ? rect : undefined;
}

export function captureVisibleBookmark(
  root: HTMLElement,
  viewport: HTMLElement,
): string | undefined {
  const { text, points } = visibleText(root);
  const box = viewport.getBoundingClientRect();
  // Text nodes can span multiple lines. Inspect character geometry, not just paragraph bounds.
  // Binary search each node's range to avoid a layout read for every off-screen character.
  for (let start = 0; start < points.length;) {
    const node = points[start]!.node;
    let end = start + 1;
    while (end < points.length && points[end]!.node === node) end++;
    let low = start,
      high = end;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const rect = rectangle(points[middle]!);
      if (!rect || rect.bottom <= box.top) low = middle + 1;
      else high = middle;
    }
    if (low < end) {
      const rect = rectangle(points[low]!);
      if (
        rect &&
        rect.top < box.bottom &&
        rect.bottom > box.top &&
        rect.right > box.left &&
        rect.left < box.right
      )
        return bookmarkAt(text, low) || undefined;
    }
    start = end;
  }
  // Image-only/blank viewports do not erase the previous textual position.
  return undefined;
}

export function restoreVisibleBookmark(
  root: HTMLElement,
  viewport: HTMLElement,
  bookmark: string,
): boolean {
  const { text, points } = visibleText(root);
  const offset = findBookmark(text, bookmark);
  if (offset === undefined || !points[offset]) return false;
  const rect = rectangle(points[offset]);
  if (!rect) return false;
  viewport.scrollTo({
    top: Math.max(0, viewport.scrollTop + rect.top - viewport.getBoundingClientRect().top),
    behavior: 'instant',
  });
  return true;
}
