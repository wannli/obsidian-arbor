---
created: 2026-11-24
status: consolidated-draft
---

# URL capture

## Outcome and agreed scope

Preserve useful Reader manual capture behavior in a separate module.
Saving a URL and obtaining a full article are separate capabilities; capture may succeed while extraction is pending or fails.
Manually saved articles enter Inbox. Capture does not require a mounted reading interface.

## Preservation baseline

Use the [Reader audit](../../docs/research/261124-reader-preservation-audit.md) for exact limits and source/test references.
Preserve single and bulk URL capture, input normalization/validation, local deduplication, conflict reporting, and partial-success handling.
Retain already saved items if a later capture fails or the user cancels a bulk operation.
Keep browser-link saving from interrupting the current article.
Preserve supported native/QuickAdd and offline placeholder capture behavior without overwriting authored text.
Native capture can create duplicates; local checks are not a distributed cross-device reservation.

Capture uses shared extraction rather than containing its own Defuddle implementation.
The extraction spec owns `extraction` status semantics.

## Proposed verification

Candidate seam: capture requests produce saved-note outcomes and a separate extraction request/outcome.
Use normalized URL, duplicate/conflict, bulk cancellation, offline, and native-placeholder fixtures.
Inspect actual saved notes, unchanged existing bodies, and partial outcomes rather than user-facing success text alone.

## Open integration details

See [typed schemas and persisted state](../../docs/planning/open-seams.md#typed-schemas-and-persisted-state).
Reader discovers native captures using `type: article`; Arbor requires Fileclass-backed typing.
Determine compatibility with native entry points and provider validation rather than silently changing their contract.
Reconcile richer required fields with offline capture before implementation.
Obsidian's new-note location and Automatic Note Mover replace Reader-owned folder routing; no migration is implied.
