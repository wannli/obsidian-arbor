import { notify } from '../platform/notice.ts';
import { errorMessage } from '../platform/async.ts';
import type { App, Plugin } from 'obsidian';
import type { FeedHost, FeedExtractionReport } from './host.ts';
import { AddFeedModal, FeedResults } from './modals.ts';

export class FeedCommands {
  constructor(
    private readonly app: App,
    private readonly feeds: FeedHost,
    private readonly signal?: AbortSignal,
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
    if (this.signal?.aborted) return;
    const notice = notify('Refreshing feeds…', 0);
    const hide = () => notice.hide();
    this.signal?.addEventListener('abort', hide, { once: true });
    try {
      const report = await this.feeds.refresh(undefined, (imported) => {
        if (!this.signal?.aborted)
          notice.setMessage(`Arbor: Refreshing feeds · ${imported} new articles available.`);
      });
      if (this.signal?.aborted) return;
      notify(
        `${report.interrupted ? 'Refresh interrupted' : 'Refresh complete'}: ${report.imported} imported, ${report.existing} existing, ${report.suppressed} suppressed.` +
          (report.interrupted ? ` ${report.interrupted} Remaining entries were not checked.` : ''),
      );
      if (report.conflicts.length || report.failures.length)
        new FeedResults(this.app, report.conflicts, report.failures).open();
      if (report.imported) void this.reportExtraction(report.imported, report.extraction);
    } catch (error) {
      if (!this.signal?.aborted) notify(errorMessage(error));
    } finally {
      this.signal?.removeEventListener('abort', hide);
      hide();
    }
  }

  private async reportExtraction(
    count: number,
    result: Promise<FeedExtractionReport>,
  ): Promise<void> {
    const notice = notify(`Preparing full text for ${count} articles. You can read now.`, 4000);
    const hide = () => notice.hide();
    this.signal?.addEventListener('abort', hide, { once: true });
    try {
      const report = await result;
      if (this.signal?.aborted) return;
      notify(
        `${report.extracted} full texts ready, ${report.deferred} deferred, ${report.failures.length} unavailable, ${report.skipped.length} skipped. Existing text was kept where full text was not saved.`,
      );
      // Background preparation must not interrupt reading with an automatic modal.
    } catch (error) {
      if (!this.signal?.aborted) notify(`Full-text preparation stopped: ${errorMessage(error)}`);
    } finally {
      this.signal?.removeEventListener('abort', hide);
      hide();
    }
  }
}
