---
created: 2026-12-05
status: implementation-in-progress-desktop-revalidation-required
---

# YouTube Watch workspace

## Approval and boundary

Wannes approved the integrated recommendation and implementation/testing on a dedicated worktree/branch. He requested routing saved YouTube links of every supported form to a dedicated interface between Inbox and Stream. He subsequently approved the minimal persistence contract and the URL-routing, workspace-interaction, and guarded-persistence/clipping testing boundaries.

On 2026-12-06, he approved the complete flow using the existing Defuddle dependency: automatic transcript retrieval, active-view video loading and autoplay, transcript persistence, and clipping. This supersedes the earlier explicit **Load video**, no-autoplay acceptance. Native header **Open Markdown** and **Done** actions replace the custom Back control. Inactive restored tabs must not start playback or retrieval until activated.

This is an Arbor feature. No separate application, backend, Smry integration, API key, transcription provider, yt-dlp integration, download manager, channel-discovery system, migration, release, or push is authorized.

## Acceptance

- Watch appears between Inbox and Stream in reading navigation.
- Configured Fileclass article notes whose destination is YouTube appear in Watch, not prose reading queues. Recognize regular/mobile/music/short links, Shorts, live, embeds, playlists, and other YouTube pages. An ordinary article merely mentioning YouTube remains prose.
- Prefer `url`; use legacy `source` only when `url` is absent or blank. Do not rewrite legacy properties, move files, merge duplicate notes, or create a new reading state.
- Keep unsupported YouTube destinations and playlists visible with a truthful external handoff. Never pretend a playlist is one seekable video or expand it automatically.
- Route eligible note opening to a dedicated Watch detail view. Preserve deliberate Open Markdown and dirty/focused source-editor choices.
- An active Watch video automatically loads its embedded player and requests autoplay. Respect host autoplay restrictions; offer a play action if blocked. Inactive restored tabs do not load, play, or retrieve transcripts until activated. Pause and hide controls remain available. Leaving Watch pauses a ready player and destroys/cancels a pending autoplay player, so late iframe initialization cannot start hidden audio. Activation resumes an unfinished initial load.
- Provide a timestamped Open in YouTube fallback when embedding, connectivity, or video availability prevents playback. Autoplay is not a claim that every platform or video permits it.
- Enrich hostname-generated YouTube titles through official oEmbed. Preserve human titles, filenames, body text, and unrelated properties. Transcript append must not replace the title.
- Display saved transcript paragraphs as selectable text with explicit timestamp seeking. On active opening without a saved transcript, automatically attempt bounded retrieval using Defuddle 0.19.7 `.parseAsync()` and its actual `variables.transcript`. Never substitute a video description or generic extracted page content for a transcript.
- Append a retrieved transcript once through guarded source persistence, preserving the existing body, title, frontmatter, and unrelated properties. Detect an existing transcript and in-flight work to avoid duplicate requests or appends. Saved text remains readable and clippable offline without a new request.
- After a failure, show the cause and explicit **Get transcript** retry and **Paste transcript** import actions. Accept VTT, SRT, or plain text. Preserve supplied times; plain text has no invented times. Do not loop on rate limits, silently retry challenges, or bypass access controls.
- Follow video is optional. Manual reading disengages follow; an explicit action restores it. E-ink and offline use remain useful for saved text with video paused or hidden.
- Use native header **Open Markdown** and **Done** actions, not a custom Back button. Open Markdown preserves deliberate source access; Done uses existing explicit reading-state triage, not a new state. Returning to Watch restores selected item and surrounding context. Background arrivals must not reset the selected item to the first row.
- Watching, transcript-reading, and list positions remain distinct. Inspecting a timestamp does not replace saved watching position; Continue from here explicitly adopts it.
- Keep clipping uses the existing independent quotation writer, source provenance, retention rules, Fileclass validation, and conservative uncertain-write outcomes. Add an ordinary timestamped YouTube link when the selected passage has a supplied time; otherwise preserve source provenance without inventing a time. Do not create a media segment or new clipping type. Exact source mapping must reject stale/ambiguous selections.
- Empty/missing transcript, offline playback, unavailable player, missing dependency/schema, deleted or modified source, and uncertain writes have actionable feedback. Failed retrieval leaves existing source content intact and must not block saved-text reading or external handoff.
- Desktop/narrow layouts, touch-sized controls, keyboard selection/input guards, close/reopen, lifecycle cleanup, and player failure paths receive tests. Cover active/inactive restored tabs, autoplay rejection, automatic retrieval, explicit retry/import, guarded append, and clipping from appended text. Distinguish automated/native desktop evidence from unverified physical devices and Sync transport.

## Approved storage contract

- Optional Number `playback_seconds` on the source article note; finite nonnegative seconds. It travels with the file but does not certify Sync completion.
- Existing Input `bookmark` stores a bounded text quotation for transcript reading, never playback seconds.
- Selected Watch item and list scroll context use device-local workspace view state.
- Clippings retain their existing Fileclass binding and native source `origin`; the video-time return uses ordinary Markdown links.
- Watch membership derives from destination URL. Existing `reading` values remain unchanged except explicit user triage or existing clipping retention behavior.
- Supplied article schema gains the optional field. Existing schemas remain untouched by create-only schema loading; missing/wrong field declaration blocks progress writes with guidance, not video viewing. Do not silently add or upgrade a Number field. The authoritative `playbackSupported` capability gates progress writes and shows Number-field guidance without blocking transcript append or independently valid bookmark writes.
- Appending transcript text does not require `playback_seconds` or a new transcript property. It remains a guarded body append on a validated source article, not permission to bypass Fileclass, dirty-editor, or source-identity checks. Missing playback schema must not block transcript append or existing quotation clipping.
- Guarded compare-and-swap writes preserve unknown properties and existing body content, reject dirty editors and stale snapshots, verify readback, and never blindly retry uncertain writes. Transcript append adds only the transcript block; it does not replace authored content.

## Validation boundaries

1. URL classification and real queue/capture/open routing, including hostile URLs and legacy forms.
2. Actual list/detail controls and transcript selection through DOM/host entry points, with a controllable external player boundary.
3. Real progress/clipping services against vault/Fileclass boundary doubles, plus native synthetic-vault checks after feature integration into `dev`.
4. Separate deterministic offline/native smoke from the opt-in live check: `npm run test:watch:live:host` runs `scripts/check-watch-live-host.mjs` against `https://www.youtube.com/watch?v=oXqDllZfe5g`. The live check attempts real transcript retrieval and the autoplay iframe. When CDP exposes the video frame, inspect actual video `paused` and `currentTime`; an iframe's presence alone is not proof of playback. Record unavailable frame inspection or blocked network access as a limitation, not a pass.

### Native HTTP transport limits

Obsidian's native `requestUrl` transport does not expose redirect control, request cancellation, or streamed response-body limits. Application validation, wait timeouts, and post-response size checks must not be presented as preventing a redirected request, aborting an in-flight download, or bounding network allocation. A stale or timed-out result must not mutate the source. Report challenge and rate-limit failures without bypassing them or silently retrying.

The sandbox may only be generated from `dev` in the repository's main worktree. Feature work remains on `feat/youtube-watch` until integration is safe. No personal vault is a runtime test target.

## Current implementation and validation status — 2026-12-06

The newly approved auto-load/autoplay, native-header, and Defuddle transcript flow is **work in progress**. The earlier native pass below validates the previous explicit-load implementation only. It does not validate these revisions or establish that the updated runtime is integrated, built, or installed in any vault.

A parent-run Defuddle CLI succeeded for one public video after the user disabled their VPN. The inspected artifact contains a real timestamp-bearing `variables.transcript`, not merely the description. This is extraction feasibility evidence, not an Obsidian runtime, persistence, or clipping pass. See [the dated Defuddle validation note](../../docs/research/261206-defuddle-youtube-validation.md).

The parent session reports implementation of deactivation cleanup for ready and pending players, activation of unfinished initial loads, and the independent `playbackSupported` capability. These reports are not native acceptance evidence. The opt-in live host probe is separate from the offline smoke; no result from the new probe is recorded yet.

Pending acceptance includes the full automated suite and native synthetic-vault validation of the revised flow: activation-gated autoplay/retrieval, late iframe initialization after deactivation, failure feedback and explicit retries/imports, guarded append without duplicates, preservation of authored source data, native header actions, clipping, and independent progress. Verify missing playback schema does not poison transcript append or bookmark writes. The parent session owns these checks. Physical mobile/e-ink behavior and real Sync transport remain unverified.

## Historical validation recorded on 2026-12-05

The earlier explicit-load feature was integrated locally into main-worktree `dev`, then built and installed only in the owned synthetic vault. No push or release was performed. The results below are historical; they must not be read as a pass for the 2026-12-06 revisions.

- `npm run check` passes formatting, strict types, all **549 automated tests**, and the browser build. Independent Standards and Spec rechecks report no outstanding actionable findings.
- `npm run test:watch:host` passes automatic file-open routing, Watch placement, real DOM-range clipping, native origin and timestamp links, selected-row return, close/reopen, offline/missing-transcript feedback, and desktop/390px screenshots. Its report contains no captured app exceptions.
- A native missing-field probe kept the transcript readable and source bytes unchanged. Saving explained the required Number field. Only the owned synthetic article schema was then explicitly extended, with a backup; production schema loading still preserves existing definitions.
- The live desktop probe fetched the official title for `M7lc1UVf-VE`, preserving the filename and transcript. Explicit Load remained paused at 12 seconds for 12 seconds. An actual play click then produced persisted progress at 17 seconds.
- Native testing caught and corrected a same-video refocus reset, unavailable brand icon, unbound browser timers, and an initial YouTube seek that unexpectedly started playback. Regression tests cover these distinctions.

Reports and screenshots remain under `.sandbox/evidence/native-reading/watch-*` in the main worktree. The live probes and failed-run fixtures were identity/content-verified before cleanup.

**Not verified:** physical iPhone/iPad/BOOX input, e-ink behavior, and real Sync transport. The 390px desktop viewport is not a phone test. Plugin-created iOS embeds can still fail with YouTube Error 153; omitting a fabricated API origin does not establish a fix. Saved transcripts/clippings and Open in YouTube remain the fallback. See [the source-backed mobile review](../../docs/research/261205-youtube-mobile-plugin-references.md).

The additional legacy queue-footer host check lacked its required open prose article/backlinks context and was not a pass. Watch acceptance and automated prose regression tests passed independently.
