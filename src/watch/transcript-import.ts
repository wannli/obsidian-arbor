import { Modal } from 'obsidian';
import type { App } from 'obsidian';

const MAX_TRANSCRIPT_BYTES = 1024 * 1024;

/** Only call in response to an explicit paste/import action; this opens and focuses a dialog.
 * Returns raw input for the caller's caption parser. No vault or store writes occur here.
 */
export function promptTranscript(app: App): Promise<string | undefined> {
  return new Promise((resolve) => new TranscriptImportModal(app, resolve).open());
}

class TranscriptImportModal extends Modal {
  private value: string | undefined;
  private settled = false;

  constructor(
    app: App,
    private readonly finish: (value: string | undefined) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle('Import transcript');
    const textarea = this.contentEl.createEl('textarea', {
      attr: {
        'aria-label': 'Transcript (VTT, SRT, or plain text)',
        placeholder: 'Paste VTT, SRT, or plain text transcript…',
        rows: '10',
      },
    });
    textarea.style.width = '100%';
    const status = this.contentEl.createEl('p', { attr: { role: 'status' } });
    const actions = this.contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = actions.createEl('button', { text: 'Cancel' });
    const submit = actions.createEl('button', { text: 'Import transcript', cls: 'mod-cta' });
    const validate = () => {
      const value = textarea.value;
      const valid =
        !!value.trim() &&
        value.length <= MAX_TRANSCRIPT_BYTES &&
        new TextEncoder().encode(value).byteLength <= MAX_TRANSCRIPT_BYTES;
      submit.disabled = !valid;
      status.textContent = valid ? '' : 'Paste a nonempty transcript up to 1 MiB.';
      return valid;
    };
    validate();
    textarea.addEventListener('input', validate);
    cancel.addEventListener('click', () => this.close());
    submit.addEventListener('click', () => {
      if (this.settled || !validate()) return;
      this.value = textarea.value;
      this.close();
    });
    textarea.focus();
  }

  onClose(): void {
    if (this.settled) return;
    this.settled = true;
    this.contentEl.empty();
    this.finish(this.value);
  }
}
