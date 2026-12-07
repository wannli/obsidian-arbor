import { youtubeDestination } from '../platform/youtube.ts';

export interface CacheEntry {
  path: string;
  url: string;
  state?: string;
}

export interface WatchCacheCoordinatorOptions {
  entries: () => Promise<readonly CacheEntry[]>;
  ready: () => Promise<boolean> | boolean;
  present: (id: string) => Promise<boolean>;
  ensure: (id: string, current: () => Promise<boolean>, signal: AbortSignal) => Promise<void>;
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

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.requested = false;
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
        for (const id of this.retryAt.keys()) {
          if (id !== '*' && !inventory.ids.has(id)) this.retryAt.delete(id);
        }
        for (const id of inventory.ids) {
          if (this.disposed || this.options.signal.aborted) return;
          const retryTime = this.retryAt.get(id);
          if (retryTime !== undefined && retryTime > Date.now()) continue;
          this.retryAt.delete(id);
          const operation = inventory.wanted.has(id) ? 'ensure' : 'remove';
          const current = () => this.authorized(id, operation);
          try {
            const present = await this.options.present(id);
            if ((operation === 'ensure' && present) || (operation === 'remove' && !present))
              continue;
            // Recheck after any asynchronous presence probe, directly before entering the port.
            if (!(await current())) continue;
            if (operation === 'ensure') await this.options.ensure(id, current, this.options.signal);
            else await this.options.remove(id, current, this.options.signal);
            this.retryAt.delete(id);
          } catch (error) {
            if (this.disposed || this.options.signal.aborted) return;
            this.options.report(error);
            this.retryAt.set(id, Date.now() + this.retryMs);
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
