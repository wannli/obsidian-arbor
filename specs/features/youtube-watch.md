---
created: 2026-12-05
status: approved-for-implementation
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
