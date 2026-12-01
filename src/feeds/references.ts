import { TFile } from 'obsidian';
import type { App, Plugin, TAbstractFile } from 'obsidian';
import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import { resolveUniqueNoteLink, retentionLinkPath } from '../platform/note/links.ts';

export interface ReferenceProof {
  referenced: boolean;
  complete: boolean;
  check(): void;
  /** Call immediately after exact readback of the sole permitted subscription write. */
  afterSuppression(subscription: TFile): () => void;
}

/** Scoped negative-origin proof, not a vault-wide policy for every unreadable note. */
export class RetentionReferences {
  private revision = 0;
  private readonly changes: { revision: number; file: TAbstractFile; metadata: boolean }[] = [];
  private readonly dirty = new Set<TFile>();
  private readonly observed = new Map<TFile, Record<string, unknown>>();
  constructor(
    private readonly app: App,
    private readonly signal: AbortSignal,
  ) {}

  register(plugin: Pick<Plugin, 'registerEvent'>): void {
    for (const event of ['create', 'modify', 'rename', 'delete'] as const)
      plugin.registerEvent(
        this.app.vault.on(event as 'modify', (file) => {
          this.change(file);
          if (file instanceof TFile) {
            this.observed.delete(file);
            if (event === 'delete') this.dirty.delete(file);
            else if (file.extension === 'md') this.dirty.add(file);
          } else this.observed.clear();
        }),
      );
    plugin.registerEvent(
      this.app.metadataCache.on('changed', (file, bytes) => {
        this.change(file, true);
        try {
          this.observed.set(file, frontmatterProperties(bytes));
          this.dirty.delete(file);
        } catch {
          this.observed.delete(file);
          this.dirty.add(file);
        }
      }),
    );
  }
  private change(file: TAbstractFile, metadata = false): void {
    this.changes.push({ revision: ++this.revision, file, metadata });
    if (this.changes.length > 1000) this.changes.shift();
  }
  private candidate(file: TFile, source: TFile): boolean {
    if (file === source || /(?:^|\/)\.trash(?:\/|$)/u.test(file.path)) return false;
    const cache = this.app.metadataCache.getFileCache(file);
    const properties = this.observed.get(file) ?? (cache ? (cache.frontmatter ?? {}) : undefined);
    if (this.dirty.has(file) || !properties) return true;
    const origin = retentionLinkPath(properties.origin);
    if (!origin) return false;
    const first = this.app.metadataCache.getFirstLinkpathDest(origin, file.path);
    if (
      first &&
      first !== source &&
      first.path.split('/').pop()?.normalize('NFC').toLowerCase() !==
        source.path.split('/').pop()?.normalize('NFC').toLowerCase()
    )
      return false;
    const target = resolveUniqueNoteLink(this.app, properties.origin, file.path);
    if (target) return target === source;
    // An unresolved short origin is uncertain. An explicit path to a different
    // source does not make unrelated broken origins block every article's Trash.
    const name = origin.replace(/\.md$/iu, '');
    const path = source.path.replace(/\.md$/iu, '');
    return !origin.includes('/') || path === name || path.endsWith(`/${name}`);
  }
  async inspect(source: TFile): Promise<ReferenceProof> {
    const revision = this.revision;
    let complete = true,
      referenced = false,
      reads = 0,
      bytes = 0;
    const candidates = this.app.vault
      .getMarkdownFiles()
      .filter((file) => this.candidate(file, source));
    for (const file of candidates) {
      if (this.signal.aborted) throw new Error('Reference inspection cancelled.');
      if (++reads > 200 || file.stat.size > 200_000 || (bytes += file.stat.size) > 1_000_000) {
        complete = false;
        continue;
      }
      const path = file.path,
        turn = this.revision;
      try {
        const raw = await this.app.vault.read(file);
        if (
          file.path !== path ||
          this.app.vault.getAbstractFileByPath(path) !== file ||
          raw.length > 200_000
        ) {
          complete = false;
          continue;
        }
        bytes += Math.max(0, raw.length - file.stat.size);
        if (bytes > 1_000_000) {
          complete = false;
          continue;
        }
        const properties = frontmatterProperties(raw);
        if (turn === this.revision) {
          this.observed.set(file, properties);
          this.dirty.delete(file);
        }
        const origin = retentionLinkPath(properties.origin);
        if (!origin) continue;
        const target = resolveUniqueNoteLink(this.app, properties.origin, path);
        if (target === source) referenced = true;
        else if (!target) complete = false;
      } catch {
        complete = false;
      }
    }
    const unchanged = (subscription?: TFile, allowedThrough = revision) => {
      if (
        this.signal.aborted ||
        (this.changes[0]?.revision ?? revision + 1) > revision + 1 ||
        this.changes.some(
          (change) =>
            change.revision > revision &&
            !(
              change.file === subscription &&
              (change.metadata || change.revision <= allowedThrough)
            ),
        )
      )
        throw new Error(
          'Vault references changed during deletion. The article was kept; try again after indexing settles.',
        );
    };
    return {
      referenced,
      complete,
      check: () => unchanged(),
      afterSuppression: (subscription) => {
        const allowedThrough = this.revision;
        unchanged(subscription, allowedThrough);
        return () => unchanged(subscription, allowedThrough);
      },
    };
  }
}
