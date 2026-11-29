# Source map

`main.ts` composes features, registers their host wiring and supplies explicit cross-feature callbacks.
`settings.ts` owns settings persistence and the settings tab.

| Folder                | Responsibility                                                         | Main entry points                        |
| --------------------- | ---------------------------------------------------------------------- | ---------------------------------------- |
| `capture/`            | Save URL, deduplication, pending extraction and safe HTML conversion   | `commands.ts`, `pending.ts`              |
| `feeds/`              | Offline subscriptions and explicit RSS/Atom import                     | `host.ts`, `commands.ts`                 |
| `reading/`            | Native reading, routing, screenful controls, bookmarks and dog-ear     | `router.ts`, `position-view.ts`          |
| `states/`             | Reading-state transitions and queue views                              | `host.ts`, `commands.ts`, `retention.ts` |
| `marking/`            | Clipping capture, selection projection and required-field completion   | `host.ts`, `fileclass.ts`                |
| `marking/highlights/` | Read-only reverse index, derived ranges and native/editor presentation | `host.ts`, `index.ts`                    |
| `schemas/`            | Trusted bundled assets and create-only Fileclass schema loading        | `commands.ts`, `loading.ts`              |
| `platform/`           | Fileclass access, note operations and shared host/async mechanics      | See below                                |

## Shared modules

- `platform/fileclass.ts` owns plugin lookup, public v1 capability checks, configuration, pinned sessions and bounded recognition waits.
- `platform/note/frontmatter.ts` owns splitting, strict or explicitly tolerant parsing, new-note serialization and reserved property names.
- `platform/note/guarded-store.ts` owns compare-and-swap writes, file identity, readback and explicit editor policies.
- `platform/note/filenames.ts` and `offsets.ts` own portable names, candidate paths and source-line arithmetic.
- `platform/urls.ts` distinguishes article identity from content links: only identity discards fragments.
- `platform/async.ts`, `http.ts`, `limits.ts` and `notice.ts` share mechanics, not feature policy.

## Dependency and test seams

Features depend on `platform/`, not on another feature's host adapter.
Cross-feature actions are wired in `main.ts`; for example, clipping retention invokes the state module.
`platform/` must not import feature modules. `tests/architecture.test.mjs` checks these directions.

Pure modules do not import Obsidian at runtime. `host.ts`, views, commands and modals adapt those modules to Obsidian.
Use functions for stateless work and explicit sessions/controllers where lifecycle state earns them.
Keep small pure modules such as `reading/screenful.ts`; file length is not a reason to merge them.

Tests cross feature interfaces. Shared bundling and minimal host stubs live in `tests/support/`;
scenario-specific failures and capabilities remain local. Host scripts use the narrow `plugin.testing` inspection seam,
not mutable private fields. CDP access and vault ownership checks live in `scripts/support/host.mjs`.

Run `npm run check` for formatting, unused-code/type checks, Node tests and the plugin build.
Real Obsidian checks require integration into `dev` and sandbox rebuilding from the main worktree.
