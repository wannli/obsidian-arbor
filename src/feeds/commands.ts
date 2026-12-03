import { notify } from '../platform/notice.ts';
import { errorMessage } from '../platform/async.ts';
import type { App, Plugin } from 'obsidian';
import type { FeedHost } from './host.ts';
import { AddFeedModal, FeedResults } from './modals.ts';

export class FeedCommands {
  constructor(
    private readonly app: App,
    private readonly feeds: FeedHost,
  ) {}

  register(plugin: Plugin): void {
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
        `${report.imported} imported, ${report.extracted} extracted, ${report.deferred} deferred, ${report.existing} existing, ${report.suppressed} suppressed, ${report.conflicts.length} not imported due to URL conflicts, ${report.failures.length} failures.`,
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
