import { notify } from '../platform/notice.ts';
import { errorMessage } from '../platform/async.ts';
import type { App, Plugin } from 'obsidian';
import type { FeedHost } from './host.ts';
import { AddFeedModal, FeedResults } from './modals.ts';

export class FeedCommands {
  private auditTimer?: ReturnType<typeof setTimeout>;
  private auditGeneration = 0;
  private duplicateSignature = '';
  constructor(
    private readonly app: App,
    private readonly feeds: FeedHost,
  ) {}

  register(plugin: Plugin): void {
    const schedule = () => {
      const generation = ++this.auditGeneration;
      clearTimeout(this.auditTimer);
      this.auditTimer = setTimeout(() => {
        void this.auditDuplicates(generation);
      }, 500);
    };
    plugin.register(() => {
      ++this.auditGeneration;
      clearTimeout(this.auditTimer);
    });
    plugin.registerEvent(this.app.metadataCache.on('changed', schedule));
    plugin.registerEvent(this.app.metadataCache.on('resolved', schedule));
    plugin.registerEvent(this.app.vault.on('create', schedule));
    plugin.registerEvent(this.app.vault.on('rename', schedule));
    plugin.registerEvent(this.app.vault.on('delete', schedule));
    plugin.registerEvent(this.app.workspace.on('fileclass:indexed' as 'layout-change', schedule));
    this.app.workspace.onLayoutReady(schedule);
    plugin.addCommand({
      id: 'review-duplicate-articles',
      name: 'Review duplicate articles',
      callback: () => {
        void this.reviewDuplicates();
      },
    });
    plugin.addCommand({
      id: 'add-feed',
      name: 'Add feed subscription',
      callback: () => this.addFeedDialog(),
    });
    plugin.addCommand({
      id: 'refresh-feeds',
      name: 'Refresh feeds',
      callback: () => {
        void this.refreshFeeds();
      },
    });
  }

  private async auditDuplicates(generation: number): Promise<void> {
    try {
      const groups = await this.feeds.findDuplicates();
      if (generation !== this.auditGeneration) return;
      const signature = JSON.stringify(groups);
      if (groups.length && signature !== this.duplicateSignature)
        notify(
          `${groups.length} duplicated article URLs detected. Further imports of these URLs are blocked. Run “Arbor: Review duplicate articles” to inspect paths. No notes were changed.`,
          12000,
        );
      this.duplicateSignature = signature;
    } catch {
      /* Index/Sync changes are retried by the next event; never claim a clean audit. */
    }
  }
  private async reviewDuplicates(): Promise<void> {
    try {
      const groups = await this.feeds.findDuplicates();
      if (!groups.length) {
        notify('No duplicate article URLs detected.');
        return;
      }
      new FeedResults(
        this.app,
        groups.map((group) => `${group.url}\n${group.paths.join('\n')}`),
        [],
      ).open();
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  addFeedDialog(): void {
    new AddFeedModal(this.app, this.feeds).open();
  }
  async refreshFeeds(): Promise<void> {
    const notice = notify('refreshing feeds…', 0);
    try {
      const report = await this.feeds.refresh();
      notify(
        `${report.imported} imported, ${report.extracted} extracted, ${report.deferred} deferred, ${report.existing} existing, ${report.suppressed} suppressed, ${report.conflicts.length} conflicts, ${report.failures.length} failures.`,
      );
      if (report.conflicts.length || report.failures.length)
        new FeedResults(this.app, report.conflicts, report.failures).open();
    } catch (error) {
      notify(`${errorMessage(error)}`);
    } finally {
      notice.hide();
    }
  }
}
