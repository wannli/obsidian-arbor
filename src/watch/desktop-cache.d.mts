export interface DesktopVideoCacheOptions {
  /** Optional directory prepended to PATH when resolving yt-dlp, ffmpeg, and ffprobe. */
  toolPath?: string;
}

export interface DesktopVideoCache {
  /** True only for a stable, regular in-budget attachment with a matching ownership fingerprint. */
  present(videoId: string): Promise<boolean>;
  /** Download or adopt a verified attachment while the caller still considers it wanted. */
  ensure(
    videoId: string,
    current: () => Promise<boolean>,
    signal: AbortSignal,
    phase?: (status: 'downloading' | 'encoding') => Promise<void>,
  ): Promise<void>;
  /** Remove only an unchanged attachment previously recorded in the private ownership ledger. */
  remove(videoId: string, current: () => Promise<boolean>, signal: AbortSignal): Promise<void>;
}

export function createDesktopVideoCache(
  vaultRoot: string,
  options?: DesktopVideoCacheOptions,
): DesktopVideoCache;

export function cacheWatchVideo(
  options: { url: string; vault: string; maxMb?: number },
  execute?: (command: string, args: string[]) => Promise<string>,
): Promise<{ path: string; bytes: number; existing: boolean }>;
