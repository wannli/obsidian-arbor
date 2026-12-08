# Source map

`main.ts` composes features, registers their host wiring and supplies explicit cross-feature callbacks.
`settings.ts` owns settings persistence and the settings tab.

| Folder                | Responsibility                                                                     | Main entry points                                          |
| --------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `capture/`            | Save URL, deduplication, pending extraction and safe HTML conversion               | `commands.ts`, `pending.ts`                                |
| `feeds/`              | Offline subscriptions, explicit RSS/Atom import and retention-safe manual deletion | `host.ts`, `commands.ts`                                   |
| `reading/`            | Native reading, routing, screenful controls, bookmarks and dog-ear                 | `router.ts`, `position-view.ts`                            |
| `states/`             | Reading-state transitions, queue sessions and native-preview queue controls        | `host.ts`, `navigation.ts`, `session.ts`, `article-bar.ts` |
| `watch/`              | YouTube playback, transcripts, independent resume and desktop video caching         | `host.ts`, `view.ts`, `cache-host.ts`, `cache.ts`          |
| `marking/`            | Clipping, typed creation/classification, source references and contextual edits    | `host.ts`, `typed-note-service.ts`, `typed-note-ui.ts`     |
| `marking/highlights/` | Ephemeral reverse index, derived highlights and note-owned pill presentation       | `host.ts`, `index.ts`, `note-pills.ts`                     |
| `schemas/`            | Trusted bundled assets and create-only Fileclass schema loading                    | `commands.ts`, `loading.ts`                                |
| `platform/`           | Fileclass access, note operations and shared host/async mechanics                  | See below                                                  |

## Shared modules

- `platform/fileclass.ts` owns plugin lookup, public v1 capability checks, configuration, pinned sessions and bounded recognition waits.
- `platform/note/frontmatter.ts` owns splitting, strict or explicitly tolerant parsing, new-note serialization and reserved property names.
- `platform/note/guarded-store.ts` owns compare-and-swap writes, file identity, readback, explicit editor policies and identity-checked configured new-note paths.
- `platform/note/links.ts` shares native syntax/resolution and stricter unambiguous identity checks for retention.
- `platform/note/filenames.ts` and `offsets.ts` own portable names, candidate paths and source-line arithmetic.
- `platform/urls.ts` distinguishes article identity from content links: only identity discards fragments.
- `platform/youtube.ts` recognizes saved YouTube destinations and safe playback/time links without redefining capture identity.
- `watch/store.ts` guards playback position, transcript bookmark, title and append-only transcript saves. Missing Number schema disables only playback writes, not transcript retrieval/import.
- `watch/host.ts` connects the native view, title lookup and transcript sections without importing peer features. `watch/captions.ts` wraps the existing asynchronous Defuddle extractor and literal-safe transcript import; `watch/http.ts` bridges its bounded public requests to native HTTP.
- `watch/cache.ts` owns the serialized desktop cache policy, including fresh membership checks, retries and shared-reference Done cleanup. `watch/cache-host.ts` wires it to Obsidian, Sync readiness and optional Fileclass-backed status writes. The desktop-only `watch/desktop-cache.mjs` owns download, validation, publication and the local ownership ledger; it is dynamically imported only on desktop. `watch/local-video.ts` defines the attachment path and size budget; `watch/local-player.ts` adapts that attachment to Watch playback. See the [local-video contract](../specs/features/local-watch-video.md) for ownership and proof limits.
- `marking/transcript-selection.ts` maps selectable transcript projections to exact saved paragraph offsets; `transcript-capture.ts` invokes the existing clipping writer.
- `platform/sync.ts` is a narrow read-only Obsidian Sync readiness adapter; unknown enabled-provider shapes fail closed.
- `feeds/import-safety.ts` owns bounded settling and revision-checked create permits; feed commands own advisory post-Sync duplicate notices and review.
- `platform/article-order.ts` shares canonical publication/filename ordering between queues and dog-ear fallback.
- `platform/preview-input.ts` shares input/selection guards between hardware paging and queue shortcuts.
- `platform/async.ts`, `http.ts`, `limits.ts` and `notice.ts` share mechanics, not feature policy.

## Marking seams

`marking/typed-notes.ts` owns conservative binding/field comparison, relationship value edits, action ordering and create-only outcomes.
`typed-note-service.ts` adapts those operations to pinned public Fileclass sessions and guarded native note writes; `typed-note-ui.ts` owns native modal lifetimes.
Only saved clipping quotation/origin and retained clipping membership associate passages; there is no source-footnote writer or index.
`highlights/index.ts` derives clipping highlights and complete captured-owner relationships. Presets never filter this projection.
`highlights/note-pills.ts` renders an inline primary-type control with owner-nested named relationships; reading and direct inline CM6 StateField adapters own placement/lifecycles. Native source links stay separate from generated controls.
`preview-selection.ts` excludes generated controls from quotation text, paragraph offsets and selection provenance.
`schemas/relationship-base.ts` produces the two alias-aware native candidate views; the explicit loader creates missing assets only and verifies Base readback.
No Fileclass extension, private field editor, API 1.2 creation requirement, or alternate schema authority is added.

## Dependency and test seams

Features depend on `platform/`, not on another feature's host adapter.
Cross-feature actions are wired in `main.ts`; for example, clipping retention invokes the state module, and feed-owned deletion requests a verified Done transition through a callback. Feed import and manual deletion share one operation gate; bounded origin proof and suppression remain feed policy.
`platform/` must not import feature modules. `tests/architecture.test.mjs` checks these directions.

Pure modules do not import Obsidian at runtime. `host.ts`, views, commands and modals adapt those modules to Obsidian.
Use functions for stateless work and explicit sessions/controllers where lifecycle state earns them.
Keep small pure modules such as `reading/screenful.ts`; file length is not a reason to merge them.

Tests cross feature interfaces. Shared bundling and minimal host stubs live in `tests/support/`;
scenario-specific failures and capabilities remain local. Host scripts use the narrow `plugin.testing` inspection seam,
not mutable private fields. CDP access and vault ownership checks live in `scripts/support/host.mjs`.

Run `npm run check` for formatting, unused-code/type checks, Node tests and the plugin build.
Real Obsidian checks require integration into `dev` and sandbox rebuilding from the main worktree.
