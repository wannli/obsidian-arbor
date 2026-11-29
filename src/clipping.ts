import { stringify } from 'yaml';
import { clippingParagraphs, normalizeSelectionText } from './clipping-selection.ts';
import type { ClippingSelection } from './clipping-selection.ts';

export interface ClippingFile { path: string }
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
export type ClippingResult<F> = { outcome: 'complete' | 'incomplete' | 'uncertain'; file?: F; sourceAnchored: boolean; message?: string };

export function clippingName(text: string): string {
  const name = normalizeSelectionText(text).split(' ').slice(0, 8).join(' ')
    .replace(/[\\/:*?"<>|\[\]#^\p{Cc}]/gu, '').replace(/^[. ]+|[. ]+$/gu, '').slice(0, 80).replace(/[. ]+$/u, '') || 'Clipping';
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name) ? `Clipping ${name}` : name;
}

/** Shared create-only operation. Writes are never rolled back or blindly retried after uncertainty. */
export async function keepClipping<F extends ClippingFile>(selection: ClippingSelection,
  binding: { property: string; className: string }, store: ClippingStore<F>,
  newBlockId: () => string): Promise<ClippingResult<F>> {
  let sourceAnchored = false;
  let file: F | undefined;
  let writeStarted = false;
  try {
    store.check();
    if (!binding.property || binding.property === 'origin' || ['__proto__', 'constructor', 'prototype'].includes(binding.property)
      || !binding.className.trim()) throw new Error('Invalid clipping Fileclass binding.');
    const paragraph = clippingParagraphs(selection.snapshot).find(p => p.from === selection.paragraphFrom && p.to === selection.paragraphTo);
    if (!paragraph || !selection.text.trim() || !selection.markdown.trim()) throw new Error('The selection is not a supported source paragraph.');
    const id = paragraph.id ?? newBlockId();
    if (!/^[a-zA-Z0-9-]+$/u.test(id)) throw new Error('Invalid source block ID.');
    if (Array.from(selection.snapshot.matchAll(new RegExp(`\\^${id}(?=\\s|$)`, 'gu'))).length !== (paragraph.id ? 1 : 0))
      throw new Error('The source paragraph ID is duplicated. Nothing was saved.');
    const anchored = paragraph.id ? selection.snapshot : selection.snapshot.slice(0, paragraph.to)
      + ` ^${id}` + selection.snapshot.slice(paragraph.to);
    store.check();
    writeStarted = true;
    await store.processSource(current => {
      store.check();
      if (current !== selection.snapshot) throw new Error('The source changed. Select the passage again.');
      return anchored;
    });
    sourceAnchored = true;
    if (await store.read(store.source) !== anchored) throw new Error('Source anchor readback differs.');
    store.check();
    await store.retainSource();
    store.check();
    const base = clippingName(selection.text);
    let path = store.destinationPath(base);
    for (let suffix = 2; store.occupied(path); suffix++) {
      if (suffix > 1000) throw new Error('Too many occupied clipping filenames.');
      path = store.destinationPath(`${base} ${suffix}`);
    }
    const origin = store.origin(id, path);
    const initial = `---\n${stringify({ [binding.property]: binding.className, origin })}---\n\n${selection.markdown.split(/\r?\n/u).map(line => `> ${line}`).join('\n')}\n`;
    store.check();
    file = await store.create(path, initial);
    store.check();
    if (await store.read(file) !== initial) throw new Error('Clipping readback differs; the saved file was kept.');
    await store.verify(file);
    store.check();
    const complete = await store.complete(file);
    store.check();
    await store.verify(file);
    store.check();
    return { outcome: complete ? 'complete' : 'incomplete', file, sourceAnchored };
  } catch (error) {
    if (!writeStarted) throw error;
    return { outcome: 'uncertain', file, sourceAnchored,
      message: `${error instanceof Error ? error.message : String(error)} Any successful source or destination writes were kept. Inspect them before capturing again.` };
  }
}
