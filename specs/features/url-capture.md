---
created: 2026-11-24
status: manual-save-slice-implemented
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

## Manual save slice

Saving does not require a filename. A successful save requests shared extraction when online; offline capture remains available.

- **Save URL to Inbox** opens a URL-only dialog. Save creates or reuses the article, then opens it. Cancel before Save creates nothing.
- **Save link to Inbox** appears in Obsidian's external HTTP(S) link context menu. It saves immediately without a dialog or navigation.
- New notes use the configured article Fileclass and its actual binding alias, with `url`, `reading: inbox`, and `extraction: pending`. Their bodies start empty; extraction fills them only while they remain eligible and unchanged.
- Filenames come from the hostname and URL path, with unsafe characters removed and length bounded. Occupied names receive numeric suffixes. Query parameters remain part of URL identity, not filenames.
- Creation uses Obsidian's new-note location. Arbor does not configure Automatic Note Mover or rename articles after fetching.
- URL identity trims input, normalizes host/default ports, and removes fragments. Credential-bearing and non-HTTP(S) URLs are rejected.
- One matching Fileclass article is reused without changing its state or placement. Shared extraction may fill an empty pending match; existing writing remains untouched. Multiple matches report a conflict. Checks read current frontmatter and block on unreadable candidates or malformed membership responses. Fileclass's `null` explanation for an existing untyped note or schema definition is a non-article, not an API failure.
- Local saves are serialized. These checks do not reserve URLs across devices or other plugins. Hidden and `Templates` paths are excluded from the scan.
- Fileclass and the configured schema must be available before saving. Recognition failure after creation keeps the note and reports uncertainty. A create error is not retried automatically.

Successful saves, pending-article opening, and **Extract current article** use one shared extraction operation. Concurrent triggers for the same note share one request. Offline or transport-unavailable results leave `pending`; HTTP/content failures may set `failed` only on an unchanged placeholder. No polling worker, background scheduler, failed-article retry, or automatic filename improvement is added.

Synthetic tests cover capture, extraction handoff, automatic names, URL identity, conflicts, concurrent triggers, invalid input, placement/moves, and uncertain writes. The canonical `dev` sandbox has native checks for read/edit pagination, offline capture, automatic extraction after save/open, and the manual extraction command. Large-vault performance, custom required-field completion, and physical-device behavior remain unverified.

## Later preservation work

Bulk capture and native/QuickAdd recovery remain outside this slice. Their preserved behavior below is not an implementation claim.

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
