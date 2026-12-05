---
created: 2026-11-24
status: consolidated-draft
---

# Feeds

## Outcome and agreed scope

Keep existing Reader feed functionality in a separate module.
The user has no requested behavioral redesign of subscription management, refresh, deduplication, expiry, or retention protections.
Use Stream as Arbor's user-facing name for the existing Feed state.

## Preservation baseline

The [Reader audit](../../docs/research/261124-reader-preservation-audit.md) records exact source and test evidence.
Key behavior includes:

- RSS and Atom subscriptions saved before explicit refresh; no automatic startup or scheduled polling.
- Latest 20 entries per feed considered before deduplication and age filtering.
- Existing feed-provided text saved first; full-text extraction requested where currently appropriate.
- Local URL deduplication with conflicts surfaced instead of silently choosing among duplicates.
- Explicit deletion suppression recorded per subscription, with the existing scope and limitations.
- Unsubscribing preserves saved articles and provenance.
- Publication-based calendar-month expiry and existing content/reference/in-use protections.

These are source-inspected requirements to preserve, not Arbor runtime results.
Copying existing capture-folder settings or type keys is not authorized by preserving feed behavior.

## Proposed module interface

Feeds owns subscription acquisition and refresh decisions, plus its retention policy.
It requests shared extraction and note operations rather than owning another Defuddle pipeline.
It uses state management without requiring the reading interface to be open.

Proposed tests exercise subscription refresh and retention outcomes against fixture notes and network responses.
Verify saved bytes, skipped entries, deletion records, source protections, cancellation, and partial failures.
Use controlled clocks for calendar expiry and distinguish inspected tests from tests actually run.

## First implementation slice (branch `feat/feeds-first-slice`)

This branch implements offline add and explicit refresh commands/settings, RSS/Atom parsing, a latest-20-occurrences window, local URL reuse/conflict reports, per-subscription `deleted_urls` suppression on import, and creation of Fileclass-bound `reading: stream` notes in Obsidian's configured new-note location. Existing articles are never modified by refresh. Newly imported articles are automatically extracted as described below. Subscription options (`url`, `enabled`, `deleted_urls`) are managed in their ordinary Markdown/YAML notes; there is no second settings database. Feed text is imported as conservative literal text, not publisher Markdown or HTML. Tests use synthetic vault and XML fixtures, not a running Obsidian host.

**Still not implemented:** rich feed formatting, subscription editor UI, expiry, unsubscribe, scheduled polling, or personal-vault migration. Manual safe deletion is described below. This is not complete Reader feed parity. A new note whose Fileclass recognition or content save fails is retained and reported; retry only after inspecting it. Native-host and physical-device validation remain outstanding. Do not use the absence of expiry as permission to add a simpler destructive policy later.

## Extraction after refresh

Refresh completes after importing articles, without waiting for full-text extraction. Saved feed text is immediately available for reading. The import gate is released so another refresh, subscription add, or deletion need not wait for publishers. Extraction batches run sequentially, with at most two feed-batch workers across refreshes. Only successfully saved articles from each refresh enter its batch: old pending/failed/complete notes, URL matches, suppressed entries and uncertain creates/saves are not backfilled or retried.

The refresh notice reports new articles as they arrive, followed by an import summary. Full-text preparation has a separate, non-blocking summary of ready, deferred, unavailable and skipped outcomes. Background extraction does not open an automatic issues modal. Deleted queued articles are skipped; in-flight extraction still checks file identity and exact bytes before writing. Unload stops queued work without creating a persistent retry queue.

The composition root reuses the capture feature's identity-bound per-file extraction jobs. Creation saves frontmatter and feed text together, then verifies the note. Each import carries that exact snapshot; intervening edits stop extraction before retrieval or at the guarded save. Success replaces feed text with Defuddle Markdown and enriches the new note's scalar title from a meaningful page title. Other properties, publication date, feed provenance, comments and filenames remain unchanged. Generic hostname/untitled page titles leave the feed title intact. Offline/transport failures retain pending feed content; restricted/invalid pages retain feed content and receive a verified failed status. Existing populated articles still require confirmed re-extraction. There is no startup extraction, old-note backfill or access-control bypass. Background work belongs only to an explicit refresh or the existing open-article action. An article already extracted by opening it is skipped rather than reported as a changed-note conflict.

### App closure and reopening

The note is the recovery checkpoint, not an in-memory batch. Each import uses one create containing both metadata and feed text. Extraction saves full text, any imported title update, and completion status in one guarded replacement. There is no separate body-only write that can leave newly extracted text marked pending.

After closure, another explicit refresh discovers entries that were never saved and reuses existing URLs. It does not sweep old pending notes. Opening a pending article can retry extraction through the existing open-article action; completed and failed articles are not automatically retried. Offline pending articles retain their feed text. There is no startup worker, persistent job queue, automatic retry loop, or assumption that mobile operating systems keep Arbor running in the background.

An interrupted or unacknowledged save is never automatically repeated by the same operation. The persisted note may contain the prior pending text or the completed result; readback uncertainty is reported without rollback. Tests cover interruption around host save boundaries and fresh instances reading persisted notes, not filesystem durability or physical-device process termination.

### Conservative Sync and duplicate guard

Feed refresh requires a connected, healthy, settled Obsidian Sync provider when that core plugin is enabled. Local-only vaults remain supported. A narrow read-only compatibility adapter checks known provider lifecycle/activity flags and the open connection; unfamiliar enabled-provider shapes fail closed. No credentials, encryption keys or Sync settings are read or changed. Other sync providers are not covered.

The import guard waits up to three seconds for a 300ms quiet window, verifies that nonempty Markdown notes have metadata, and tracks dirty notes and vault/metadata/Fileclass index revisions. Each URL lookup receives a permit that is rechecked immediately before creating an article. A change during lookup, an indexed path that moved/disappeared, unverified metadata, Sync activity/error/pause/disconnection, or unload defers import rather than treating the article as absent. A failed initial readiness check sends no feed request. An unchanged vault/index revision reuses its settled window, while every permit still checks live readiness. Observed readiness failure invalidates that reuse. If readiness fails during imports, the run stops once and reports one interruption instead of waiting and reporting again for every remaining entry. Completed imports remain available and enter extraction; remaining entries are not claimed as checked. Once an owned article has been created, its guarded body save/extraction can finish even if Sync begins uploading it; only further creates require another permit.

Duplicate inspection is available on demand through **Arbor: Review duplicate articles**, which lists the URLs and paths without changing notes. No background duplicate scan or notice runs on startup or after Sync. During refresh, existing multiple matches block imports of that URL; the refresh issues list explains the skipped article and shows its note paths. Detection never merges, trashes or suppresses notes.

This is conservative local protection and post-Sync detection, **not** a distributed lock, a cross-device transaction, or a guarantee against simultaneous creations on disconnected devices. All importing devices need the updated build. Native compatibility is checked against Obsidian 1.15.1's observed read-only Sync shape; unknown future shapes defer imports. The user's live duplicate cleanup is a separate explicitly authorised operation, not plugin startup behavior.

### Refresh-flow verification boundary

The dedicated `fix/feed-refresh-flow` branch adds deterministic checks for shared-blocker short-circuiting, settled-window reuse and invalidation, independent import completion, bounded overlapping extraction batches, notification lifecycles, ordinary code-block extraction, and already-extracted article skips. These tests use synthetic vault and publisher fixtures. No phone benchmark or installed-host verification is claimed. Sandbox installation requires integration into `dev` in the main worktree.

### Follow-up verification boundary

The complete follow-up passes **489 automated tests**, including Sync readiness/compatibility, bounded settling and cancellation, revision revocation, final create-dispatch checks, moved-path lookup, read-only post-Sync audits and notification lifecycles. A read-only probe of the actual adapter against Obsidian 1.15.1 correctly deferred imports while the live provider was unsettled; no Sync settings or credentials were changed. The updated code is installed in the owned sandbox, but its isolated app still stalls in a macOS keychain call before debugger attachment, so the new native toolbar/layout/import flow has not been exercised there. No physical-device or distributed-transaction proof is claimed.

The compact-list/new-import/scoped-origin follow-up passes **469 automated tests**, including refresh → shared PendingArticleExtractor → real Defuddle → guarded body/title/status persistence, challenge-page fallback, bounded concurrency, no old-note backfill, and the exact newly-extracted-article deletion error caused by an unrelated broken short origin. Same-name ambiguity and real clipping references remain protected. This reproduces a plausible cause of the reported main-vault error; the user's vault has not been inspected.

Artifacts are installed in the owned sandbox, but native reload and the new visual/end-to-end fixture check are currently blocked: the isolated Obsidian process stalls inside a macOS keychain call before its debugger responds. A bounded retry did not resolve it. No keychain changes or personal-vault access were performed; the newly launched stalled test processes were stopped. Earlier native evidence below applies to the previous runtime, not proof of these follow-up changes.

## Manual safe deletion

The queue bars, sidebar actions and Delete article & next command use one feed-owned deletion service, composed in `main.ts`. It shares the feed host's operation gate with add/refresh so an in-flight refresh cannot reimport from a stale suppression snapshot. No automatic expiry or raw-trash fallback is added.

Topics, rendered highlights, authored vault links in the body or custom properties, and retained notes whose native `origin` resolves to the article protect the source. A protected result keeps the article and confirms `reading: done` through the state service before advancing. Source metadata, publisher URLs, literal code and HTML comments are not annotations. Existing clipping files, quotation text and origin links are never rewritten or deleted.

Negative origin proof uses cached properties and fresh vault/metadata events to scope candidate reads; it is not a rule that every unrelated unreadable note blocks every deletion. Dirty/uncached candidates and unresolved origins that could name this article require inspection. Broken origins with a different basename cannot identify this file and do not block unrelated deletion; positive retention still requires native link resolution, never name-based recovery. Genuine incomplete proof reports up to three blocking note paths and reasons. Reads are bounded to 200 candidates, 200 KB per candidate and 1 MB total; incomplete inspection blocks deletion. A fully qualified broken origin to another source does not block this article. Concurrent reference changes invalidate the proof.

A disposable feed article requires a stable, unambiguous subscription link, Fileclass feed membership, valid article/subscription URLs and a valid `deleted_urls` sequence. Suppression is appended and read back before recoverable vault-local trash. Subscription comments, unrelated properties and body are retained; byte-identical YAML formatting is not promised. Missing or malformed provenance blocks deletion rather than silently forgetting suppression. Already suppressed URLs are not appended again.

File identity, exact source bytes, Fileclass/configuration lifetime, source editors, unsaved buffers, duplicate reading panes and extraction jobs are guarded. Unload/conflicts stop undispatched work. A suppression write may persist while a later guard prevents trash; it is reported and never rolled back or retried. Native trash acknowledgement failures are unconfirmed, not permission to repeat deletion. The final local checks and dispatch are contiguous, but native trash is not an atomic cross-file or cross-device transaction.

For in-article deletion, navigation temporarily stages its same active reading leaf as an empty native view immediately before dispatch. This prevents Obsidian's file-deletion handler from closing the tab. The deletion service rechecks source/reference guards afterward, and a final UI guard refuses a retargeted pane. A kept original is restored after blocked dispatch; confirmed deletion advances in the retained tab. Read-only preview guards use public `getViewData()`, not the inactive editor buffer, which can legitimately lag reading metadata writes.

### Focused verification

Main-worktree `dev` passes `npm run check`: **453 tests**, formatting, metadata checks, strict types and build. The installed Arbor runtime was reloaded in the owned Obsidian 1.15.1 sandbox, with unchanged Fileclass 0.2.15. Native article-bar clicks verify ordinary recoverable trash and next-neighbour handoff, normalized feed suppression saved before trash, clipping-origin and authored-link protection into Done, unchanged clipping quotation/origin bytes, and missing-subscription refusal. Temporary live fixtures are removed; the two intentionally trashed articles remain recoverable in vault-local Trash.

Local evidence: `.sandbox/evidence/native-reading/safe-delete-host.json`, `safe-delete-wide-labels.png`, `safe-delete-narrow-labels.png`, and `safe-delete-blocked.png`. Installed JS/manifest/styles match `dist/`; the successful flow records no native console errors or uncaught exceptions. This focused check does not certify physical devices, popouts, movers, Sync or real-site extraction.

## Pending feed article extraction

New imports keep their feed-provided text, set `extraction: pending`, and store `feed` as a quoted wikilink to the subscription note, not a plaintext path.
Refresh extracts only its own successfully saved new imports, as described above. Older pending feed articles are not backfilled by refresh. Opening a pending feed article can still start the shared Defuddle extraction in the background while its feed text remains readable.
A successful extraction saves the inspected body's replacement and `complete` together, then verifies persistence before reporting success. An extraction failure preserves the feed text and sets `failed`; offline or unavailable retrieval stays `pending`.
Completed and failed articles are not automatically retried. Existing imports are not migrated or backfilled by refresh.

No original-body fingerprint is recorded. A pending article's feed wikilink authorizes replacement of its existing body, including writing saved before extraction starts. Exact-byte and editor checks protect changes made during extraction, but cannot distinguish earlier personal writing from imported content.
An article without a feed wikilink still requires an empty body for extraction. No new command is required; the existing extraction command remains available.

## Open integration details

See [feed retention and marking](../../docs/planning/open-seams.md#feed-retention-and-marking).
Arbor removes new standalone highlights, changes state labels, and delegates placement to Automatic Note Mover.
Map the old protection signals and persisted state representations explicitly before porting retention code.
Do not drop data protections or silently import the old hosted-highlight workflow to satisfy them.
