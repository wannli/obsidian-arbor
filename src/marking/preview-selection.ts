import { plainClipping, previewClippingPassage } from './selection.ts';
import { renderedClippingProse } from './rendered-text.ts';
import type { ClippingSelection } from './selection.ts';

/** The native section provenance needed to prove DOM offsets against saved Markdown. */
export interface PreviewSection {
  element: HTMLElement;
  context: {
    sourcePath: string;
    docId: string;
    getSectionInfo(
      element: HTMLElement,
    ): { text: string; lineStart: number; lineEnd: number } | null;
  };
}

/** Collect selected prose only; never recover stale/foreign sections with a text search. */
function collectMappedPreviewClipping(
  root: HTMLElement,
  snapshot: string,
  sourcePath: string,
  sections: Iterable<PreviewSection>,
): ClippingSelection {
  const allSections = [...sections];
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed)
    throw new Error('Select a passage first.');
  const original = selection.getRangeAt(0);
  if (!root.contains(original.commonAncestorContainer))
    throw new Error('Select a passage in the current note.');
  const unsupported = 'img, input, button, .internal-embed, .math, .footnote-ref, hr';
  const reject = () =>
    new Error(
      'Select text within ordinary prose paragraphs. Embedded and generated content is not supported.',
    );
  const parent = (node: Node) => (node.nodeType === 1 ? (node as Element) : node.parentElement);
  if (
    parent(original.startContainer)?.closest(
      '.arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar',
    ) ||
    parent(original.endContainer)?.closest(
      '.arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar',
    )
  )
    throw reject();
  const selectedContent = original.cloneContents();
  selectedContent
    .querySelectorAll('.arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar')
    .forEach((pills) => pills.remove());
  if (selectedContent.querySelector(unsupported)) throw reject();
  // Browser paragraph selection may use the parent element's child offsets, or
  // end at offset zero in the next paragraph. Inspect selected text, not the
  // endpoint containers, without expanding into any unselected words.
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  type Point = { node: Text; offset: number };
  const paragraphs = new Map<HTMLParagraphElement, { first: Point; last: Point }>();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!original.intersectsNode(node)) continue;
    const text = node as Text;
    if (text.parentElement?.closest('.arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar'))
      continue;
    const from = original.startContainer === text ? original.startOffset : 0;
    const to = original.endContainer === text ? original.endOffset : text.length;
    // intersectsNode can include a node touched only at its endpoint.
    if (
      original.comparePoint(text, text.length) < 0 ||
      original.comparePoint(text, 0) > 0 ||
      to <= from ||
      !text.data.slice(from, to).trim()
    )
      continue;
    const paragraph = text.parentElement?.closest<HTMLParagraphElement>('p');
    if (
      !paragraph ||
      !root.contains(paragraph) ||
      [...paragraph.querySelectorAll(unsupported)].some(
        (element) =>
          !element.closest('.arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar'),
      )
    )
      throw reject();
    const selected = paragraphs.get(paragraph);
    if (selected) selected.last = { node: text, offset: to };
    else
      paragraphs.set(paragraph, {
        first: { node: text, offset: from },
        last: { node: text, offset: to },
      });
  }
  if (!paragraphs.size) throw reject();
  const owning = (node: Node) =>
    allSections
      .filter(
        (section) =>
          section.element.isConnected &&
          root.contains(section.element) &&
          section.element.contains(node),
      )
      .sort((a, b) => (a.element.contains(b.element) ? 1 : -1))[0];
  if (
    allSections.some(
      (section) =>
        section.context.sourcePath !== sourcePath &&
        section.element.isConnected &&
        root.contains(section.element) &&
        original.intersectsNode(section.element),
    )
  )
    throw new Error('The selection has foreign or unavailable source provenance.');
  const docId = owning(paragraphs.values().next().value!.first.node)?.context.docId;
  return previewClippingPassage(
    snapshot,
    [...paragraphs].map(([paragraph, { first, last }]) => {
      const start = owning(first.node),
        end = owning(last.node);
      if (
        !start ||
        !end ||
        start.context.sourcePath !== sourcePath ||
        end.context.sourcePath !== sourcePath ||
        start.context.docId !== docId ||
        end.context.docId !== docId
      )
        throw new Error('The selection has foreign or unavailable source provenance.');
      const info = start.context.getSectionInfo(paragraph),
        endInfo = end.context.getSectionInfo(paragraph);
      if (
        !info ||
        !endInfo ||
        info.text !== snapshot ||
        endInfo.text !== snapshot ||
        info.lineStart !== endInfo.lineStart ||
        info.lineEnd !== endInfo.lineEnd
      )
        throw new Error('The preview is stale or its source section is unavailable.');
      const rendered = renderedClippingProse(paragraph);
      const firstText = rendered.nodes.find((entry) => entry.node === first.node)!;
      const lastText = rendered.nodes.find((entry) => entry.node === last.node)!;
      return {
        lineStart: info.lineStart,
        lineEnd: info.lineEnd,
        rendered: rendered.text,
        from: firstText.from + first.offset,
        to: lastText.from + last.offset,
      };
    }),
  );
}

/** Fall back to a source-verified article link when formatting cannot be projected. */
export function collectPreviewClipping(
  root: HTMLElement,
  snapshot: string,
  sourcePath: string,
  sections: Iterable<PreviewSection>,
): ClippingSelection {
  const available = [...sections];
  try {
    return collectMappedPreviewClipping(root, snapshot, sourcePath, available);
  } catch (error) {
    if (error instanceof Error && /stale|provenance|uniquely|continuous/u.test(error.message))
      throw error;
    const selection = root.ownerDocument.getSelection();
    if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) throw error;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) throw error;
    const excluded =
      '.arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar, .internal-embed, button, input';
    const fragment = range.cloneContents();
    if (fragment.querySelector(excluded)) throw error;
    const parent = (node: Node) => (node.nodeType === 1 ? (node as Element) : node.parentElement);
    if (
      parent(range.startContainer)?.closest(excluded) ||
      parent(range.endContainer)?.closest(excluded)
    )
      throw error;
    const owners = available.filter(
      ({ element, context }) =>
        element.isConnected &&
        root.contains(element) &&
        range.intersectsNode(element) &&
        context.sourcePath === sourcePath &&
        context.getSectionInfo(element)?.text === snapshot,
    );
    if (
      !owners.length ||
      new Set(owners.map(({ context }) => context.docId)).size !== 1 ||
      available.some(
        ({ element, context }) =>
          element.isConnected &&
          root.contains(element) &&
          range.intersectsNode(element) &&
          (context.sourcePath !== sourcePath || context.getSectionInfo(element)?.text !== snapshot),
      )
    )
      throw error;
    // Rendered prose without a matching source projection may be generated content.
    if (
      fragment.querySelector('p') ||
      (parent(range.startContainer)?.closest('p') && parent(range.endContainer)?.closest('p'))
    )
      throw error;
    return plainClipping(snapshot, selection.toString());
  }
}
