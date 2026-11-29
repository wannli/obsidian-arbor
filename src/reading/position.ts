import { normalizeBookmarkText } from './bookmark.ts';
import { MAX_BOOKMARK_LENGTH } from '../platform/limits.ts';
import { SerialQueue, errorMessage } from '../platform/async.ts';

export interface ResumeNote {
  path: string;
  values: Record<string, unknown>;
}

export function usableBookmark(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const bookmark = normalizeBookmarkText(value).trim();
  return bookmark && bookmark.length <= MAX_BOOKMARK_LENGTH ? bookmark : undefined;
}

/** Multiple pointers are evidence of ambiguity, not permission to choose a winner. */
export function resumeTarget(
  notes: ResumeNote[],
):
  | { outcome: 'open'; path: string }
  | { outcome: 'ambiguous'; paths: string[] }
  | { outcome: 'empty' } {
  const marked = notes.filter((note) => note.values.dog_ear === true);
  if (marked.length > 1)
    return { outcome: 'ambiguous', paths: marked.map((note) => note.path).sort() };
  if (marked.length === 1) return { outcome: 'open', path: marked[0]!.path };
  const inbox = notes
    .filter((note) => note.values.reading === 'inbox')
    .sort((a, b) => {
      // Preserve publication-date ordering with Reader's YYMMDD filename fallback.
      const timestamp = (value: unknown): number | undefined => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/u.test(value)) return;
        const parsed = Date.parse(value);
        const [year, month, day] = value.slice(0, 10).split('-').map(Number);
        const date = new Date(Date.UTC(year!, month! - 1, day));
        if (
          Number.isFinite(parsed) &&
          date.getUTCFullYear() === year &&
          date.getUTCMonth() === month! - 1 &&
          date.getUTCDate() === day
        )
          return parsed;
      };
      const date = (note: ResumeNote) => {
        const match = /^(\d{2})(\d{2})(\d{2}) /u.exec(
          note.path.slice(note.path.lastIndexOf('/') + 1),
        );
        return (
          timestamp(note.values.published) ??
          (match ? timestamp(`20${match[1]}-${match[2]}-${match[3]}`) : undefined) ??
          0
        );
      };
      const title = (note: ResumeNote) =>
        typeof note.values.title === 'string' && note.values.title.trim()
          ? note.values.title.trim()
          : note.path.slice(note.path.lastIndexOf('/') + 1).replace(/\.md$/u, '');
      return date(b) - date(a) || title(a).localeCompare(title(b)) || a.path.localeCompare(b.path);
    });
  return inbox.length ? { outcome: 'open', path: inbox[0]!.path } : { outcome: 'empty' };
}

export interface PositionEnvironment<File> {
  read(file: File): Promise<Record<string, unknown>>;
  list(): Promise<ResumeNote[]>;
  resolve(path: string): File | null;
  /** Must validate membership/schema, protect dirty editors, and verify persistence. */
  write(
    file: File,
    field: 'bookmark' | 'dog_ear',
    value: string | boolean,
    expectedBytes?: string,
  ): Promise<void>;
}

/** Serializes local handoffs and position writes; does not claim cross-device atomicity. */
export class ReadingPosition<File> {
  private readonly queue = new SerialQueue();
  private readonly environment: PositionEnvironment<File>;
  constructor(environment: PositionEnvironment<File>) {
    this.environment = environment;
  }

  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    return this.queue.run(action);
  }

  bookmark(file: File): Promise<string | undefined> {
    return this.enqueue(async () => usableBookmark((await this.environment.read(file)).bookmark));
  }

  save(file: File, bookmark: string, expectedBytes?: string): Promise<void> {
    return this.enqueue(async () => {
      const value = usableBookmark(bookmark);
      if (!value) throw new Error('No usable visible-text bookmark.');
      await this.environment.write(file, 'bookmark', value, expectedBytes);
    });
  }

  drain(): Promise<void> {
    return this.queue.drain();
  }

  enter(file: File, valid: () => boolean = () => true): Promise<void> {
    return this.enqueue(async () => {
      if (!valid()) return;
      // A failed/uncertain destination write must never erase an earlier return pointer.
      await this.environment.write(file, 'dog_ear', true);
      if ((await this.environment.read(file)).dog_ear !== true)
        throw new Error('The new dog-ear could not be verified.');
      const notes = await this.environment.list();
      const errors: string[] = [];
      for (const note of notes) {
        if (!valid()) return;
        const old = this.environment.resolve(note.path);
        if (!old || old === file || note.values.dog_ear !== true) continue;
        try {
          // Recheck live data rather than trusting an indexed row during cleanup.
          if ((await this.environment.read(old)).dog_ear === true) {
            if ((await this.environment.read(file)).dog_ear !== true)
              throw new Error('Destination pointer changed.');
            if (valid()) await this.environment.write(old, 'dog_ear', false);
          }
        } catch (error) {
          errors.push(errorMessage(error));
        }
      }
      if (errors.length)
        throw new Error(
          `Dog-ear saved; previous pointers could not all be cleared: ${errors.join('; ')}`,
        );
    });
  }

  target(): Promise<ReturnType<typeof resumeTarget>> {
    return this.enqueue(async () => resumeTarget(await this.environment.list()));
  }
}
