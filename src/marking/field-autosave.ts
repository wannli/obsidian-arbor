import { sameValue } from './typed-notes.ts';
import type { NoteField } from './typed-note-service.ts';

/** Coalesce drafts and serialize confirmed field writes; a failure stops, never retries. */
export class FieldAutosave {
  private pending = new Map<NoteField, unknown>();
  private timer?: ReturnType<typeof setTimeout>;
  private tail: Promise<boolean> = Promise.resolve(true);
  private failed = false;
  constructor(
    private readonly write: (field: NoteField, value: unknown) => Promise<void>,
    private readonly report: (error: unknown) => void,
    private readonly active: () => boolean,
    private readonly delay = 300,
  ) {}
  schedule(field: NoteField, value: unknown): void {
    if (this.failed || !this.active()) return;
    this.pending.set(field, value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush();
    }, this.delay);
  }
  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    const batch = [...this.pending];
    this.pending.clear();
    this.tail = this.tail.then(async (ready) => {
      if (!ready || this.failed || !this.active()) return false;
      try {
        for (const [field, value] of batch) {
          if (!this.active()) return false;
          if (sameValue(field.value, value)) continue;
          await this.write(field, value);
          field.value = value;
        }
        return true;
      } catch (error) {
        this.failed = true;
        this.cancel();
        this.report(error);
        return false;
      }
    });
    return this.tail;
  }
  cancel(): void {
    clearTimeout(this.timer);
    this.pending.clear();
  }
}
