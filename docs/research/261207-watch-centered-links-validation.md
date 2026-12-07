# Watch: centered cues and native-link validation

Date: 2026-12-07. Scope: repository-owned desktop Obsidian sandbox only.

## Requested behavior

- Center the current passage within the visible transcript below the pinned video, rather than following its nearest edge.
- Use background-only current-passage emphasis, without an accent frame or rounded card. Keyboard indication remains a text-level dotted underline.
- Open normal links into saved YouTube articles in Watch. Preserve deliberate **Open Markdown** access and dirty editors.
- Display decoded prose without visible timestamp prefixes or numeric punctuation entities, while preserving exact source and clipping provenance.
- Push and promote to `main` only after the corrections and verification finish.

## Implementation and automated proof

Product commits are `9e24497` (center/background), `2cd37e5` (native links), and `5f954f6` (delayed source-open ownership). Product artifacts were built, installed, and reloaded only from main-worktree `dev` `045555a`. Native observer sequencing `e931a14` is test-only and integrated at `dev` `330e3f2`; rebuilding that tree produces identical installed artifacts.

Full feature and main-worktree checks pass **853/853 tests**, formatting, metadata, strict types, and build. Relevant lanes include 101 Watch-view, 32 router, 25 player, 11 fixture, 9 actual-script navigation-actor, and 2 exact user-transcript tests. Independent standards and spec reviews are clear.

Centering applies only to playback following and floating Return, not bookmark nearest-edge restoration or inspection adoption. Tests cover already-visible near-bottom passages, both scroll directions, viewport offsets, repeated tall-passage ticks, and stable text selection.

Routing separates native-link intent from seen history and deliberate editing. One guarded native handoff survives harmless same-context layout/metadata refreshes without a second host mutation. A newer link, changed binding/view/file, explicit source escape, or disposal still supersedes it. Cross-view source access keeps its marker until the matching native event, including events arriving after `setViewState` resolves; same-file Markdown mode changes do not wait indefinitely for an event they might not emit.

No decoder rewrite was needed: the existing canonical projection already decodes the supplied numeric entities and omits timestamp prefixes. Exact source bytes, UTF-16 clipping coordinates, literal-safe rendering, and inert HTML-like text have dedicated regressions. Opening raw Markdown rather than Watch explains the reported presentation.

## Fresh permanent native gates

Both unmodified commands passed sequentially:

```sh
npm run test:watch:live:host
npm run test:watch:host
```

Live report `.sandbox/evidence/native-reading/watch-live-defuddle.json`, recorded **2026-12-07T12:47:45.120Z**, fixture `mxd9mdjw`:

- 281 transcript paragraphs, 270 clickable timed passages.
- `activeParagraphCentered`, `backgroundOnlyEmphasis`, `explicitMarkdownEscape`, `nativeLinkReopensWatch`, and `cleanDecodedTranscript` are all true.
- Existing active-cue, manual-follow, floating Return, source/body/title/unknown-property, and pinned-video checks pass.
- Actual video is playing with ready state 4: **16.007011 → 23.228318 while browsing → 27.578955 after Return**. SDK samples are 23.231248/cue 20 and 27.582925/cue 24.
- Startup status is empty, `errors: []`, and `cleanupVerified: true`.

Offline report `watch-host.json`, recorded **2026-12-07T12:47:46.755Z**, fixture `mxd9mqvu`, verifies shared native clipping/highlights/owner editor, three-paragraph range provenance without time prefixes, legacy compatibility without migration, native VTT import, 123-second watching-position preservation, offline fallback, and `cleanupVerified: true`, with `errors: []`.

The refreshed 390px screenshot was visually inspected: the gray passage lies near the midpoint below the pinned player, without a purple outline, accent stripe, or rounded card. This is an emulated desktop viewport, not a physical-phone test.

Installed and freshly built SHA-256 hashes match:

- `main.js`: `2aa7ed726dede71830aa6aad738981fbf16d73fa85cfae544b9e0ecec095269d`
- `styles.css`: `9953520d6effd6ccaf7a586725fc91fd2b6a15e23fdc3235c5e41d2475180205`

## Failures found and reconciled

The first centered native pass caught a genuine source-escape race: the native `file-open` event arrived after the source-view promise, so an expired marker bounced back into Watch. The delayed-event router correction now covers this real ordering.

A subsequent native actor returned from Source through empty to the same file within 24ms. Obsidian coalesced the round trip into **no file-open event**, so it did not represent a new native navigation. The final actor observes the actual owned empty-file event before opening the link. A public diagnostic then recorded empty at 2.9ms, the target Markdown file at 81.3ms, and Watch at 86.7ms. No additional product change was needed for that harness correction.

The actor pins the source view/file/path, waits for saved bytes, then checks current editor bytes and all ownership before emptying; it rechecks ownership/actual-empty state after the native event before linking. Tests mutate those asynchronous boundaries and prove that dirty/rebound views or lost context cannot authorize navigation. Listener removal also covers success, refusal, and bounded timeout.

Failed fixtures `mxd8s1ve` and `mxd9amsm` were retained safely when view identity changed. Each was separately reconciled using the original pinned source, full non-progress byte proof, an expected actor-owned view transfer, exact-byte compare-and-swap, and the actual three-phase cleanup block. Evidence is retained as `watch-escape-transition-reconciliation.json` and `watch-native-leave-event-reconciliation.json` under the ignored evidence directory.

The final owned-prefix audit finds no fixtures or pending live probe. After offline acceptance borrowed the original tab, the empty view was explicitly restored through public APIs to **What your coding agent is missing for production NLP**, the actual pre-run article. The scripts alone do not establish complete original workspace-state preservation.

## Limits and publication boundary

Physical iPhone/iPad/BOOX input, e-ink behavior, real Sync, and the unrelated queued-article backlinks/footer spacing check remain unverified. Public-video retrieval and autoplay remain dependent on host/network restrictions; no bypass was added. Personal vaults were not used.

These records complete the scoped desktop acceptance gates. Remote preview/stable publication is a subsequent authorized operation, not a result inferred from local tests.
