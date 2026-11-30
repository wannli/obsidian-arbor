import { errorMessage } from '../platform/async.ts';
export const readingStates = ['stream', 'inbox', 'later', 'done'] as const;
export type ReadingState = (typeof readingStates)[number];
export const queueLabels: Record<ReadingState, string> = {
  stream: 'Stream',
  inbox: 'Inbox',
  later: 'Later',
  done: 'Done',
};

export function isReadingState(value: unknown): value is ReadingState {
  return typeof value === 'string' && readingStates.some((state) => state === value);
}

export interface QueueEntry {
  path: string;
  title: string;
  state: ReadingState;
}

/** Fileclass supplies membership; the host supplies serialized frontmatter writes. */
export interface StateEnvironment<File> {
  articles(): Promise<{ path: string; values: Record<string, unknown> }[]>;
  resolve(path: string): File | null;
  path(file: File): string;
  isArticle(file: File): Promise<boolean>;
  /** Set only reading, validating against Fileclass and preserving all other note data. */
  setState(file: File, state: ReadingState): Promise<void>;
  read(file: File): Promise<Record<string, unknown>>;
}

export type StateChangeResult =
  | { outcome: 'saved'; path: string; state: ReadingState }
  | { outcome: 'unconfirmed'; path: string; message: string };

/** No inferred defaults, folder rules, legacy status aliases, or extraction policy. */
export class ReadingQueues<File> {
  private readonly environment: StateEnvironment<File>;
  constructor(environment: StateEnvironment<File>) {
    this.environment = environment;
  }

  async list(state: ReadingState): Promise<QueueEntry[]> {
    if (!isReadingState(state)) throw new Error('Unknown reading queue.');
    const notes = await this.environment.articles();
    return notes
      .filter(({ values }) => values.reading === state)
      .map(({ path, values }) => ({
        path,
        title:
          typeof values.title === 'string' && values.title.trim()
            ? values.title.trim()
            : path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/u, ''),
        state,
      }))
      .sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
  }

  /** Explicitly setting a valid state may also queue an article with missing/unknown state. */
  async move(path: string, state: ReadingState): Promise<StateChangeResult> {
    if (!isReadingState(state)) throw new Error('Unknown reading queue.');
    const file = this.environment.resolve(path);
    if (!file) throw new Error('The note no longer exists. Refresh the queue.');
    if (!(await this.environment.isArticle(file)))
      throw new Error('Fileclass does not recognise this note as an article.');
    try {
      await this.environment.setState(file, state);
      const saved = await this.environment.read(file);
      if (saved.reading !== state)
        throw new Error('The saved reading value could not be verified.');
      return { outcome: 'saved', path: this.environment.path(file), state };
    } catch (error) {
      // A provider may commit and then reject. Never repeat or roll back uncertain writes.
      return {
        outcome: 'unconfirmed',
        path: this.environment.path(file),
        message: `${errorMessage(error)} Check the note before trying again.`,
      };
    }
  }
}
