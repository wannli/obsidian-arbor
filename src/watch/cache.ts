import { youtubeDestination } from '../platform/youtube.ts';

export interface CacheEntry {
  path: string;
  url: string;
  state?: string;
}

export type WatchCacheStatus =
  'queued' | 'downloading' | 'encoding' | 'cached' | 'failed' | 'not_cached';
export type WatchCachePhase = Extract<WatchCacheStatus, 'downloading' | 'encoding'>;

class CacheRequestCancelled extends Error {}

export interface WatchCacheCoordinatorOptions {
  entries: () => Promise<readonly CacheEntry[]>;
  ready: () => Promise<boolean> | boolean;
  present: (id: string) => Promise<boolean>;
  ensure: (
    id: string,
    current: () => Promise<boolean>,
    signal: AbortSignal,
    phase?: (status: WatchCachePhase) => Promise<void>,
  ) => Promise<void>;
  /** False means persistence was skipped; do not memoize that status transition. */
  update?: (id: string, status: WatchCacheStatus, error?: unknown) => Promise<void | boolean>;
  remove: (id: string, current: () => Promise<boolean>, signal: AbortSignal) => Promise<void>;
  report: (error: unknown) => void;
  signal: AbortSignal;
  retryMs?: number;
}

type Inventory = { wanted: Set<string>; done: Set<string>; ids: Set<string> };

/** Serializes automatic desktop cache work while requiring fresh authorization at commit time. */
export class WatchCacheCoordinator {
  private readonly options: WatchCacheCoordinatorOptions;
  private requested = false;
  private retryRequested = false;
  private running?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  private readonly retryMs: number;
  private readonly retryAt = new Map<string, number>();
  private readonly priority = new Set<string>();
  private activeId?: string;
  private readonly statuses = new Map<string, WatchCacheStatus>();
  private readonly pendingFailures = new Map<string, unknown>();

  constructor(options: WatchCacheCoordinatorOptions) {
    this.options = options;
    this.retryMs = options.retryMs ?? 5 * 60_000;
    options.signal.addEventListener('abort', this.onAbort, { once: true });
    if (options.signal.aborted) this.dispose();
  }

  request({ retryFailed = false }: { retryFailed?: boolean } = {}): void {
    if (this.disposed || this.options.signal.aborted) return;
    this.requested = true;
    this.retryRequested ||= retryFailed;
    if (!this.running) this.start();
  }

  /** Prioritize a canonical video without clearing any other video's retry backoff. */
  requestVideo(videoId: string): void {
    if (this.disposed || this.options.signal.aborted || !/^[\w-]{11}$/u.test(videoId)) return;
    if (this.activeId === videoId) return;
    this.priority.add(videoId);
    this.request();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.requested = false;
    this.pendingFailures.clear();
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.options.signal.removeEventListener('abort', this.onAbort);
  }

  async whenIdle(): Promise<void> {
    while (this.running) await this.running;
  }

  private readonly onAbort = (): void => this.dispose();

  private start(): void {
    if (this.disposed || this.running) return;
    this.running = this.drain().finally(() => {
      this.running = undefined;
      if (this.requested && !this.disposed) this.start();
    });
  }

  private async inventory(): Promise<Inventory> {
    const entries = await this.options.entries();
    const refs = new Map<string, CacheEntry[]>();
    for (const entry of entries) {
      const destination = youtubeDestination(entry.url);
      if (destination?.kind !== 'video' || !destination.videoId) continue;
      const group = refs.get(destination.videoId) ?? [];
      group.push(entry);
      refs.set(destination.videoId, group);
    }
    const wanted = new Set<string>();
    const done = new Set<string>();
    for (const [id, group] of refs) {
      if (group.some((entry) => entry.state !== 'done')) wanted.add(id);
      else done.add(id);
    }
    return { wanted, done, ids: new Set(refs.keys()) };
  }

  private async authorized(id: string, operation: 'ensure' | 'remove'): Promise<boolean> {
    if (this.disposed || this.options.signal.aborted) return false;
    const isReady = await this.options.ready();
    if (!isReady || this.disposed || this.options.signal.aborted) return false;
    const inventory = await this.inventory();
    if (this.disposed || this.options.signal.aborted) return false;
    // Inventory reads may span a Sync/readiness transition; validate readiness again
    // after the authoritative entry snapshot, immediately before authorizing the port.
    const stillReady = await this.options.ready();
    if (!stillReady || this.disposed || this.options.signal.aborted) return false;
    return operation === 'ensure' ? inventory.wanted.has(id) : inventory.done.has(id);
  }

  private async updateStatus(
    id: string,
    status: WatchCacheStatus,
    error?: unknown,
  ): Promise<boolean> {
    // Terminal states also reconcile stale YAML/new shared references. The host writer
    // must be idempotent; progress/failure transitions remain deduplicated here.
    if (
      !this.options.update ||
      (status !== 'cached' && status !== 'not_cached' && this.statuses.get(id) === status)
    )
      return true;
    try {
      return (await this.options.update(id, status, error)) !== false;
    } catch (cause) {
      // Persistence is advisory: never turn a successful media operation into a failed one.
      this.options.report(
        Object.assign(new Error(`Could not update Watch cache status for ${id} (${status}).`), {
          cause,
        }),
      );
      return false;
    }
  }

  /** Repair operational YAML independently of the provider retry deadline. */
  private async reconcileFailure(id: string): Promise<void> {
    try {
      if (!this.pendingFailures.has(id) || !(await this.authorized(id, 'ensure'))) return;
      const present = await this.options.present(id);
      if (!(await this.authorized(id, 'ensure'))) return;
      const status = present ? 'cached' : 'failed';
      const persisted = await this.updateStatus(
        id,
        status,
        present ? undefined : this.pendingFailures.get(id),
      );
      if (!(await this.authorized(id, 'ensure'))) return;
      if (persisted) {
        this.statuses.set(id, status);
        this.pendingFailures.delete(id);
      }
    } catch {
      // The original per-ID failure was already reported. Keep repair pending,
      // but do not recursively report probe/readiness errors, reset media backoff,
      // or abort work for unrelated IDs. Status-write errors are reported separately
      // by updateStatus; every later repair still requires fresh authorization.
    }
  }

  private async drain(): Promise<void> {
    while (this.requested && !this.disposed && !this.options.signal.aborted) {
      this.requested = false;
      if (this.retryRequested) {
        this.retryRequested = false;
        this.retryAt.clear();
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
      }
      try {
        if (!(await this.options.ready())) continue;
        const inventory = await this.inventory();
        this.retryAt.delete('*');
        for (const id of this.pendingFailures.keys()) {
          if (!inventory.wanted.has(id)) this.pendingFailures.delete(id);
        }
        for (const id of this.retryAt.keys()) {
          if (id !== '*' && !inventory.ids.has(id)) this.retryAt.delete(id);
        }
        for (const id of this.priority) {
          if (!inventory.ids.has(id)) this.priority.delete(id);
        }
        for (const id of this.statuses.keys()) {
          if (!inventory.ids.has(id)) this.statuses.delete(id);
        }
        const pending = new Set(inventory.ids);
        while (pending.size) {
          if (this.disposed || this.options.signal.aborted) return;
          const id =
            [...this.priority].find((id) => pending.has(id)) ?? pending.values().next().value!;
          pending.delete(id);
          if (this.priority.delete(id)) this.retryAt.delete(id);
          const retryTime = this.retryAt.get(id);
          if (retryTime !== undefined && retryTime > Date.now()) {
            await this.reconcileFailure(id);
            continue;
          }
          this.retryAt.delete(id);
          const operation = inventory.wanted.has(id) ? 'ensure' : 'remove';
          const current = () => this.authorized(id, operation);
          const update = async (status: WatchCacheStatus, error?: unknown) => {
            if (!(await current())) return false;
            const persisted = await this.updateStatus(id, status, error);
            const authorized = await current();
            if (persisted && authorized) this.statuses.set(id, status);
            return authorized;
          };
          this.activeId = id;
          try {
            const present = await this.options.present(id);
            // Recheck after any asynchronous presence probe, directly before entering the port.
            if (!(await current())) continue;
            if (operation === 'ensure' && !present) {
              if (!(await update('queued'))) continue;
              this.pendingFailures.delete(id);
              if (this.statuses.get(id) === 'failed') this.statuses.delete(id);
              await this.options.ensure(id, current, this.options.signal, async (status) => {
                if (!(await update(status)))
                  throw new CacheRequestCancelled('Cache request is no longer current.');
              });
            } else if (operation === 'remove' && present) {
              await this.options.remove(id, current, this.options.signal);
            }
            if (!(await current())) continue;
            const remains = await this.options.present(id);
            if ((operation === 'ensure' && remains) || (operation === 'remove' && !remains))
              await update(operation === 'ensure' ? 'cached' : 'not_cached');
            this.retryAt.delete(id);
          } catch (error) {
            if (this.disposed || this.options.signal.aborted) return;
            if (error instanceof CacheRequestCancelled) continue;
            this.options.report(error);
            this.retryAt.set(id, Date.now() + this.retryMs);
            if (operation === 'ensure') {
              this.pendingFailures.set(id, error);
              await this.reconcileFailure(id);
            } else {
              await update('failed', error);
            }
          } finally {
            this.activeId = undefined;
          }
        }
      } catch (error) {
        if (this.disposed || this.options.signal.aborted) return;
        this.options.report(error);
        this.retryAt.set('*', Date.now() + this.retryMs);
      }
      this.scheduleRetry();
    }
  }

  private scheduleRetry(): void {
    if (this.disposed || this.options.signal.aborted) return;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    const next = Math.min(...this.retryAt.values());
    if (!Number.isFinite(next)) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.retryAt.delete('*');
        this.requested = true;
        this.start();
      },
      Math.max(0, next - Date.now()),
    );
  }
}
