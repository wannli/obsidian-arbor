import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import type { App, TFile } from 'obsidian';
import type { ReadingQueues } from './states.ts';

/** Keeping a clipping promotes Stream articles only after the state writer confirms it. */
export async function retainClippedArticle(
  app: App,
  queues: ReadingQueues<TFile>,
  file: TFile,
): Promise<void> {
  const properties = frontmatterProperties(await app.vault.read(file));
  if (properties?.reading !== 'stream') return;
  const result = await queues.move(file.path, 'later');
  if (result.outcome !== 'saved')
    throw new Error(`Stream retention was not confirmed: ${result.message}`);
}
