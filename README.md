# Arbor

**A modular, file-first reading and marking tool for Obsidian.**

Project and repository name: `obsidian-arbor`. Arbor is a fresh design informed by Obsidian Reader, not a copy of its architecture.

## Project status

The first development plugin slice is implemented: a native shell and explicit supplied-schema loading, verified in desktop Obsidian using a repository-owned synthetic vault.
The `dev` branch integrates native-reading controls, reading queues, legacy RSS/Atom data (acquisition now belongs to Articles), offline URL saving, automatic extraction after saving or opening an empty pending article, and explicit extraction commands. These are initial development slices, not a production-ready Reader replacement. Replacing existing article bodies, retrying failed extractions, and automatic feed expiry remain unimplemented. Manual article deletion has a guarded implementation; see the feed spec for its limits. See each feature spec for verification limits.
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

## iOS shortcut captures

Arbor recovers untyped standalone-link notes directly in the old `Reading/Inbox` folder in place. It adds article metadata, then attempts extraction. Additional writing or existing metadata prevents automatic conversion. Filenames and locations stay unchanged; YouTube captures enter Watch.

New shortcut captures can live anywhere. Write an empty-body note with `type: article`, a safely YAML-quoted `url`, `reading: inbox`, and `extraction: pending`. Use your configured Fileclass binding if it differs from `type`. Arbor processes these captures on arrival, startup, and reconnection. There is no need for reading-state folders. See the [exact shortcut format and recovery limits](specs/features/url-capture.md#native-shortcut-recovery).

## YouTube Watch

**Watch** is a dedicated YouTube list between Inbox and Stream, not a new reading state. Saved article destinations using supported YouTube video, short-link, Shorts, live, embed, and playlist forms appear there instead of prose queues. Legacy `source` is used only when `url` is missing or blank. Notes are not renamed, moved, or merged.

Normal links into a saved YouTube article open Watch. **Open Markdown** remains an explicit escape for source editing; unsaved editor changes are protected.

The video stays above independently scrolling transcript prose. Active videos load and request playback automatically; inactive restored tabs wait for activation. Leaving Watch stops hidden playback. Host autoplay restrictions still apply, and **Open in YouTube** remains the fallback for unavailable embeds, playlists, and other YouTube pages. There is no Load/Hide/Follow toolbar or duplicate content title.

Click or press Enter on a timed paragraph to inspect that point. A subtle background-only highlight tracks the current passage, centered in the visible transcript area without moving keyboard focus. There is no accent border or rounded highlight card. Manual scrolling pauses follow—not the video. A floating **Return to playback** resumes following the live player without seeking or changing saved progress. Text selection temporarily freezes follow for stable quotations. Inspection's header **Continue from here** and **Return** separately control adoption of or return to the saved watching position.

Missing transcripts are retrieved with the existing Defuddle dependency and appended once without replacing authored body, title, or frontmatter. Retrieval uses actual transcript data, never the video description. Failure offers **Get transcript** retry and **Paste transcript** import for VTT, SRT, or plain text; no times are invented. Saved transcripts remain readable and clippable offline. Transcript retrieval uses no video downloader, Smry service, provider key, backend, or AI service.

Watch shares normal articles' **Keep clipping** and **Open clippings** commands, highlights, owner pills, and type/relationship editor. A valid selection enables the Keep header icon. Quotations omit visual time prefixes but retain source provenance and a separate timestamp link. Existing compatible clippings work without rewriting their notes.

Playback resume requires optional Number `playback_seconds` declared in the article schema. Missing support shows guidance without blocking transcript append or independently valid bookmarks. Transcript reading uses the existing Input `bookmark`; list context stays device-local. **Load Fileclass schemas** remains create-only and does not upgrade existing definitions. Normal header actions include **Open in YouTube**, **Open Markdown**, and **Done**. Watch sidebar rows also expose the normal **…** move/Trash menu; **x** uses the shared note-deletion service from the list or active Watch view, with typing, selection and native-player controls protected. Opening or explicitly reselecting a video requests playback without restarting unchanged media or seeking away from its current position.

**Desktop sandbox validation passes:** 853 automated tests, formatting, metadata, strict types, build, and both independent reviews. Fresh live checks verify midpoint centering, background-only emphasis, explicit Markdown access, native-link reopening, decoded prose, and advancing playback during manual browsing. Offline clipping/import checks also pass; both suites verify cleanup. Physical iPhone/iPad/BOOX, e-ink behavior, real Sync transport, and the legacy queued-article backlinks/footer check remain unverified. Personal-vault installation is not part of this workflow.

See [the Watch contract and proof limits](specs/features/youtube-watch.md), [centered-cue and native-link validation](docs/research/261207-watch-centered-links-validation.md), and [the extraction/native validation record](docs/research/261206-defuddle-youtube-validation.md) for transport limitations and technical evidence.

### Automatic local video for iPhone

While desktop Obsidian is open, Arbor automatically caches single videos in **unfinished Watch entries** as compatible MP4 attachments. Done videos leave Watch and appear in the **Archive (Done)** queue; they are not eligible for downloading. It checks at startup, when notes change, after reconnection, and periodically after Sync settles. Downloads run one at a time; failures retry independently without blocking other videos. Watch prefers a present local file over the YouTube iframe, including offline. The sidebar shows job stages and **Cached** when the MP4 is available on this device.

Moving a video to **Done** archives it and removes its unchanged managed MP4 only when every video reference to the same ID is Done. Reaching the end of playback never marks a video Done automatically. An unfinished or unknown-state reference keeps the shared file. Removed/reclassified notes alone do not authorize deletion; source notes, transcripts and clippings remain intact.

For one video, use **Cache video** in its Watch **…** menu or header, or **Arbor: Cache current Watch video**. For all unfinished Watch videos, use **Arbor: Cache all Watch videos**. Automatic caching remains enabled. An individual request prioritizes that video and clears only its failure backoff; the all-video command clears all failure backoffs. Neither bypasses Sync, membership or ownership safeguards, downloads Done entries, or starts work merely because the palette is displayed.

Add optional **Input** fields `video_cache_status` and `video_cache_error` to your configured article Fileclass schema. New supplied schemas include them; **Load supplied Fileclass schemas** does not upgrade existing definitions. Caching can continue without these declarations, but YAML status cannot be saved until they are present.

```yaml
video_cache_status: failed
video_cache_error: YouTube requires sign-in or bot verification.
```

Statuses are `queued`, `downloading`, `encoding`, `cached`, `failed`, and `not_cached` after authorized Done cleanup. A new attempt or success clears the failure reason. The fields sync with the note, so `cached` records the job's outcome, not availability on every device. Without a local MP4, the sidebar shows **Awaiting video sync** instead of **Cached**. A YouTube sign-in screen is an embedded-player restriction; caching may also fail, and Arbor does not bypass those restrictions.

The explicit terminal command also remains available:

```sh
npm run cache:watch -- --vault /absolute/path/to/vault --url 'https://www.youtube.com/watch?v=VIDEO_ID' --max-mb 190
```

Requires current `yt-dlp`, `ffmpeg`, and `ffprobe` on the Mac. Common Mac installation directories are included in tool discovery; `ARBOR_WATCH_TOOL_PATH` optionally supplies an additional tool directory. Media goes to `attachments/arbor-videos/VIDEO_ID.mp4`; the downloader never edits article notes or overwrites an existing attachment. It encodes H.264/AAC at up to 720p and rejects—not truncates—output exceeding 190 MB. Large or restricted videos may fail. Mobile never runs download tools; the Mac must stay open for downloads and Done cleanup.

**Obsidian Sync Plus:** enable **Videos** under Sync → Selective sync on both devices, and do not exclude the attachment folder. The 190 MB cap leaves headroom below the 200 MB per-file limit; total Sync storage still applies. Wait for the MP4 to arrive, then reselect the article in Watch. Native Play controls remain available if iPhone blocks autoplay. Missing attachments retain the existing YouTube/offline-transcript fallback. Physical iPhone playback and actual Sync transfer require human verification; desktop emulation is not evidence for them. See [the local-video contract](specs/features/local-watch-video.md).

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
After release automation updates `main`, rebase `dev` onto `main` and push it so both branches remain aligned.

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


### Articles acquisition

New newspaper and RSS imports are owned by the separate Articles plugin and its
GitHub Actions workflow. Arbor's subscription-add and refresh controls have been
retired; existing feed notes are retained and duplicate review remains available.
Migrate feed URLs to the Articles publications.toml explicitly. Arbor derives the
source from articles_edition (source/issue), reads legacy provenance when present,
and uses articles_sequence to preserve EPUB order within an edition. Existing
Fileclass schemas can add articles_sequence as an optional Number field.
