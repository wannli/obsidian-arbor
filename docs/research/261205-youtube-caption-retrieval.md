---
created: 2026-12-06
updated: 2026-12-06
---

# YouTube captions: Defuddle integration and retrieval evidence

**Current implementation:** Watch uses the existing installed **Defuddle 0.19.7 async extractor**, not a bespoke YouTube metadata/timedtext parser. Only `result.variables.transcript` can supply a transcript. Article content, description and title never substitute for it.

**Why this note changed:** The initial investigation found a bot challenge and the work was paused. The user later chose Defuddle after a successful real CLI extraction of `oXqDllZfe5g` with their VPN off. They explicitly authorized this integration, including Defuddle's normal client fallbacks. This records that changed decision and preserves the earlier negative evidence. The requested `261205` filename is retained; this work ran on **2026-12-06**.

No new service, backend, dependency, credential integration, downloader, proxy, or custom challenge/IP-bypass mechanism was added. This worker made **no further live YouTube requests** during the Defuddle implementation.

## Successful capture and its limits

The parent supplied `/tmp/arbor-defuddle-oXqDllZfe5g.json`, a real successful Defuddle CLI result for **Sam Altman on Why The Future is Getting Harder to Predict**. The parent reported:

- With the VPN on, the public watch request returned HTTP 429 with Google's unusual-traffic/CAPTCHA page.
- After the user disabled their VPN, Defuddle returned an approximately 9,000-word transcript.

This worker inspected the capture and replayed its **actual `variables.transcript`** through the exported paste parser, entirely offline:

| Measurement                                    | Observed           |
| ---------------------------------------------- | ------------------ |
| Source transcript length                       | 47,481 characters  |
| Source timestamp rows                          | 270                |
| Escaped Markdown output                        | 51,734 UTF-8 bytes |
| Output timestamp paragraphs                    | 270                |
| Final timestamp                                | 46:14              |
| Active wikilinks, fences or headings in output | None               |

The format includes `###` chapter headings, `**0:12** · prose`, duplicate timestamps, and both blank-separated and consecutive cue rows. Chapter titles become literal untimed paragraphs; timestamp labels remain real cue times. A self-contained excerpt is retained in the tests, so repository tests do not depend on `/tmp`.

**Evidence distinction:** The CLI success is the parent's live observation, supported by its supplied result file. This worker's new wrapper was tested offline with the real installed Defuddle and injected Fetch responses. The native Obsidian bridge and end-to-end playback/transcript persistence remain parent-owned verification; a CLI success alone does not establish those.

## Supported API versus library-owned best effort

- Google's [captions.download reference](https://developers.google.com/youtube/v3/docs/captions/download) requires caption-edit permission and OAuth scopes. A public video URL or API key does not grant download permission.
- The current [captions.list reference](https://developers.google.com/youtube/v3/docs/captions/list) says API-key requests can list servable, non-draft tracks for public videos. The response does **not** contain caption text and directs callers to the authorized download method.
- The [IFrame API caption options](https://developers.google.com/youtube/iframe_api_reference#onApiChange) and [caption player parameters](https://developers.google.com/youtube/player_parameters) concern presentation inside the player, not transcript text returned to Arbor.
- Defuddle's YouTube extraction uses undocumented YouTube data/routes. Choosing an installed library does not turn that into an official supported public-transcript API or guarantee availability.
- The [YouTube API Developer Policies, “Scraping”](https://developers.google.com/youtube/terms/developer-policies) prohibit scraping YouTube applications/data by API clients. The user's technical implementation choice does not establish Google's approval or resolve service-policy compliance. That caveat remains explicit.

### Primary Defuddle implementation inspected

The installed package identifies itself as `defuddle@0.19.7`; its repository is [kepano/defuddle](https://github.com/kepano/defuddle). Primary local sources inspected:

- `node_modules/defuddle/dist/index.full.d.ts` and `types.d.ts`: constructor options include `url`, `fetch`, and `useAsync`; **`parseAsync()` takes no arguments**.
- `dist/extractors/youtube.js`: async extraction reads existing transcript DOM or fetches chapters/player/caption data. It starts chapter, inline-caption and player work in parallel. Normal player fallbacks are iOS, Android and WEB; caption parsing/grouping is the library's responsibility.
- `dist/utils/transcript.js`: builds chapter headings and `**M:SS** · prose` rows with optional blank lines.
- `dist/defuddle.js`: standard extractor fields, including language, are promoted to the top-level response and omitted from custom variables. Thus `variables.transcript` is authoritative transcript text, while `result.language` is Defuddle-reported metadata that can fall back to page language.

The browser-oriented `defuddle/full` import matches `src/capture/extraction.ts`. Unlike article extraction, Watch supplies a **raw inert DOMParser document**: sanitizing away inline metadata first would prevent library extraction. The document is bounded, never attached to the live view, and scripts are not executed by Arbor.

## Exported API and safety boundary

`src/watch/captions.ts` exports:

```ts
type CaptionTranscript = { markdown: string; language?: string };

declare function createCaptionLoader(options: {
  fetch: typeof globalThis.fetch;
  signal?: AbortSignal;
}): {
  load(videoId: string, options?: { retry?: boolean }): Promise<CaptionTranscript>;
};

declare function parsePastedTranscript(input: string): CaptionTranscript;
```

The loader first fetches a canonical watch page, constructs an inert HTML document, and calls `new Defuddle(doc, {url, fetch: guardedFetch, useAsync: true, markdown: false}).parseAsync()`. It rejects missing, empty or untimed `variables.transcript` and converts the returned transcript into literal-safe paragraphs. No bespoke player scanner, track selector or JSON3/XML caption parser remains in Arbor.

The Fetch wrapper validates every **requested** destination:

- Exact eleven-character URL-safe video IDs; no caller-supplied initial URL.
- HTTPS `youtube.com` or its actual subdomains, with no credentials, alternate port or fragment.
- GET only for `/watch` and `/api/timedtext`, with a matching video ID.
- POST only for `/youtubei/v1/player` and `/youtubei/v1/next`, with a bounded JSON body naming that video.
- Bounded, nonduplicate query parameters; no PO-token/authentication options or explicit Cookie/Authorization headers.
- Fetch hints `credentials: 'omit'` and `redirect: 'error'`; library-generated normal client headers and JSON POSTs remain allowed.

Arbor does not inspect browser cookies, log in, generate/extract PO tokens, decipher signatures, rotate IPs or implement additional client fallbacks. Normal bounded fallback remains inside the chosen library.

### Gate, lifecycle and request limits

HTTP 401/403/429 and recognized verification/consent responses latch a terminal failure. Defuddle catches many transport errors internally, so the wrapper retains that terminal failure and checks it before returning a transcript or dispatching another request. A gate also pauses automatic new-video attempts and followups from other already-pending loads. Already-dispatched parallel/native requests cannot be undone.

Concurrent loads for one ID share work. Successes and failures are cached for the loader session. Automatic calls never retry a cached failure. `retry: true` permits **one additional attempt after a settled failure**, not a replacement of pending/successful work. A successful explicit retry does not silently clear the session's automatic gate pause.

| Resource                                   | Bound                                                  |
| ------------------------------------------ | ------------------------------------------------------ |
| Whole extraction wait                      | 12 seconds across watch fetch and Defuddle work        |
| Watch response                             | 5 MiB                                                  |
| Other response / pasted input              | 2 MiB                                                  |
| Aggregate response bytes per load          | 12 MiB                                                 |
| Native requests per load / session         | 8 / 128                                                |
| Distinct session IDs                       | 32                                                     |
| Native fetch/body operations still pending | 3, including operations whose caller already timed out |
| Attempts per video                         | Initial attempt plus one explicit retry                |
| POST body                                  | 16 KiB                                                 |
| Parsed watch DOM                           | Shared 20,000-node / 64-level tree limit               |
| Escaped Markdown output                    | 1 MiB UTF-8                                            |
| Normalized prose                           | 512 Ki characters total, 8,192 per paragraph           |
| Paragraph count / timestamp range          | 10,000 / seven days                                    |

Three pending slots allow Defuddle's normal parallel chapter/player/inline-caption work. The watch allowance remains larger because the earlier ordinary pages were already 1.37–1.63 MB and include substantial UI/configuration data. Bounds reject excessive data rather than silently truncating a transcript.

Abort/deadline completion prevents late responses from starting later requests. Native pending slots are retained until the actual Fetch/body-consumption operation settles. The wrapper reads standard Response streams with byte bounds before exposing buffered responses to Defuddle.

### Native HTTP limitations — not security guarantees

The parent-owned `src/watch/http.ts` uses Obsidian `requestUrl`. That API accepts URL/method/headers/body but has **no redirect-error switch, final-URL reporting, or native buffering cancellation**.

Therefore:

- `redirect: 'error'` is a hint that standard Fetch can honor; **the native adapter cannot enforce it**. Known initial YouTube routes are validated, but an automatically followed native redirect chain cannot be proved safe by this wrapper.
- The wrapper rejects exposed redirects/final-URL changes when a transport reports them. A synthetic native Response may report neither. Recognized Google CAPTCHA bodies/statuses can still stop the pipeline afterward.
- `credentials: 'omit'` expresses intent. Explicit credential headers are rejected and no credential store is read. This does not independently prove every ambient-cookie behavior of Obsidian's native networking stack.
- Response byte checks bound wrapper consumption and parsing, **not an allocation already made by the native bridge** before it returns a Response. Deadline/abort stops waiting and subsequent work, not an uninterruptible native download.

No Electron-only API, Node downloader, proxy or mobile-incompatible network workaround was introduced to hide these limitations.

### Literal-safe import

`parsePastedTranscript` supports Defuddle output, WebVTT, SRT, copied timestamp labels and plain paragraphs. It retains real cue times, supports multiline prose, ignores VTT metadata, rejects malformed/reversed/excessive times and never invents timestamps for plain paragraphs.

Every ASCII prose punctuation character is emitted as a numeric HTML entity, including the ampersand of existing entity-looking input. Chapter titles are literal paragraphs, not headings. Prose cannot create executable code blocks, HTML, Markdown links, Obsidian wikilinks/embeds/tags, math, comments or frontmatter. Only generated timestamp labels and paragraph separators remain structural. No `## Transcript` heading is supplied; the guarded writer owns it.

## Earlier live probes, preserved as negative evidence

Before the successful parent CLI run, this worker made credential-free public curl requests on 2026-12-06:

| Endpoint                                                                                                                 | Observation                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`watch?v=jNQXAC9IVRw&hl=en`](https://www.youtube.com/watch?v=jNQXAC9IVRw&hl=en)                                         | First response HTTP 200, 1,368,267 bytes; initial player data but no caption tracks and verification text. One repeat inspected the assignment marker; its full playability status was not decoded then. |
| [`api/timedtext?v=jNQXAC9IVRw&lang=en&fmt=json3`](https://www.youtube.com/api/timedtext?v=jNQXAC9IVRw&lang=en&fmt=json3) | One guessed diagnostic URL, HTTP 200, zero-byte body. This was not a discovered signed-track request and proves no successful retrieval. The current wrapper does not construct guessed caption URLs.    |
| [`watch?v=M7lc1UVf-VE&hl=en`](https://www.youtube.com/watch?v=M7lc1UVf-VE&hl=en)                                         | HTTP 200, 1,629,631 bytes; actual `LOGIN_REQUIRED` / “Sign in to confirm you’re not a bot”, no tracks. The then-current loader rejected without a timedtext followup.                                    |

Total earlier worker probes: three watch GETs across two IDs and one timedtext GET. No cookies, auth, token bypass, proxies, downloaders or remote script execution. No additional YouTube probes followed during this Defuddle implementation. The later successful parent capture is separate evidence, not a reinterpretation of these failures.

## Other supplied plugin sources

The initial review also inspected primary implementations at pinned revisions:

- [Youtnote transcript fetching, `a8bf061`](https://github.com/khaldevmedia/obsidian-youtnote/blob/a8bf0615f09e8264210a25c3bda9bea823176b53/src/transcriptFetch.ts) and [its parser](https://github.com/khaldevmedia/obsidian-youtnote/blob/a8bf0615f09e8264210a25c3bda9bea823176b53/src/transcript.ts): InnerTube Android player calls and timedtext parsing, not evidence of a supported public download API.
- [YT Free transcript logic, `df22f64`](https://github.com/barkernotbob/obsidian-ytfree/blob/df22f64d2240fb9acd70e1cd5483c619c63e345b/src/transcript.ts), [mobile resolver](https://github.com/barkernotbob/obsidian-ytfree/blob/df22f64d2240fb9acd70e1cd5483c619c63e345b/src/mobile/innertube.ts), and [request research](https://github.com/barkernotbob/obsidian-ytfree/blob/df22f64d2240fb9acd70e1cd5483c619c63e345b/docs/RESEARCH-YOUTUBE-REQUESTS.md): downloader/mobile-client approaches and reported bot-check/request-budget problems.
- [Smart Media Notes README, `9204979`](https://github.com/nchuyj/obsidian-smart-media-notes/blob/9204979213d1d3996a8f8b915e74d348f78e9c07/README.md): SRT/VTT import and optional downloader/direct-stream support, with expiration/header/cookie caveats.

Those plugins were not installed or run and their implementation code was not copied. Defuddle is the user's subsequent explicit choice, not an inference that the other approaches satisfy this request.

## Verification and remaining uncertainty

`tests/watch-captions.test.mjs` runs the **real installed Defuddle async extractor** through an injected external Fetch seam. It covers inline metadata/timedtext, normal client fallback, authoritative transcript-only extraction, the actual capture format, literal rendering, gate latching despite swallowed errors, concurrent-session gates, caching/retry, abort/late-response races, the shared deadline, native pending slots, route escapes and resource ceilings. Global Fetch is replaced with a throwing sentinel, so tests cannot accidentally contact YouTube.

The full successful capture was also replayed offline, preserving all 270 timestamps. Caption tests, architecture/import regressions, TypeScript and scoped formatting are checked at handoff. Native bridge behavior, actual Obsidian playback/autoplay, guarded persistence and device behavior remain parent-owned evidence. Google's [IFrame reference](https://developers.google.com/youtube/iframe_api_reference#onAutoplayBlocked) documents autoplay blocking; error 153 means missing Referer/equivalent client identification. Requesting autoplay does not guarantee playback.

This remains **best-effort extraction using the user's chosen library**, not a promise of official arbitrary-video transcript access, every-network availability, native redirect enforcement, or service-policy approval.
