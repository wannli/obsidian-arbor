import { TFile } from 'obsidian';
import type { App, Plugin, TAbstractFile } from 'obsidian';
import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import { resolveUniqueNoteLink, retentionLinkPath } from '../platform/note/links.ts';

export interface ReferenceProof {
  referenced: boolean;
  complete: boolean;
  problems: string[];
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
  private target(origin: unknown, from: string, source: TFile): 'source' | 'other' | 'uncertain' {
    const path = retentionLinkPath(origin);
    if (!path) return 'other';
    const first = this.app.metadataCache.getFirstLinkpathDest(path, from);
    const normalized = (value: string) =>
      value.replace(/\.md$/iu, '').normalize('NFC').toLowerCase();
    const basename = (value: string) => normalized(value.split('/').pop() ?? '');
    // Negative filename compatibility is not name-based recovery: a positive match
    // still requires unique native resolution. A broken link to another basename
    // cannot become a reference to this file without a guarded rename/change.
    if (first !== source && basename(path) !== basename(source.path)) return 'other';
    const unique = resolveUniqueNoteLink(this.app, origin, from);
    if (unique) return unique === source ? 'source' : 'other';
    const name = normalized(path),
      sourcePath = normalized(source.path);
    if (
      !first &&
      path.includes('/') &&
      !/^\.\.?\//u.test(path) &&
      name !== sourcePath &&
      !sourcePath.endsWith(`/${name}`)
    )
      return 'other';
    return 'uncertain';
  }
  private candidate(file: TFile, source: TFile): boolean {
    if (file === source || /(?:^|\/)\.trash(?:\/|$)/u.test(file.path)) return false;
    const cache = this.app.metadataCache.getFileCache(file);
    const properties = this.observed.get(file) ?? (cache ? (cache.frontmatter ?? {}) : undefined);
    if (this.dirty.has(file) || !properties) return true;
    return this.target(properties.origin, file.path, source) !== 'other';
  }
  async inspect(source: TFile): Promise<ReferenceProof> {
    const revision = this.revision;
    let complete = true,
      referenced = false,
      reads = 0,
      bytes = 0;
    const problems: string[] = [];
    const incomplete = (file: TFile, reason: string) => {
      complete = false;
      if (problems.length < 3) problems.push(`${file.path}: ${reason}`);
    };
    const candidates = this.app.vault
      .getMarkdownFiles()
      .filter((file) => this.candidate(file, source));
    for (const file of candidates) {
      if (this.signal.aborted) throw new Error('Reference inspection cancelled.');
      if (++reads > 200 || file.stat.size > 200_000 || (bytes += file.stat.size) > 1_000_000) {
        incomplete(
          file,
          'candidate inspection budget exceeded; metadata indexing may still be pending',
        );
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
          incomplete(file, 'note identity changed or its uncached content is too large');
          continue;
        }
        bytes += Math.max(0, raw.length - file.stat.size);
        if (bytes > 1_000_000) {
          incomplete(file, 'total candidate inspection budget exceeded');
          continue;
        }
        const properties = frontmatterProperties(raw);
        if (turn === this.revision) {
          this.observed.set(file, properties);
          this.dirty.delete(file);
        }
        const target = this.target(properties.origin, path, source);
        if (target === 'source') referenced = true;
        else if (target === 'uncertain')
          incomplete(file, 'origin could refer to this article but is unresolved or ambiguous');
      } catch {
        incomplete(file, 'could not read or parse its frontmatter');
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
      problems,
      check: () => unchanged(),
      afterSuppression: (subscription) => {
        const allowedThrough = this.revision;
        unchanged(subscription, allowedThrough);
        return () => unchanged(subscription, allowedThrough);
      },
    };
  }
}
