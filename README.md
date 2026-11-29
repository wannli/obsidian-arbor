# Arbor

**A modular, file-first reading and marking tool for Obsidian.**

Project and repository name: `obsidian-arbor`. Arbor is a fresh design informed by Obsidian Reader, not a copy of its architecture.

## Project status

The first development plugin slice is implemented: a native shell and explicit supplied-schema loading, verified in desktop Obsidian using a repository-owned synthetic vault.
The integrated sandbox branch contains initial native-reading controls, a reading-queue pane, and an explicitly named manual article-capture action backed by the tested extraction core. Native-host integration proof is pending; this is not a production-ready Reader replacement. Feeds, bulk/native/offline capture, retries for existing articles, and marking are not implemented.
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

## Development quick start

```sh
npm ci --ignore-scripts
npm run check
npm run sandbox:setup
npm run sandbox:open
```

Requires Node 22.18+ and Obsidian. The test vault, separate app profile, vendor artifacts, and evidence stay under `.sandbox/` inside this repository.
Only trust the authored synthetic fixture; no personal-vault installation or migration is part of this setup. For the combined reading, state, and capture build, use this integration worktree's `.sandbox/` vault, not another feature branch's sandbox.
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
