import type { App, Plugin, TFile, TAbstractFile } from 'obsidian';
import { assertSyncSettled } from '../platform/sync.ts';
import { delay } from '../platform/async.ts';

export interface ImportSafety {
  /** Returns a short-lived negative-lookup permit, checked immediately before create. */
  prepare(): Promise<() => void>;
  register?(plugin: Pick<Plugin, 'registerEvent'>): void;
}

/** Conservative local guard, not a cross-device reservation or automatic deduplicator. */
export class FeedImportSafety implements ImportSafety {
  private revision = 0;
  private settledRevision?: number;
  private registered = false;
  private readonly dirty = new Set<TFile>();
  constructor(
    private readonly app: App,
    private readonly signal: AbortSignal,
    private readonly timing = { settle: 300, timeout: 3000, poll: 100 },
  ) {}

  register(plugin: Pick<Plugin, 'registerEvent'>): void {
    if (this.registered) return;
    this.registered = true;
    const changed = (file: TAbstractFile) => {
      this.revision++;
      if ('extension' in file && file.extension === 'md') this.dirty.add(file as TFile);
    };
    plugin.registerEvent(this.app.vault.on('create', changed));
    plugin.registerEvent(this.app.vault.on('modify', changed));
    plugin.registerEvent(this.app.vault.on('rename', changed));
    plugin.registerEvent(
      this.app.vault.on('delete', (file) => {
        this.revision++;
        this.dirty.delete(file as TFile);
      }),
    );
    plugin.registerEvent(
      this.app.metadataCache.on('changed', (file) => {
        this.revision++;
        this.dirty.delete(file);
      }),
    );
    plugin.registerEvent(
      this.app.metadataCache.on('resolved', () => {
        this.revision++;
        this.dirty.clear();
      }),
    );
    plugin.registerEvent(
      this.app.workspace.on('fileclass:indexed' as 'layout-change', () => {
        this.revision++;
      }),
    );
  }

  private check(): void {
    if (this.signal.aborted) throw new Error('Feed import cancelled.');
    if (!this.registered) throw new Error('Feed import deferred: lookup guard is not ready.');
    assertSyncSettled(this.app);
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (
        this.dirty.has(file) ||
        (file.stat.size !== 0 && !this.app.metadataCache.getFileCache(file))
      )
        throw new Error(`Feed import deferred: article lookup is not settled (${file.path}).`);
    }
  }

  async prepare(): Promise<() => void> {
    const deadline = Date.now() + this.timing.timeout;
    let stableSince = Date.now(),
      revision = this.revision;
    for (;;) {
      try {
        this.check();
        if (revision !== this.revision) {
          revision = this.revision;
          stableSince = Date.now();
        }
        if (
          this.settledRevision === this.revision ||
          Date.now() - stableSince >= this.timing.settle
        ) {
          const permittedRevision = this.revision;
          this.settledRevision = permittedRevision;
          return () => {
            try {
              this.check();
              if (this.revision !== permittedRevision)
                throw new Error(
                  'Feed import deferred: vault or article index changed during duplicate lookup. Refresh again after Sync settles.',
                );
            } catch (error) {
              this.settledRevision = undefined;
              throw error;
            }
          };
        }
      } catch (error) {
        this.settledRevision = undefined;
        if (this.signal.aborted || Date.now() >= deadline) throw error;
        stableSince = Date.now();
        revision = this.revision;
      }
      if (Date.now() >= deadline)
        throw new Error(
          'Feed import deferred: vault and Sync did not settle. Refresh again after Sync settles.',
        );
      await delay(this.timing.poll, this.signal);
    }
  }
}
