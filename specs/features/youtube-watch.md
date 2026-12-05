---
created: 2026-12-05
status: implemented-desktop-validated
---

# YouTube Watch workspace

## Approval and boundary

Wannes approved the integrated recommendation and implementation/testing on a dedicated worktree/branch. He requested routing saved YouTube links of every supported form to a dedicated interface between Inbox and Stream. He subsequently approved the minimal persistence contract and the URL-routing, workspace-interaction, and guarded-persistence/clipping testing boundaries.

This is an Arbor feature. No separate application, backend, transcription provider, channel-discovery system, migration, release, or push is authorized.

## Acceptance

- Watch appears between Inbox and Stream in reading navigation.
- Configured Fileclass article notes whose destination is YouTube appear in Watch, not prose reading queues. Recognize regular/mobile/music/short links, Shorts, live, embeds, playlists, and other YouTube pages. An ordinary article merely mentioning YouTube remains prose.
- Prefer `url`; use legacy `source` only when `url` is absent or blank. Do not rewrite legacy properties, move files, merge duplicate notes, or create a new reading state.
- Keep unsupported YouTube destinations and playlists visible with a truthful external handoff. Never pretend a playlist is one seekable video or expand it automatically.
- Route eligible note opening to a dedicated Watch detail view. Preserve deliberate Open Markdown and dirty/focused source-editor choices.
- Playback is embedded on explicit Load video; no autoplay. Provide a timestamped Open in YouTube fallback when embedding, connectivity, or video availability prevents playback.
- Enrich hostname-generated YouTube titles through official oEmbed. Preserve human titles, filenames, body text, and unrelated properties.
- Display existing saved transcript paragraphs as selectable text. Recognize common timestamps and provide explicit seeking. No transcript network request or source rewrite is required to view a video.
- Follow video is optional. Manual reading disengages follow; an explicit action restores it. E-ink and offline use remain useful for saved text without loading video.
- Back to list restores selected item and surrounding context. Background arrivals must not reset the selected item to the first row.
- Watching, transcript-reading, and list positions remain distinct. Inspecting a timestamp does not replace saved watching position; Continue from here explicitly adopts it.
- Keep clipping uses the existing independent quotation writer, source provenance, retention rules, Fileclass validation, and conservative uncertain-write outcomes. Add an ordinary timestamped YouTube link, not a media segment or new clipping type. Exact source mapping must reject stale/ambiguous selections.
- Empty/missing transcript, offline playback, unavailable player, missing dependency/schema, deleted or modified source, and uncertain writes have actionable feedback.
- Desktop/narrow layouts, touch-sized controls, keyboard selection/input guards, close/reopen, lifecycle cleanup, and player failure paths receive tests. Distinguish automated/native desktop evidence from unverified physical devices and Sync transport.

## Approved storage contract

- Optional Number `playback_seconds` on the source article note; finite nonnegative seconds. It travels with the file but does not certify Sync completion.
- Existing Input `bookmark` stores a bounded text quotation for transcript reading, never playback seconds.
- Selected Watch item and list scroll context use device-local workspace view state.
- Clippings retain their existing Fileclass binding and native source `origin`; the video-time return uses ordinary Markdown links.
- Watch membership derives from destination URL. Existing `reading` values remain unchanged except explicit user triage or existing clipping retention behavior.
- Supplied article schema gains the optional field. Existing schemas remain untouched by create-only schema loading; missing/wrong field declaration blocks progress writes with guidance, not video viewing.
- Guarded compare-and-swap writes preserve unknown properties/body, reject dirty editors and stale snapshots, verify readback, and never blindly retry uncertain writes.

## Validation boundaries

1. URL classification and real queue/capture/open routing, including hostile URLs and legacy forms.
2. Actual list/detail controls and transcript selection through DOM/host entry points, with a controllable external player boundary.
3. Real progress/clipping services against vault/Fileclass boundary doubles, plus native synthetic-vault checks after feature integration into `dev`.

The sandbox may only be generated from `dev` in the repository's main worktree. Feature work remains on `feat/youtube-watch` until integration is safe. No personal vault is a runtime test target.

## Validation recorded on 2026-12-05

The feature was integrated locally into main-worktree `dev`, then built and installed only in the owned synthetic vault. No push or release was performed.

- `npm run check` passes formatting, strict types, all **549 automated tests**, and the browser build. Independent Standards and Spec rechecks report no outstanding actionable findings.
- `npm run test:watch:host` passes automatic file-open routing, Watch placement, real DOM-range clipping, native origin and timestamp links, selected-row return, close/reopen, offline/missing-transcript feedback, and desktop/390px screenshots. Its report contains no captured app exceptions.
- A native missing-field probe kept the transcript readable and source bytes unchanged. Saving explained the required Number field. Only the owned synthetic article schema was then explicitly extended, with a backup; production schema loading still preserves existing definitions.
- The live desktop probe fetched the official title for `M7lc1UVf-VE`, preserving the filename and transcript. Explicit Load remained paused at 12 seconds for 12 seconds. An actual play click then produced persisted progress at 17 seconds.
- Native testing caught and corrected a same-video refocus reset, unavailable brand icon, unbound browser timers, and an initial YouTube seek that unexpectedly started playback. Regression tests cover these distinctions.

Reports and screenshots remain under `.sandbox/evidence/native-reading/watch-*` in the main worktree. The live probes and failed-run fixtures were identity/content-verified before cleanup.

**Not verified:** physical iPhone/iPad/BOOX input, e-ink behavior, and real Sync transport. The 390px desktop viewport is not a phone test. Plugin-created iOS embeds can still fail with YouTube Error 153; omitting a fabricated API origin does not establish a fix. Saved transcripts/clippings and Open in YouTube remain the fallback. See [the source-backed mobile review](../../docs/research/261205-youtube-mobile-plugin-references.md).

The additional legacy queue-footer host check lacked its required open prose article/backlinks context and was not a pass. Watch acceptance and automated prose regression tests passed independently.
