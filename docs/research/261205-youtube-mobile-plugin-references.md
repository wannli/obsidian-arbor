---
created: 2026-12-05
---

# YouTube plugin mobile-navigation references

Focused review of the three supplied Community Plugin pages and their linked primary repositories, plus Google’s player documentation. No third-party code was installed or run; no vault was accessed or production code changed. Claims below distinguish published feature descriptions from implementation and device evidence.

## Critical constraint: plugin-created iframe playback on iOS

YouTube IFrame API error **153** means the player request lacks an HTTP `Referer` or equivalent API-client identification. Google documents `origin` as an **optional security parameter** for protecting the JS messaging channel; it is not a substitute for the request’s embedder identity ([IFrame API reference](https://developers.google.com/youtube/iframe_api_reference), [required minimum functionality](https://developers.google.com/youtube/terms/required-minimum-functionality#embedded-player-api-client-identity)). Thus omitting `origin` avoids inventing an HTTP origin for Obsidian’s app scheme, but does not establish that the iframe will play on iOS.

There is unusually relevant first-party-in-repository evidence from YT Free: its [mobile iframe spike README](https://github.com/barkernotbob/obsidian-ytfree/blob/main/docs/spikes/mobile-iframe/README.md) explicitly says the webview origin is non-HTTP and proposes testing the API channel without an `origin`. Its [spike source](https://github.com/barkernotbob/obsidian-ytfree/blob/main/docs/spikes/mobile-iframe/main.js) records a July 27, 2026 run: the message channel and app link interception worked, but visual playback failed (black box on `youtube-nocookie.com`, Error 153 on `youtube.com`). The source labels the no-origin API variant with that Error 153 result. Other origin variants are part of a test matrix; the checked-in material does **not** establish they fix playback. Treat this as a reported device run, not an independently reproduced result.

Youtnote’s [iOS Error 153 analysis](https://github.com/khaldevmedia/obsidian-youtnote/blob/main/docs/error-153-ios.md) independently reports that Obsidian’s workaround applies to core-managed Markdown/Canvas embeds, not a plugin-created `<iframe>`; it says there is no public plugin API to route a plugin iframe through that workaround. Google’s [embed help](https://support.google.com/youtube/answer/171780?hl=en) likewise says missing Referer blocks embedded playback. **Practical consequence:** keep the current real-iframe attempt, but verify it on actual iOS early and retain a truthful transcript/manual-timestamp/Open-in-YouTube fallback. Do not promise plugin-controlled iOS playback or infer it from desktop/Android success.

## Useful interactions, with evidence level

### YT Free / YouTube for You

- Its [README](https://github.com/barkernotbob/obsidian-ytfree/blob/main/README.md) describes a phone share-sheet handoff through an `obsidian://ytfree?url=…` URI, a hub for choosing videos, a player pinned at the top of a note, and clickable timestamps/transcripts. This is a useful low-friction **list → item → note/player** pattern.
- The detailed [mobile UX document](https://github.com/barkernotbob/obsidian-ytfree/blob/main/docs/MOBILE-UX.md) proposes one disclosure control for filters/channels over a vertically scrolling list, with selection closing the panel; phone-sized touch rows; fixed player/header spacing; and touch-aware timestamp taps that distinguish a tap from a scroll. These are documented design decisions, not proof all devices behave that way.
- Evidence caveat: that same document explicitly says its manual phone test had **not** been run. The iframe spike is the more concrete device report and exposes the iOS playback risk above.

### Youtnote

- The [README](https://github.com/khaldevmedia/obsidian-youtnote/blob/main/README.md) describes multiple videos and timestamped notes in one note, a phone-pinned player, and a transcript browser where timestamp taps seek and captions can be copied, edited, or turned into notes. A setting can return to notes after creating one from a caption.
- Its [view implementation](https://github.com/khaldevmedia/obsidian-youtnote/blob/main/src/ui/YoutnoteView.tsx) keeps a stable player element in the mobile layout when sticky mode changes; the [player adapter](https://github.com/khaldevmedia/obsidian-youtnote/blob/main/src/PlayerAdapter.ts) uses YouTube’s iframe message API. Its documentation explicitly qualifies “works on mobile”: iOS/iPadOS may show Error 153, so playback-time seeking/capture are unavailable there; saved notes and manual timestamps remain usable ([error analysis](https://github.com/khaldevmedia/obsidian-youtnote/blob/main/docs/error-153-ios.md)).

### Smart Media Notes

- The [tutorial](https://github.com/nchuyj/obsidian-smart-media-notes/blob/master/TUTORIAL.md) documents a mobile timestamp rail with tappable jumps, nearby-note preview, and an explicit edit mode, plus subtitle browsing and subtitle-to-note insertion. It also documents a desktop `yt-dlp` direct-stream-resolution workflow whose mapping can sync for later mobile use; the [README](https://github.com/nchuyj/obsidian-smart-media-notes/blob/master/README.md) cautions YouTube direct playback is best-effort and URLs may expire or require unavailable headers/cookies.
- Its [EmbedPlayer source](https://github.com/nchuyj/obsidian-smart-media-notes/blob/master/src/view/players/EmbedPlayer.tsx) adds `enablejsapi=1` and `origin=window.location.origin`, posts commands to the frame with `*`, filters incoming events to YouTube origins, and exposes Open externally. This is a concrete implementation pattern, **not** evidence that a custom Obsidian origin satisfies YouTube’s HTTP Referer requirement or that iOS playback succeeds. The tutorial/README make mobile-support claims, but the material reviewed here does not cite a device test validating this iframe path.

## Three small suggestions for the current Watch view

1. Keep the phone experience single-column and predictable: video above transcript, with a clear Back to Watch list action. Preserve the selected list row/scroll position on return; avoid a permanently squeezed list/player/transcript split. This follows the project’s current stacked view and YT Free’s overlay-not-column mobile pattern.
2. Preserve explicit **Hide player**, **Follow video**, and **Open in YouTube** actions. Make manual transcript scrolling disengage follow, and keep a visible way to resume following—Youtnote’s transcript sync pattern and Smart Media’s rail both illustrate why navigation back to the active moment should be user-controlled.
3. Make the playback failure state a useful mobile state, not a dead end: retain transcript selection/clipping and manual timestamp navigation, with Open in YouTube as the playback escape hatch. Test the plugin-created iframe separately on iOS; core Markdown-embed behavior is not a substitute for that test.

No third-party code was copied, so license/reuse analysis was not needed.
