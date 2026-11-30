import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';
import type { SchemaLoadReport } from './loading.ts';

export class SchemaResults extends Modal {
  private readonly report: SchemaLoadReport;
  private readonly closed: () => void;
  constructor(app: App, report: SchemaLoadReport, closed: () => void) {
    super(app);
    this.report = report;
    this.closed = closed;
  }

  onOpen(): void {
    this.setTitle('Supplied Fileclass schemas');
    if (this.report.error) this.contentEl.createEl('p', { text: this.report.error });
    const list = this.contentEl.createEl('ul');
    for (const file of this.report.files) {
      const outcome =
        file.outcome === 'created'
          ? file.ready
            ? file.kind === 'base'
              ? 'Created and readback verified'
              : 'Created and recognised by Fileclass'
            : 'Created; recognition unconfirmed'
          : file.outcome === 'occupied'
            ? 'Not loaded: occupied path left untouched'
            : 'Not loaded: write failed';
      list.createEl('li', {
        text: `${file.path}: ${outcome}${file.message ? `. ${file.message}` : ''}`,
      });
    }
    this.contentEl.createEl('p', {
      text: 'No existing files were overwritten or rolled back. Other plugins may react according to their own configuration.',
    });
    new Setting(this.contentEl).addButton((button) =>
      button.setButtonText('Close').onClick(() => this.close()),
    );
  }

  onClose(): void {
    this.contentEl.empty();
    this.closed();
  }
}
