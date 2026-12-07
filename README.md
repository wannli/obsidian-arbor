# Arbor

**A modular, file-first reading and marking tool for Obsidian.**

Project and repository name: `obsidian-arbor`. Arbor is a fresh design informed by Obsidian Reader, not a copy of its architecture.

## Project status

The first development plugin slice is implemented: a native shell and explicit supplied-schema loading, verified in desktop Obsidian using a repository-owned synthetic vault.
The `dev` branch integrates native-reading controls, reading queues, RSS/Atom subscriptions and explicit refresh, offline URL saving, automatic extraction after saving or opening an empty pending article, and explicit extraction commands. These are initial development slices, not a production-ready Reader replacement. Replacing existing article bodies, retrying failed extractions, and feed expiry/deletion remain unimplemented. See each feature spec for verification limits.
Text-anchor position persistence and **Return to dog-ear** are integrated into `dev`, with synthetic tests but no native-host behavioral proof yet.
An initial **Keep clipping** action is also integrated for reading mode and the editor. It supports continuous selections across ordinary prose paragraphs, independent quotation notes, native provenance, and Fileclass required-field completion. Native desktop checks cover partial-boundary multi-paragraph capture and highlights in reading mode, Live Preview, and source mode. Command-palette focus and device behavior remain unverified. See the [clipping implementation and limits](specs/features/marking.md#initial-clipping-implementation).
Read-only source-passage highlights derived from saved clippings are integrated into `dev`, in reading mode and the editor. Click a reading-mode highlight, or Ctrl/Cmd-click an editor highlight, to open the clipping; overlapping clippings offer a picker. Automated DOM and CodeMirror checks cover this slice. A native desktop check verifies paragraph-ID whitespace, visible highlight colors in reading mode and the editor, click/open/reopen behavior, unchanged article bytes on refresh, and stable highlight nodes during bookmark updates. Broader editor and device behavior still need verification. See [derived clipping highlights](specs/features/marking.md#derived-clipping-highlights).
The corrected marking model is integrated into `dev` at `7e12054` and installed/reloaded in the repository-owned sandbox: Keep clipping → optionally classify that same captured note → edit its named relationships. One inline native-theme pill shows the primary Fileclass and opens the contextual editor; passage clicks still navigate. All saved relationships remain grouped with their owner, regardless of action presets. Only optional MultiFile `clipping.related_to` (Topics) and `clipping.written_by` (People) are supplied, using a create-only native Base asset. No generic passage attachment or source-footnote association remains. Existing authored/legacy footnotes are not migrated. The earlier `dev` desktop pass is historical evidence for the superseded model, **not proof of this correction**. The sandbox now includes the approved schema fields and attachment/inspection lifecycle fixes, with 356 automated tests passing. The contextual editor is keyboard-first: searchable type selection, direct relationship buttons, inline autosaved fields and readable saved-relationship chips with × controls. Inline pills use native tag metrics without increasing prose line spacing. Focused native checks verify these changes using owned fixtures; all 40 existing Markdown/Base files retained their hashes. A reliable full unattended relationship/native-layout smoke is still pending. See [the current contract and proof limits](specs/features/marking.md).
The repository is private. Existing Reader and ω installations and personal-vault data remain untouched.

## Reading queues

Use **Arbor: Open reading queues**, then select Inbox, Watch, Stream, Later, or Done.
Open an article by its title or use its move menu to change queues.
The command palette also offers **Move article to Stream/Inbox/Later/Done** for the active article.

Fileclass supplies membership and validates writes to `reading`.
Configure the article class in Arbor settings; the default is `article`.
Missing or unsupported states stay unqueued until explicitly changed.
Moves do not change extraction, move files, delete notes, or advance the reading view.
See the [state-management contract and verification limits](specs/features/state-management.md).

## YouTube Watch

**Watch** is a dedicated YouTube list between Inbox and Stream, not a new reading state.
Saved article destinations using YouTube's regular/mobile/music/short-link, Shorts, live, embed and playlist forms appear there instead of prose queues. Legacy `source` is read only when `url` is missing or blank. Articles that merely mention YouTube stay in their normal queues. Notes are not renamed, moved or merged.

**The revised Watch flow is work in progress, approved on 2026-12-06.** The earlier native desktop pass covered explicit loading without autoplay; it does not validate the revisions below. Updated runtime integration and installation are not yet confirmed.

The approved flow automatically loads and requests playback when a Watch video is active. Inactive restored tabs wait until activated. Leaving Watch pauses a ready player and destroys/cancels pending autoplay so a late iframe cannot start hidden audio. Activating a tab starts its unfinished initial load. Host autoplay restrictions may still require a play action. Pause/hide controls and a timestamped **Open in YouTube** fallback remain available; playlists and other YouTube pages use the external handoff. No video is downloaded for offline use.

When the active video has no saved transcript, Arbor should retrieve it using the existing Defuddle 0.19.7 dependency's asynchronous parser and actual `variables.transcript`, never the video description. A guarded append saves it once without replacing existing body text, title, or frontmatter. Failed retrieval offers explicit **Get transcript** retry and **Paste transcript** import for VTT, SRT, or plain text. Plain text does not acquire invented timestamps. No silent challenge bypass or retry loop is allowed. Saved transcripts remain readable and clippable offline.

Hostname-generated titles can be replaced with actual titles from YouTube's official oEmbed endpoint. Meaningful supplied titles remain unchanged. Lookup is bounded; failure keeps the saved item usable. No Smry service, API key, backend, external transcription provider, or AI service is part of this flow.

Playback resume uses optional Number `playback_seconds`; transcript reading uses the existing Input `bookmark`. Existing Fileclass article schemas need the optional Number field declared before playback can save. The authoritative `playbackSupported` capability skips unsupported progress writes and shows guidance without blocking transcript append or independently valid bookmark writes. **Load Fileclass schemas** remains create-only and will not alter existing schemas automatically. Source validation and guarded-write checks still apply.

Inspecting a transcript time does not replace watching progress; **Continue from here** adopts it explicitly. Native header **Open Markdown** and **Done** actions replace the custom Back control. Returning to Watch preserves device-local list context. **Keep clipping** creates ordinary quotation notes with native source provenance; timed passages carry timestamped YouTube links, not media files.

Native HTTP `requestUrl` does not provide redirect control, request cancellation, or streamed response limits. Wait timeouts and post-response checks do not guarantee download cancellation or bounded network allocation. See [the Watch contract and validation boundaries](specs/features/youtube-watch.md) and [the single-video Defuddle CLI evidence](docs/research/261206-defuddle-youtube-validation.md).

The revised full/native acceptance remains pending. `npm run test:watch:live:host` is a separate opt-in probe for the real video/transcript and autoplay iframe; it inspects actual video state when CDP exposes the frame. It is not the deterministic offline smoke, and no live result is claimed yet. Physical mobile/e-ink behavior and real Sync transport are not established by desktop tests.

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

## Releases and installation

`dev` is the local integration branch. Successful pushes update one rolling GitHub prerelease,
**Development preview**, with a moving `dev` tag. Its description identifies the commit and build date.
Preview assets are replaceable; install them manually. An unchanged plugin version may not trigger an updater.

Promoting `dev` into `main` approves a stable release. There is no second release PR or manual approval.
The first release is `0.1.0`. Release Please's pinned versioning and changelog libraries calculate later
versions: fixes bump the patch, features bump the minor, and breaking changes below `1.0.0` bump the minor.
Docs-only and housekeeping promotions also produce a patch release. Preserve conventional commit messages
when merging; a squash promotion needs an appropriate conventional title.

Automation commits the version, lockfile, Obsidian compatibility map and generated release notes to `main`.
It checks and builds that exact tree before atomically pushing the release commit and numeric version tag.
The workflow token's push does not trigger another release. Stable tags and assets are never replaced.
Keep `main` writable by the workflow token; branch rules requiring every change through a PR would block this model.
Merge `main` back into `dev` when convenient to bring release metadata into local development.

Both channels publish only `main.js`, `manifest.json` and `styles.css`, then download and verify their bytes.
Stable releases become latest only after verification. A failed upload leaves a draft; retry the failed run,
or dispatch **Release** on the matching branch with its channel. A newer branch commit makes an older run
stop rather than publish stale artifacts. The rolling preview is temporarily a draft while assets change.
Only the rolling preview may move its tag or overwrite assets.

Download all three assets from the chosen GitHub release into
`<vault>/.obsidian/plugins/arbor/`, then enable Arbor in Obsidian's community plugin settings.
Arbor declares Obsidian `1.12.7` or newer and is not desktop-only; this does not establish mobile runtime proof.
Fileclass is required for schema-backed features. Personal-vault installation, migration, and preview
updater behavior have not been verified. No Obsidian community-directory acceptance is claimed.
The repository's visibility is independent of release publication; private-repository releases remain private.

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
