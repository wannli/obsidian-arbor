---
created: 2026-12-06
updated: 2026-12-07
---

# Defuddle YouTube transcript validation

## Result and limit

**The current Defuddle 0.19.7 Watch flow passed fresh live/offline native desktop checks with cleanup verified after the full 817-test check.** Product source remains `63f2406`, installed from main-worktree `dev` `f80b074`; harness-only fix `c8e4133` is integrated at `dev` `7e03180`. Fresh builds still match the installed runtime. The accepted run demonstrates real transcript retrieval, preserved source content, actual playback through browsing and Return, current-cue tracking, and normal-article clipping parity. Earlier passes remain separately scoped evidence, not substitutes for the final cleanup-verified run.

The user approved completing the automatic-transcript flow on 2026-12-06, then revised the UI contract after trying it. This note was extended during the same dated work burst to record the initial Fileclass indexing failure, its fix, and the successful probe. The December 7 revision corrects an earlier live-cleanup overclaim: functional gates had passed, but an old harness normalizer safely retained fixtures with folded YAML bookmarks. It records the harness-only fix, byte-exact reconciliation of retained fixtures, and the fresh cleanup-verified run while retaining earlier extraction, readiness, and clipping-parity evidence under their original scopes. No historical probe result is replaced or promoted into current UI proof. The current contract lives in [YouTube Watch](../../specs/features/youtube-watch.md).

## Current focus/browsing/title/readiness contract — desktop validated

The current contract requires subtle current-timed-paragraph theme emphasis and `aria-current`, with no keyboard-focus, text, font-metric, or layout changes. Actual manual scrolling—including wheel, touch, keys, and Tab focus-scroll—pauses auto-follow, not the video, while current-cue updates continue. Browsing intent survives queued-scroll versus player-tick ordering, asynchronous clipping completion, and fast/full rerenders using the current viewport. Programmatic follow/restore never enters browsing mode. New-source/reset clears it; active DOM selection/drag separately freezes follow.

The floating viewport-local Return to playback appears only while browsing with a real resolved cue. Unknown cue time preserves intent, then reveals the action without a jump when resolved. Explicit Return follows actual SDK time without seeking, adopting, or writing progress. It is distinct from inspection's header Return to the saved watching context.

Native `View.setState` proved a no-op for title refresh. The view updates only its own `.view-header-title` when changed; `getDisplayText` remains the framework name. There is no content H1 or private leaf API.

The YouTube SDK may lack controls/getters before `onReady`. Current code guards them, applies the latest explicit seek once ready without an extra initial seek/play, and replays only the latest observed early state without fabricating playback. Cancellation clears intent and partial destruction cannot strand close/cleanup.

The parent reports feature and main-worktree `dev` full checks passing **817/817 tests**, strict types, metadata, formatting, and build, including **94 view tests, 25 player tests, and 11 fixture tests**. Both independent reviews are clear, including queued-scroll/passive-observation and actual close-guard composed regressions. Product source `63f2406` is unchanged by harness-only `c8e4133` / `dev` `7e03180`. A fresh main-worktree build still matches installed artifacts; the test-only merge did not require another product reinstall/reload. Fresh permanent live/offline native commands pass with cleanup verified.

Native verification uses narrow `testing.inspectWatchPlayback`: an immutable copied passive snapshot, not private view fields. Silent time observation must not mute ordinary error feedback. The live check waits for a functional SDK, requires no startup API-error status, and compares cue/API time with the actual fixture's HTML media before browsing, while browsing, and after Return.

A diagnostic on an older pre-readiness-fix build showed media advancing through browsing and Return, Float/sticky 390px behavior, and no captured app exceptions, but its status still exposed a startup getter-not-function error. It is not the final acceptance evidence.

## Fresh native acceptance — product `63f2406`, harness `c8e4133`

The parent ran the unmodified permanent `npm run test:watch:live:host` and `npm run test:watch:host` commands sequentially; both exited successfully. The documentation worker inspected their final JSON reports without interacting with the app or opening a vault.

### Live transcript, focus, browsing, and playback

`.sandbox/evidence/native-reading/watch-live-defuddle.json`, timestamp `2026-12-07T05:19:29.938Z`, stamp `mxctlxd0`, records:

- Public video `oXqDllZfe5g`: 281 transcript paragraphs and 270 clickable timed passages.
- Body, meaningful title, and unknown property preserved; native header actions, automatic player, and no Back/manual-player/follow-toggle/time-button controls.
- Video visible after transcript scrolling and at 390px.
- Current-paragraph emphasis/tracking, manual-scroll follow pause, video continuing during browsing, floating Return, and playback preservation all `true`.
- Startup `status: ""`, `errors: []`, and `cleanupVerified: true`; no startup getter-error status is accepted.
- Per-stamp source evidence: `watch-live-mxctlxd0-source.md` (not reproduced here).

| Observation                     | Before browsing | While browsing    | After Return      |
| ------------------------------- | --------------- | ----------------- | ----------------- |
| Actual HTML media `currentTime` | 16.234573       | 23.42772          | 27.773031         |
| Actual HTML media `paused`      | false           | false             | false             |
| Actual HTML media `readyState`  | 4               | 4                 | 4                 |
| SDK time                        | —               | 23.43383905912781 | 27.77527490081787 |
| Current cue seconds             | —               | 20                | 24                |

The media advances throughout, while SDK time closely agrees with the fixture's actual media clock and the selected cue remains the corresponding passage. Cue starts at 20 and 24 seconds represent paragraph boundaries, not per-second timestamps. This is actual playback evidence before/during/after browsing, not just an iframe or passive snapshot.

The parent visually reviewed `watch-live-browsing-narrow-390.png` and `watch-live-defuddle-narrow-390.png`: the video remains pinned, current prose has subtle gray/accent emphasis, and the floating Return appears during browsing. The final screenshot has a clear floating Return without the incidental hover tooltip; moving the virtual mouse was test hygiene, not a product tooltip change. The final live report explicitly verifies cleanup.

### Offline and normal-article clipping parity

`.sandbox/evidence/native-reading/watch-host.json`, timestamp `2026-12-07T05:19:31.611Z`, records:

- Inbox/Watch/Stream/Later/Done placement, automatic native-view routing, native headers/no Back, and selected-item return.
- Shared Keep command and three-paragraph clipping without visible time prefixes; native block-link `origin` and separate timestamp context link.
- Normal highlights/pills/shared owner editor, old clipping compatibility without migration, and decorated-text reselection.
- VTT import preserving watching position, reopen at 123 seconds, saved-text reading without a player, and missing-transcript fallback.
- Desktop/390px scope, `cleanupVerified: true`, and `errors: []`.

### Cleanup correction, reconciliation, and view restoration

The earlier 803-test runtime run passed all functional/status/media gates, but exit 0 did not establish live cleanup. Its one-line bookmark normalizer did not recognize a real YAML bookmark folded over four indented lines. The safe byte comparison correctly retained fixtures rather than deleting uncertain content. Offline cleanup had passed independently.

Harness-only fix `c8e4133` uses the YAML AST to identify typed progress fields while comparing all other source bytes. It pins the TFile and path, rejects dirty editors or foreign leaves, and performs full-byte compare-and-swap checks before close, after flush, before detach, and before delete. It handles the actual view close retaining the pinned file and accepts only the pinned file or null after detachment. Uncertainty retains the probe/evidence and fails the cleanup gate. Tests cover the real view close and the actual script block, not only a stand-in. No production behavior changed.

The old retained fixtures were separately reconciled against fresh per-stamp `watch-live-mxctlxd0-source.md` evidence. Equality allowed only the known `watch_probe` marker substitution and typed progress normalization, with no open readers/editors, pinned identity, and exact-byte CAS. This worker inspected all three reconciliation reports: `watch-live-mxcsce7w-reconciliation.json`, `watch-live-mxcqznyg-reconciliation.json`, and `watch-live-mxcqjqrd-reconciliation.json`. Each records `fullNonProgressByteProof: true`, `noOpenReadersOrEditors: true`, `exactByteCompareAndSwap: true`, and `deleted: true`.

The parent reports a final owned-prefix audit found zero `Arbor Watch Live`/`Arbor Watch Acceptance` fixture notes, no remaining probe flags, and no unrelated deletions. Latest live/offline reports both have `cleanupVerified: true`. Local evidence snapshots are retained as evidence, not vault fixtures.

The harness registers deferred original-view restoration without stealing focus. Offline QA borrows view context; after all QA the parent explicitly restored the original Sam note through public `leaf.setViewState` and verified its human title. This is not a claim that the permanent scripts alone preserve every original tab state.

### Installed artifact identity

The parent verified these SHA-256 values match both `dist/` and the installed sandbox files; this worker did not read installed-vault artifacts:

- `main.js`: `98b3de6ff1beca826022e35fe61381b8a49bb44c83906111e00a8aed41a1990c`
- `styles.css`: `b8766688883f267d2e000e69a66ac74d989fe9c514a1ea65f33468ffaebda021`

The final report UTC times correspond to local December 7 EST; earlier report timestamps below belong to their respective prior runs. Report paths are reused across native runs; these timestamps, commits, and measurements identify the accepted run. The older startup-getter diagnostic was not promoted into this pass. No current code/native acceptance gate remains for the scoped desktop flow.

## Pinned-video and clipping-parity contract

The user now requires a video fixed above independently scrolling prose, native-tab title without a content H1, pointer/Enter seeking without visible time prefixes or per-line play buttons, and no Load/Hide/Follow toggles or routine save labels. Loading/start is automatic, with online-event retry for an unfinished player load. Follow is automatic with temporary selection/drag and manual-browsing pauses as specified above; there is no persistent toggle bar.

Normal native-header actions are Open in YouTube, Open Markdown, and Done. Keep clipping appears only for a valid selection and uses native Notice feedback. Inspection-only Continue/Return icons preserve explicit adoption of watching progress; clicking prose must not silently replace it. A pure shared presentation projection hides time prefixes but retains canonical Markdown timing. Visible UTF-16 selection offsets must map back to exact source positions; multi-paragraph quotes omit prefixes and retain native origin plus a separate timestamp link.

The user subsequently clarified that clipping must use the same workflow as normal articles. The implementation now routes the shared Keep/Open clippings commands to Watch and reuses the existing reverse index, highlights, captured-owner inline pills, and type/relationship editor. Marks and pills use their normal interactions without seeking the video. This is renderer/workflow reuse, not a new capture UI, store, or annotation entity.

Visible UTF-16 offsets map back to canonical full-source coordinates even when highlights split text nodes; pill text is excluded from quotations, offsets, and bookmarks. Validate `canClip` before queueing a write so an unsupported projected/source gap rejects only that selection, not the global persistence state. Metadata-only Number/bookmark/dog-ear changes preserve the DOM and active range.

New timestamp links are outside the first quotation and are saved in the same single create/readback operation. Try normal full-source matching first. Recognize an older canonical quoted-time footer only when its label and video ID/time match the actual saved source; do not migrate or rewrite old notes. This preserves native provenance without treating arbitrary footer links as source text.

Source review found real command-routing, highlight/owner-rendering, and quoted-footer indexing gaps. The parent previously observed three existing user clips with proper origins and an overwritten success label; those observations alone were not a complete diagnosis. The implementation addresses the identified gaps and the parity baseline now has native proof below; these checks do not certify the newest focus/browsing/title patch or resolve every interpretation of the original complaint. Existing source guards remain required.

## Native parity baseline — `0000b2d`

Runtime `0000b2d`, integrated through `dev` at `d3539b0`, was installed with matching artifact hashes. The parent reports its full check passing **752 automated tests**, strict types, metadata, formatting, and build, with both independent correctness reviews clear after fixes. The test-only modal-close selector correction `b16408d` was integrated at `fd76560`: the first parity run's missed close control did not mean capture, marks, or the owner editor had failed.

The documentation worker inspected the newer main-worktree reports without app interaction:

- `watch-host.json`: shared Keep command, three-paragraph quotation without visible time prefixes, normal-article highlights, shared captured-owner editor, legacy clipping without migration, and decorated-text reselection all pass. VTT import preserves the 123-second watching position; routing, headers, Watch return, desktop/390px scope, cleanup, and `errors: []` are retained. The parent confirms outside-quotation timestamp placement and existing Related to / Written by controls.
- `watch-live-defuddle.json`: 281 paragraphs, 270 clickable timed passages, no manual player/follow controls or visible time buttons, and video visible after transcript scrolling and at 390px. Source body, title, and unknown property are preserved. Actual video DOM is `paused: false`, `currentTime: 16.872973`, `readyState: 4`, with `errors: []`. Cleanup is parent-confirmed.

Those inspected reports have UTC timestamps `2026-12-07T02:53:01.915Z` and `2026-12-07T02:54:01.782Z`, respectively (local December 6). Their paths are reused by native runs; this note preserves the observations and baseline identity, not a claim that mutable local files will always contain the same run. The latest focus/browsing/title/readiness runtime has its own separate fresh acceptance above; these older measurements are retained as historical baseline evidence.

## Directly inspected evidence

The documentation worker checked the local date as `2026-12-06 EST`, then inspected:

- [`package.json`](../../package.json): the repository dependency is pinned to `defuddle: 0.19.7`.
- Installed `node_modules/defuddle/package.json`: version `0.19.7`, CLI entry `dist/cli.js`.
- Installed `node_modules/defuddle/dist/defuddle.d.ts`: `.parseAsync(): Promise<DefuddleResponse>` is declared. Its documentation explicitly describes asynchronous YouTube transcript extraction.
- `/tmp/arbor-defuddle-oXqDllZfe5g.json`: parsed locally without reproducing its transcript in this note.

The artifact contains:

| Field or measurement                  | Observed value                                            |
| ------------------------------------- | --------------------------------------------------------- |
| Reported public source URL            | `https://www.youtube.com/watch?v=oXqDllZfe5g`             |
| Extracted title                       | Sam Altman on Why The Future is Getting Harder to Predict |
| `variables` keys                      | `transcript`                                              |
| `variables.transcript` length         | 47,481 JavaScript string characters                       |
| Whitespace-delimited transcript words | 8,977                                                     |
| Timestamp-pattern occurrences         | 270                                                       |

Timestamp occurrences were counted with `\b\d{1,2}:\d{2}(?::\d{2})?\b`. This is a text-pattern count, not a verified count of original caption cues. No word-level timing, alignment accuracy, completeness, language coverage, or broad video coverage is established by these measurements.

The transcript was inspected as the dedicated `variables.transcript` value, not the description or generic `content` field. Its presence and size establish that the result is more than page-title/description extraction. They do not independently prove that every sentence or timestamp matches the video.

## Exact probe and network conditions

The parent session supplied this exact successful command, run from `/Users/wannli/worktrees/obsidian-arbor/youtube-watch`:

```sh
node node_modules/defuddle/dist/cli.js parse "https://www.youtube.com/watch?v=oXqDllZfe5g" --md --json --output /tmp/arbor-defuddle-oXqDllZfe5g.json
```

The documentation worker did not rerun the network request. The following execution history is **parent-reported**, distinct from direct artifact inspection:

1. The first attempt, with the VPN enabled, received HTTP 429.
2. A watch-page diagnostic using the same Defuddle user agent ended at `www.google.com`, with unusual-traffic and CAPTCHA indicators. `Retry-After` was absent. An official oEmbed control returned HTTP 200.
3. The user disabled their own VPN and reran the identical CLI command successfully.
4. No IP-rotation, authentication, session/cookie collection, CAPTCHA solving, or challenge-bypass tooling was used.

The single successful result does not establish that VPN state caused the failure. It demonstrates that extraction can succeed in the tested environment, while network-dependent blocks remain possible. A successful oEmbed title lookup does not imply transcript availability.

Do not encode VPN manipulation or silent retries as an Arbor workaround. Surface blocking/rate-limit failures and leave retry under explicit user control.

## Retained extraction and persistence contract

The new UI does not relax these requirements:

- Use the existing Defuddle asynchronous parser and accept only actual nonempty `variables.transcript` as retrieved transcript data.
- Never save a description, generic page fallback, or challenge page as a transcript.
- Start automatic retrieval only for the active Watch video without a saved transcript. Deduplicate in-flight work and completed appends.
- Append through guarded source persistence without replacing existing body, title, frontmatter, or unrelated properties.
- Keep source validation, dirty-editor and stale-snapshot checks, readback verification, and conservative uncertain-write handling.
- Keep playback Number-field validation independent: transcript body append does not require `playback_seconds` and must not create or upgrade that field.
- Offer explicit **Get transcript** retry and **Paste transcript** import when retrieval fails. Support VTT, SRT, and plain text without inventing times.
- Keep saved transcript reading and clipping available offline. Preserve independent watching, transcript-reading, and list positions.
- Use no Smry integration, provider key, server, yt-dlp, or video download manager.

## Historical native validation: initial failure and corrected pass

The parent session integrated the preceding automatic-transcript feature through local `dev` and installed it only in the repository-owned synthetic sandbox. That tested runtime includes `9f49136` (Fileclass readiness fix), integrated through `dev` at `f06b3ab`. Subsequent native-acceptance-test commits, including `eff6e0c`, add coverage without a new runtime change. No personal vault was used. This is a development installation, not a production release.

The first live attempt saved the transcript with its timestamped passages, but the immediate view read failed. Fileclass temporarily reported the source as a nonmember while indexing the changed file. The fix performs bounded, read-only membership settling and then inspects fresh authoritative fields. It does not repeat the append or bypass source validation. The parent reports 92 store tests covering storage/readiness behavior. This explains why the initial native failure and final pass differ; the initial failure must not be hidden by the CLI result.

The documentation worker inspected these final report files in the main worktree, without opening a vault or interacting with the app:

### Offline Watch smoke

`.sandbox/evidence/native-reading/watch-host.json` records:

- Correct Watch placement and automatic file-open routing.
- Native header actions and no custom Back button.
- DOM-range clipping with native `origin` and an ordinary YouTube `t=0` link.
- Return to the selected item and independent playback resume at 123 seconds.
- Offline reading without a player and missing-transcript fallback.
- Real VTT import modal: `nativeVttImport: true` and `importPreservesWatchingPosition: true`; the independent watching position remains 123 seconds.
- Fixture cleanup verified; `errors: []`.
- Desktop and 390px emulated-viewport scope, not physical mobile proof.

### Separate live Defuddle and playback probe

`.sandbox/evidence/native-reading/watch-live-defuddle.json` records:

| Native observation                           | Result          |
| -------------------------------------------- | --------------- |
| Real public video                            | `oXqDllZfe5g`   |
| Rendered transcript paragraphs               | 281             |
| Seek controls                                | 270             |
| Existing body preserved                      | `true`          |
| Human title preserved                        | `true`          |
| Unknown property preserved                   | `true`          |
| Native header actions / no Back              | `true` / `true` |
| Automatic player loaded / autoplay requested | `true` / `true` |
| Actual video DOM `paused`                    | `false`         |
| Actual video DOM `currentTime`               | `15.751393`     |
| Actual video DOM `readyState`                | `4`             |
| Captured errors                              | `[]`            |

The actual video state is stronger evidence than iframe presence or an `autoplay=1` request alone. The associated screenshot is `.sandbox/evidence/native-reading/watch-live-defuddle-desktop.png`. These files remain local evidence, not committed transcript fixtures.

The native reports have UTC timestamps on 2026-12-07, corresponding to the local 2026-12-06 EST work date. They are separate from `/tmp/arbor-defuddle-oXqDllZfe5g.json`: the CLI artifact establishes extraction shape; the live native report verifies the installed Watch path. The paragraph and seek-control counts are native rendering observations, not a word-level alignment or transcript-completeness guarantee.

## Historical automated checks and current limits

For the runtime preceding the pinned-video revision, the parent session reports the full check passing on both the feature branch and `dev`: formatting, strict types, **682 automated tests**, and build. Initial independent Standards and Spec findings were fixed; both rechecks are clear. These reported checks complement, but do not replace, the directly inspected native reports.

The final `npm run test:watch:host` run also passed the real offline VTT-modal/import check, preserving watching position at 123 seconds. The updated `watch-host.json` was inspected directly. Its initial assertion expected a raw period, while the literal-safe parser stored `&#46;`. The parent corrected the test to compare decoded visible prose and source preservation separately; runtime import was already correct. This test correction is distinct from the earlier Fileclass readiness runtime fix.

The preceding automatic-transcript flow was locally validated in the desktop synthetic sandbox, not released or mobile-validated. Pinned-video/clipping-parity baseline `0000b2d` now has its own 752-test and native proof recorded above. Unchanged product source `63f2406` with harness `c8e4133` / `dev` `7e03180` passes the reported 817-test full check, including 94 view, 25 player, and 11 fixture tests, with both independent reviews clear and fresh native live/offline cleanup-verified acceptance above. The earlier automatic-transcript and parity passes remain historical; none claims to resolve every possible interpretation of the user's original clipping report. Physical iPhone/iPad/BOOX behavior, e-ink interaction, real Sync transport, and the legacy queued-article backlinks/footer check remain unverified; the latter is not a pass. A single successful video/environment does not prove universal caption availability, autoplay, or network reliability.

Obsidian's native `requestUrl` provides no redirect control, cancellation, or streamed body limit. Application timeouts and post-response checks must not be described as aborting downloads or bounding network allocation. Rate-limit/challenge failures still need truthful feedback and explicit retry/import fallback.

This documentation worker made no network requests, opened no vault, interacted with no app, changed no source code, and reproduced no full transcript, challenge response, cookies, tokens, or other secrets. The parent session performed the native checks. No push, release, new backend, or video download was part of this validation.
