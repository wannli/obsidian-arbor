import { requestUrl } from 'obsidian';

/** Native HTTP avoids WebView CORS; never read or forward browser credentials. */
export const captionFetch: typeof globalThis.fetch = async (input, init) => {
  const request = new Request(input, { ...init, credentials: 'omit' });
  const url = new URL(request.url);
  if (
    url.protocol !== 'https:' ||
    (url.hostname !== 'youtube.com' && !url.hostname.endsWith('.youtube.com')) ||
    request.headers.has('cookie') ||
    request.headers.has('authorization')
  )
    throw new Error(
      'Caption requests must use public HTTPS YouTube destinations without credentials.',
    );
  request.signal.throwIfAborted();
  const body =
    request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();
  request.signal.throwIfAborted();
  // requestUrl cannot cancel native I/O. The caption loader bounds unresolved requests,
  // and both layers reject late responses rather than treating cancellation as success.
  const response = await requestUrl({
    url: request.url,
    method: request.method,
    headers: Object.fromEntries(request.headers.entries()),
    ...(body === undefined ? {} : { body }),
    throw: false,
  });
  request.signal.throwIfAborted();
  return new Response([204, 205, 304].includes(response.status) ? null : response.text, {
    status: response.status,
    headers: response.headers,
  });
};
