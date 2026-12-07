---
created: 2026-12-05
status: pinned-video-clipping-parity-native-validation-pending
---

# YouTube Watch workspace

## Approval and boundary

Wannes approved the integrated recommendation and implementation/testing on a dedicated worktree/branch. He requested routing saved YouTube links of every supported form to a dedicated interface between Inbox and Stream. He subsequently approved the minimal persistence contract and the URL-routing, workspace-interaction, and guarded-persistence/clipping testing boundaries.

On 2026-12-06, he approved the complete flow using the existing Defuddle dependency: automatic transcript retrieval, active-view video loading and autoplay, transcript persistence, and clipping. This supersedes the earlier explicit **Load video**, no-autoplay acceptance. Native header **Open Markdown** and **Done** actions replace the custom Back control. Inactive restored tabs must not start playback or retrieval until activated.

Later user feedback approved a new UI phase: keep the video fixed above independently scrolling transcript prose, seek by clicking the prose, always follow playback except during active text selection, and remove redundant titles, visible time prefixes, per-line play buttons, Load/Hide/Follow toggles, and routine save labels. This supersedes the earlier optional-follow and hide-control contract. Preserve explicit inspection/adopt-resume semantics through contextual native-header actions; do not silently change progress when inspecting text.

The user then clarified that clipping must work the same way as normal articles. Reuse the existing Keep/Open clippings commands, reverse index, source highlights, captured-owner pills, and type/relationship editor in Watch. This is parity with the existing workflow, not a new capture interface, store, or annotation entity.

This is an Arbor feature. No separate application, backend, Smry integration, API key, transcription provider, yt-dlp integration, download manager, channel-discovery system, migration, release, or push is authorized.

## Acceptance

- Watch appears between Inbox and Stream in reading navigation.
- Configured Fileclass article notes whose destination is YouTube appear in Watch, not prose reading queues. Recognize regular/mobile/music/short links, Shorts, live, embeds, playlists, and other YouTube pages. An ordinary article merely mentioning YouTube remains prose.
- Prefer `url`; use legacy `source` only when `url` is absent or blank. Do not rewrite legacy properties, move files, merge duplicate notes, or create a new reading state.
- Keep unsupported YouTube destinations and playlists visible with a truthful external handoff. Never pretend a playlist is one seekable video or expand it automatically.
- Route eligible note opening to a dedicated Watch detail view. Preserve deliberate Open Markdown and dirty/focused source-editor choices.
- Keep the video fixed above an independently scrolling transcript. Do not render a content H1 or redundant video title; native tab `getDisplayText` supplies the title. Do not show Load/Hide/Follow toggles or routine Saved labels.
- An active Watch video automatically loads its embedded player and requests autoplay. Retry an unfinished player load on an online event without a manual Load control. Respect host autoplay restrictions; the embedded player's native controls and external handoff remain available. Inactive restored tabs do not load, play, or retrieve transcripts until activated. Leaving Watch pauses a ready player and destroys/cancels pending autoplay, so late iframe initialization cannot start hidden audio. Activation resumes an unfinished initial load.
- Provide a timestamped Open in YouTube fallback when embedding, connectivity, or video availability prevents playback. Autoplay and online-event retry are not guarantees of availability or permission to bypass challenges or loop on failures.
- Enrich hostname-generated YouTube titles through official oEmbed. Preserve human titles, filenames, body text, and unrelated properties. Transcript append must not replace the title.
- Display saved transcript as selectable prose without visible time prefixes or per-line play buttons. Pointer activation or Enter on a timed paragraph seeks to its supplied time; plain text has no invented seek target. Keep timestamp metadata in canonical Markdown. A shared pure presentation projection strips only visual prefixes, not source data.
- On active opening without a saved transcript, automatically attempt bounded retrieval using Defuddle 0.19.7 `.parseAsync()` and its actual `variables.transcript`. Never substitute a video description or generic extracted page content for a transcript.
- Append a retrieved transcript once through guarded source persistence, preserving the existing body, title, frontmatter, and unrelated properties. Detect an existing transcript and in-flight work to avoid duplicate requests or appends. Saved text remains readable and clippable offline without a new request.
- After a failure, show the cause and explicit **Get transcript** retry and **Paste transcript** import actions. Accept VTT, SRT, or plain text. Preserve supplied times; plain text has no invented times. Do not loop on rate limits, silently retry challenges, or bypass access controls.
- Follow playback automatically with no toggle. Suspend follow temporarily while a DOM text range or selection drag is active so quotation text stays stable. Resume follow automatically when the range is cleared. Do not convert ordinary manual scrolling into a persistent follow-off mode. Saved text remains useful offline without successful playback; physical e-ink behavior still requires validation.
- Use normal native-header **Open in YouTube**, **Open Markdown**, and **Done** actions, not a custom Back button. Open Markdown preserves deliberate source access; Done uses existing explicit reading-state triage, not a new state. Returning to Watch restores selected item and surrounding context. Background arrivals must not reset the selected item to the first row.
- Watching, transcript-reading, and list positions remain distinct. Seeking by prose inspection does not replace saved watching position. Show contextual **Continue from here** and **Return** header icons only during inspection: Continue explicitly adopts the inspected time; Return restores the watching context without adopting it.
- Route the shared normal-article **Keep clipping** and **Open clippings** commands to Watch. Show the native-header Keep icon only for a valid selection and use native Notice feedback. Keep the existing independent quotation writer, source provenance, retention rules, Fileclass validation, and conservative uncertain-write outcomes; do not add a capture UI, store, or annotation entity.
- Reuse the existing reverse index, source highlights, captured-owner inline pills, and type/relationship editor. Pointer actions on marks or pills use those normal clipping interactions and must not seek the video. Highlight marks may split text nodes; owner-pill text must not enter quotations, source offsets, or bookmarks.
- Multi-paragraph quotations omit visual time prefixes while retaining native `origin` and full-source coordinates. Put any new timestamp link **outside the first quotation**, in the same single create/readback operation, so the reverse index does not mistake it for another source paragraph. Untimed text retains provenance without invented times.
- Try ordinary full-source matching first. Recognize an old canonical quoted-time footer only when its label and video ID/time match the actual saved source. Compatibility must not rewrite old notes, accept arbitrary trailing links as provenance, or weaken native/full-source coordinate matching.
- Map visible UTF-16 selection offsets through the pure presentation projection back to exact canonical source offsets. Validate `canClip` before entering the write queue; an unsupported visual/source gap must reject that selection without creating a global conflict. Preserve valid partial-boundary and multi-paragraph selections; reject stale/ambiguous mappings. Pointer seeking and follow must not disturb an active quotation selection.
- Preserve the transcript DOM and active text range across metadata-only Number, bookmark, or dog-ear changes. Reuse existing marks and exclude owner pills from text accounting rather than rerendering the quotation out from under the user.
- Empty/missing transcript, offline playback, unavailable player, missing dependency/schema, deleted or modified source, and uncertain writes have actionable feedback. Failed retrieval leaves existing source content intact and must not block saved-text reading or external handoff.
- Desktop/narrow layouts, touch-sized controls, keyboard selection/input guards, close/reopen, lifecycle cleanup, and player failure paths receive tests. Cover the pinned video and separate transcript scroll, absence of redundant title/timestamps/buttons, pointer/Enter seeking, selection-safe follow without tall-paragraph bounce, contextual header actions, online-event initial-load retry, and exact projected-text mapping. Verify shared commands, highlight/pill navigation without seeking, existing owner editing, multi-paragraph capture, split-text-node offsets, metadata-only DOM stability, pre-queue rejection, and strict old-footer compatibility. Retain active/inactive tabs, autoplay rejection, retrieval, retry/import, guarded append, and progress-schema coverage. Distinguish automated/native desktop evidence from unverified physical devices and Sync transport.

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

The sandbox may only be generated from `dev` in the repository's main worktree. Feature changes must pass through `dev` before sandbox installation. The earlier automatic-transcript runtime is integrated into local `dev`; integration and installation of the new pinned-video UI are not yet established. No personal vault is a runtime test target.

## Current pinned-video and clipping-parity status — native proof pending

The parent reports the pinned-video UI and normal-article clipping-parity source changes complete and frozen. The full check passes **752 automated tests**, strict types, metadata checks, formatting, and build. Both independent correctness reviews have no remaining runtime findings after fixes; a stale live-test selector was also corrected. These are reported automated/review results, not native acceptance.

The new runtime is not yet installed or natively validated. The earlier 682-test run and native reports below apply only to the preceding runtime including `9f49136`. Do not infer current installation, native clipping parity, or release readiness from them.

The user clarified the clipping goal as normal-article parity. Source review found concrete gaps in shared-command routing, use of the existing highlight/owner renderer, and a timestamp footer inside the quotation that the reverse index treated as another source paragraph. The new implementation addresses those gaps without a new store or migration. This does not establish that every aspect of the user's original report is resolved; the earlier observation of three saved clips with proper origins and an overwritten success label was not a complete diagnosis.

Pending native proof must cover the pinned layout, selection-safe follow, pointer/Enter seeking, inspection/resume actions, exact projected-text capture, shared Keep/Open clippings commands, existing highlights/pills/editor, timestamp-footer compatibility, metadata-only range stability, and prior extraction/import/persistence behavior. Physical mobile/e-ink interaction and Sync remain unverified.

## Historical automatic-transcript validation — runtime including `9f49136`

The preceding auto-load/autoplay, native-header, and Defuddle transcript flow was integrated into local `dev` and installed in the owned synthetic sandbox. The tested runtime includes readiness fix `9f49136`, integrated through `dev` at `f06b3ab`; subsequent acceptance-test commits add coverage without a new runtime change. No personal vault, push, release, new backend, or video download was involved. The earlier explicit-load pass below remains historical, not the evidence for these revisions.

The parent session reports `npm run check` passing on both the feature branch and `dev`: formatting, strict types, **682 automated tests**, and build. Initial independent Standards and Spec findings were fixed; both rechecks are clear. Automated coverage includes ready/pending player deactivation cleanup, activation of unfinished initial loads, and `playbackSupported` gating independent of transcript append and bookmark writes.

Native evidence was inspected from the main worktree's `.sandbox/evidence/native-reading/` reports without interacting with the app:

- **Offline smoke:** `watch-host.json` passes queue placement/routing, native header actions without Back, DOM-range clipping with native `origin` and a `t=0` link, selected-item return, independent playback resume at 123 seconds, saved-text reading without a player, missing-transcript fallback, native VTT-modal import preserving watching position, and fixture cleanup. The final report has `nativeVttImport: true`, `importPreservesWatchingPosition: true`, and `errors: []`. Its scope is desktop and a 390px emulated viewport.
- **Separate live probe:** `watch-live-defuddle.json` passes the real `oXqDllZfe5g` fixture with **281 transcript paragraphs and 270 seek controls**. Existing body, human title, and an unknown property remain preserved. Automatic player loading and autoplay are recorded. The fixture's actual video DOM reports `paused: false`, `currentTime: 15.751393`, and `readyState: 4`, with `errors: []`. This is playback evidence, not merely an iframe or autoplay parameter. The screenshot is `watch-live-defuddle-desktop.png`.

The first live attempt had already saved the transcript but immediately failed to reopen it: Fileclass temporarily reported the source as a nonmember during indexing. Readiness fix `9f49136` adds bounded **read-only** membership settling and fresh authoritative field inspection. It does not retry a mutation or weaken source-write validation. The parent reports **92 store tests** covering the storage/readiness behavior; the corrected native probe then passed.

The CLI bootstrap result and native runtime retrieval are separate evidence. See [the dated validation note](../../docs/research/261206-defuddle-youtube-validation.md) for the exact CLI, initial failure, and final native proof. The final `npm run test:watch:host` pass also verifies offline VTT import through the real modal while preserving the 123-second watching position. An initial import assertion was corrected to compare decoded visible prose and source preservation separately; literal-safe punctuation encoding was not a runtime import failure.

**Still unverified:** physical iPhone/iPad/BOOX interaction, e-ink behavior, and real Sync transport. One successful video/environment does not establish universal transcript availability or autoplay support. A 390px desktop viewport is not a physical phone test.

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
