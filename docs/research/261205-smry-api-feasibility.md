---
created: 2026-12-05
---

# smry.ai API feasibility for Arbor YouTube transcripts

## Answer and recommendation

**Yes, smry.ai publishes a supported developer API. No, the reviewed contract does not establish a timestamped YouTube transcript API suitable for Arbor's synchronized transcript view.** Its official OpenAPI documents full-text extraction, bounded reading, and passage search. The extraction response contains a text string, not caption cues with start times and durations. [1]

Keep smry behind the optional external transcript-service boundary. Do not select it as Arbor's timed-transcript provider yet. It is a candidate for an explicitly enabled **plain-text transcript** feature, subject to verification, privacy consent, and terms review. Never invent timestamps from paragraph positions.

Before implementation, ask smry whether a documented, supported API returns original YouTube caption cues with timing, language/track selection, and completeness metadata. Also confirm permission for this third-party plugin use and mobile-client support. This is a recommendation, not an implementation decision.

## Scope and method

This research used only smry's public website and linked official documentation. Fifteen bounded, read-only documentation GETs succeeded with HTTP 200 in this session, including one repeat fetch of OpenAPI and HTML/Markdown versions of the limits reference. Requests used a descriptive `Arbor-feasibility-research/1.0` user agent. A separate parent session reported a homepage HTTP 403; access from that environment remains unverified. No challenge bypass or credential/cookie collection occurred.

No extraction API, reader-with-source-URL request, or video request was made. A live demo was optional, not necessary to identify the missing timing contract. No account was created, secret used, paid request made, or user content sent. No broad search, repository lookup, private API inspection, subagent, production edit, commit, or vault access occurred.

## Evidence: supported interfaces, not guessed routes

The homepage links the developer console, documentation index, pricing document, and `https://api.smry.ai/openapi.json`. The index links authentication guidance, the public reader, and the same OpenAPI document. This establishes first-party association without relying on search results or third-party claims. [2][3]

| Interface | Officially documented behavior | Arbor implication |
| --- | --- | --- |
| `POST https://api.smry.ai/v1/articles/extract` | Accepts `{ "url": "<public source URL>" }`. Returns `{ "article": ... }` with complete clean text. Authentication required. [1][4] | Supported candidate for text extraction, not a timed-cue contract. |
| `POST /v1/articles/read` | Token-budgeted text window, paragraph anchors, outline, and `nextCursor`. Authentication required. [1][4] | Must follow continuation for complete text. Anchors are not video times. |
| `POST /v1/articles/search` | Matching source passages rather than the whole text. [1][4] | Not a full transcript retrieval operation. |
| `GET https://smry.ai/api/llm/article?format=agent&url=<encoded-public-URL>` | Explicitly documented anonymous extraction on demand. One paragraph per line; metadata in response headers. [5] | Publicly documented, not merely an inferred website-internal request. Still no documented cue timing. |
| `https://r.smry.ai/` public URL prefix | Anonymous public reading without login, cookies, or an API key. [3][6] | Another public text-reading interface, not proof of timed transcripts. |

OpenAPI identifies the production server and specification version `1.0.0`. This is a published integration contract, not evidence of an SLA or permanent endpoint availability. The terms permit feature, limit, and integration changes. [1][10]

No public source repository was needed or inspected. No undocumented website route should substitute for these documented interfaces.

## Evidence: transcript text versus timestamped captions

The full product documentation says public YouTube videos with available captions/transcripts use a transcript-specific retrieval path. It says smry can present the transcript as text, summarize it, and use it as chat context. [7]

The YouTube page says it retrieves actual creator-added or auto-generated YouTube captions. It supports public captioned videos, including Shorts; private or age-restricted videos may not work. These are provider statements, not independently tested coverage guarantees. [8]

Crucially, that page advertises: **“No timestamps clutter … just clean text.”** Its illustrative UI includes time labels, but that is not an API schema or response example. It cannot establish a supported timed-transcript interface. [8]

The OpenAPI `Article` schema documents:

- `content`: a string, plus title, source URL, language, and other article metadata.
- `contentCharacters`, `returnedCharacters`, and `truncated` for assessing returned content.
- `source`, `cacheHit`, and `qualityStatus` for extraction context.
- No documented cue array, cue start/end times, durations, subtitle-track selector, or VTT/SRT response. [1]

The agent reference says retrieval returns extracted verbatim content rather than summaries. Its paragraph anchors are citation positions. They must not be interpreted as seconds. [5]

**Conclusion:** full transcript text is a documented product capability, and full-text extraction is a documented API capability. Their combination makes plain-text YouTube extraction plausible, but its actual API output and completeness remain untested. Full timestamped transcript retrieval is **not established** by the reviewed documentation.

## Authentication, quotas, and cost

REST supports scoped OAuth Authorization Code with PKCE, a personal key in `Authorization: Bearer`, or the documented `X-API-Key` alternative. Read operations use `smry:read`. Every signed-in plan, including Free, can create personal keys. The anonymous public reader is separate and needs no credential. [1][6]

Published account-level developer limits are: [9]

| Plan | Operations | Fresh extractions | Active keys | Standard price |
| --- | --- | --- | --- | --- |
| Free | 60/minute; 2,000/day | 10/minute; 100/day | 2 | $0 |
| Patron | 120/minute; 10,000/day | 30/minute; 500/day | 5 | $6/month or $36/year |
| Pro | 120/minute; 10,000/day | 30/minute; 500/day | 20 | $80/month or $768/year |

Prices come from the canonical pricing document, marked last verified 2026-08-26. Checkout controls final billing and taxes. Pro does not increase extraction/request budgets over Patron in the limits reference. [9][11]

Cached developer reads spend operations but not fresh extractions. Quotas belong to the account, not each key. `GET /v1/me` reports current account limits. Handle `429`, its error code, `Retry-After`, and minute/daily scope without retry loops. [9]

Do not apply these authenticated API quotas to the anonymous reader: its equivalent numerical limits were not established here. Free transcript-reading claims do not imply unlimited anonymous automation. [5][8][9]

## Privacy and terms

Submitting a video URL discloses that URL to smry. The privacy policy allows temporary content caching and describes IP, usage, and device-data collection. Service providers and authorized personnel may process information for operational purposes. Retention is purpose-based rather than a fixed transcript/API retention period. The service operates from the United States and may process data in other countries. [12]

Optional chat sends messages to third-party AI providers. Extraction should not silently enable summaries, chat, library synchronization, or uploads. The policy's statement that personal information is not sold is not a zero-retention or no-third-party-processing promise. [12]

The terms describe personal, non-commercial reading and research, preserve source-content restrictions, and place copyright responsibility on the user. They prohibit unauthorized automation, access-control circumvention, and reselling or providing a competing/service-bureau offering without permission. The documented API authorizes integration access technically; it does not settle every distribution, commercial-use, or content-rights question for Arbor. Use each user's own authorized access rather than a shared embedded provider key. Obtain clarification before offering a centralized transcript service. [10]

A successful extraction would not approve unauthenticated YouTube scraping or establish rights to retain or redistribute captions. This research does not change Arbor's existing restriction on that approach.

## Client-side Obsidian and mobile feasibility

**Design inference, not a tested integration:** documented HTTPS text/JSON requests make a client-side adapter plausible without a desktop-only executable. However, the reviewed sources do not establish CORS behavior for Obsidian origins, mobile WebView compatibility, OAuth redirect support, or safe credential storage inside an Obsidian plugin. No runtime test occurred.

smry's own mobile-browser support is not evidence that an Obsidian mobile integration works. Its documentation describes a responsive web app, not native iOS/Android apps. [7]

The authentication guide says never to place credentials in URLs, browser bundles, repositories, prompts, or source documents. Do not ship a shared secret. A user-supplied runtime key would still need an approved protected-storage design; OAuth would need a verified PKCE/redirect flow. [6]

Any future adapter should be explicit opt-in, send only the selected public video URL, disclose the provider and data transfer, preserve provenance, surface truncation and failures, and cache locally only under the approved feature policy. A plain-text result must not satisfy a timed-caption interface by fabricating timing.

## Remaining gates

1. **Timed data:** official documented endpoint and sample response with original caption text and cue times; language, track, and completeness semantics.
2. **Runtime:** a separately authorized free public-video test, then desktop/mobile compatibility checks. No retrieval success is claimed here.
3. **Account/client setup:** appropriate OAuth or personal-key handling, mobile storage, CORS/native-request behavior, and error handling.
4. **Terms and privacy:** permission for Arbor's intended integration/distribution and acceptable retention/subprocessor exposure.
5. **Reliability:** coverage, latency, maximum transcript size, caption changes/cache freshness, and version/deprecation policy. The reviewed evidence does not settle these.

Until these gates close, retain the optional service boundary and existing approved transcript inputs. Do not add a production smry integration based on marketing alone.

## Primary sources

All sources were retrieved during this research burst; no secondary sources were used.

1. [Official OpenAPI](https://api.smry.ai/openapi.json) — production server, operations, authentication, and response schemas.
2. [smry homepage](https://smry.ai/) — links establishing the official developer-documentation chain.
3. [Documentation index](https://smry.ai/llms.txt) — official interface and policy links.
4. [Read a URL guide](https://smry.ai/docs/guides/articles) — extraction, reading, search, and failure behavior.
5. [Agent reference](https://smry.ai/agents.txt) — documented anonymous endpoint, paragraph format, and verbatim extraction boundary.
6. [Authentication guide](https://smry.ai/auth.md) — anonymous access, OAuth, personal keys, credential protection, and revocation.
7. [Complete product documentation](https://smry.ai/llms-full.txt) — YouTube retrieval path, transcript capability, and mobile product boundaries.
8. [YouTube transcript page](https://smry.ai/youtube-transcript) — caption sources, coverage claims, and timestamp-free text positioning.
9. [Rate limits reference](https://smry.ai/docs/reference/limits.md) — account-level budgets, cache accounting, headers, and runtime limits.
10. [Terms of Service](https://smry.ai/terms) — effective July 25, 2026; usage, rights, automation, and service restrictions.
11. [Canonical pricing](https://smry.ai/pricing.md) — standard prices and plan features.
12. [Privacy Policy](https://smry.ai/privacy) — effective August 25, 2026; URL processing, caching, providers, retention, and transfers.
