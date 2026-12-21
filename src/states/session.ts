import type { QueueEntry, ReadingState } from './states.ts';

export interface QueueContext {
  queue: ReadingState;
  paths: string[];
  index: number;
}

/** Per-reading-leaf snapshot; new arrivals never enter an existing traversal. */
export class QueueSession {
  private snapshot?: { filter: string; queue: ReadingState; paths: string[] };
  start(queue: ReadingState, entries: QueueEntry[], path: string, filter = ''): void {
    if (
      this.snapshot?.queue === queue &&
      this.snapshot.filter === filter &&
      this.snapshot.paths.includes(path)
    )
      return;
    this.snapshot = {
      filter,
      queue,
      paths: entries.filter((e) => e.state === queue).map((e) => e.path),
    };
  }
  clear(): void {
    this.snapshot = undefined;
  }
  context(path: string, entries: QueueEntry[]): QueueContext | undefined {
    const current = entries.find((e) => e.path === path);
    if (!current) {
      this.clear();
      return;
    }
    if (this.snapshot?.queue !== current.state || !this.snapshot.paths.includes(path)) this.clear();
    const eligible = new Set(entries.filter((e) => e.state === current.state).map((e) => e.path));
    const paths = this.snapshot
      ? this.snapshot.paths.filter((p) => eligible.has(p))
      : entries.filter((e) => e.state === current.state).map((e) => e.path);
    return { queue: current.state, paths, index: paths.indexOf(path) };
  }
}

/** Pick before mutation; never wrap or advance to earlier already-triaged entries. */
export function followingPaths(context: QueueContext, direction: -1 | 1): string[] {
  return direction === 1
    ? context.paths.slice(context.index + 1)
    : context.paths.slice(0, context.index).reverse();
}

export type DeleteResult =
  | { outcome: 'deleted'; path: string }
  | { outcome: 'protected'; path: string; newState?: ReadingState; message: string }
  | { outcome: 'blocked'; path: string; message: string };
export interface ArticleDeletePort {
  /** Optional native-view handoff immediately before dispatch; returned guard cancels stale UI. */
  delete(path: string, prepareTrash?: () => Promise<() => void>): Promise<DeleteResult>;
}
