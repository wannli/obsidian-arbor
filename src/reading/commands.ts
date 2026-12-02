import { notify } from '../platform/notice.ts';
import { MarkdownView } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import type { App, Plugin, TFile } from 'obsidian';
import { isArticle } from './article.ts';
import type { ReadingPosition } from './position.ts';
import type { ReadingPositionView } from './position-view.ts';
import type { ReadingRouter } from './router.ts';

export class ReadingCommands {
  constructor(
    private readonly app: App,
    private readonly getFileclass: () => unknown,
    private readonly articleClass: () => string,
    private readonly signal: AbortSignal,
    private readonly position: ReadingPosition<TFile>,
    private readonly positionView: Pick<ReadingPositionView, 'flush'>,
    private readonly router: ReadingRouter,
    private readonly openList: (queue?: string) => Promise<void>,
  ) {}

  register(plugin: Plugin): void {
    // Keep the existing command ID for assigned hotkeys; match Reader's direct-entry ID too.
    for (const [id, name] of [
      ['return-to-dog-ear', 'Return to dog-ear'],
      ['open-dog-ear', 'Open dog-eared article'],
    ])
      plugin.addCommand({ id, name, callback: () => this.returnToDogEar() });
    plugin.registerObsidianProtocolHandler('arbor', (params) => {
      if (params.vault && params.vault !== this.app.vault.getName()) return;
      if (params.view === 'dog-ear') void this.returnToDogEar();
      else if (params.view === 'list')
        void this.openList(params.queue).catch((error) => notify(errorMessage(error)));
    });
    plugin.addCommand({
      id: 'open-as-markdown',
      name: 'Open article as Markdown source',
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (
          !view?.file ||
          view.getMode() !== 'preview' ||
          !this.router.hasSeen(view.leaf, view.file)
        )
          return false;
        if (!checking) void this.router.openAsMarkdown(view);
        return true;
      },
    });
  }

  async returnToDogEar(): Promise<void> {
    try {
      this.positionView.flush();
      const target = await this.position.target();
      if (this.signal.aborted) return;
      if (target.outcome === 'ambiguous') {
        notify(
          `Multiple dog-eared articles; choose one to open explicitly: ${target.paths.join(', ')}`,
          10000,
        );
        return;
      }
      if (target.outcome === 'empty') {
        notify('No dog-eared article or Inbox article found.');
        return;
      }
      const file = this.app.vault.getFileByPath(target.path);
      if (!file || !(await isArticle(this.getFileclass, file.path, this.articleClass())))
        throw new Error('The return article is no longer available.');
      if (!this.signal.aborted) await this.app.workspace.getLeaf(false).openFile(file);
    } catch (error) {
      if (!this.signal.aborted) notify(`${errorMessage(error)}`);
    }
  }
}

/** Position sessions report their own write failures. Wait for them, but do not let a
 * historical rejected tail (for example a deleted article) strand future queue entry.
 */
export async function flushPositionBeforeNavigation(
  view: Pick<ReadingPositionView, 'flush'>,
  position: Pick<ReadingPosition<TFile>, 'drain'>,
): Promise<void> {
  view.flush();
  await position.drain().catch(() => {});
}

/** Stop capturing first; let already-captured writes settle before stopping the writer.
 * Obsidian does not await unload, so process termination can interrupt this best effort.
 */
export function drainPositionBeforeStop(
  view: Pick<ReadingPositionView, 'dispose'>,
  position: Pick<ReadingPosition<TFile>, 'drain'>,
  lifetime: AbortController,
): void {
  view.dispose();
  void position
    .drain()
    .catch(() => {})
    .finally(() => lifetime.abort());
}
