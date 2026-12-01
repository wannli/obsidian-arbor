import { TFile } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import { fileclassMembership, pinFileclass } from '../platform/fileclass.ts';
import { assertContentSize } from '../platform/limits.ts';
import { frontmatterProperties, splitFrontmatter } from '../platform/note/frontmatter.ts';
import { guardedNoteStore } from '../platform/note/guarded-store.ts';
import { resolveUniqueNoteLink } from '../platform/note/links.ts';
import { feedUrl } from './parser.ts';
import { RetentionReferences } from './references.ts';
import { rememberDeletedUrl, retainedArticle } from './retention.ts';

export type ArticleDeletionResult =
  | { outcome: 'deleted'; path: string }
  | { outcome: 'protected'; path: string; newState: 'done'; message: string }
  | { outcome: 'blocked'; path: string; message: string };

export interface ArticleDeletionOptions {
  isBusy(file: TFile): boolean;
  /** Composed state action: only a verified saved Done transition returns true. */
  moveToDone(file: TFile): Promise<boolean>;
}

/** Feeds owns deletion policy and suppression; the host serializes this with refresh/import. */
export class ArticleDeletion {
  private readonly references: RetentionReferences;
  constructor(
    private readonly app: App,
    private readonly getPlugin: () => unknown,
    private readonly articleClass: () => string,
    private readonly signal: AbortSignal,
    private readonly options: ArticleDeletionOptions,
  ) {
    this.references = new RetentionReferences(app, signal);
  }

  register(plugin: Pick<Plugin, 'registerEvent'>): void {
    this.references.register(plugin);
  }

  async delete(
    path: string,
    prepareTrash?: () => Promise<() => void>,
  ): Promise<ArticleDeletionResult> {
    let suppressionAttempted = false,
      trashDispatched = false;
    try {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile) || file.extension !== 'md')
        throw new Error('The article no longer exists.');
      const session = pinFileclass(this.getPlugin, ['explain'], this.signal);
      const name = this.articleClass().trim();
      const check = () => {
        session.check();
        if (this.signal.aborted || this.articleClass().trim() !== name)
          throw new Error('Arbor stopped or article configuration changed.');
        if (file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file)
          throw new Error('The article was renamed, deleted or replaced.');
        if (this.options.isBusy(file)) throw new Error('Wait for article extraction to finish.');
      };
      const source = guardedNoteStore(this.app, file, { check, editorPolicy: 'forbid' });
      const original = await source.read();
      assertContentSize(original, 'The article is too large to inspect safely.');
      const properties = frontmatterProperties(original);
      const body = splitFrontmatter(original).body;
      const member = async (target: TFile, className: string) => {
        const targetPath = target.path;
        const explanation = await session.read(() => session.api.explain(targetPath));
        check();
        if (
          target.path !== targetPath ||
          this.app.vault.getAbstractFileByPath(targetPath) !== target ||
          fileclassMembership(explanation, className) !== 'member'
        )
          throw new Error(
            `Fileclass cannot confirm ${className} membership. The article was kept.`,
          );
      };
      const unchanged = async () => {
        check();
        if ((await source.read()) !== original)
          throw new Error('The article changed during deletion.');
        check();
        let views = 0;
        this.app.workspace.iterateAllLeaves((leaf) => {
          const view = leaf.view as typeof leaf.view & {
            file?: TFile;
            getMode?: () => string;
            getViewData?: () => string;
          };
          if (view.getViewType() !== 'markdown' || view.file !== file) return;
          views++;
          // In preview the inactive source editor can legitimately retain pre-metadata
          // bytes. The public TextFileView data accessor is the current save buffer.
          if (view.getMode?.() !== 'preview' || view.getViewData?.() !== original)
            throw new Error('Close article editors or save their changes before using Trash.');
        });
        if (views > 1) throw new Error('Close additional article panes before using Trash.');
      };
      await member(file, name);
      const retain = async (reason: string): Promise<ArticleDeletionResult> => {
        await unchanged();
        if (!(await this.options.moveToDone(file)))
          throw new Error('The article was retained, but its Done state could not be confirmed.');
        check();
        const saved = frontmatterProperties(await source.read());
        if (saved.reading !== 'done')
          throw new Error('The article was retained, but its Done state could not be confirmed.');
        return {
          outcome: 'protected',
          path,
          newState: 'done',
          message: `${reason} Kept the article and moved it to Done.`,
        };
      };
      if (retainedArticle(body, properties, session.bindingProperty))
        return await retain('This article has retained annotations or vault links.');
      const proof = await this.references.inspect(file);
      proof.check();
      if (proof.referenced)
        return await retain('Retained notes link to this article as their origin.');
      if (!proof.complete)
        throw new Error(
          `Could not completely verify retained origins. The article was kept. ${proof.problems.join('; ')}. Let indexing settle or inspect these notes before retrying.`,
        );
      await unchanged();
      proof.check();
      let referenceCheck = proof.check;
      if (properties.feed !== undefined) {
        const subscription = resolveUniqueNoteLink(this.app, properties.feed, path);
        if (!subscription || subscription === file)
          throw new Error('The feed link is missing, invalid or ambiguous. The article was kept.');
        const subscriptionPath = subscription.path;
        if (typeof properties.url !== 'string')
          throw new Error('The feed article has no valid URL.');
        const url = feedUrl(properties.url);
        await member(subscription, 'feed');
        const subscriptionCheck = () => {
          check();
          if (
            resolveUniqueNoteLink(this.app, properties.feed, path) !== subscription ||
            subscription.path !== subscriptionPath
          )
            throw new Error('Subscription identity changed. The article was kept.');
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
        await unchanged();
        proof.check();
        subscriptionCheck();
        if (replacement !== before) {
          suppressionAttempted = true;
          if (!(await store.replaceIfUnchanged(before, replacement)))
            throw new Error('The subscription changed before suppression could be saved.');
        }
        if ((await store.read()) !== replacement)
          throw new Error('The subscription suppression write could not be verified.');
        referenceCheck = proof.afterSuppression(subscription);
        await member(subscription, 'feed');
        subscriptionCheck();
      }
      await member(file, name);
      await unchanged();
      referenceCheck();
      // Native FileView tabs otherwise close themselves on vault deletion. The UI may
      // stage its same active leaf as EmptyView, but cannot waive any data guard.
      const viewCheck = await prepareTrash?.();
      await unchanged();
      referenceCheck();
      check();
      viewCheck?.();
      // Explicit vault-local trash is recoverable, independent of a permanent-delete preference.
      // No await between final local validation and native dispatch; no cross-device CAS is claimed.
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
