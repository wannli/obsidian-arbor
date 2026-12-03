import { notify } from '../platform/notice.ts';
import { Modal, Setting } from 'obsidian';
import { errorMessage } from '../platform/async.ts';
import type { App } from 'obsidian';
import type { FeedHost } from './host.ts';

export class AddFeedModal extends Modal {
  private url = '';
  private busy = false;
  constructor(
    app: App,
    private readonly feeds: FeedHost,
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle('Add feed');
    new Setting(this.contentEl).setName('RSS or Atom URL').addText((text) =>
      text.setPlaceholder('https://example.org/feed.xml').onChange((url) => {
        this.url = url;
      }),
    );
    new Setting(this.contentEl).addButton((button) =>
      button
        .setButtonText('Save subscription')
        .setCta()
        .onClick(async () => {
          if (this.busy) return;
          this.busy = true;
          button.setDisabled(true);
          try {
            const result = await this.feeds.add(this.url);
            notify(`${result.created ? 'Saved' : 'Already subscribed'} — ${result.file.path}.`);
            this.close();
          } catch (error) {
            notify(`${errorMessage(error)}`);
          } finally {
            this.busy = false;
            button.setDisabled(false);
          }
        }),
    );
    this.contentEl.createEl('p', {
      text: 'Adding does not fetch or import. Use Refresh feeds explicitly.',
    });
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

export class FeedResults extends Modal {
  constructor(
    app: App,
    private readonly conflicts: string[],
    private readonly failures: string[],
  ) {
    super(app);
  }
  onOpen(): void {
    this.setTitle('Feed refresh issues');
    for (const [title, items] of [
      ['Items not imported due to URL conflicts', this.conflicts],
      ['Failures', this.failures],
    ] as const) {
      if (!items.length) continue;
      this.contentEl.createEl('h3', { text: title });
      const list = this.contentEl.createEl('ul');
      for (const item of items) {
        const row = list.createEl('li', { text: item });
        row.style.whiteSpace = 'pre-wrap';
      }
    }
  }
  onClose(): void {
    this.contentEl.empty();
  }
}
