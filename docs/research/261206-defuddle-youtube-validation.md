---
created: 2026-12-06
---

# Defuddle YouTube transcript validation

## Result and limit

**Defuddle 0.19.7 succeeded in a CLI probe and a separate native Watch probe for one public video before the new pinned-video UI phase.** The recorded native pass applies to the runtime including `9f49136`: saved transcript rendering, source preservation, automatic player loading, and actual playback. The separate offline smoke verified reading, clipping, VTT import, and independent resume for that runtime. These are historical results, not acceptance of the new UI or a diagnosis of the user's clipping complaint.

The user approved completing the automatic-transcript flow on 2026-12-06, then revised the UI contract after trying it. This note was extended during the same dated work burst to record the initial Fileclass indexing failure, its fix, and the successful probe. It is now revised again to scope those results to the earlier runtime and record the pinned-video and normal-article clipping-parity phase, its new automated results, and the remaining native-proof gap. No historical probe result is replaced or promoted into current UI proof. The current contract lives in [YouTube Watch](../../specs/features/youtube-watch.md).

## New pinned-video and clipping-parity phase — native proof pending

The user now requires a video fixed above independently scrolling prose, native-tab title without a content H1, pointer/Enter seeking without visible time prefixes or per-line play buttons, and no Load/Hide/Follow toggles or routine save labels. Loading/start is automatic, with online-event retry for an unfinished player load. Follow stays on except during an active DOM text selection or drag, then resumes when the range clears.

Normal native-header actions are Open in YouTube, Open Markdown, and Done. Keep clipping appears only for a valid selection and uses native Notice feedback. Inspection-only Continue/Return icons preserve explicit adoption of watching progress; clicking prose must not silently replace it. A pure shared presentation projection hides time prefixes but retains canonical Markdown timing. Visible UTF-16 selection offsets must map back to exact source positions; multi-paragraph quotes omit prefixes and retain native origin plus a separate timestamp link.

The user subsequently clarified that clipping must use the same workflow as normal articles. The implementation now routes the shared Keep/Open clippings commands to Watch and reuses the existing reverse index, highlights, captured-owner inline pills, and type/relationship editor. Marks and pills use their normal interactions without seeking the video. This is renderer/workflow reuse, not a new capture UI, store, or annotation entity.

Visible UTF-16 offsets map back to canonical full-source coordinates even when highlights split text nodes; pill text is excluded from quotations, offsets, and bookmarks. Validate `canClip` before queueing a write so an unsupported projected/source gap rejects only that selection, not the global persistence state. Metadata-only Number/bookmark/dog-ear changes preserve the DOM and active range.

New timestamp links are outside the first quotation and are saved in the same single create/readback operation. Try normal full-source matching first. Recognize an older canonical quoted-time footer only when its label and video ID/time match the actual saved source; do not migrate or rewrite old notes. This preserves native provenance without treating arbitrary footer links as source text.

Source review found real command-routing, highlight/owner-rendering, and quoted-footer indexing gaps. The parent previously observed three existing user clips with proper origins and an overwritten success label; those observations alone were not a complete diagnosis. The new implementation addresses the identified gaps, but resolution of the user's workflow complaint still requires native verification.

The parent reports production source frozen, the full check passing **752 automated tests**, strict types, metadata, formatting, and build, and both independent correctness reviews clear of remaining runtime findings after fixes. A stale live-test selector was also corrected. This is automated/review evidence only: the new runtime is not yet installed and new native acceptance is pending. Existing source guards remain required.

## Directly inspected evidence

The documentation worker checked the local date as `2026-12-06 EST`, then inspected:

- [`package.json`](../../package.json): the repository dependency is pinned to `defuddle: 0.19.7`.
- Installed `node_modules/defuddle/package.json`: version `0.19.7`, CLI entry `dist/cli.js`.
- Installed `node_modules/defuddle/dist/defuddle.d.ts`: `.parseAsync(): Promise<DefuddleResponse>` is declared. Its documentation explicitly describes asynchronous YouTube transcript extraction.
- `/tmp/arbor-defuddle-oXqDllZfe5g.json`: parsed locally without reproducing its transcript in this note.

The artifact contains:

| Field or measurement | Observed value |
| --- | --- |
| Reported public source URL | `https://www.youtube.com/watch?v=oXqDllZfe5g` |
| Extracted title | Sam Altman on Why The Future is Getting Harder to Predict |
| `variables` keys | `transcript` |
| `variables.transcript` length | 47,481 JavaScript string characters |
| Whitespace-delimited transcript words | 8,977 |
| Timestamp-pattern occurrences | 270 |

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

| Native observation | Result |
| --- | --- |
| Real public video | `oXqDllZfe5g` |
| Rendered transcript paragraphs | 281 |
| Seek controls | 270 |
| Existing body preserved | `true` |
| Human title preserved | `true` |
| Unknown property preserved | `true` |
| Native header actions / no Back | `true` / `true` |
| Automatic player loaded / autoplay requested | `true` / `true` |
| Actual video DOM `paused` | `false` |
| Actual video DOM `currentTime` | `15.751393` |
| Actual video DOM `readyState` | `4` |
| Captured errors | `[]` |

The actual video state is stronger evidence than iframe presence or an `autoplay=1` request alone. The associated screenshot is `.sandbox/evidence/native-reading/watch-live-defuddle-desktop.png`. These files remain local evidence, not committed transcript fixtures.

The native reports have UTC timestamps on 2026-12-07, corresponding to the local 2026-12-06 EST work date. They are separate from `/tmp/arbor-defuddle-oXqDllZfe5g.json`: the CLI artifact establishes extraction shape; the live native report verifies the installed Watch path. The paragraph and seek-control counts are native rendering observations, not a word-level alignment or transcript-completeness guarantee.

## Historical automated checks and current limits

For the runtime preceding the pinned-video revision, the parent session reports the full check passing on both the feature branch and `dev`: formatting, strict types, **682 automated tests**, and build. Initial independent Standards and Spec findings were fixed; both rechecks are clear. These reported checks complement, but do not replace, the directly inspected native reports.

The final `npm run test:watch:host` run also passed the real offline VTT-modal/import check, preserving watching position at 123 seconds. The updated `watch-host.json` was inspected directly. Its initial assertion expected a raw period, while the literal-safe parser stored `&#46;`. The parent corrected the test to compare decoded visible prose and source preservation separately; runtime import was already correct. This test correction is distinct from the earlier Fileclass readiness runtime fix.

The preceding automatic-transcript flow was locally validated in the desktop synthetic sandbox, not released or mobile-validated. The pinned-video/clickable-prose and normal-article clipping-parity source is now frozen with a reported 752-test automated pass, but the new runtime is not yet installed or natively validated. The old pass does not establish current highlight/editor parity or resolve the user's clipping report. Physical iPhone/iPad/BOOX behavior, e-ink interaction, and real Sync transport remain unverified. A single successful video/environment does not prove universal caption availability, autoplay, or network reliability.

Obsidian's native `requestUrl` provides no redirect control, cancellation, or streamed body limit. Application timeouts and post-response checks must not be described as aborting downloads or bounding network allocation. Rate-limit/challenge failures still need truthful feedback and explicit retry/import fallback.

This documentation worker made no network requests, opened no vault, interacted with no app, changed no source code, and reproduced no full transcript, challenge response, cookies, tokens, or other secrets. The parent session performed the native checks. No push, release, new backend, or video download was part of this validation.
