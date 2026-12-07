---
created: 2026-12-05
status: implemented-desktop-validated
---

# YouTube Watch workspace

## Approval and boundary

Wannes approved the integrated recommendation and implementation/testing on a dedicated worktree/branch. He requested routing saved YouTube links of every supported form to a dedicated interface between Inbox and Stream. He subsequently approved the minimal persistence contract and the URL-routing, workspace-interaction, and guarded-persistence/clipping testing boundaries.

On 2026-12-06, he approved the complete flow using the existing Defuddle dependency: automatic transcript retrieval, active-view video loading and autoplay, transcript persistence, and clipping. This supersedes the earlier explicit **Load video**, no-autoplay acceptance. Native header **Open Markdown** and **Done** actions replace the custom Back control. Inactive restored tabs must not start playback or retrieval until activated.

Later user feedback approved a new UI phase: keep the video fixed above independently scrolling transcript prose, seek by clicking the prose, always follow playback except during active text selection, and remove redundant titles, visible time prefixes, per-line play buttons, Load/Hide/Follow toggles, and routine save labels. This supersedes the earlier optional-follow and hide-control contract. Preserve explicit inspection/adopt-resume semantics through contextual native-header actions; do not silently change progress when inspecting text.

The user then clarified that clipping must work the same way as normal articles. Reuse the existing Keep/Open clippings commands, reverse index, source highlights, captured-owner pills, and type/relationship editor in Watch. This is parity with the existing workflow, not a new capture interface, store, or annotation entity.

Newest feedback adds subtle current-passage emphasis and a temporary manual-browsing mode. Manual scrolling suspends follow, not playback; a viewport-local Return to playback action resumes following the actual player time without seeking, adopting a new watching position, or writing progress. This is distinct from inspection's saved-position Return action.

This is an Arbor feature. No separate application, backend, Smry integration, API key, transcription provider, yt-dlp integration, download manager, channel-discovery system, migration, release, or push is authorized.

## Acceptance

- Watch appears between Inbox and Stream in reading navigation.
- Configured Fileclass article notes whose destination is YouTube appear in Watch, not prose reading queues. Recognize regular/mobile/music/short links, Shorts, live, embeds, playlists, and other YouTube pages. An ordinary article merely mentioning YouTube remains prose.
- Prefer `url`; use legacy `source` only when `url` is absent or blank. Do not rewrite legacy properties, move files, merge duplicate notes, or create a new reading state.
- Keep unsupported YouTube destinations and playlists visible with a truthful external handoff. Never pretend a playlist is one seekable video or expand it automatically.
- Route eligible note opening to a dedicated Watch detail view. Preserve deliberate Open Markdown and dirty/focused source-editor choices.
- Keep the video fixed above an independently scrolling transcript. Do not render a content H1 or redundant video title. `getDisplayText` supplies the framework name; native `View.setState` is a no-op for title refresh. Update only the view's own `.view-header-title` when the title changes, without private leaf APIs. Do not show Load/Hide/Follow toggles or routine Saved labels.
- An active Watch video automatically loads its embedded player and requests autoplay. Retry an unfinished player load on an online event without a manual Load control. Respect host autoplay restrictions; the embedded player's native controls and external handoff remain available. Inactive restored tabs do not load, play, or retrieve transcripts until activated. Leaving Watch pauses a ready player and destroys/cancels pending autoplay, so late iframe initialization cannot start hidden audio. Activation resumes an unfinished initial load.
- Guard YouTube controls/getters until `onReady` exposes a functional API. Apply the latest pending explicit seek once on readiness, without an extra initial seek/play. Replay only the latest actually observed early state; never fabricate a playing event. Partial destruction must not strand close/cleanup, and cancellation clears pending intent.
- Provide a timestamped Open in YouTube fallback when embedding, connectivity, or video availability prevents playback. Autoplay and online-event retry are not guarantees of availability or permission to bypass challenges or loop on failures.
- Enrich hostname-generated YouTube titles through official oEmbed. Preserve human titles, filenames, body text, and unrelated properties. Transcript append must not replace the title.
- Display saved transcript as selectable prose without visible time prefixes or per-line play buttons. Pointer activation or Enter on a timed paragraph seeks to its supplied time; plain text has no invented seek target. Keep timestamp metadata in canonical Markdown. A shared pure presentation projection strips only visual prefixes, not source data.
- On active opening without a saved transcript, automatically attempt bounded retrieval using Defuddle 0.19.7 `.parseAsync()` and its actual `variables.transcript`. Never substitute a video description or generic extracted page content for a transcript.
- Append a retrieved transcript once through guarded source persistence, preserving the existing body, title, frontmatter, and unrelated properties. Detect an existing transcript and in-flight work to avoid duplicate requests or appends. Saved text remains readable and clippable offline without a new request.
- After a failure, show the cause and explicit **Get transcript** retry and **Paste transcript** import actions. Accept VTT, SRT, or plain text. Preserve supplied times; plain text has no invented times. Do not loop on rate limits, silently retry challenges, or bypass access controls.
- Emphasize the current timed paragraph subtly using theme styling and `aria-current`. Updating the cue must not move keyboard focus, rewrite text, alter font metrics/layout, or cause scroll jumps.
- Follow playback automatically without a permanent toggle. Actual manual scrolling from wheel, touch, keys, or Tab focus-scroll suspends auto-follow, **not the video**; current-cue emphasis continues to update. Preserve that intent across queued scroll events versus player ticks, asynchronous clipping completion, and fast/full rerenders using the current viewport. Follow must not snap back and erase browsing intent. Programmatic follow/restore scrolling must not enter browsing mode.
- Show a floating viewport-local **Return to playback** action only while browsing and when the actual player time resolves to a real cue. Preserve browsing intent while the cue is unknown; reveal the action without a jump once it resolves. Explicit Return follows the actual SDK time without a seek, adoption, or progress write. This is not inspection's header Return to the saved watching context. A new source/reset clears browsing mode and its action.
- Suspend follow while a DOM text range or selection drag is active so quotation text stays stable. Clearing the range releases that selection freeze; a separately active manual-browsing pause remains until Return to playback. Saved text remains useful offline without successful playback; physical e-ink behavior still requires validation.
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
4. Separate deterministic offline/native smoke from the opt-in live check: `npm run test:watch:live:host` runs `scripts/check-watch-live-host.mjs` against `https://www.youtube.com/watch?v=oXqDllZfe5g`. Wait for a functional YouTube API and require no startup-API error status. Compare cue/API time with the actual fixture's HTML media before browsing, during browsing, and after Return. Inspect `paused` and `currentTime` when CDP exposes the frame; an iframe or test snapshot alone is not playback proof. Record unavailable frame inspection or blocked access as a limitation, not a pass.
5. Native playback observation uses narrow `testing.inspectWatchPlayback`: an immutable copied, passive snapshot, not private view reads. Its silent time observation must not mute ordinary playback-error feedback or cause seeks, progress writes, cue movement, or viewport changes.

### Native HTTP transport limits

Obsidian's native `requestUrl` transport does not expose redirect control, request cancellation, or streamed response-body limits. Application validation, wait timeouts, and post-response size checks must not be presented as preventing a redirected request, aborting an in-flight download, or bounding network allocation. A stale or timed-out result must not mutate the source. Report challenge and rate-limit failures without bypassing them or silently retrying.

The sandbox may only be generated from `dev` in the repository's main worktree. Feature changes must pass through `dev` before sandbox installation. Pinned-video/clipping-parity runtime `0000b2d` was installed and validated separately. Product source remains `63f2406`, originally installed/reloaded from main-worktree `dev` `f80b074`. Test-only cleanup fix `c8e4133` is integrated at `dev` `7e03180`; a fresh main-worktree build still matches the installed runtime, so that test-only merge required no reinstall/reload. Current desktop-native acceptance includes verified cleanup. No personal vault is a runtime test target.

## Current consolidated desktop validation — 817 tests and verified cleanup

The parent reports feature and main-worktree `dev` full checks passing **817/817 tests**, strict types, formatting, metadata, and build, including **94 view tests, 25 player tests, and 11 fixture tests**. Both independent reviews are clear, including actual close-guard and passive-observation composed regressions. Product source remains `63f2406`; test-only cleanup fix `c8e4133` is integrated at `dev` `7e03180`. Fresh build hashes still match the installed runtime. No push, release, or personal-vault installation occurred.

Fresh, unmodified permanent `npm run test:watch:live:host` and `npm run test:watch:host` commands then passed sequentially. The documentation worker inspected their main-worktree JSON reports without app interaction:

- **Live:** `watch-live-defuddle.json` at `2026-12-07T05:19:29.938Z`, stamp `mxctlxd0`, records 281 paragraphs, 270 clickable timed passages, preserved body/title/unknown property, native headers, automatic playback, no manual/follow toggle bar or visible time buttons, and pinned video after transcript scroll and at 390px. Current-paragraph emphasis/tracking, manual-scroll follow pause, uninterrupted media playback, floating Return, and playback preservation all pass. Startup `status` is empty, `errors: []`, and **`cleanupVerified: true`**. The per-stamp source evidence is `watch-live-mxctlxd0-source.md`.
- **Actual fixture media:** before browsing, `paused: false`, `currentTime: 16.234573`, `readyState: 4`; during browsing, `23.42772`; after Return, `27.773031`. Both later samples also remain playing/ready. During browsing SDK time is `23.43383905912781`, cue 20; after Return SDK time is `27.77527490081787`, cue 24. These agree with the actual media clock and continued playback, not merely iframe presence or synthetic state.
- **Offline/clipping:** `watch-host.json` at `2026-12-07T05:19:31.611Z` passes queue placement/routing, native headers/no Back, selected Watch return, shared Keep command, three-paragraph quotation without prefixes, native `origin` plus time link, normal highlights/pills/shared owner editor, legacy compatibility without migration, decorated reselection, VTT import preserving watching position, reopen at 123 seconds, saved text without a player, and missing-transcript fallback. Desktop/390px scope, `cleanupVerified: true`, `errors: []`.

The parent visually reviewed the refreshed narrow screenshots: subtle gray/accent current-paragraph styling, a clear floating Return, and pinned video are visible. Moving the virtual mouse removed the incidental hover tooltip for screenshot hygiene; no product tooltip behavior changed.

The earlier 803-test runtime run passed functional/media gates but did **not** complete live-fixture cleanup: safe comparison retained a file after the old normalizer failed to handle a folded YAML bookmark. The harness-only fix now requires full non-progress byte comparison and identity/CAS guards through close/flush/detach/delete, retaining evidence and failing on uncertainty. Three retained fixtures were separately reconciled against fresh per-stamp source evidence and deleted with exact-byte proof. The latest live and offline reports both verify cleanup; the parent additionally found no remaining probe files/flags.

Offline QA borrows view context. The parent restored the original Sam note afterward through public `leaf.setViewState` and verified its human title. Do not infer that the scripts alone preserve every original tab state. Cleanup guards account for actual `onClose` retaining the file. See the research note for cleanup guard details.

**Remaining limits:** physical iPhone/iPad/BOOX, e-ink behavior, and real Sync transport are unverified. The legacy queued-article backlinks/footer check is not a pass. One public-video desktop run does not guarantee availability or autoplay for every video/network. No code/native acceptance gate remains for this scoped desktop flow.

## Historical pinned-video/clipping-parity baseline — `0000b2d`

Runtime `0000b2d`, integrated through `dev` at `d3539b0`, was installed with matching artifact hashes. The parent reports the **752-test** full check and independent correctness reviews clear after fixes. Native-test commit `b16408d`, integrated at `fd76560`, corrected a modal-close selector; the first test failure did not indicate a runtime capture/highlight/editor failure.

The documentation worker inspected the main worktree's reports for this baseline without app interaction:

- `watch-host.json`: shared Keep command, three-paragraph quotation without time prefixes, normal-article highlights, shared captured-owner editor, legacy clipping without migration, decorated-text reselection, VTT import preserving the 123-second watching position, routing, native headers, Watch return, and cleanup all pass. The parent also confirms the existing Related to / Written by editor controls and outside-quotation time footer. Desktop/390px scope; `errors: []`.
- `watch-live-defuddle.json`: 281 paragraphs and 270 clickable timed passages, no visible time buttons or manual Load/Follow controls, preserved source body/title/unknown property, automatic player, and video visible after transcript scrolling and at 390px. Actual video state is `paused: false`, `currentTime: 16.872973`, `readyState: 4`; `errors: []`. Cleanup is parent-confirmed.

These results validate the parity baseline, not the newest focus/browsing/title patch. Report paths are reused by native runs; the values recorded here identify the inspected baseline result.

The user clarified the clipping goal as normal-article parity. Source review found concrete gaps in shared-command routing, use of the existing highlight/owner renderer, and a timestamp footer inside the quotation that the reverse index treated as another source paragraph. The implementation addresses those gaps without a new store or migration, with the baseline native parity checks above now passing. This does not establish that every aspect of the user's original report is resolved; the earlier observation of three saved clips with proper origins and an overwritten success label was not a complete diagnosis. The current consolidated native pass above now covers the newer focus/browsing/title runtime separately.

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
