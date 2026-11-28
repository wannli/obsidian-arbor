---
created: 2026-11-24
status: extraction-core-implemented
---

# Article extraction

## Outcome and agreed scope

Turn a URL into readable article content through one capability shared by capture and feeds.
The existing Defuddle approach is satisfactory as the initial baseline.
Separate retrieval/extraction from the decision to write into an existing note.
Do not add remote extractors, AI fallbacks, authenticated scraping, or access-control bypasses speculatively.

## Agreed YAML status

| `extraction` value | Meaning |
| --- | --- |
| `pending` | Extraction was requested but has not produced a saved result. |
| `complete` | Extracted article content was successfully saved and verified. |
| `failed` | The attempt failed; the source URL and any existing content remain available. |
| Missing | Unspecified; not a failure or permission to overwrite. |

This property is independent of the reading state and validated through Fileclass.
It is optional on `article`, with no schema-level default. Capture requests set `pending` when extraction is needed.
An existing or locally written article does not request extraction merely by having its type or lacking this property.
Do not persist a transient `extracting` state that falsely implies a live worker after restart.
The property does not itself define a scheduler, retry trigger, or write permission.

## Source-inspected baseline

Reader `src/content/extract.ts` uses an injected network getter to retrieve HTML.
It restores supported streamed content, sanitizes the document, runs `defuddle/full` in-process, sanitizes the result, and converts it to Markdown.
The baseline is pinned in the [preservation audit](../../docs/research/261124-reader-preservation-audit.md).
Reader pins Defuddle 0.19.7; this is baseline provenance, not a selected Arbor dependency version.

The extractor disables its own background requests and rejects unsupported content types, restricted-page indicators, title-only results, and insufficient readable text.
These checks do not promise extraction from every website or prove semantic completeness of an article.
The current extraction return value is title plus Markdown; broader metadata extraction is not assumed implemented.

## Implemented isolated core

`src/article-extraction.ts` exports `extractArticle(url, get)`: the caller supplies an HTTP getter and receives `{ title, markdown }`, or an explicit failure. The core does not fetch through a global network API, write vault notes, mutate YAML, register a command, or schedule retries. It validates HTTP(S), 2xx HTML/XHTML, bounded inert DOM input, conservatively restores supported streamed boundaries, sanitizes before and after Defuddle, rejects title-only/short/restricted outcomes, and fails closed on selected active Obsidian Markdown syntax. It uses Defuddle 0.19.7 as the initial baseline; no live-site reliability is claimed.

Automated synthetic HTML tests cover extraction, streamed content, inert publisher scripts, unsafe/hidden markup, invalid responses and input limits. This is a reusable engine, **not a complete acquisition or persistence workflow**. In particular, do not infer that returned Markdown has been saved or that `extraction: complete` is warranted. The core is not yet wired into the plugin shell, capture, or feeds. Device and installed-host behavior remain unverified.

## Save and recovery behavior

Ordinary retry preserves user writing and only fills an eligible placeholder, following the audited capture rules.
Replacing an existing body is a separate, explicit action; failed retrieval leaves current content intact.
Set `complete` after verifying persistence, not just after Defuddle returns.
Missing status never authorizes a body replacement.

## Proposed verification

Test extracted output using fixture HTML, including supported streamed pages, empty/title-only content, unsafe markup, restricted pages, and non-HTML responses.
Separately test note persistence with source changes, dirty editors, cancellation, moves, and partial writes.
Assert saved bytes and status together; a displayed success or valid Markdown string alone is insufficient.

## Open details

See [extraction lifecycle](../../docs/planning/open-seams.md#extraction-lifecycle).
Define status handling for preexisting full text, feed-provided bodies, retries after a prior complete result, interrupted saves, and verified content with failed status persistence.
Failure detail storage, automatic retry timing, and worker lifecycle are not selected.
No new YAML keys beyond the agreed `extraction` property are chosen here.
