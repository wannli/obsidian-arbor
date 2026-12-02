import { TFile } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import { assertContentSize } from '../platform/limits.ts';
import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { resolveUniqueNoteLink } from '../platform/note/links.ts';
import { feedUrl } from './parser.ts';
import { rememberDeletedUrl } from './retention.ts';

export type ArticleDeletionResult =
  | { outcome: 'deleted'; path: string }
  | { outcome: 'protected'; path: string; newState: 'done'; message: string }
  | { outcome: 'blocked'; path: string; message: string };

export interface ArticleDeletionOptions {
  isBusy(file: TFile): boolean;
  moveToDone(file: TFile): Promise<boolean>;
}

/** Trash articles regardless of annotations, links or other open panes.
 * Feed suppression remains mandatory so a refresh does not recreate a deleted article.
 */
export class ArticleDeletion {
  constructor(
    private readonly app: App,
    _getPlugin: () => unknown,
    _articleClass: () => string,
    private readonly signal: AbortSignal,
    _options: ArticleDeletionOptions,
  ) {}

  register(_plugin: Pick<Plugin, 'registerEvent'>): void {}

  async delete(
    path: string,
    prepareTrash?: () => Promise<() => void>,
  ): Promise<ArticleDeletionResult> {
    let suppressionAttempted = false;
    let trashDispatched = false;
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile) || file.extension !== 'md')
        throw new Error('The article no longer exists.');
      const check = () => {
        if (this.signal.aborted) throw new Error('Arbor stopped.');
        if (file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file)
          throw new Error('The article was renamed, deleted or replaced.');
      };
      const original = await this.app.vault.read(file);
      check();
      assertContentSize(original, 'The article is too large to inspect safely.');
      const properties = frontmatterProperties(original);
      if (properties.feed !== undefined) {
        const subscription = resolveUniqueNoteLink(this.app, properties.feed, path);
        if (!subscription || subscription === file)
          throw new Error('The feed link is missing, invalid or ambiguous.');
        const subscriptionPath = subscription.path;
        if (typeof properties.url !== 'string')
          throw new Error('The feed article has no valid URL.');
        const url = feedUrl(properties.url);
        const subscriptionCheck = () => {
          check();
          if (
            resolveUniqueNoteLink(this.app, properties.feed, path) !== subscription ||
            subscription.path !== subscriptionPath
          )
            throw new Error('Subscription identity changed.');
        };
        const store = guardedNoteStore(this.app, subscription, {
          check: subscriptionCheck,
          editorPolicy: 'forbid',
        });
        const before = await store.read();
        assertContentSize(before, 'The subscription is too large to update safely.');
        const subscriptionUrl = frontmatterProperties(before).url;
        if (typeof subscriptionUrl !== 'string')
          throw new Error('The subscription has no valid URL.');
        feedUrl(subscriptionUrl);
        const replacement = rememberDeletedUrl(before, url);
        subscriptionCheck();
        if (replacement !== before) {
          suppressionAttempted = true;
          if (!(await store.replaceIfUnchanged(before, replacement)))
            throw new Error('The subscription changed before suppression could be saved.');
        }
        if ((await store.read()) !== replacement)
          throw new Error('The subscription suppression write could not be verified.');
        subscriptionCheck();
      }
      check();
      // Stage the active leaf before native trash closes its file tab.
      const viewCheck = await prepareTrash?.();
      check();
      viewCheck?.();
      trashDispatched = true;
      await this.app.vault.trash(file, false);
      if (this.app.vault.getAbstractFileByPath(path) === file)
        throw new Error('The native trash operation did not remove the article.');
      return { outcome: 'deleted', path };
    } catch (error) {
      const warning = trashDispatched
        ? ' Deletion was not confirmed; inspect Trash and the note before retrying. No retry was performed.'
        : suppressionAttempted
          ? ' Feed suppression may already be saved; inspect the subscription before retrying. The article was not sent to Trash.'
          : '';
      return { outcome: 'blocked', path, message: errorMessage(error) + warning };
    }
  }
}
