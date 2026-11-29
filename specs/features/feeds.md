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

This branch implements offline add and explicit refresh commands/settings, RSS/Atom parsing, a latest-20-occurrences window, local URL reuse/conflict reports, per-subscription `deleted_urls` suppression on import, and creation of Fileclass-bound `reading: stream` notes in Obsidian's configured new-note location. Existing articles are never modified. Subscription options (`url`, `enabled`, `deleted_urls`) are managed in their ordinary Markdown/YAML notes; there is no second settings database. Feed text is imported as conservative literal text, not publisher Markdown or HTML. Tests use synthetic vault and XML fixtures, not a running Obsidian host.

**Not implemented here:** full-text extraction for empty/summary-only entries, rich feed formatting, subscription editor UI, expiry, trash/deletion commands, reference protection, unsubscribe, scheduled polling, or personal-vault migration. This is not complete Reader feed parity. A new note whose Fileclass recognition or content save fails is retained and reported; retry only after inspecting it. Native-host and physical-device validation remain outstanding. Do not use the absence of expiry/delete commands as permission to add a simpler destructive policy later.

## Open integration details

See [feed retention and marking](../../docs/planning/open-seams.md#feed-retention-and-marking).
Arbor removes new standalone highlights, changes state labels, and delegates placement to Automatic Note Mover.
Map the old protection signals and persisted state representations explicitly before porting retention code.
Do not drop data protections or silently import the old hosted-highlight workflow to satisfy them.
