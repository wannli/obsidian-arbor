import type { Plugin, TFile } from 'obsidian';
import { keepClipping } from './clipping.ts';
import { clippingFileclass } from './fileclass.ts';
import { createClippingStore } from './store.ts';
import { transcriptClipping } from './transcript-selection.ts';
import { clippingTimeLink } from './highlights/derive.ts';
import { tryFrontmatterProperties } from '../platform/note/frontmatter.ts';
import { youtubeFromProperties } from '../platform/youtube.ts';

/** Watch supplies exact projection offsets; all durable capture uses the existing writer. */
export function createTranscriptCapture(
  plugin: Plugin,
  getFileclass: () => unknown,
  clippingClass: () => string,
  articleClass: () => string,
  retain: (file: TFile) => Promise<void>,
  signal: AbortSignal,
) {
  const attempts = new WeakMap<TFile, Set<string>>();
  let busy = false;
  return async (
    source: TFile,
    snapshot: string,
    parts: { index: number; from: number; to: number }[],
    timeLink?: { label: string; url: string },
  ): Promise<{ snapshot: string; message: string }> => {
    if (busy) throw new Error('A clipping is already being saved.');
    const selection = transcriptClipping(snapshot, parts);
    const key = `${selection.paragraphFrom}:${selection.markdown}:${timeLink?.url ?? ''}`;
    const attempted = attempts.get(source) ?? new Set<string>();
    if (attempted.has(key))
      throw new Error(
        'This capture was already attempted. Inspect the saved clipping before trying again.',
      );
    busy = true;
    try {
      const name = clippingClass().trim();
      const role = articleClass().trim();
      const path = source.path;
      const provider = await clippingFileclass(plugin.app, getFileclass, name, signal);
      const check = () => {
        provider.check();
        if (
          signal.aborted ||
          clippingClass().trim() !== name ||
          articleClass().trim() !== role ||
          source.path !== path ||
          plugin.app.vault.getAbstractFileByPath(path) !== source
        )
          throw new Error('Clipping source or configuration changed.');
      };
      check();
      if ((await plugin.app.vault.read(source)) !== snapshot)
        throw new Error('The saved transcript changed. Reload the source and select again.');
      const store = createClippingStore(plugin, source, provider, check, articleClass, retain);
      let context: { footer: string } | undefined;
      if (timeLink) {
        const link = clippingTimeLink(timeLink.label, timeLink.url);
        const destination = youtubeFromProperties(tryFrontmatterProperties(snapshot) ?? {});
        if (!link || destination?.kind !== 'video' || destination.videoId !== link.videoId)
          throw new Error('The video-time link does not match the saved source.');
        context = { footer: `[${timeLink.label}](${timeLink.url})` };
      }
      attempted.add(key);
      attempts.set(source, attempted);
      const result = await keepClipping(
        selection,
        { property: provider.bindingProperty, className: name },
        store,
        () => `arbor-${crypto.randomUUID().replace(/-/gu, '').slice(0, 12)}`,
        context,
      );
      if (result.outcome !== 'complete')
        throw new Error(
          `Clipping ${result.outcome}${result.file ? ` — ${result.file.path}` : ''}. ${result.message ?? 'Any successful writes were kept. Inspect the clipping before trying again.'}`,
        );
      check();
      return {
        snapshot: await plugin.app.vault.read(source),
        message: `Clipping saved — ${result.file!.path}`,
      };
    } finally {
      busy = false;
    }
  };
}
