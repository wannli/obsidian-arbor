# Arbor

**A modular, file-first reading and marking tool for Obsidian.**

Project and repository name: `obsidian-arbor`. Arbor is a fresh design informed by Obsidian Reader, not a copy of its architecture.

## Project status

The first development plugin slice is implemented: a native shell and explicit supplied-schema loading, verified in desktop Obsidian using a repository-owned synthetic vault.
The `dev` branch integrates native-reading controls, reading queues, RSS/Atom subscriptions and explicit refresh, offline URL saving, automatic extraction after saving or opening an empty pending article, and explicit extraction commands. These are initial development slices, not a production-ready Reader replacement. Replacing existing article bodies, retrying failed extractions, and feed expiry/deletion remain unimplemented. See each feature spec for verification limits.
Text-anchor position persistence and **Return to dog-ear** are integrated into `dev`, with synthetic tests but no native-host behavioral proof yet.
An initial **Keep clipping** action is also integrated for reading mode and the editor. It supports continuous selections across ordinary prose paragraphs, independent quotation notes, native provenance, and Fileclass required-field completion. Native desktop checks cover partial-boundary multi-paragraph capture and highlights in reading mode, Live Preview, and source mode. Command-palette focus and device behavior remain unverified. See the [clipping implementation and limits](specs/features/marking.md#initial-clipping-implementation).
Read-only source-passage highlights derived from saved clippings are integrated into `dev`, in reading mode and the editor. Click a reading-mode highlight, or Ctrl/Cmd-click an editor highlight, to open the clipping; overlapping clippings offer a picker. Automated DOM and CodeMirror checks cover this slice. A native desktop check verifies paragraph-ID whitespace, visible highlight colors in reading mode and the editor, click/open/reopen behavior, unchanged article bytes on refresh, and stable highlight nodes during bookmark updates. Broader editor and device behavior still need verification. See [derived clipping highlights](specs/features/marking.md#derived-clipping-highlights).
`dev` now includes **Link or create note…**, same-note classification, contextual note-owned relationships, and native-theme passage pills, integrated from `feat/link-or-create` after reconciliation with `6c231d0`. One flat schema-note `arbor_relationships` list foregrounds actions only; every saved relationship remains visible. The explicit loader bundles twelve schemas, including nine minimal semantic classes. All 331 automated checks pass. A bounded native desktop check passed on Obsidian 1.15.1 with unchanged Fileclass 0.2.15, covering linking, creation, classification, fields, pills in all three modes, narrow geometry and unload/reload. Physical-device and broader integration proof remain outstanding. See [the implemented interface and remaining proof](specs/features/marking.md#implemented-interface).
The repository is private. Existing Reader and ω installations and personal-vault data remain untouched.

## Reading queues

Use **Arbor: Open reading queues**, then select Stream, Inbox, Later, or Done.
Open an article by its title or use its move menu to change queues.
The command palette also offers **Move article to Stream/Inbox/Later/Done** for the active article.

Fileclass supplies membership and validates writes to `reading`.
Configure the article class in Arbor settings; the default is `article`.
Missing or unsupported states stay unqueued until explicitly changed.
Moves do not change extraction, move files, delete notes, or advance the reading view.
See the [state-management contract and verification limits](specs/features/state-management.md).

## Start here

- [Product direction and agreed constraints](specs/vision.md).
- [Shared vocabulary](GLOSSARY.md).
- [Separate module specs](specs/README.md).
- [Approved supplied schemas](docs/planning/supplied-schemas.md) and [original schema checks](docs/development/schema-checks.md).
- [Build, isolated sandbox, and native-host evidence](docs/development/sandbox.md).
- [Native reading slice and verification limits](docs/development/native-reading-slice.md); the earlier [view options](docs/research/261125-reader-view-options.md) predate the chosen vertical screenful interaction.
- [Open design seams and proposed Wayfinder frontier](docs/planning/open-seams.md).
- [Reader preservation audit](docs/research/261124-reader-preservation-audit.md).
- [Mega course synthesis](docs/research/261124-mega-practices-draft.md).

## Source layout and checks

See [the source map](src/README.md) for feature folders, shared infrastructure and dependency rules.
`npm run format` applies Prettier; `npm run check` checks formatting, unused code and types, runs Node tests, and builds the plugin.
Installable artifacts in `dist/` include `main.js`, `manifest.json` and `styles.css`.
The older explicit-filename **Create and extract** command is removed; use **Save URL to Inbox** and **Extract current article**.
The completed native-reading prototype is retained in Git history and research notes, not as a second runtime implementation.
See the [codebase improvement record](docs/development/codebase-improvements.md) for the refactor's verification and integration limits.

## Development quick start

```sh
git switch dev
npm ci --ignore-scripts
npm run check
npm run sandbox:setup
npm run sandbox:open
```

Requires Node compatible with the installed dependencies and Obsidian. Generate the local sandbox vault and plugins from `dev` in the main worktree; setup and update commands enforce the branch. The test vault, installed plugins, separate app profile, vendor artifacts, and evidence stay under the gitignored `.sandbox/` directory.
Only trust the authored synthetic fixture; no personal-vault installation or migration is part of this setup. For the combined build, use the main worktree's `.sandbox/` vault on `dev`, not another feature branch's sandbox.
See the [sandbox guide](docs/development/sandbox.md) before native-host checks or plugin updates.

## How to read the specs

The vision records decisions made in the Arbor conversation on 2026-11-24.
Module specs consolidate that direction; they are not complete implementation contracts.
Each distinguishes agreed behavior, inspected Reader behavior, proposed verification, and unresolved details.

Preserving behavior does not mean inheriting every Reader interface, storage key, dependency, or guardrail.
When preservation conflicts with an explicit Arbor change, surface the conflict before implementation.
Runtime claims require evidence from the relevant environment; source inspection is not a test pass.

## Engineering workflow

Matt Pocock's installed skills were checked against upstream commit
`6bb33ef4dd4f12cec18a1a4b7f1446508e624bb2` on 2026-11-24.
The skills are managed in Fleet, not vendored into this repository.

Repository-specific skill setup is unfinished: default triage labels were accepted, but agent-file selection and the setup draft still need review.
No Wayfinder map, implementation tickets, or ready-for-agent status is claimed yet.
