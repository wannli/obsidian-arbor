# Local Watch video: first desktop-to-iPhone slice

## Approved scope

The user reports YouTube Error 153 on iPhone and approves desktop `yt-dlp` downloads into ordinary vault attachments, transferred by Obsidian Sync Plus, with Watch preferring local playback. This adds an optional path to the existing Watch feature; it does not fix YouTube's iframe identity requirements.

The first slice is one explicit desktop cache command and one native local-video player, not a background downloader or cache-management system. No server, provider key, cookie extraction, DRM/access-control bypass, personal-vault test, or new release/push is authorized by this request.

## Download and attachment contract

- `npm run cache:watch -- --vault VAULT --url URL [--max-mb 190]` runs on desktop with Node, `yt-dlp`, `ffmpeg`, and `ffprobe` on PATH.
- Accept one supported YouTube video URL; canonicalize its validated video ID. Do not download playlists, channels, or currently live streams. Ignore user yt-dlp configuration and do not import browser cookies.
- Publish to `attachments/arbor-videos/VIDEO_ID.mp4`. This normal folder is intentionally not hidden, because Sync excludes hidden files/folders. The article's Markdown, title, unknown properties, and provenance are not rewritten.
- Download up to 720p and transcode to H.264/yuv420p video, AAC audio when present, and fast-start MP4. Preserve the complete video: never truncate it to satisfy a size budget.
- The default and maximum output budget is 190 decimal MB, below Sync Plus's documented 200 MB per-file limit. A lower integer budget is allowed. Validate the final file size and codecs before publication; oversize/invalid output must not become the cached attachment.
- Stage in a uniquely owned hidden directory under the destination folder. Refuse symlinked vault/attachment directories. Publish atomically without replacing any existing target. Reuse an existing compatible in-budget MP4 without downloading again; preserve an incompatible/uncertain existing target and report failure.
- Remove only the command's owned staging directory. There is no automatic eviction, deletion on Done, or overwrite: attachment deletion would sync to other devices.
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

Automated checks exercise the public cache command, local-player callbacks/lifecycle, actual WatchView offline integration, and host attachment resolution, including unsafe paths, oversize/invalid media, publication races, cancellation, and independent progress.

Desktop native acceptance must use the repository-owned synthetic vault with a real downloaded/transcoded MP4, actual HTML video playback/seek, no iframe, and guarded source/fixture cleanup. Runtime sandbox artifacts must be generated only after integration into main-worktree `dev`.

**Not established by desktop checks:** physical iPhone playback, actual Obsidian Sync transfer, audio behavior, and iPhone offline availability. On both Mac and iPhone, enable Settings → Sync → Selective sync → Videos and ensure the attachment folder is not excluded. After transfer completes, reselect the article and test Play, transcript seeking, offline playback, and leaving Watch. Do not enable or configure a personal vault automatically.

Primary references: [Sync plans and limits](https://help.obsidian.md/sync/plans), [selective syncing](https://help.obsidian.md/sync/settings), and [the existing iOS embed analysis](../../docs/research/261205-youtube-mobile-plugin-references.md).
