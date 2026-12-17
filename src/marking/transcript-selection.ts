import { transcriptPresentation } from '../platform/transcript.ts';
import {
  clippingParagraphs,
  joinClippingParagraphs,
  previewClipping,
  projectClippingText,
} from './selection.ts';

/** Retain the full parser-proven projection privately for exact visible-to-source mapping. */
function transcriptProjections(snapshot: string) {
  return clippingParagraphs(snapshot).flatMap((paragraph) => {
    // Transcript presentation remains ordinary prose; Markdown quote capture is native-view only.
    if (paragraph.quoted) return [];
    try {
      const rendered = projectClippingText(paragraph.content).text;
      const presentation = transcriptPresentation(rendered);
      if (!presentation.text.trim()) return [];
      return [
        {
          ...presentation,
          rendered,
          lineStart: snapshot.slice(0, paragraph.from).split('\n').length - 1,
          lineEnd: snapshot.slice(0, paragraph.to).split('\n').length - 1,
        },
      ];
    } catch {
      // Unsupported inline/media blocks remain in the source. Joining across them still fails.
      return [];
    }
  });
}

/** Visible prose with timing metadata, indexed in the same filtered universe used by capture. */
export function transcriptParagraphs(snapshot: string) {
  return transcriptProjections(snapshot).map(({ text, seconds, lineStart, lineEnd }) => ({
    text,
    seconds,
    lineStart,
    lineEnd,
  }));
}

export function transcriptClipping(
  snapshot: string,
  selected: { index: number; from: number; to: number }[],
) {
  const paragraphs = transcriptProjections(snapshot);
  if (!selected.length) throw new Error('Select one continuous passage in the saved transcript.');
  for (const [at, part] of selected.entries()) {
    const paragraph = paragraphs[part.index];
    if (
      !Number.isInteger(part.index) ||
      !paragraph ||
      (at > 0 && part.index !== selected[at - 1]!.index + 1) ||
      !Number.isInteger(part.from) ||
      !Number.isInteger(part.to) ||
      part.from < 0 ||
      part.to > paragraph.text.length ||
      part.to <= part.from ||
      !paragraph.text.slice(part.from, part.to).trim()
    )
      throw new Error('Select one continuous passage in the saved transcript.');
    // Hidden metadata is not an omitted part of visible prose. All *visible* intermediate words
    // must still be selected; the ordinary source-paragraph join below proves actual adjacency.
    if (
      (at > 0 && paragraph.text.slice(0, part.from).trim()) ||
      (at < selected.length - 1 && paragraph.text.slice(part.to).trim())
    )
      throw new Error('Select one continuous passage in the saved transcript.');
  }
  return joinClippingParagraphs(
    selected.map((part) => {
      const paragraph = paragraphs[part.index]!;
      return previewClipping(
        snapshot,
        paragraph.lineStart,
        paragraph.lineEnd,
        paragraph.rendered,
        part.from + paragraph.prefixLength,
        part.to + paragraph.prefixLength,
      );
    }),
  );
}
