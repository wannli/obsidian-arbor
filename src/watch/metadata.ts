import { withTimeout } from '../platform/async.ts';
import { youtubeFromProperties } from '../platform/youtube.ts';

export interface WatchMetadataEntry {
  path: string;
  title: string;
  url: string;
}

export interface WatchMetadataOptions {
  get(url: string, accept?: string): Promise<{ status: number; body: string }>;
  read(
    path: string,
  ): Promise<{ snapshot: string; title?: unknown; url?: unknown; source?: unknown }>;
  saveTitle(path: string, snapshot: string, title: string): Promise<void>;
  signal: AbortSignal;
  /** Optional bounded wait override for hosts/tests; it does not cancel a native request. */
  timeoutMs?: number;
}

const MAX_BODY_BYTES = 128 * 1024;
const MAX_TITLE_LENGTH = 512;
const LOOKUP_TIMEOUT_MS = 8_000;
const MAX_CONCURRENT_REQUESTS = 3;

export function isGenericYouTubeTitle(title: string): boolean {
  const value = title.trim();
  const host =
    /^(?:\d{6}\s+)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)(?:\s*[-–—:]\s*(?:watch|shorts|live|playlist))?(?:\s+\d+|\s*\(\d+\))?$/i;
  return (
    host.test(value) ||
    /^youtube\s*[-–—:]\s*(?:watch|video|shorts|live|playlist)(?:\s+\d+|\s*\(\d+\))?$/i.test(value)
  );
}

function oembedTitle(body: string): string | undefined {
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) return undefined;
  try {
    const value: unknown = JSON.parse(body);
    if (
      !value ||
      typeof value !== 'object' ||
      !('title' in value) ||
      typeof value.title !== 'string'
    )
      return undefined;
    const raw = value.title as string;
    if (raw.length > MAX_TITLE_LENGTH || /[\u0000-\u001f\u007f-\u009f<>]/.test(raw))
      return undefined;
    const title = raw.replace(/\s+/g, ' ').trim();
    return title && title.length <= MAX_TITLE_LENGTH ? title : undefined;
  } catch {
    return undefined;
  }
}

function canonical(props: Record<string, unknown>) {
  const destination = youtubeFromProperties(props);
  return destination && destination.kind !== 'other' ? destination : undefined;
}

export function createWatchMetadata(options: WatchMetadataOptions) {
  const cache = new Map<string, string | undefined>();
  const pending = new Map<string, Promise<string | undefined>>();
  const attemptedSaves = new Set<string>();
  let activeRequests = 0;

  async function lookup(url: string): Promise<string | undefined> {
    if (options.signal.aborted) return undefined;
    if (cache.has(url)) return cache.get(url);
    const active = pending.get(url);
    if (active) return active;
    if (activeRequests >= MAX_CONCURRENT_REQUESTS) return undefined;

    const requestUrl = new URL('https://www.youtube.com/oembed');
    requestUrl.searchParams.set('url', url);
    requestUrl.searchParams.set('format', 'json');
    if (options.signal.aborted) return undefined;
    activeRequests++;
    let native: Promise<{ status: number; body: string }>;
    try {
      native = Promise.resolve(options.get(requestUrl.toString(), 'application/json'));
    } catch (error) {
      native = Promise.reject(error);
    }
    const release = () => {
      activeRequests--;
    };
    native.then(release, release);
    const work = (async () => {
      let title: string | undefined;
      try {
        const response = await withTimeout(
          native,
          options.timeoutMs ?? LOOKUP_TIMEOUT_MS,
          'YouTube title lookup timed out.',
          options.signal,
        );
        if (
          !options.signal.aborted &&
          response.status >= 200 &&
          response.status < 300 &&
          typeof response.body === 'string'
        )
          title = oembedTitle(response.body);
      } catch {
        title = undefined;
      }
      if (!options.signal.aborted) cache.set(url, title);
      pending.delete(url);
      return title;
    })();
    pending.set(url, work);
    return work;
  }

  return {
    async title(entry: WatchMetadataEntry): Promise<string | undefined> {
      if (!isGenericYouTubeTitle(entry.title)) return undefined;
      const destination = canonical({ url: entry.url });
      if (!destination) return undefined;
      const title = await lookup(destination.url);
      if (!title || options.signal.aborted) return undefined;
      const current = await options.read(entry.path);
      const currentTitle = typeof current.title === 'string' ? current.title.trim() : '';
      if (currentTitle && !isGenericYouTubeTitle(currentTitle)) return undefined;
      const actualDestination = canonical({ url: current.url, source: current.source });
      if (
        !actualDestination ||
        actualDestination.url !== destination.url ||
        actualDestination.kind !== destination.kind ||
        options.signal.aborted
      )
        return undefined;
      const saveKey = `${entry.path}\u0000${destination.url}`;
      if (attemptedSaves.has(saveKey)) return undefined;
      attemptedSaves.add(saveKey);
      await options.saveTitle(entry.path, current.snapshot, title);
      return title;
    },
  };
}
