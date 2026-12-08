# Automatic local Watch video: desktop to iPhone

## Approved scope

The user reports YouTube Error 153 on iPhone and approves desktop `yt-dlp` downloads into ordinary vault attachments, transferred by Obsidian Sync Plus, with Watch preferring local playback. This adds an optional path to the existing Watch feature; it does not fix YouTube's iframe identity requirements.

The user subsequently approves automatic desktop caching of every single video in Watch, with no per-video Keep offline control. Later requests add a small **Cached** label, explicit per-video/all-video cache controls alongside automatic caching, and YAML job status with a short failure reason. These supersede the earlier no-cache-status-UI and no-per-video-controls constraints. Moving a video to Done removes its managed cache only when no unfinished Watch entry still references that video. This supersedes the original command-only/no-deletion first slice. The public desktop command remains available for diagnostics. No server, provider key, cookie extraction, DRM/access-control bypass, personal-vault test, or new release/push is authorized by this request.

## Automatic lifecycle

- Only desktop Obsidian starts download processes; mobile never initializes the Node downloader. Mac Obsidian must remain open, with current `yt-dlp`, `ffmpeg`, and `ffprobe` available. Common Mac tool directories are considered; `ARBOR_WATCH_TOOL_PATH` optionally supplies an additional tool directory without a plugin setting.
- Reconcile on layout readiness, metadata/vault changes, reconnection, configuration changes, and a 30-second fallback poll. Defer while offline or while Sync is unsettled/unknown. One serialized queue coalesces requests and retries failures with a five-minute per-video backoff; one unavailable video must not starve other videos.
- Done videos leave the visible Watch list and appear in Archive (the existing `done` queue), without moving or deleting source notes. The complete video inventory still includes Done entries for cleanup authorization. Marking Done is explicit; media ending or reaching its duration never archives a video.
- Use the configured Fileclass article inventory and the existing Watch classifier: canonical single-video IDs only, `url` with `source` fallback only when blank/absent. Any reference not positively Done keeps the shared ID wanted, including missing/unknown reading states. Channel/playlist entries are not downloads.
- Before publication and deletion, reread readiness and the current inventory. Complete disappearance/reclassification of an ID is not authorization to delete; the current inventory must contain positive Done references and every remaining reference to that ID must be Done. This is a current canonical-ID policy, not a historical note-reference journal. Abort on plugin unload and do not publish a stale in-flight download.
- A private, hidden local ownership ledger records size and SHA-256 for validated downloaded or adopted compatible files. Delete only an unchanged managed attachment after fresh authorization. Preserve unknown/replaced files, unsafe paths, unsupported ledgers, and uncertain cleanup; restoration never overwrites a concurrent writer. Media deletion propagates through Sync, while source notes, transcripts, clips and unrelated attachments remain intact.
- Automatic caching remains enabled. **Cache video** in a Watch row's **…** menu or the Watch header requests that canonical video; **Arbor: Cache current Watch video** provides the same action. **Arbor: Cache all Watch videos** requests a rescan and retries all eligible failed videos. An individual request clears only that video's retry backoff and prioritizes it without duplicating an active download. No action bypasses readiness, membership, Done or ownership safeguards.
- Commands acknowledge a request, not completed caching. Stage changes are saved in YAML and shown in the sidebar. Provider/tool failures have a bounded, privacy-safe saved reason; no sign-in, browser cookie extraction or access-control bypass is attempted.
- Watch sidebar rows show **Cached** when a local, nonempty MP4 satisfies the playback size guard. Use the same availability check on desktop and mobile. Refresh the label when attachments arrive, change or disappear. This label does not promise that another device has finished syncing.
- A visible **Resume at …** replaces the redundant **Opened** label. Retain **Opened** for bookmarked entries without a valid playback time.
- Palette availability checking is passive. Mobile does not register download commands or expose download actions, and unload disables handlers. Preserve the existing `cache-watch-videos` command ID when renaming its visible label.

## Saved cache status

The configured article Fileclass declares optional Input fields `video_cache_status` and `video_cache_error`, with no defaults. Existing schema files are not silently upgraded: add both declarations to the configured article schema. The supplied schema includes them for new installations. Missing declarations produce actionable guidance without blocking media caching or fabricating a persisted status.

`video_cache_status` records `queued`, `downloading`, `encoding`, `cached`, `failed`, or `not_cached` after authorized Done cleanup. `video_cache_error` contains a short sanitized failure category and is removed on a new attempt or success. These are job metadata, not a distributed lock, a source of download authorization, or proof that an MP4 has synced to every device. A synced `cached` value without a local playback-eligible MP4 shows **Awaiting video sync**, never **Cached**.

Write only the two owned property lines, preserving all other YAML bytes, comments, newline style and body bytes. Use pinned Fileclass/configuration/source identity, current canonical ID/state, settled Sync, dirty-editor protection, atomic compare-and-swap, and readback. Unknown writes are not automatically repeated. Exact no-op updates do not write or trigger refresh loops. Wait boundedly for an own metadata write's Sync work before continuing; do not relax publication readiness.

Cache-only metadata drift must not invalidate playback/bookmark saves or source-preserving clipping. Merge only proven changes to these two keys into the latest progress-write snapshot; retain atomic source CAS. Adopt refreshed source coordinates without rebuilding transcript text, replacing a selection, seeking, or resetting manual follow. A local attachment arriving does not interrupt an existing player; explicit reselect loads the local copy.

## Download and attachment contract

- `npm run cache:watch -- --vault VAULT --url URL [--max-mb 190]` runs on desktop with Node, `yt-dlp`, `ffmpeg`, and `ffprobe` on PATH.
- Accept one supported YouTube video URL; canonicalize its validated video ID. Do not download playlists, channels, or currently live streams. Ignore user yt-dlp configuration and do not import browser cookies.
- Publish to `attachments/arbor-videos/VIDEO_ID.mp4`. This normal folder is intentionally not hidden, because Sync excludes hidden files/folders. Apart from the two approved cache metadata properties, the article's Markdown, title, unknown properties, and provenance are not rewritten.
- Download up to 720p and transcode to H.264/yuv420p video, AAC audio when present, and fast-start MP4. Preserve the complete video: never truncate it to satisfy a size budget.
- The default and maximum output budget is 190 decimal MB, below Sync Plus's documented 200 MB per-file limit. A lower integer budget is allowed. Validate the final file size and codecs before publication; oversize/invalid output must not become the cached attachment.
- Stage in a uniquely owned hidden directory under the destination folder. Refuse symlinked vault/attachment directories. Publish atomically without replacing any existing target. Reuse an existing compatible in-budget MP4 without downloading again; preserve an incompatible/uncertain existing target and report failure.
- Remove only owned staging directories. Automatic Done cleanup follows the positive membership/ownership checks above; there is no quota-based eviction or overwrite. A standalone CLI download does not independently authorize deletion; automatic reconciliation may adopt the validated file while its video is wanted.
- yt-dlp's size selection and the post-encode budget are not a hard bound on network bytes, temporary disk use, or encoder memory. Missing tools, YouTube restrictions, unsupported formats, and an oversize result are actionable failures, not permission to bypass restrictions.

## Watch playback contract

- Resolve the deterministic attachment through Obsidian's vault API and obtain its public resource URL; do not construct iPhone filesystem URLs or save expiring YouTube stream URLs.
- Prefer a present, nonempty MP4 within the shared budget, including when offline. Otherwise preserve the existing YouTube player/offline-transcript behavior.
- Use native HTML video controls and `playsinline`, without loading a YouTube iframe/API for local media. An iPhone autoplay rejection must keep a usable Play control rather than fail the whole view.
- Reuse the existing player interface for resume, inspection seeking, current-cue centering, follow pause/Return, source clipping, and independent saved positions. Loading metadata or restoring initial time is not watching/progress evidence.
- Inactive restored tabs do not start playback. Leaving the tab pauses; closing cancels pending metadata, removes listeners, clears the source, and releases the media element. Passive inspection reports actual ready media time only.
- Re-selecting the article after an attachment arrives, changes, or disappears refreshes the player source even when the article's Markdown is unchanged. Merely saving a bookmark must not restart an unchanged player.
- If local media cannot be played, explain that Sync may not have finished and retain Open in YouTube. Do not promise silent success or mobile codec support from desktop results.

## Acceptance and human gate

Automated checks exercise the coordinator, desktop host wiring, actual CJS mobile Node-isolation guard, shared cache core/public command, local-player callbacks/lifecycle, actual WatchView offline integration, and host attachment resolution, including deduplication, shared-reference retention, per-video failure isolation, unsafe paths, oversize/invalid media, publication/deletion/restoration races, unload cancellation, and independent progress. Desktop acceptance must additionally exercise automatic real-media download and shared-reference Done deletion in the synthetic vault.

Opening or explicitly reselecting a video requests playback, including a paused selected item, without recreating unchanged media or changing its current time. Returning to a background-paused player resumes exactly once only if authoritative media state showed playback before leaving. A native intentional pause whose event is still queued must remain paused. Native controls remain usable if autoplay is rejected; audible iPhone autoplay cannot be guaranteed.

Desktop native acceptance must use the repository-owned synthetic vault with a real downloaded/transcoded MP4, actual HTML video playback/seek, no iframe, and guarded source/fixture cleanup. Runtime sandbox artifacts must be generated only after integration into main-worktree `dev`.

**Not established by desktop checks:** physical iPhone playback, actual Obsidian Sync transfer, audio behavior, and iPhone offline availability. On both Mac and iPhone, enable Settings → Sync → Selective sync → Videos and ensure the attachment folder is not excluded. After transfer completes, reselect the article and test Play, transcript seeking, offline playback, and leaving Watch. Do not enable or configure a personal vault automatically.

Primary references: [Sync plans and limits](https://help.obsidian.md/sync/plans), [selective syncing](https://help.obsidian.md/sync/settings), and [the existing iOS embed analysis](../../docs/research/261205-youtube-mobile-plugin-references.md).
