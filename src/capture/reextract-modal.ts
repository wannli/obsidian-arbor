import { Modal, Setting } from 'obsidian';
import type { App, TFile } from 'obsidian';

/** Escape, backdrop dismissal, Cancel and unload all decline the replacement. */
export function confirmReextraction(app: App, file: TFile, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => new ReextractModal(app, file, signal, resolve).open());
}

class ReextractModal extends Modal {
  private accepted = false;
  private readonly abort = () => this.close();
  constructor(
    app: App,
    private readonly file: TFile,
    private readonly signal: AbortSignal,
    private readonly resolve: (accepted: boolean) => void,
  ) {
    super(app);
    signal.addEventListener('abort', this.abort, { once: true });
  }
  onOpen(): void {
    this.setTitle('Replace article text?');
    this.contentEl.createEl('p', { text: this.file.path });
    this.contentEl.createEl('p', {
      text: 'Fetch the original URL again and replace the article text, including local edits and inline links. Properties and separate clipping notes are kept. If retrieval fails or the note changes, its existing text is kept.',
    });
    new Setting(this.contentEl)
      .addButton((button) => {
        button.setButtonText('Cancel').onClick(() => this.close());
        button.buttonEl.focus();
      })
      .addButton((button) =>
        button
          .setButtonText('Re-extract')
          .setWarning()
          .onClick(() => {
            this.accepted = true;
            this.close();
          }),
      );
  }
  onClose(): void {
    this.signal.removeEventListener('abort', this.abort);
    this.contentEl.empty();
    this.resolve(this.accepted);
  }
}
