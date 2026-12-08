---
created: 2026-12-08
status: follow-up-proposal
---

# Reading queues: reader/viewer assessment

This records a product-UX assessment for later follow-up. **These are recommendations, not approved changes.** Recheck the current interface and test it with readers/viewers before choosing a direction. No implementation or schema change is authorized by this note.

## Current experience

The sidebar presents Inbox, Watch, Stream, Later, and Done. Inbox holds manually saved articles; Stream holds feed arrivals; Later holds deliberately kept material; Done means out of the active flow, not deleted or necessarily read in full. Articles without a reading state are readable but absent from these lists. Opening an item does not itself change its state.

Watch is different: it collects unfinished YouTube articles regardless of whether their underlying reading state is Inbox, Stream, or Later. Done videos leave Watch and appear in Done. Watch is therefore a media view alongside four workflow states, not a fifth reading state. The video menu still offers reading-state moves, including moves that leave the video in Watch. See `src/states/states.ts`, `src/states/view.ts`, and `specs/features/youtube-watch.md`.

In prose reading, Later/Done/Trash actions can advance to the next article; list triage normally stays in the list, but can cause the sidebar to follow the open article into its destination queue. Watch Done leaves the finished video in its view. Clipping a Stream article promotes it to Later after the clipping is kept. See `src/states/navigation.ts`, `src/states/view.ts`, `src/watch/view.ts`, and `src/states/retention.ts`.

## Friction to investigate

1. **Mixed meanings in one tab row.** Inbox/Stream/Later/Done answer “where is it in my workflow?”; Watch answers “what kind of item is it?” A video can move to Later yet remain in the same visible Watch list. Readers may not see what changed.
2. **Unpredictable continuation.** Prose triage inside an article advances, Watch Done does not, and triage from a list may make the sidebar switch queues when the open article moves. This can interrupt someone clearing a list.
3. **Weak orientation.** Prose controls do not name the current queue; Inbox and Stream are hard to distinguish from inside the article. Tabs are icon-only, only Later has a count, and an unqueued article has no queue controls. The archive icon for Done suggests a different concept from the agreed name.
4. **Hidden automation.** Keeping a clipping from Stream moves its source article to Later, unlike an Inbox clipping. Without feedback, this can look like an unexplained disappearance.
5. **Competing actions.** Done and Trash sit close together but have different consequences. Re-extract sits among reading-flow controls even though it is maintenance, not triage.

These are usability hypotheses drawn from the current product contract and source, not observed user-testing results. In particular, verify what the reader actually perceives on mobile and with accessibility labels before prescribing a layout.

## Candidate directions — decision needed

**A. Make Watch a separate, honest workflow.** Give it a clear To Watch → Done journey, remove reading-state moves that do not visibly affect Watch, and offer previous/next and Done → next for videos. Prefer this if videos are treated as a simple independent playlist. Trade-off: it deemphasizes distinctions between saved videos, feed arrivals, and later keepers.

**B. Make Watch a media filter across the four reading states.** Let Inbox/Stream/Later/Done remain the primary navigation for both prose and videos; offer All/Read/Watch as a secondary filter or clearly identify video rows. Prefer this if viewers need to triage feed videos and saved videos differently. Trade-off: a more complex navigation model, and a change to the current Watch-centered workspace.

Do not combine these by keeping both an unqualified Watch queue and hidden, independently movable reading states. First ask which reader journey matters more, then validate the choice with examples of saved, feed, kept, and finished videos.

## Lower-risk follow-ups after that choice

- Make list triage keep the reader in the list they are clearing; follow a queue when an item is explicitly opened, not merely dismissed. Check how this affects an already-open article.
- Add a quiet current-queue cue in the reading view and an obvious way to add unqueued articles to Inbox or Later; consider visible tab labels where space allows.
- Use an icon for Done that communicates completion rather than archiving. Separate Trash and Re-extract from the primary keep/finish controls.
- Confirm the Stream → Later move when clipping is kept, in plain language, without interrupting reading.
- Choose one continuation rule for in-view triage across prose and videos; keep list triage list-centered.

**Next decision:** Choose A or B based on the desired video triage journey. Then test the smaller orientation and continuation changes against actual desktop and mobile reading/viewing flows. Keep the established `reading` values and file-first storage contract unless a separate decision explicitly changes them.
