import { articleTitle, compareArticles, orderEditionArticles } from '../platform/article-order.ts';
import { errorMessage } from '../platform/async.ts';
import { youtubeFromProperties } from '../platform/youtube.ts';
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

export interface WatchEntry {
  path: string;
  title: string;
  url: string;
  state?: ReadingState;
  author?: unknown;
  playbackSeconds?: unknown;
  cacheStatus?: unknown;
  cacheError?: unknown;
  bookmark?: unknown;
  published?: unknown;
}

export function articleProvenance(
  values: Record<string, unknown>,
): Pick<QueueEntry, 'sourceId' | 'editionId' | 'sequence'> {
  const editionId = typeof values.articles_edition === 'string' ? values.articles_edition : '';
  const sourceId = editionId.includes('/')
    ? editionId.split('/')[0]
    : typeof values.articles_source === 'string'
      ? values.articles_source
      : '';
  if (!sourceId) return {};
  return {
    sourceId,
    editionId:
      editionId ||
      (typeof values.edition === 'string' && !values.edition.startsWith('[[')
        ? sourceId + '/' + values.edition
        : ''),
    ...(typeof values.articles_sequence === 'number' &&
    Number.isSafeInteger(values.articles_sequence) &&
    values.articles_sequence > 0
      ? { sequence: values.articles_sequence }
      : {}),
  };
}
export interface QueueEntry {
  path: string;
  title: string;
  state: ReadingState;
  published?: unknown;
  feed?: unknown;
  sourceId?: string;
  editionId?: string;
  sequence?: number;
  bookmark?: unknown;
  extraction?: unknown;
  error?: unknown;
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
    return (await this.entries()).filter((entry) => entry.state === state);
  }

  async entries(): Promise<QueueEntry[]> {
    const notes = await this.environment.articles();
    return orderEditionArticles<QueueEntry>(
      notes
        .filter(
          ({ values }) =>
            isReadingState(values.reading) &&
            (values.reading === 'done' || !youtubeFromProperties(values)),
        )
        .map(({ path, values }) => ({
          path,
          title: articleTitle(path, values.title),
          state: values.reading as ReadingState,
          published: values.published,
          feed: values.feed,
          ...articleProvenance(values),
          bookmark: values.bookmark,
          extraction: values.extraction,
          error: values.error,
        }))
        .sort(compareArticles),
    );
  }

  /** Complete video inventory, including Done, for classification and shared-cache cleanup. */
  async watchEntries(): Promise<WatchEntry[]> {
    const notes = await this.environment.articles();
    return notes
      .flatMap(({ path, values }) => {
        const destination = youtubeFromProperties(values);
        if (!destination) return [];
        return [
          {
            path,
            title: articleTitle(path, values.title),
            url: destination.url,
            ...(isReadingState(values.reading) ? { state: values.reading } : {}),
            author: values.author,
            playbackSeconds: values.playback_seconds,
            cacheStatus: values.video_cache_status,
            cacheError: values.video_cache_error,
            bookmark: values.bookmark,
            published: values.published,
          },
        ];
      })
      .sort(compareArticles);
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
