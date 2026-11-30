# Codebase improvements

Implementation of the [Claude/Gemini synthesis](../research/261129-codebase-improvement-synthesis.md), approved for a dedicated worktree on 2026-11-29.

Branch: `refactor/codebase-improvements`.
Worktree: `~/worktrees/obsidian-arbor/codebase-improvements`.
Base: `dev` at `20a8142`.

## Implemented

| Area | Result |
| --- | --- |
| Fileclass | One typed module owns lookup, v1 capabilities, configuration, pinned sessions, bounded reads and membership waits. Features require only capabilities they use. |
| Membership policy | Routing fails soft; malformed responses remain unknown; create-authorizing dedup fails closed. Fileclass's documented `null` for untyped notes/schema definitions remains a nonmember. |
| Frontmatter | One `yaml` parser and splitter handle BOM/CRLF, empty mappings, duplicate keys, malformed/unclosed frontmatter and exact body bytes. Strict mutation reads and explicitly tolerant index reads remain distinct. |
| Note writes | Shared guarded store checks exact bytes, file identity, readback and explicit matching/forbidden-editor policies. Pending extraction, bookmarks, feed bodies and clipping source anchors use it. |
| URLs and names | Shared HTTP validation distinguishes article identity from content links. Identity ignores fragments; content links retain them. Portable filenames and candidate allocation are shared; feeds now guard Windows device names. |
| Helpers | Shared errors, abortable delay, timeout cleanup, serial queues, HTTP response adapter, notification prefix, source offsets and resource/bookmark limits. |
| Main and settings | Routing, commands, modals, settings persistence and retention policy moved out of the composition root. Position draining before abort is named and tested. |
| Feature layout | Capture, feeds, reading, states, marking/highlights and schemas have predictable folders. `src/README.md` maps them; architecture tests check dependency direction and pure-core runtime imports. |
| Lifecycle structure | Reading-position sessions, preview selection collection, clipping store, Markdown inline projection, highlight cache/scheduler and feed refresh steps are separate named modules/methods. |
| Highlight refresh | Verified unrelated nonmember edits outside the schema folder retain existing marks. Source/clipping/schema changes, uncertainty, stale results, dependency changes, deletes and renames fail closed. Bookmark-only updates still retain nodes. |
| Styles | Native preview rules ship in Obsidian-loaded `styles.css`, with no per-document style injection. CodeMirror rules retain editor scope. Build/setup/update copy and back up styles without weakening ownership or symlink checks. |
| Tests and scripts | Shared esbuild harness, minimal host stubs and Fileclass fixture replace repeated infrastructure. Scenario-specific vault/editor fakes remain local. CDP scripts share owned-vault checks and use a narrow `plugin.testing` seam. |
| Tooling | Prettier uses a 100-character target. Formatting, unused-code checks, typechecking, Node tests and the build are part of `npm run check`. |
| Cleanup | The older explicit-name capture command and tests are removed. The finished native-reading prototype and proof command are removed; research and Git history retain its findings. |
| Language and docs | Queue means a reading-state view; bookmark and dog-ear are defined. The manifest, source map, settings help and development explainer reflect implemented workflows. |

## Choices applied

- Use `platform/` as the shared infrastructure home, with note operations grouped within it.
- Use `host.ts`, `commands.ts`, `modals.ts` and `view.ts` consistently where applicable.
- Keep small pure modules such as `reading/screenful.ts`; use classes only where lifecycle state justifies them.
- Keep highlight index equality structural rather than replacing it with an opaque serialized string.
- Retain operation-specific budgets and recognition policies. Shared timing does not mean identical deadlines.
- Do not rewrite existing note URLs or metadata as a bulk migration.
- Keep separate editor policies. Clipping anchors and bookmarks can accept matching saved buffers; new feed bodies forbid open source editors.

## Review-driven corrections

Review and regression tests caught issues beyond mechanical extraction:

1. Recognition follows the same file across mover renames **between** inspections, but rejects movement **during** an awaited inspection.
2. Strict feed dedup and subscription discovery reject ambiguous or unreadable known members before creating notes. Refresh inspects subscriptions before its first fetch/import.
3. A repeated feed occurrence cannot repeat an uncertain create, even if Fileclass indexing still hides the saved note.
4. Unchanged reverse-index refreshes do not replace highlight nodes after bookmark-only updates.
5. Schema file edits cannot take the unrelated-nonmember optimization; schemas can change other notes' membership and fields.
6. Timeouts bound waiting, not the underlying operation. No timeout authorizes retry or rollback of a write.

## Verification

The implementation passes formatting, strict/unused-code type checks, Node tests and the plugin build through `npm run check`.
The Node suite currently contains 269 tests. It includes dedicated Fileclass, guarded-store, URL, YAML, settings, router, lifecycle, highlight-invalidation and architecture regressions.

The preview pop-out DOM test supplies a host-loaded stylesheet fixture; it does **not** prove that the real Obsidian host propagates styles.
Sandbox tooling tests cover first-time stylesheet addition to an older owned install, artifact backups and symlink refusal.
No personal vault, main-worktree sandbox or installed plugin was changed while implementing this branch.

## Remaining integration verification

Do not generate or update the real sandbox from this feature worktree.
After approval to integrate into `dev`, use the repository's **main worktree**:

1. Run `npm run check` and `npm run sandbox:update` (or setup if needed).
2. Open the owned sandbox and reload Arbor.
3. Run `npm run test:schemas:fileclass`, `npm run test:host`, `npm run test:reading:host` and the clipping, article-UI and extraction host checks.
4. Verify preview/source/Live Preview highlights, light/dark themes, pop-out stylesheet propagation and stylesheet cleanup on plugin unload.
5. Verify mover relocation, URL capture/extraction, source-mode choices, required-field completion, bookmark-only node stability and disposal in the combined host build.

Until those checks run, this is implemented and Node-tested work, not a claim of native-host or device validation.
