import { clippingHighlights } from './derive.ts';
import type { ClippingReference } from './derive.ts';

interface SourceFile {
  path: string;
}

/** Revision-local saved snapshots and their derived ranges; never caches a replacement identity. */
export class HighlightCache<F extends SourceFile> {
  private readonly snapshots = new Map<string, Promise<string>>();
  private readonly derived = new Map<string, ReturnType<typeof clippingHighlights>>();
  private readonly file: (path: string) => F | null;
  private readonly read: (file: F) => Promise<string>;

  constructor(file: (path: string) => F | null, read: (file: F) => Promise<string>) {
    this.file = file;
    this.read = read;
  }

  peek(path: string): Promise<string> | undefined {
    return this.snapshots.get(path);
  }

  snapshot(path: string): Promise<string> {
    let pending = this.snapshots.get(path);
    if (!pending) {
      const file = this.file(path);
      pending = file
        ? this.read(file).then((content) => {
            if (file.path !== path || this.file(path) !== file)
              throw new Error('Source identity changed.');
            return content;
          })
        : Promise.reject(new Error('Source is unavailable.'));
      this.snapshots.set(path, pending);
    }
    return pending;
  }

  /** Only the host's verified bookmark-only fast path may retain existing marks. */
  positionUpdated(path: string, content: string): void {
    this.snapshots.set(path, Promise.resolve(content));
    this.derived.delete(path);
  }

  ranges(
    path: string,
    content: string,
    references: readonly ClippingReference[],
  ): ReturnType<typeof clippingHighlights> {
    if (!this.derived.has(path)) this.derived.set(path, clippingHighlights(content, references));
    return this.derived.get(path)!;
  }

  clear(): void {
    this.snapshots.clear();
    this.derived.clear();
  }
}
