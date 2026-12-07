import Defuddle from 'defuddle/full';
import { withTimeout } from '../platform/async.ts';
import { assertBoundedTree } from '../platform/limits.ts';
import { formatTime } from './transcript.ts';

export type CaptionTranscript = { markdown: string; language?: string };
export interface CaptionLoaderOptions {
  /** Requests omit/error as fetch hints; native hosts may still buffer/follow redirects. No credential reading or injection. */
  fetch: typeof globalThis.fetch;
  signal?: AbortSignal;
}

const WATCH_BYTES = 5 * 1024 * 1024;
const CAPTION_BYTES = 2 * 1024 * 1024;
const MARKDOWN_BYTES = 1024 * 1024;
const TEXT_LIMIT = 512 * 1024;
const MAX_CUES = 10_000;
const MAX_SECONDS = 7 * 24 * 60 * 60;
const WAIT_MS = 12_000;
const LANGUAGE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,4}$/;
type Paragraph = { seconds?: number; text: string };

function fail(message: string): never {
  throw new Error(message);
}
function cancelled(): Error {
  const error = new Error('Caption loading was cancelled.');
  error.name = 'AbortError';
  return error;
}
function checkBody(body: string, limit: number): void {
  if (
    typeof body !== 'string' ||
    body.length > limit ||
    new TextEncoder().encode(body).byteLength > limit
  )
    fail('Caption response exceeds the size limit.');
}
function cleanText(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function literal(text: string): string {
  // Escape syntax before Markdown/Obsidian sees it, including entity-looking input and bare URLs.
  return text.replace(
    /[\u0021-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u007e]/g,
    (char) => `&#${char.charCodeAt(0)};`,
  );
}
function render(paragraphs: Paragraph[]): CaptionTranscript {
  if (!paragraphs.length || paragraphs.length > MAX_CUES)
    fail('Transcript is empty or has too many cues.');
  let size = 0;
  const markdown = paragraphs
    .map(({ seconds, text }) => {
      size += text.length;
      if (!text || text.length > 8192 || size > TEXT_LIMIT)
        fail('Transcript text is empty or exceeds the size limit.');
      return `${seconds === undefined ? '' : `${formatTime(seconds)} · `}${literal(text)}`;
    })
    .join('\n\n');
  checkBody(markdown, MARKDOWN_BYTES);
  return { markdown };
}
function pastedTime(label: string): number {
  const match = /^(?:(\d{1,3}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?$/.exec(label);
  if (!match) return fail('Invalid transcript timestamp.');
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const result = hours * 3600 + minutes * 60 + seconds + Number(`0.${match[4] ?? '0'}`);
  if (seconds > 59 || (match[1] !== undefined && minutes > 59) || result > MAX_SECONDS)
    fail('Invalid transcript timestamp.');
  return result;
}

/** Defuddle variables.transcript: chapter titles and **M:SS** · rows, with optional blank lines. */
function defuddleTranscript(text: string): CaptionTranscript {
  const paragraphs: Paragraph[] = [];
  let previous = -1;
  let timed = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cue = /^\*\*([^*]{1,32})\*\*[\t ]*·(?:[\t ]+|$)(.*)$/.exec(trimmed);
    const chapter = /^###[\t ]+(.+)$/.exec(trimmed);
    if (cue) {
      const seconds = pastedTime(cue[1]);
      if (seconds < previous) fail('Transcript timestamps are out of order.');
      previous = seconds;
      timed++;
      paragraphs.push({ seconds, text: cue[2] });
    } else if (chapter) paragraphs.push({ text: chapter[1] });
    else if (paragraphs.length) paragraphs[paragraphs.length - 1].text += ` ${trimmed}`;
    else fail('Unrecognized text before the first transcript cue.');
  }
  if (!timed) fail('No timed transcript was found.');
  return render(paragraphs.map((p) => ({ ...p, text: cleanText(p.text) })));
}

/** Local text only; chapter/prose syntax is literal and plain paragraphs gain no fake timestamps. */
export function parsePastedTranscript(input: string): CaptionTranscript {
  checkBody(input, CAPTION_BYTES);
  const text = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!text) fail('Transcript is empty.');
  if (/^\*\*\d[^*\n]*\*\*[\t ]*·/m.test(text)) return defuddleTranscript(text);
  if (/^WEBVTT(?:\s|$)/.test(text) || text.includes('-->')) {
    const cues: Paragraph[] = [];
    for (const block of text.split(/\n[\t ]*\n/)) {
      const lines = block.split('\n');
      if (/^(?:WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(lines[0])) continue;
      const index = lines[0].includes('-->') ? 0 : 1;
      const timing = /^(\S+)\s+-->\s+(\S+)(?:[\t ]+[^\n]*)?$/.exec(lines[index] ?? '');
      if (!timing) fail('Invalid subtitle cue.');
      const seconds = pastedTime(timing[1]);
      if (
        pastedTime(timing[2]) < seconds ||
        (cues.length && seconds < cues[cues.length - 1].seconds!)
      )
        fail('Invalid subtitle timing.');
      const prose = cleanText(lines.slice(index + 1).join(' '));
      if (prose) cues.push({ seconds, text: prose });
    }
    return render(cues);
  }
  const cues: Paragraph[] = [];
  let plain = '';
  for (const line of text.split('\n')) {
    const label = /^(\d+(?::\d{1,3})?:\d{2}(?:[.,]\d{1,3})?)(?:\s*[·—–-]\s*|\s+|$)(.*)$/.exec(
      line.trim(),
    );
    if (label) {
      const seconds = pastedTime(label[1]);
      if (cues.length && seconds < cues[cues.length - 1].seconds!)
        fail('Transcript timestamps are out of order.');
      cues.push({ seconds, text: label[2] });
    } else if (cues.length) cues[cues.length - 1].text += ` ${line}`;
    else plain += `${line}\n`;
  }
  if (cues.length) {
    if (plain.trim())
      fail(
        'Text before the first timestamp is ambiguous. Paste plain paragraphs or timestamped cues.',
      );
    return render(
      cues.map((cue) => ({ ...cue, text: cleanText(cue.text) })).filter((cue) => cue.text),
    );
  }
  const paragraphs = plain
    .split(/\n[\t ]*\n/)
    .map(cleanText)
    .filter(Boolean);
  if (plain.length > TEXT_LIMIT) fail('Transcript text exceeds the size limit.');
  return render(paragraphs.map((text) => ({ text })));
}

/** Transport policy only. Defuddle owns track selection, metadata parsing, grouping, and fallbacks. */
function requestURL(input: string, method: string, videoId: string): URL {
  if (input.length > 8192 || /[\s\\\u0000-\u001f]/.test(input))
    fail('Invalid caption request URL.');
  const url = new URL(input);
  if (
    url.protocol !== 'https:' ||
    !(url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com')) ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    fail('Caption request destination is not allowed.');
  const isGet = ['/watch', '/api/timedtext'].includes(url.pathname) && method === 'GET';
  const isPost =
    ['/youtubei/v1/player', '/youtubei/v1/next'].includes(url.pathname) && method === 'POST';
  if (!isGet && !isPost) fail('Caption request route or method is not allowed.');
  if (isGet && url.searchParams.get('v') !== videoId) fail('Caption request video does not match.');
  const seen = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (
      seen.has(key) ||
      value.length > 4096 ||
      /^(?:pot|po_token|poToken|access_token|oauth_token|id_token|authorization|cookie)$/i.test(key)
    )
      fail('Caption request query is not allowed.');
    seen.add(key);
  }
  if (seen.size > 40) fail('Too many caption request parameters.');
  return url;
}

function verification(body: string, html: boolean): boolean {
  // Gate detection is not a second metadata extractor. Do not match caption prose or generic UI strings.
  if (html)
    return (
      /"playabilityStatus"\s*:\s*\{\s*"status"\s*:\s*"LOGIN_REQUIRED"/.test(body) ||
      /(?:id=["']captcha-form["']|action=["'][^"']*\/sorry\/)/i.test(body) ||
      /<title>\s*(?:before you continue to youtube|captcha|unusual traffic|verify you are human|just a moment)[.!…\s]*<\/title>/i.test(
        body,
      ) ||
      (/google\.com\/sorry\//i.test(body) &&
        /unusual traffic from (?:your|this) computer network/i.test(body))
    );
  try {
    const data = JSON.parse(body);
    return (
      data?.playabilityStatus?.status === 'LOGIN_REQUIRED' ||
      [401, 403, 429].includes(data?.error?.code) ||
      /not a bot|unusual traffic|verify you are human/i.test(data?.playabilityStatus?.reason ?? '')
    );
  } catch {
    return false;
  }
}

/** Session-scoped extraction. Never use Defuddle's article content/description as a transcript. */
export function createCaptionLoader(options: CaptionLoaderOptions): {
  load(videoId: string, loadOptions?: { retry?: boolean }): Promise<CaptionTranscript>;
} {
  const session = new Map<
    string,
    { work: Promise<CaptionTranscript>; pending: boolean; failed: boolean; attempts: number }
  >();
  let nativeRequests = 0;
  let requestCount = 0;
  let blocked = false;
  let gateVersion = 0;
  const markBlocked = () => {
    blocked = true;
    gateVersion++;
  };

  async function retrieve(videoId: string): Promise<CaptionTranscript> {
    const observedGate = gateVersion;
    const deadline = Date.now() + WAIT_MS;
    const lifetime = new AbortController();
    let terminal: Error | undefined;
    let requests = 0;
    let totalBytes = 0;
    const stop = (error: Error): Error => {
      terminal ??= error;
      lifetime.abort(terminal);
      return terminal;
    };
    const active = () => {
      if (options.signal?.aborted) throw stop(cancelled());
      if (terminal) throw terminal;
      if (observedGate !== gateVersion)
        throw stop(new Error('Automatic captions are paused after YouTube required verification.'));
      if (Date.now() >= deadline) throw stop(new Error('Caption loading timed out.'));
      if (lifetime.signal.aborted) throw new Error('Caption extraction has finished.');
    };

    const guardedFetch: typeof globalThis.fetch = async (input, init = {}) => {
      active();
      const controller = new AbortController();
      const request =
        typeof Request !== 'undefined' && input instanceof Request ? input : undefined;
      const signals = [options.signal, lifetime.signal, init.signal ?? request?.signal].filter(
        (s): s is AbortSignal => !!s,
      );
      const abort = () => controller.abort();
      for (const signal of signals) {
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
      }
      const cleanup = () => signals.forEach((signal) => signal.removeEventListener('abort', abort));
      let native: Promise<Response>;
      try {
        const method = (init.method ?? request?.method ?? 'GET').toUpperCase();
        const url = requestURL(request?.url ?? String(input), method, videoId);
        const headers = new Headers(init.headers ?? request?.headers);
        for (const name of [
          'cookie',
          'cookie2',
          'authorization',
          'proxy-authorization',
          'x-goog-authuser',
          'x-youtube-identity-token',
        ])
          if (headers.has(name)) fail('Authenticated caption requests are not allowed.');
        let body = init.body;
        if (method === 'POST') {
          if (body === undefined && request) body = await request.clone().text();
          if (typeof body !== 'string') fail('Invalid caption API request body.');
          checkBody(body, 16 * 1024);
          if (JSON.parse(body)?.videoId !== videoId) fail('Caption API video does not match.');
        } else if (body != null) fail('Caption GET requests cannot have a body.');
        active();
        if (controller.signal.aborted) throw new Error('Caption request was cancelled.');
        if (nativeRequests >= 3) fail('Too many caption requests are still in flight.');
        if (requests >= 8 || requestCount >= 128) fail('Caption request session limit reached.');
        requests++;
        requestCount++;
        nativeRequests++;
        native = Promise.resolve().then(async () => {
          active();
          if (controller.signal.aborted) throw new Error('Caption request was cancelled.');
          const response = await options.fetch(url.toString(), {
            ...init,
            method,
            headers,
            body,
            credentials: 'omit',
            redirect: 'error',
            signal: controller.signal,
          });
          // A late gate still pauses future automatic work, even if its original caller has left.
          // Native requestUrl may already have followed redirects/buffered the body; its Response
          // may omit final URL/redirect metadata. These checks cannot prove its redirect chain.
          if ([401, 403, 429].includes(response.status)) {
            markBlocked();
            throw stop(
              new Error(
                `YouTube requires verification or rate-limited captions (HTTP ${response.status}).`,
              ),
            );
          }
          active();
          try {
            if (
              response.redirected ||
              (response.url && requestURL(response.url, method, videoId).href !== url.href)
            )
              fail('Caption redirects are not allowed.');
          } catch {
            throw stop(new Error('Caption redirects are not allowed.'));
          }
          if (response.status >= 300 && response.status < 400)
            throw stop(new Error('Caption redirects are not allowed.'));
          const limit = url.pathname === '/watch' ? WATCH_BYTES : CAPTION_BYTES;
          const length = Number(response.headers.get('content-length'));
          if (Number.isFinite(length) && length > limit)
            throw stop(new Error('Caption response exceeds the size limit.'));
          const reader = response.body?.getReader();
          const decoder = new TextDecoder();
          let text = '';
          let bytes = 0;
          try {
            if (reader)
              while (true) {
                active();
                if (controller.signal.aborted) throw new Error('Caption request was cancelled.');
                const chunk = await reader.read();
                active();
                if (controller.signal.aborted) throw new Error('Caption request was cancelled.');
                if (chunk.done) break;
                bytes += chunk.value.byteLength;
                totalBytes += chunk.value.byteLength;
                if (bytes > limit || totalBytes > 12 * 1024 * 1024)
                  throw stop(new Error('Caption response exceeds the size limit.'));
                text += decoder.decode(chunk.value, { stream: true });
              }
            text += decoder.decode();
          } catch (error) {
            void reader?.cancel().catch(() => {});
            throw error;
          } finally {
            reader?.releaseLock();
          }
          const isHtml = url.pathname === '/watch' || /^\s*(?:<!doctype html|<html)/i.test(text);
          if (verification(text, isHtml)) {
            markBlocked();
            throw stop(new Error('YouTube requires verification before captions are available.'));
          }
          return new Response([204, 205].includes(response.status) ? null : text, {
            status: response.status,
            headers: { 'Content-Type': response.headers.get('content-type') ?? 'text/plain' },
          });
        });
      } catch (error) {
        cleanup();
        throw stop(error instanceof Error ? error : new Error('Caption request failed.'));
      }
      const release = () => {
        nativeRequests--;
        cleanup();
      };
      native.then(release, release);
      try {
        return await withTimeout(
          native,
          Math.max(0, deadline - Date.now()),
          'Caption loading timed out.',
          controller.signal,
        );
      } catch (error) {
        if (options.signal?.aborted) throw stop(cancelled());
        if (Date.now() >= deadline) throw stop(new Error('Caption loading timed out.'));
        if (terminal) throw terminal;
        // Ordinary library request failures/timeouts may use Defuddle's bounded normal fallback.
        throw error;
      }
    };

    const work = (async () => {
      const url = `https://www.youtube.com/watch?v=${videoId}&hl=en`;
      const response = await guardedFetch(url, { headers: { Accept: 'text/html' } });
      if (!response.ok) fail(`YouTube watch request failed (HTTP ${response.status}).`);
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      assertBoundedTree(doc.documentElement, 'Caption metadata DOM is too large.', {
        includeTemplates: true,
      });
      active();
      // Keep raw inert inline metadata intact. Article extraction's sanitization is unsuitable here.
      const result = await new Defuddle(doc, {
        url,
        fetch: guardedFetch,
        useAsync: true,
        markdown: false,
      }).parseAsync();
      active();
      const transcript = result.variables?.transcript;
      if (typeof transcript !== 'string' || !transcript.trim())
        fail('No real transcript was returned by Defuddle. Paste a transcript instead.');
      if (!/^\*\*\d[^*\n]*\*\*[\t ]*·/m.test(transcript))
        fail('Defuddle did not return a timed transcript.');
      const parsed = parsePastedTranscript(transcript);
      // Defuddle promotes extractor language into metadata, with page-language fallback.
      return {
        ...parsed,
        ...(typeof result.language === 'string' && LANGUAGE.test(result.language)
          ? { language: result.language }
          : {}),
      };
    })();
    try {
      return await withTimeout(work, WAIT_MS, 'Caption loading timed out.', options.signal);
    } catch (error) {
      throw stop(
        options.signal?.aborted
          ? cancelled()
          : error instanceof Error
            ? error
            : new Error('Caption extraction failed.'),
      );
    } finally {
      lifetime.abort();
    }
  }

  return {
    async load(videoId, loadOptions = {}) {
      if (options.signal?.aborted) throw cancelled();
      if (
        typeof videoId !== 'string' ||
        videoId.length !== 11 ||
        !/^[A-Za-z0-9_-]{11}$/.test(videoId)
      )
        fail('Invalid YouTube video ID.');
      const cached = session.get(videoId);
      if (cached && (cached.pending || !cached.failed || !loadOptions.retry)) return cached.work;
      if (blocked && !loadOptions.retry)
        fail(
          'Automatic captions are paused after YouTube required verification or rate-limited requests.',
        );
      if (!cached && session.size >= 32) fail('Caption lookup session limit reached.');
      if (cached && cached.attempts >= 2) fail('Caption retry limit reached for this video.');
      const work = retrieve(videoId);
      const entry = { work, pending: true, failed: false, attempts: (cached?.attempts ?? 0) + 1 };
      entry.work = work.then(
        (transcript) => {
          entry.pending = false;
          return transcript;
        },
        (error: unknown) => {
          entry.pending = false;
          entry.failed = true;
          throw error;
        },
      );
      session.set(videoId, entry);
      return entry.work;
    },
  };
}
