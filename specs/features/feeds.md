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

## Open integration details

See [feed retention and marking](../../docs/planning/open-seams.md#feed-retention-and-marking).
Arbor removes new standalone highlights, changes state labels, and delegates placement to Automatic Note Mover.
Map the old protection signals and persisted state representations explicitly before porting retention code.
Do not drop data protections or silently import the old hosted-highlight workflow to satisfy them.
