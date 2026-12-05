---
created: 2026-12-05
---

# A separate YouTube list: small design options

**Discussion draft, not an approved implementation or storage contract.**

Recommendation: explore a separate Watch list inside Obsidian, with a transcript-first detail view and an optional embedded player. Start with manually saved videos and existing transcripts. Choose the viewing boundary before building anything.

## What informed this

### Related project work

- [W #63](https://github.com/wannli/W/issues/63): save, read/highlight, optionally connect, revisit. Saving needs no classification. YouTube belongs in the destination, not automatically every initial release.
- [W #67, latest view-ownership choice](https://github.com/wannli/W/issues/67#issuecomment-6882530978): a new ω-owned reading experience, not an extension of Reader's interface. Reuse utilities without inheriting its UI or automatic highlight effects. This supersedes earlier extension recommendations.
- [W #72, host decision](https://github.com/wannli/W/issues/72#issuecomment-6878459386): Obsidian/Sync with lightweight device interfaces; no second standalone cross-device system by default. Files-first meaningful work; concrete formats remain human-led.
- [Reader #110](https://github.com/wannli/obsidian-reader/issues/110): inspecting saved material and adopting a new reading position are distinct actions. Apply that distinction to opening a video clipping.
- [Reader #120](https://github.com/wannli/obsidian-reader/issues/120): source/age/previews already had experimental controls; choose metadata for the task instead of inventing everything anew. The issue is a historical review follow-up, not proof of a current defect.
- [W #66](https://github.com/wannli/W/issues/66): public source text and private saving/annotation/activity are not the same disclosure. No transcript service, external AI, or whole-vault upload is authorized here.

Issues and relevant resolution comments were read on the research date. No issue was claimed, changed, or resolved.

### Existing content: bounded read-only sample

The user authorized exploring `~/v`. Used Obsidian CLI searches excluding `temporal`, then selected note reads. No temporal Markdown was read. No vault file, plugin, setting, or reading position was changed. This is not a collection-wide inventory.

The sample showed:

- Direct video links saved as empty article notes with failed extraction. The absence of article text is not a failure to save the video.
- A video note containing an existing timestamped transcript: ordinary Markdown paragraphs introduced by bold minute/second labels. Useful transcript content already exists; automatic acquisition need not be the first dependency.
- An article about a podcast containing a rich chapter index with timestamped YouTube links. This is useful companion material, not itself a complete transcript or a reason to list every linked video automatically.
- Music/lecture playlists saved as article shells. Playlists are not single videos; do not silently flatten them into hundreds of queue items.
- A playlist capture present in both current and older folder layouts. Do not automatically merge, move, or delete existing notes.
- Independent clipping notes containing quotation snapshots and source provenance. Reuse that user-facing concept instead of starting a parallel collection of video highlights.
- Both `url` and `source`, and both older `status` and current Arbor `reading` properties. Compatibility requires an explicit later choice, not a migration hidden inside the list.

Personal source text, annotations, filenames, and vault search results are deliberately not reproduced in this repository. Examples below are synthetic.

### Current code boundaries

Arbor research starts from `98c4e00`, the `dev` tip when this worktree was created. Reader checkout was clean at `abff34ef8fe31d9b5e9cde6243e9cfcf06d8a991`.

- [Arbor capture](../../src/capture/url.ts) and [capture spec](../../specs/features/url-capture.md) already separate saving from extraction. URL identity currently preserves query parameters: YouTube variants and timestamp links need a deliberate equivalence policy before implementation.
- [Arbor reading spec](../../specs/features/reading.md) separates text-anchor `bookmark` from current-article `dog_ear`. Neither is already a playback timestamp or durable feed cursor.
- [Reader readiness source](https://github.com/wannli/obsidian-reader/blob/abff34ef8fe31d9b5e9cde6243e9cfcf06d8a991/src/core/reading-readiness.ts) recognizes direct video destinations and distinguishes absent saved text from useful short text/transcripts. A YouTube link inside a prose article should not turn the whole article into a video.
- Arbor's clipping model preserves independent quotations and source provenance; deleting a source does not cascade into deleting a clipping. See [vision](../../specs/vision.md).

These are source observations, not proof of player support, feed-cursor persistence, or device readiness.

## What to borrow from Readwise Reader

See the separate [first-party feature reference](261205-readwise-youtube-reference.md) for citations and undocumented limits.

The useful pattern is **video beside a time-linked, selectable transcript**, with highlights that can take you back to the corresponding moment. Reader also supports channel feeds and transcript-follow behavior that can be turned off. Those are separable building blocks, not a parity checklist.

A caution worth retaining: Reader documents that highlights on an original transcript may not overlay an enhanced transcript. Keep quotations as snapshots; do not silently replace transcript wording and assume every selection still attaches.

Public documentation reviewed did not establish exact cross-device playback-resume semantics, a persistent feed cursor, or offline YouTube playback. Do not promise those by analogy.

## Three approaches

| Approach | Small first version | Strength | Main cost or limit |
| --- | --- | --- | --- |
| **A. Watch list + YouTube handoff** | Separate list, saved transcript/notes, Open in YouTube and timestamp links | Smallest playback scope; uses YouTube's player on each device | Our interface cannot reliably observe progress after handing off. Resume must be manual or left to YouTube, without claiming our own cross-device guarantee. |
| **B. Watch workspace in Obsidian** | Same list; detail view combines transcript, optional embedded player, Keep clipping | Best fit for watching, reading, clipping, and explicit resume in one place; uses the chosen host | Embed support, seeking, player events, app suspension, and offline behavior need a focused desktop/phone proof. |
| **C. Standalone responsive web companion** | Browser Watch list/player/transcript; explicit handoff of kept material to Obsidian | Most independent interface; usable without opening Obsidian | Browser access to vault files, authentication, state storage and cross-device sync become new work. Reopens the chosen host boundary. Not recommended first. |

“Separate” can mean a dedicated surface without meaning a new app, plugin, database, or sync service. Packaging remains undecided.

**Recommendation:** B as the interaction direction, with A as an explicit fallback when embedded playback is unavailable. If the immediate goal is simply choosing what to watch and returning later, A may be sufficient. Choose together rather than treating this recommendation as approval.

## Small interface shape to discuss

### The list

- One Watch entry point, separate from prose-reading queues. Start with explicitly saved videos, not automatic channel discovery.
- Compact rows: title, creator when known, duration when known, and Resume when a position genuinely exists. Never invent missing metadata.
- One obvious return action: Back to list restores the selected row and nearby context instead of jumping to the newest arrival.
- New arrivals should not push the active row away while browsing. Exact ordering and persistence are later choices.
- Keep playlist links as explicit collection entries or unsupported links initially; no bulk expansion.

### The detail view

- **Desktop:** list beside the detail pane; player above or beside transcript depending on available width. Avoid three permanently narrow columns.
- **Phone:** list → detail → Back returns to the same row. Player above transcript, with a simple way to hide it and read. No permanent miniature three-pane layout.
- **Tablet:** use the desktop arrangement only when there is room; otherwise use the phone flow.
- **BOOX/e-ink:** transcript and clipping first; an explicit Open on YouTube action rather than making video playback the acceptance criterion. Actual device suitability remains untested.
- Selecting transcript words offers Keep clipping. Tapping a time label seeks or opens that time. Keep text selection and seeking separate.
- Following playback must be optional. Scrolling away to read should not cause the transcript to keep snapping back; offer Follow video to return.
- Without a transcript, preserve the saved video and show Open video / Add transcript. Without network, show locally saved text and a truthful playback-unavailable state.

## Three positions, not one overloaded bookmark

1. **Feed/list position:** which item and nearby list context were being browsed. Returning from a video should restore this even if new items arrived.
2. **Watching position:** where playback stopped in each video. It should survive leaving the detail view if the chosen player can provide reliable progress.
3. **Transcript position:** where reading stopped. Reading ahead is not proof that the video was watched to that point.

These are behavior distinctions, not approved persisted fields. Opening a clipping at 18:42 is inspection; it should not silently destroy a 36:10 watching position. An explicit Continue from here action can adopt that new position.

For the first slice, agree which positions must survive app restart and which must travel between devices. Same-device list restoration is much smaller than a synchronized feed history. No watched-percentage/completion inference is necessary initially.

## Clippings without a second knowledge system

Start with selected transcript text → independent clipping → source/video-time return. Optional personal writing stays distinguishable from the quotation. Do not require topic assignment, destination picking, a graph relationship, or an AI summary before keeping something.

Here “clipping” means a text quotation with provenance, not a downloaded video segment. Actual media clipping is a separate capability and is not included by implication.

Untimed transcripts remain readable and clippable, but cannot promise precise seeking. Existing transcript wording and quotations should not be rewritten automatically. Any time-range representation or extra provenance fields need the user's choice before implementation.

## A small sequence, not a roadmap commitment

1. **Choose the surface:** handoff-first A or integrated B. No production code until this choice.
2. **Try one synthetic journey:** a handful of saved videos, one existing timed transcript, one missing transcript. Choose → open → return to list. No subscriptions or transcript-fetching service.
3. **Add the next building block the user values:** reliable playback resume, or text clipping with a timestamp return. Do not bundle both automatically.
4. **Only then consider acquisition:** manually pasted transcripts, a selected caption provider, and/or channel feeds. Each has separate access, reliability and maintenance tradeoffs.

Before shipping, exercise desktop and an actual phone: close/reopen, seek, text selection, clipping durability, return to list, unavailable video/transcript, offline text, and later Sync. A browser mockup is not evidence for those guarantees. Generate any native sandbox only from integrated `dev` in Arbor's main worktree.

## First decision for the conversation

**Should watching happen inside this interface, or is a calm list that opens YouTube enough to start?**

The next discussion follows that answer. No framework, player wrapper, schema, backend, migration, deployment, or new plugin is selected by this draft.
