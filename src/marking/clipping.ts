import { createFrontmatter, reservedProperty } from '../platform/note/frontmatter.ts';
import { freeNotePath, sanitizeNoteName } from '../platform/note/filenames.ts';
import { errorMessage } from '../platform/async.ts';
import { clippingParagraphs, normalizeSelectionText } from './selection.ts';
import type { ClippingSelection } from './selection.ts';

export interface ClippingFile {
  path: string;
}
export interface ClippingStore<F extends ClippingFile> {
  check(): void;
  source: F;
  read(file: F): Promise<string>;
  processSource(update: (current: string) => string): Promise<void>;
  origin(blockId: string, destinationPath: string): string;
  /** Preserve the legacy Stream → Later annotation retention effect before destination creation. */
  retainSource(): Promise<void>;
  destinationPath(name: string): string;
  occupied(path: string): boolean;
  create(path: string, markdown: string): Promise<F>;
  verify(file: F): Promise<void>;
  complete(file: F): Promise<boolean>;
}
export type ClippingResult<F> = {
  outcome: 'complete' | 'incomplete' | 'uncertain';
  file?: F;
  sourceAnchored: boolean;
  message?: string;
};

export function clippingName(text: string): string {
  return sanitizeNoteName(normalizeSelectionText(text).split(' ').slice(0, 8).join(' '), {
    maxLength: 80,
    fallback: 'Clipping',
    replacement: '',
    forbidden: /[\\/:*?"<>|\[\]#^\p{Cc}]/gu,
  });
}

/**
 * Shared create-only operation. Writes are never rolled back or blindly retried after uncertainty.
 * Caller-validated context stays outside the source quotation in the same initial create.
 */
export async function keepClipping<F extends ClippingFile>(
  selection: ClippingSelection,
  binding: { property: string; className: string },
  store: ClippingStore<F>,
  newBlockId: () => string,
  context?: { footer: string },
): Promise<ClippingResult<F>> {
  let sourceAnchored = false;
  let file: F | undefined;
  let writeStarted = false;
  try {
    store.check();
    if (
      !binding.property ||
      binding.property === 'origin' ||
      reservedProperty(binding.property) ||
      !binding.className.trim()
    )
      throw new Error('Invalid clipping Fileclass binding.');
    const paragraph = selection.articleOnly
      ? undefined
      : clippingParagraphs(selection.snapshot).find(
          (p) => p.from === selection.paragraphFrom && p.to === selection.paragraphTo,
        );
    if (
      (!paragraph && !selection.articleOnly) ||
      !selection.text.trim() ||
      !selection.markdown.trim()
    )
      throw new Error('The selection is not a supported source paragraph.');
    const id = paragraph ? (paragraph.id ?? newBlockId()) : '';
    if (id && !/^[a-zA-Z0-9-]+$/u.test(id)) throw new Error('Invalid source block ID.');
    if (
      id &&
      Array.from(selection.snapshot.matchAll(new RegExp(`\\^${id}(?=\\s|$)`, 'gu'))).length !==
        (paragraph?.id ? 1 : 0)
    )
      throw new Error('The source paragraph ID is duplicated. Nothing was saved.');
    const newline = selection.snapshot.includes('\r\n') ? '\r\n' : '\n';
    const anchorTo = paragraph?.quoteTo ?? paragraph?.to ?? 0;
    const anchored =
      !paragraph || paragraph.id
        ? selection.snapshot
        : selection.snapshot.slice(0, anchorTo) +
          (paragraph.quoted ? `${newline}${newline}^${id}` : ` ^${id}`) +
          selection.snapshot.slice(anchorTo);
    store.check();
    writeStarted = true;
    if (!selection.articleOnly)
      await store.processSource((current) => {
        store.check();
        if (current !== selection.snapshot)
          throw new Error('The source changed. Select the passage again.');
        return anchored;
      });
    sourceAnchored = !selection.articleOnly;
    if ((await store.read(store.source)) !== anchored)
      throw new Error('Source anchor readback differs.');
    store.check();
    await store.retainSource();
    store.check();
    const base = clippingName(selection.text);
    const path = freeNotePath(
      base,
      (name) => store.destinationPath(name),
      (path) => store.occupied(path),
    );
    const origin = store.origin(id, path);
    const initial = `${createFrontmatter({ [binding.property]: binding.className, origin })}\n${selection.markdown
      .split(/\r?\n/u)
      .map((line) => `> ${line}`)
      .join('\n')}\n${context?.footer ? `\n${context.footer.trim()}\n` : ''}`;
    store.check();
    file = await store.create(path, initial);
    store.check();
    if ((await store.read(file)) !== initial)
      throw new Error('Clipping readback differs; the saved file was kept.');
    await store.verify(file);
    store.check();
    const complete = await store.complete(file);
    store.check();
    await store.verify(file);
    store.check();
    return { outcome: complete ? 'complete' : 'incomplete', file, sourceAnchored };
  } catch (error) {
    if (!writeStarted) throw error;
    return {
      outcome: 'uncertain',
      file,
      sourceAnchored,
      message: `${errorMessage(error)} Any successful source or destination writes were kept. Inspect them before capturing again.`,
    };
  }
}
