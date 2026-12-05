export type YouTubeDestination = {
  kind: 'video' | 'playlist' | 'other';
  url: string;
  videoId?: string;
  playlistId?: string;
  seconds: number;
};

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const MAX_SECONDS = 7 * 24 * 60 * 60;

function youtubeHost(host: string): boolean {
  const value = host.toLowerCase();
  return (
    value === 'youtube.com' ||
    value.endsWith('.youtube.com') ||
    value === 'youtube-nocookie.com' ||
    value.endsWith('.youtube-nocookie.com') ||
    value === 'youtu.be' ||
    value === 'www.youtu.be'
  );
}

function duration(value: string | null): number | undefined {
  if (!value) return undefined;
  let seconds: number;
  if (/^\d+$/.test(value)) seconds = Number(value);
  else {
    const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(value);
    if (!match || !match[0] || (!match[1] && !match[2] && !match[3])) return undefined;
    seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  }
  return Number.isFinite(seconds) && seconds >= 0 && seconds <= MAX_SECONDS ? seconds : undefined;
}

function parse(input: string, depth: number): YouTubeDestination | undefined {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return undefined;
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    !youtubeHost(url.hostname)
  )
    return undefined;

  if (
    depth < 2 &&
    url.hostname.toLowerCase() !== 'youtu.be' &&
    url.hostname.toLowerCase() !== 'www.youtu.be'
  ) {
    let nested: string | null = null;
    if (url.pathname === '/attribution_link') nested = url.searchParams.get('u');
    else if (url.pathname === '/redirect') nested = url.searchParams.get('q');
    if (nested) {
      const target = nested.startsWith('/') ? `https://www.youtube.com${nested}` : nested;
      const unwrapped = parse(target, depth + 1);
      if (unwrapped) return unwrapped;
    }
  }

  const playlist = url.searchParams.get('list');
  const playlistId = playlist && SAFE_ID.test(playlist) ? playlist : undefined;
  let videoId: string | undefined;
  if (url.pathname === '/watch') {
    const candidate = url.searchParams.get('v');
    if (candidate && VIDEO_ID.test(candidate)) videoId = candidate;
  } else {
    const match =
      /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(url.pathname) ??
      (/^(?:youtu\.be|www\.youtu\.be)$/i.test(url.hostname)
        ? /^\/([^/]+)\/?$/.exec(url.pathname)
        : null);
    if (match && VIDEO_ID.test(match[1])) videoId = match[1];
  }
  let seconds = 0;
  for (const value of [
    url.searchParams.get('t'),
    url.searchParams.get('start'),
    url.searchParams.get('time_continue'),
    url.hash.match(/(?:^#|&)t=([^&]+)/)?.[1] ?? null,
  ]) {
    const parsed = duration(value);
    if (parsed !== undefined) {
      seconds = parsed;
      break;
    }
  }
  if (videoId) {
    const canonical = new URL('https://www.youtube.com/watch');
    canonical.searchParams.set('v', videoId);
    if (playlistId) canonical.searchParams.set('list', playlistId);
    return {
      kind: 'video',
      url: canonical.toString(),
      videoId,
      ...(playlistId ? { playlistId } : {}),
      seconds,
    };
  }
  if (url.pathname === '/playlist' && playlistId) {
    const canonical = new URL('https://www.youtube.com/playlist');
    canonical.searchParams.set('list', playlistId);
    return { kind: 'playlist', url: canonical.toString(), playlistId, seconds };
  }
  return { kind: 'other', url: url.toString(), seconds };
}

export function youtubeDestination(input: unknown): YouTubeDestination | undefined {
  if (typeof input !== 'string' || !input.trim()) return undefined;
  return parse(input.trim(), 0);
}

export function youtubeFromProperties(
  properties: Record<string, unknown>,
): YouTubeDestination | undefined {
  const url = properties.url;
  if (typeof url === 'string' && url.trim()) return youtubeDestination(url);
  return youtubeDestination(properties.source);
}

export function youtubeTimeUrl(destination: YouTubeDestination, seconds: number): string {
  const bounded =
    Number.isFinite(seconds) && seconds >= 0 ? Math.min(Math.floor(seconds), MAX_SECONDS) : 0;
  const safe = youtubeDestination(destination.url);
  if (!safe) return 'https://www.youtube.com/';
  if (safe.kind !== 'video') return safe.url;
  const url = new URL(safe.url);
  url.searchParams.set('t', String(bounded));
  return url.toString();
}
