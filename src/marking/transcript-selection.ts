import { clippingParagraphs, previewClippingPassage, projectClippingText } from './selection.ts';

/** A transient projection of parser-proven source paragraphs, never a second transcript copy. */
export function transcriptParagraphs(snapshot: string) {
  return clippingParagraphs(snapshot).flatMap((paragraph) => {
    try {
      const text = projectClippingText(paragraph.content).text;
      if (!text.trim()) return [];
      return [
        {
          text,
          lineStart: snapshot.slice(0, paragraph.from).split('\n').length - 1,
          lineEnd: snapshot.slice(0, paragraph.to).split('\n').length - 1,
        },
      ];
    } catch {
      // Media/unsupported inline blocks are not transcript text. Their original
      // source remains untouched; continuity checks still reject clipping across them.
      return [];
    }
  });
}

export function transcriptClipping(
  snapshot: string,
  selected: { index: number; from: number; to: number }[],
) {
  const paragraphs = transcriptParagraphs(snapshot);
  if (
    !selected.length ||
    selected.some(
      (part, index) =>
        !Number.isInteger(part.index) ||
        !paragraphs[part.index] ||
        (index > 0 && part.index !== selected[index - 1]!.index + 1),
    )
  )
    throw new Error('Select one continuous passage in the saved transcript.');
  return previewClippingPassage(
    snapshot,
    selected.map((part) => ({
      ...paragraphs[part.index]!,
      from: part.from,
      to: part.to,
      rendered: paragraphs[part.index]!.text,
    })),
  );
}
