---
created: 2026-11-24
status: extraction-capture-adapter-implemented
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

Automated synthetic HTML tests cover extraction, streamed content, inert publisher scripts, unsafe/hidden markup, invalid responses and input limits. A separate `extractIntoNewArticle` coordinator in `src/capture/extraction-save.ts` supports a verified empty pending article or replacement of a pending feed article whose `feed` property is a wikilink, with the configured Fileclass alias and article-class role, matching URL and `extraction: pending`. Its caller must supply the exact inspected snapshot and a store bound to that note's identity with atomic compare-and-replace semantics. It refuses stale or populated non-feed notes, saves body and `complete` together in one guarded replacement, verifies the resulting bytes, and reports conflicts or uncertain writes without retrying them. On an extraction failure it writes `failed` only if the unchanged placeholder and resulting status can be verified. An unacknowledged save retains whatever persisted; no rollback or automatic retry occurs. There is no separate body/status transition to interrupt.

The coordinator, Obsidian vault adapter (`src/article-extraction-host.ts`), and bounded create-and-extract action (`src/article-capture.ts`, `src/article-extraction-command.ts`) have synthetic tests. The action requires the user to choose a **new** filename, uses Obsidian's configured new-note parent, creates the configured article class (initially `article`) with `url`, `reading: inbox`, and `extraction: pending` through the configured Fileclass alias, waits for Fileclass's public `explain` recognition, then invokes extraction. It never modifies an existing note; an occupied filename fails. It does not scan for duplicate URLs, perform bulk/native/offline capture, complete additional custom required fields, or retry. These are unresolved capture contracts, not silently solved here.

Both extraction commands are registered in `src/main.ts`. **Extract current article**, successful URL saves, and opening a pending article use `PendingArticleExtractor`. It verifies Fileclass membership, an HTTP(S) URL, pending status, and exact current bytes. An ordinary pending article must have an empty body; a pending article with a feed wikilink may instead replace its inspected feed-provided body. Concurrent triggers share one job per `TFile`. Offline and network-transport failures retain pending status without writing `failed`.

The vault adapter follows file identity across renames and uses `Vault.process` comparisons before every write. The legacy create-and-extract path still refuses open source editors. The shared pending-note path permits editing panes only when every buffer matches saved bytes, rechecks inside the atomic write, and waits for Obsidian to synchronise its own write before advancing status. It never replaces an editor buffer directly. Configuration changes, unload, deletion, replacement, authored text, and divergent editor buffers prevent writes. Fileclass membership is rechecked before the guarded save, allowing a bounded indexing delay.

Synthetic tests cover these guards and recovery paths. `npm run test:extraction:host` checks automatic save/open extraction, offline capture, and the manual command against a short-lived loopback HTML fixture server. It verifies saved content/status and exactly one retrieval per article in the canonical sandbox. Physical-device, cross-device, and real-site reliability remain unverified. A returned Markdown string alone does not imply persistence. Opening now waits for reading-position entry (including the dog-ear write) before starting automatic extraction, so Arbor's own opening metadata does not invalidate the extraction snapshot.

## Newly imported feed articles

Explicit feed refresh queues only its newly created, verified articles for the shared extractor. Import completion does not await full text. Feed batches run sequentially with at most two workers, including across overlapping refreshes. Removed queued notes and articles already extracted by opening them are skipped without retrieval or writes. Exact import snapshots protect writing made before a queued job starts as well as edits during retrieval. This path alone may save a meaningful extracted title along with the verified completion status, patching only the scalar title range. Existing article titles and filenames are not refreshed automatically; old pending articles are not swept. Source/publication metadata and unrelated frontmatter stay intact. Failed/offline extraction keeps the imported feed body and title, with failed/pending status respectively.

Ordinary publisher code blocks are retained as unlabeled fences, not active plugin blocks. Fence-language checks cannot cross a newline into the code body. Existing template, Dataview and other active-syntax restrictions remain; this is not a general relaxation of publisher-content validation.

## Save and recovery behavior

Opening a pending feed article authorizes background extraction and replacement of its inspected body. Feed imports retain their initial text until extraction succeeds and use a wikilink in `feed` as provenance.
No body fingerprint is stored: writing saved before extraction begins is not distinguished from imported text. Writes still require the exact inspected bytes, unchanged Fileclass configuration, stable file identity and matching editor buffers.
Failure preserves the existing body. Extraction failures set `failed`; offline and transport failures leave `pending`. Failed and completed notes do not automatically retry.
Ordinary non-feed extraction still requires an eligible empty placeholder. Existing imports without the pending state and feed wikilink are not migrated.
Save `complete` with the extracted body in one guarded replacement; report success only after verifying persistence, not just after Defuddle returns. On reopening, completed results are not re-fetched. Pending notes can use the existing open-article extraction path; refresh does not backfill them.

Network-activity/robot challenges and recognizable browser-verification interstitials are restricted outcomes even when HTTP 200 supplies enough text for Defuddle. Synthetic fixtures reproduce the network-activity page previously saved as complete; ordinary reporting about network activity remains extractable. This does not bypass access controls, certify all challenge providers, or retroactively rewrite previously saved complete notes. Automatic eligible extraction records failure while preserving its inspected body; failed confirmed re-extraction keeps the original body/status.
Missing status never authorizes a body replacement.

## Confirmed re-extraction

The refresh icon in either article bar offers explicit re-extraction, including for completed, failed, populated, or status-less articles. It is not a silent retry or queue-list refresh.
The confirmation names the article and warns that local edits and inline links in its body will be replaced. Cancel, dismissal, and unload decline the replacement. No retrieval or write occurs before confirmation.
The inspected snapshot is captured before the dialog. Note changes during confirmation abort before retrieval. Changes during retrieval prevent replacement.
The action uses the configured Fileclass article role, an HTTP(S) URL, stable file identity, matching editor buffers, and membership checks. It shares the pending extractor's per-file job lock. An active-article change or unload cancels its write permission.
Successful refresh saves the new body and `extraction: complete` in one guarded write and verifies readback. Other frontmatter and separate clipping notes are retained. It does not advance to another article.
Retrieval or extraction failure keeps the original bytes and status. Conflicting or uncertain writes are reported without retry or rollback. Automatic extraction remains restricted to eligible pending articles.

## Proposed verification

Test extracted output using fixture HTML, including supported streamed pages, empty/title-only content, unsafe markup, restricted pages, and non-HTML responses.
Separately test note persistence with source changes, dirty editors, cancellation, moves, and partial writes.
Assert saved bytes and status together; a displayed success or valid Markdown string alone is insufficient.

## Open details

See [extraction lifecycle](../../docs/planning/open-seams.md#extraction-lifecycle).
Confirmed manual re-extraction selects status handling for existing text and retries after completion. Automatic retry timing, interrupted saves, and recovery from uncertain writes remain open.
Failure detail storage, automatic retry timing, and worker lifecycle are not selected.
No new YAML keys beyond the agreed `extraction` property are chosen here.
