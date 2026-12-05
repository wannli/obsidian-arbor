---
created: 2026-12-05
---

# Readwise Reader YouTube: first-party reference

**Research date:** 2026-12-05
**Scope:** Current publicly available Readwise documentation checked on the date above. This is reference material, not an approved design or recommendation.

## Findings

### Saving and watching

Reader documents say that saving a YouTube link enables watching it inside Reader alongside a time-synced transcript. Users can take notes and highlights while it plays. On web, clicking a transcript fragment or a highlight in the right sidebar navigates the video precisely. The docs also describe space for play/pause, comma/period for playback speed, and left/right arrows for 15-second skips.

A channel URL can be added as a feed. Reader adds the five most recent videos and then adds new channel videos to the feed. This is distinct from individually saving a video link.

**Sources:** [YouTube Videos FAQ](https://docs.readwise.io/reader/docs/faqs/videos); [Reader documentation](https://docs.readwise.io/reader/docs).

### Transcript behavior and captions

The transcript is time-synced. Transcript autoscroll follows the video; it can be toggled off, and `cmd/ctrl + enter` returns to the part synchronized with playback. The FAQ describes an enhanced transcript option on web and mobile. When the source lacks creator-provided captions, Reader uses YouTube auto-generated captions, which may have punctuation and formatting problems.

Caption language choices are constrained to captions available for the source video. If no creator captions exist, the only choice may be auto-generated captions. Choosing a non-default language creates a separate Library document with the language appended to its title.

The FAQ cautions that highlights made against the original transcript may not display over the enhanced transcript. It says the highlights remain safe in the Notebook. This is an overlay/display limitation, not a claim that highlights are deleted.

**Source:** [YouTube Videos FAQ](https://docs.readwise.io/reader/docs/faqs/videos).

### Highlights, clippings, and export

Reader's general FAQ says Reader highlights sync to Readwise Highlights, from which configured integrations can export them to note-taking apps. On web, the Notebook tab offers a document-level export: copy notes and highlights as plain text, download annotations as Markdown, or edit the Markdown export template. The FAQ does not specifically guarantee video timestamps or transcript excerpts in every export format, so those details should not be inferred from general export guidance.

The video FAQ describes taking notes and highlights during playback and navigating to a highlight from the right sidebar. It does not document a separate video-clipping feature or promise that a clipping contains playable media.

**Sources:** [Reader export FAQ](https://docs.readwise.io/reader/docs/faqs/exporting); [YouTube Videos FAQ](https://docs.readwise.io/reader/docs/faqs/videos); [Highlights export documentation](https://docs.readwise.io/highlights/docs/exporting-highlights).

### Playback progress and feed position are not documented as the same state

Reader documentation describes a `progress` filter as percentage of a document read. Its built-in Continue Reading example uses `progress__gt:5` plus a `last_opened` condition and an Inbox/Later location condition. Separately, feed views can be split by Seen status, and the documentation describes unseen feed results ordered by date saved. Thus the documented model distinguishes document reading progress from feed Seen status and saved-date ordering.

The public docs reviewed do not explain whether video playback position is stored as Reader's document `progress`, whether resuming a video updates that percentage, or whether playback completion marks a feed item seen. They do not promise that playback position and feed position are synchronized or independent. Treat these specifics as undocumented.

**Sources:** [Filtering syntax and views](https://docs.readwise.io/reader/docs/organizing-content); [Reader documentation](https://docs.readwise.io/reader/docs).

### Desktop, mobile, and offline limits

The video FAQ explicitly documents in-Reader YouTube viewing, transcript navigation, playback keyboard shortcuts, and video resizing on web. It provides mobile steps for enhanced transcripts and caption-language selection. It does not establish feature parity for every playback control or transcript interaction on mobile.

The documentation reviewed does not state that YouTube video media is downloaded for offline playback, nor does it promise offline availability of video transcripts. Do not extrapolate the offline behavior documented for Readwise Books to Reader YouTube videos: that Books documentation concerns downloaded ebooks, not Reader videos.

**Sources:** [YouTube Videos FAQ](https://docs.readwise.io/reader/docs/faqs/videos); [Books offline-reading FAQ](https://docs.readwise.io/books/docs/faqs/reading-experience#can-i-read-offline) (contrast only; not evidence about Reader videos).

## Important caveats

- This captures public first-party help content, not hands-on verification of current app behavior.
- The central YouTube FAQ is the strongest feature-specific source. General Reader/Highlights docs cover export and filtering but do not fill gaps about video playback-position persistence.
- Where the docs are silent—especially offline video, playback-to-progress mapping, Seen-state effects, and video-specific export fields—this note marks the behavior unknown rather than inferring it.
- The Readwise docs site provides a [machine-readable documentation corpus](https://docs.readwise.io/llms.txt); page links above point to its canonical first-party pages.
