---
created: 2026-12-01
status: ready-for-implementation-handover
scope: Architecture, interaction contract, and handover plan for reading-queue navigation and Boox hardware paging; source and public API inspection plus browser visualizer, no production implementation or device proof yet
---

# Reading-queue navigation options & handover

## Selected direction (for the implementing session)

**Implement Option 3 (Hybrid: explicit `QueueSession` with stateless canonical fallback), pairing a native sidedock `QueueView` on wide screens with a quiet end-of-article footer bar inside native `MarkdownView`.**

During the 2026-12-01 design review and interactive multi-device walkthrough (`docs/research/261201-queue-navigation-visualizer.html`), Wannes confirmed the following direction for a separate implementation branch/worktree:

- **One consistent workflow across desktop, iPad, iPhone, and Android Boox.** On wide viewports, Obsidian's native sidedock (`workspace.ensureSideLeaf`) places `QueueView` beside the active article for rapid triage; on narrow viewports, the same view lives in Obsidian's native slide-out drawer while the end-of-article footer drives uninterrupted article-to-article flow.
- **No on-screen pagination buttons anywhere.** Remove Arbor's current on-screen Page Up/Down header actions and mobile floating pill (`src/reading/native-view.ts`, `styles.css`). Desktop, iPad, and iPhone use ordinary native vertical scrolling.
- **Boox hardware page-turn keys match `obsidian-reader`.** Listen for `PageUp`/`PageDown`/`ArrowUp`/`ArrowDown` (explicitly active on mobile/Android, not gated on `!Platform.isMobile`), stepping vertically by one screenful with 32px overlap (`src/reading/screenful.ts`) inside an article and navigating once to Previous/Next article on a fresh non-repeat press at a true start/end boundary (`obsidian-reader` `src/reader/view.ts:4066–4095`).
- **Preserves Arbor's native reading surface.** Articles remain ordinary `MarkdownView` instances in reading mode, retaining derived clipping highlights, `preview-selection.ts`, text-anchor bookmarks, and dog-ear return without duplicating a Markdown renderer.
- **Handles both triage stability and direct entry.** Entering from `QueueView` captures a session snapshot (so background Sync or feed refresh does not jump the list mid-triage), while entering via **Return to dog-ear**, a wikilink, or Quick Switcher seamlessly falls back to canonical queue ordering instead of stranding the reader with dead navigation.
- **Respects `specs/vision.md` module boundaries.** State management (`src/states/`) owns queue ordering, session tracking, and footer rendering; reading (`src/reading/`) stays ignorant of queue state; `src/main.ts` wires position flushing, routing, boundary-navigation callbacks, and the safe-delete seam between them.

The remaining options (Options 1, 2, and 4) are preserved below for design rationale and tradeoffs.

---

## Agreed workflow inputs and constraints

These inputs come from Arbor's vision/specs and the 2026-12-01 design discussion:

| Area                              | Direction                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Triage queues (`Stream`, `Inbox`) | Opening the queue surfaces `Inbox` or `Stream` for fast triage: **Later**, **Done**, or **Delete**. Newest-first ordering for both.                                                                                                                                                                                            |
| Zen reading queue (`Later`)       | Focused reading list. Finishing an article moves it to **Done** and auto-advances to the next `Later` article.                                                                                                                                                                                                                 |
| Triage entry points               | Possible both **from the queue list** (without opening) and **inside an opened article**.                                                                                                                                                                                                                                      |
| Auto-advance                      | Triaging an open article out of `Stream` or `Inbox` (`Later`, `Done`, `Delete`), or finishing an open `Later` article (`Done`, `Delete`), automatically opens the next article in that queue.                                                                                                                                  |
| Layout across screens             | Wide screens (desktop, iPad landscape): optional side-by-side queue during triage. Narrow screens (iPhone, Android Boox, narrow panes): same flow without requiring side-by-side layout.                                                                                                                                       |
| Input ergonomics                  | Vim-style keyboard navigation and triage on desktop; full touch accessibility on iPhone, iPad, and Boox (e-ink-friendly discrete taps, no hover-only affordances).                                                                                                                                                             |
| Reading chrome                    | Quiet chrome while reading; primary in-article triage/navigation sits in an **end-of-article footer bar**. No on-screen pagination buttons on any device (desktop, iPad, and iPhone use ordinary scrolling).                                                                                                                   |
| Boox hardware keys                | Preserve `obsidian-reader`'s `PageUp`/`PageDown`/`ArrowUp`/`ArrowDown` behavior (including on mobile/Android): step vertically by a screenful with overlap, and on a fresh non-repeat press at a true start/end boundary navigate once to Previous/Next article (returning to queue at final next, staying on first previous). |
| Native Obsidian Bases             | **Explicitly excluded** as the queue-navigation interface (too clunky for triage and article-to-article flow).                                                                                                                                                                                                                 |
| Delete seam                       | First-class UX slot in triage, but wired through a dedicated safe-delete seam (not raw `vault.trash()`) so Reader's feed `deleted_urls` suppression and clipping/link retention rules remain enforceable.                                                                                                                      |

---

## Current baseline and gaps

Inspected at `main` (`7d38ad6`):

- **Model (`src/states/states.ts`, `src/states/host.ts`)**: `ReadingQueues` fetches `['title', 'reading']` via Fileclass `listNotes`, sorts **alphabetically by `title` then `path`**, and validates writes via Fileclass `setValue` + frontmatter readback.
- **List UI (`src/states/view.ts`, `src/states/commands.ts`)**: `QueueView` opens via `app.workspace.getLeaf(true)` (a main-area tab, not a sidedock leaf). It shows a queue `<select>` dropdown, refresh button, and `Setting` rows (`title` + `path` + a single move-menu button). There are no counts, dates, feed names, opened/extraction cues, quick actions, active-article highlight, or keyboard bindings.
- **In-article commands (`src/states/commands.ts`)**: Four command-palette actions (`Move article to Stream/Inbox/Later/Done`) mutate the active file and explicitly stay put without advancing.
- **Reading view (`src/reading/router.ts`, `src/reading/native-view.ts`, `src/reading/position.ts`)**: Articles open in native `MarkdownView` preview mode with Page Up/Down controls, text-anchor bookmarks, and dog-ear return (`position.ts` already sorts Inbox fallback by `published` descending with a `YYMMDD` filename fallback). Once inside an article, there is no queue context, no next/previous traversal, and no end-of-article triage bar.

---

## Shared foundations (required by all options)

Regardless of which navigation architecture is chosen, five foundational pieces belong in the core design:

### 1. Canonical queue ordering

Unify ordering between `src/states/` and `src/reading/position.ts` using a pure shared comparator:

- **`Stream` and `Inbox` (newest-first)**: `published` descending (ISO date/datetime validation as in `src/reading/position.ts:28-44`), falling back to a leading `YYMMDD ` filename prefix, then `title` ascending, then `path` ascending. Articles without any parseable date sort after dated ones (timestamp `0`), deterministically by title and path.
- **`Later` and `Done`**: Default ordering is a small open decision (newest-first for consistency vs. alphabetical vs. user-toggleable; note `article` has no `triaged_at` field in `docs/planning/supplied-schemas.md`, so avoid inventing a new persisted timestamp without a schema decision).

### 2. Lightweight row projection from Fileclass

Extend `src/states/host.ts`'s `listNotes` column request from `['title', 'reading']` to include existing supplied `article` fields:

```ts
columns: ['title', 'reading', 'published', 'feed', 'bookmark', 'extraction', 'error'];
```

This avoids per-file vault reads while enabling quiet metadata cues in the queue list:

- **Source / date**: feed wikilink display name (or hostname fallback) and compact date.
- **Opened-before indicator**: derived from usable non-empty `bookmark` (preserving Reader R2 without persisting a separate `read` flag).
- **Extraction cue**: subtle indicator when `extraction === 'failed'` (or `pending` without text).

### 3. Safe-delete seam (do not wire raw `vault.trash`)

Arbor has not yet ported Reader's feed suppression (`deleted_urls` written to the subscription note _before_ trashing) or retention protections (clippings, authored links, topics, uncertain-coverage guards — see `docs/research/261124-reader-preservation-audit.md` F6, F8, F9).

Expose an explicit optional port into queue navigation:

```ts
export type DeleteResult =
  | { outcome: 'deleted'; path: string }
  | { outcome: 'protected'; path: string; newState?: ReadingState; message: string }
  | { outcome: 'blocked'; path: string; message: string };

export interface ArticleDeletePort {
  delete(path: string): Promise<DeleteResult>;
}
```

Until the feed/retention delete service is implemented, either omit/disable the Delete action behind that capability check or wire it only once the safe-delete module exists. Never fall back to naive `app.vault.trash()` from `src/states/`.

### 4. Conservative advance and position-flush contract

Whenever an in-article triage action triggers auto-advance:

1. **Compute the next target before mutating** (from the active session snapshot or pre-mutation canonical list, skipping deleted/ineligible entries).
2. **Flush reading position** (`positionView.flush()`) if navigating away, mirroring `ReadingCommands.returnToDogEar()`.
3. **Commit the state change** via `queues.move(path, targetState)` (or `deletePort.delete(path)`).
4. **Advance only on confirmed success** (`outcome === 'saved'` or `'deleted'`, or `'protected'` when it moved the article out of the current queue). On `unconfirmed`, `blocked`, or error, **stay on the current article** and show the error clearly.
5. **Open via normal Obsidian file navigation** (`leaf.openFile(nextFile)` on the reading leaf) so `ReadingRouter` handles preview mode, `dog_ear` handoff, bookmark restore, and pending-article extraction in its proven order.

### 5. Native `MarkdownView` DOM invariants for the end-of-article footer

Code inspection of `src/reading/` and `src/marking/` reveals three concrete hazards any implementer must account for when attaching an end-of-article footer to native `MarkdownView` preview mode:

1. **Bookmark exclusion (`src/reading/visible-text.ts:3-4`)**: `visibleText()` walks `.markdown-preview-view` and excludes only `EXCLUDED` selectors. Non-button text inside an injected footer (e.g., `"Inbox · 4 of 12"` or `"Next: Article title"`) will be captured as a YAML `bookmark` if the reader scrolls to the bottom unless the footer wrapper class (e.g. `.arbor-queue-footer`) is added to `EXCLUDED` (or marked `aria-hidden` only where appropriate, which hurts accessibility—prefer adding `.arbor-queue-footer` to `EXCLUDED`).
2. **Clipping-selection exclusion (`src/marking/preview-selection.ts:32-47`)**: Exclude `.arbor-queue-footer` alongside `.arbor-note-pills` so dragging a selection near the end of an article never treats footer labels as invalid prose.
3. **Remove on-screen pagination controls**: Remove Arbor's current on-screen Page Up/Down buttons (`NativeReadingView` header actions, mobile floating pill, and `.arbor-reading-page-host` excess bottom padding in `styles.css`). Desktop, iPad, and iPhone use ordinary vertical scrolling; Android Boox uses its hardware page-turn keys (`PageUp`/`PageDown`/`ArrowUp`/`ArrowDown`) matching `obsidian-reader`. This eliminates floating-pill overlap with the end-of-article footer cleanly.
4. **Section virtualization**: Obsidian re-renders and virtualizes sections inside `.markdown-preview-sizer`. Mounting the footer as a direct child of `.markdown-preview-view` immediately after `.markdown-preview-sizer` (or verifying its position on layout/preview updates) keeps it flowing naturally at the end of the scroll container without fighting Obsidian's section lifecycle. Verify on real Obsidian with long articles, backlinks-in-document enabled, and inline properties toggled.

---

## Implementation options

### Option 1 — Session-Backed Sidedock Navigator + Quiet Article Footer

**Core idea:** Introduce an explicit in-memory `QueueSession` owned by `src/states/`. Opening an article from `QueueView` establishes a pinned browsing snapshot for that queue. Inside the article, a quiet end-of-article footer (and desktop Vim bindings) steps strictly through that snapshot. Articles opened _outside_ `QueueView` remain unqueued/quiet with no queue chrome.

**How it works:**

- **Queue surface**: `QueueView` is upgraded with segmented queue tabs (`Stream | Inbox | Later | Done`) + counts, newest-first ordering, compact metadata rows, inline/touch triage controls, and `ItemView.scope` Vim bindings. Command **Open reading queues** uses `workspace.ensureSideLeaf(queueViewType, 'left', { active: true, reveal: true })` (or reveals an existing leaf wherever the user moved it).
- **Wide-screen triage**: `QueueView` sits in the left/right sidedock. Clicking/pressing `Enter` opens the article in `workspace.getMostRecentLeaf(workspace.rootSplit)` (creating a root leaf if none exists) and records a `QueueSession` snapshot (`{ queue, orderedPaths, currentPath, readingLeaf }`).
- **In-article traversal**: A thin view attachment (`QueueArticleBar`, modelled on `NativeReadingView`) mounts `.arbor-queue-footer` on `readingLeaf`'s `MarkdownView` only while its open file matches the active `QueueSession`. Triaging removes the item from the snapshot and advances to the next surviving eligible entry in `orderedPaths`. Reaching the end reveals `QueueView` (or renders a calm "End of Inbox" footer state with a button to switch to `Later` / `Stream`).
- **Module wiring**: `src/main.ts` hooks `ReadingRouter` / `active-leaf-change` to update `QueueArticleBar` and passes `positionView.flush` into the advance helper.

**Strengths:**

- Cleanest separation between "reading a note normally" and "working through a queue."
- Snapshot stability (matches Reader R6): new feed arrivals or background Sync changes do not reorder articles under your feet mid-session.
- Naturally supports future filters (e.g., triaging a single feed or topic) because the session remembers _what_ list you entered from.

**Weaknesses:**

- **Breaks continuity after `Return to dog-ear`, restart, or direct open**: if you pick up your iPhone or Boox and run **Return to dog-ear** (or tap an article from Quick Switcher), there is no active session, so the footer and Next/Previous vanish until you reopen `QueueView`.
- Requires managing session invalidation across multiple leaves/pop-out windows.

---

### Option 2 — Stateless Canonical Navigator + Quiet Article Footer

**Core idea:** No `QueueSession` object at all. Any open article whose current `reading` property is a valid queue state (`stream`, `inbox`, `later`, `done`) automatically gets the quiet end-of-article footer and keyboard/command navigation, resolving "Next" and "Previous" dynamically from the canonical queue order.

**How it works:**

- **Queue surface**: Same upgraded sidedock `QueueView` as Option 1, highlighting whichever file is active in `rootSplit`.
- **In-article traversal**: When an article opens in `MarkdownView`, `QueueArticleBar` reads its `reading` state (via Fileclass / metadata) and renders the matching queue footer (`Stream`/`Inbox` triage buttons, `Later` Done button, etc.).
- **Auto-advance**: Clicking **Later →** or **Done →** queries `queues.list(currentState)` in canonical order, picks the adjacent neighbour (`index + 1`, or `index - 1` if at the tail, or `null` if last item), flushes reading position, executes `queues.move(...)`, and opens the neighbour on `outcome === 'saved'`.
- **No hidden session state**: Closing Obsidian, switching devices via Sync, or resuming via **Return to dog-ear** immediately works with full footer and Next/Previous flow.

**Strengths:**

- **Smallest, simplest implementation** with zero session-lifecycle bugs, zero stale-leaf pointers, and zero multi-tab ownership ambiguity.
- **Seamless cross-device and dog-ear continuity**: resuming an article on Boox or iPhone immediately gives you `Done →` to advance to the next `Later` article without ever opening the queue list first.
- Easy to test deterministically as pure functions over `QueueEntry[]`.

**Weaknesses:**

- **Live-list drift**: if background Sync or a manual feed refresh inserts/removes items while you are halfway through `Stream`, "Next" is computed against the mutated list rather than the sequence you started with.
- **No filtered-queue memory**: if you later add a feed filter or topic filter in `QueueView`, stateless traversal cannot know you only wanted the next article from _that_ feed.
- **Always-on footer for queued articles**: opening a `Later` article via a wikilink from a research note still shows the quiet footer at the very bottom (minor—it is at the end of the article, not blocking prose, and can be toggled in settings if undesired).

---

### Option 3 — Hybrid: Explicit `QueueSession` with Stateless Fallback _(Recommended)_

**Core idea:** Combine Option 1's snapshot stability when browsing from `QueueView` with Option 2's seamless stateless fallback when entering an article directly (dog-ear, Quick Switcher, wikilink, or after app restart).

**How it works:**

- **Explicit session path**: Opening an article from `QueueView` (or running a **Start triaging Inbox / Stream** or **Read Later** command) creates a `QueueSession` snapshot (`{ queue, paths, sourceFilter?, currentPath }`). While you stay inside that flow—triaging, moving Next/Previous, or switching via `QueueView`—all navigation steps through the stable snapshot and ignores newly arrived items until you refresh or re-enter.
- **Stateless fallback path**: If an open Fileclass `article` has a valid `reading` state (`stream`, `inbox`, `later`, `done`) but is **not** in an active `QueueSession` (for example after **Return to dog-ear** on Boox, or reopening Obsidian on iPhone), `QueueArticleBar` still renders the quiet end-of-article footer. Invoking **Next**, **Previous**, **Later →**, or **Done →** lazily initializes a `QueueSession` from the article's current canonical queue (or performs a single stateless canonical lookup) and carries you seamlessly forward from there.
- **Unqueued articles (`reading` absent/unknown)**: No footer chrome is shown; normal reading remains completely untouched.
- **Wide vs. narrow layout**: Identical to Option 1—`QueueView` uses Obsidian's native sidedock (`ensureSideLeaf`), pairing cleanly beside `rootSplit` on desktop/iPad and collapsing into Obsidian's native slide-out drawer on iPhone/Boox.

**Strengths:**

- **Best cross-device ergonomics**: works identically whether you start in `QueueView` on desktop or hit **Return to dog-ear** on Boox/iPhone.
- **Snapshot stability during active triage** without stranding direct-entry readers.
- **Future-proof for filtering and later state sets**: `QueueSession` holds the predicate/order cleanly, while fallback covers the common unfiltered case.
- **Clean incremental delivery**: can be shipped in two small PRs—build the pure canonical navigator + sidedock `QueueView` + footer first (Option 2), then add the `QueueSession` snapshot layer on top with almost zero throwaway code.

**Weaknesses:**

- Slightly more state logic than pure Option 2 (needs explicit rules for when a manual navigation clears vs. preserves the session).
- Requires clear testing of session transitions (re-entering from `QueueView`, opening a non-article note, opening a different queue's article, multi-pane desktop layouts).

---

### Option 4 — Dedicated Master-Detail Triage View (`ItemView`) + Native `MarkdownView` for `Later`

**Core idea:** Treat triage (`Stream`/`Inbox`) and zen reading (`Later`) as two separate view implementations: build a custom two-pane master-detail `ItemView` for `Stream`/`Inbox` (queue list on the left, rendered article preview via `MarkdownRenderer.render()` on the right on wide screens; stacked on narrow screens), while keeping native `MarkdownView` for `Later`.

**How it works:**

- Opening **Reading queues** in `Stream` or `Inbox` shows a self-contained split pane inside one `ItemView` (similar to NetNewsWire / Readwise Reader). Pressing `j`/`k` immediately updates the embedded right-hand preview; pressing `l`/`d`/`x` triages and selects the next row in one focus scope.
- Opening an article from `Later` (or clicking "Open full note") opens a normal Obsidian `MarkdownView` leaf.

**Strengths:**

- Very fast desktop triage feel: single focus scope (`j`/`k` immediately previews without switching leaves), zero tab/leaf management during triage.
- Complete layout control over the split ratio and inline triage header/footer inside the custom view.

**Weaknesses (and why it is NOT recommended for Arbor):**

- **Duplicates the reading surface and breaks native parity**: as documented in `docs/research/261125-reader-view-options.md` and `docs/research/261125-native-reading-feasibility.md`, a custom `MarkdownRenderer.render()` pane does **not** automatically get Arbor's `NativeReadingView` screenful buttons, `ReadingPositionView` bookmark capture/restore, `registerClipping` (`preview-selection.ts`), derived clipping highlights (`highlights/preview.ts`), or native Obsidian embeds/backlinks/commands. Either triage preview becomes a degraded second-class reader (where you cannot clip or bookmark properly), or Arbor ends up maintaining two full reading implementations.
- **Fights Obsidian's mobile/tablet navigation**: a custom two-pane `ItemView` has to reinvent drawer/back-stack gestures on iPhone and Boox instead of leveraging Obsidian's built-in sidedock/drawer and leaf history.
- **Contradicts `specs/vision.md`**: rebuilds a combined list+reader surface after Arbor deliberately separated state management from native reading.

---

## Side-by-side comparison

| Criterion                                               | Opt 1: Session + Sidedock             | Opt 2: Stateless + Sidedock           | Opt 3: Hybrid _(Recommended)_         | Opt 4: Split Triage `ItemView`                 |
| ------------------------------------------------------- | ------------------------------------- | ------------------------------------- | ------------------------------------- | ---------------------------------------------- |
| Wide-screen triage (desktop / iPad)                     | Native sidedock + active reading leaf | Native sidedock + active reading leaf | Native sidedock + active reading leaf | Built-in split pane (single focus scope)       |
| Narrow-screen & e-ink (iPhone / Boox)                   | Strong once started from queue        | Strong everywhere                     | Strong everywhere                     | Must reinvent mobile stack/back UX             |
| `Return to dog-ear` / direct open flow                  | Weak (no active session)              | Seamless                              | Seamless (lazy fallback)              | Split UX between triage and `Later`            |
| Stability during feed refresh / Sync                    | High (pinned snapshot)                | Medium (live list can shift)          | High during session                   | High (view-owned list)                         |
| Native parity (clipping, highlights, bookmarks, paging) | Full (`MarkdownView`)                 | Full (`MarkdownView`)                 | Full (`MarkdownView`)                 | Degraded in triage preview or high duplication |
| Respects `states/` ↔ `reading/` separation              | High                                  | Highest                               | High                                  | Low (re-combines list + reader)                |
| Future filter / feed-subset triage                      | Ready                                 | Needs session later                   | Ready                                 | Ready                                          |
| Implementation & maintenance complexity                 | Medium                                | Low                                   | Medium (incremental over Opt 2)       | High                                           |

---

## Interaction design details for handover

### 1. Queue list (`QueueView`)

- **Queue switcher**: Replace the `<select>` dropdown with a compact segmented control / tab strip showing **Stream**, **Inbox**, **Later**, **Done** with item counts (e.g., `Stream 14`, `Inbox 6`, `Later 9`, `Done`). Saves selected queue in view state as today (`getState`/`setState`).
- **Default sort**:
  - `Stream` & `Inbox`: newest first (`published` desc, `YYMMDD` filename fallback, then `title` / `path`).
  - `Later` & `Done`: newest first by default (or confirm preference before implementation; optional sort toggle in header if needed later).
- **Row anatomy (compact, e-ink-friendly, no hover-only controls)**:
  - Primary line: **Article title** (truncated cleanly to 2 lines max on narrow panes; subtle indicator dot/badge if `bookmark` exists or `extraction === 'failed'`).
  - Secondary line: compact metadata (`Feed name` or host · `Nov 29` — replacing the noisy raw vault path, with full path in tooltip/aria).
  - Active highlight: visually mark the row matching the currently active reading leaf (`aria-current="true"`).
  - **Direct list triage actions**:
    - `Stream` / `Inbox` rows: compact tap-friendly action strip or trailing buttons for **Later**, **Done**, and overflow/menu (including **Delete** once wired, or explicit **Delete** button with confirmation/safe-delete guard). Keep touch targets `>= 44×44px` on coarse pointers (`@media (pointer: coarse)`), avoiding hidden hover-only buttons.
    - `Later` rows: **Done** (+ move menu / **Delete**).
    - `Done` rows: move menu (e.g., back to **Later** / **Inbox**).
    - **Avoid animated swipe-to-dismiss gestures** as the primary interaction: swipe reveals look sluggish and ghost heavily on Boox e-ink and conflict with Obsidian's iOS/Android drawer-open edge swipes. Discrete taps work reliably everywhere.
- **Wide vs. narrow placement**:
  - **Open reading queues** uses `workspace.ensureSideLeaf(queueViewType, 'left', { active: true, reveal: true })` if no `QueueView` leaf exists, or reveals the existing leaf if the user moved it to the right sidedock or a tab.
  - On wide screens (desktop, iPad landscape), opening an article from `QueueView` targets `workspace.getMostRecentLeaf(workspace.rootSplit)` (reusing the active reading pane rather than spawning a new tab per article—preserving `Cmd/Ctrl-click` for deliberate new-tab opening).
  - On narrow screens (phone / narrow tablet), tapping a row opens the article in `rootSplit` and collapses Obsidian's mobile drawer automatically (verify `leftSplit.collapse()` behavior on real mobile).

### 2. End-of-article footer bar & mid-article bail-out

- **Quiet chrome while reading**: Nothing floats over prose—no on-screen Page Up/Down buttons. The queue bar lives strictly at the **end of the article**.
- **Footer actions by current queue**:
  - In **`Stream`** or **`Inbox`**:
    - Primary row: **[Later →]** (accent/primary), **[Done →]**, **[Delete]** (when safe-delete seam is active).
    - Secondary quiet row: `← Prev` · `Inbox (3 / 12)` (taps to open/reveal `QueueView`) · `Next →`.
  - In **`Later`**:
    - Primary row: **[Done →]** (accent/primary), plus secondary **[Delete]** (or tucked in overflow to keep `Later` maximally calm).
    - Secondary quiet row: `← Prev` · `Later (2 / 9)` · `Next →`.
  - In **`Done`**:
    - Quiet row: **[Move to Later]**, **[Back to Queue]**.
- **Mid-article bail-out on touch devices (important ergonomic seam)**:
  - On desktop, Vim keys (`l`, `d`, `x`) let you triage two paragraphs into a long article without scrolling.
  - On iPhone and Boox, scrolling to the bottom of a 3,000-word article just to dismiss it creates real friction.
  - **Recommended solution**: keep reading chrome quiet by adding **one** native view-header icon (`view.addAction(...)`, matching how `NativeReadingView` adds Page Up/Down on desktop—no extra floating bar!) that opens a native Obsidian `Menu` with `Later & next`, `Done & next`, `Delete & next`, `Next article`, `Previous article`, and `Open queue`. This reuses Obsidian's existing header bar, adds zero extra height, and solves early bail-out on iPhone, iPad, and Boox.
  - Also register all actions as first-class Obsidian commands (**Arbor: Triage to Later & next**, **Arbor: Mark Done & next**, **Arbor: Next article in queue**, **Arbor: Previous article in queue**, **Arbor: Delete article & next**) so users can bind hotkeys or pin them to Obsidian's native mobile toolbar.

### 3. Desktop Vim bindings & input guards

Use two cleanly scoped key handlers—never a global unguarded `window` listener:

1. **Inside `QueueView`** — register on `this.scope` (`ItemView.scope`, native Obsidian `Scope` API), so keys only fire while `QueueView` has focus:

   | Key                        | Action                                                                                        |
   | -------------------------- | --------------------------------------------------------------------------------------------- |
   | `j` / `ArrowDown`          | Select next row                                                                               |
   | `k` / `ArrowUp`            | Select previous row                                                                           |
   | `g g`                      | Jump to first row                                                                             |
   | `G`                        | Jump to last row                                                                              |
   | `Enter` / `o`              | Open selected article in reading pane (keep focus or move focus to reader—see Open Decisions) |
   | `l`                        | Move selected row to **Later** (stays in list, keeps cursor at next row)                      |
   | `d`                        | Move selected row to **Done** (keeps cursor at next row)                                      |
   | `x`                        | Safe-delete selected row (via `ArticleDeletePort`, keeps cursor at next row)                  |
   | `1` / `2` / `3` / `4`      | Switch to `Stream` / `Inbox` / `Later` / `Done`                                               |
   | `h` / `Tab` (or `[` / `]`) | Previous / next queue tab                                                                     |
   | `r`                        | Refresh queue                                                                                 |

2. **Inside an active `MarkdownView` in `preview` (reading) mode** — active only when the focused leaf is an eligible article in preview mode (never in `source` / Live Preview, so Obsidian's built-in CodeMirror Vim mode is never disturbed):

   | Key        | Action                                                                        |
   | ---------- | ----------------------------------------------------------------------------- |
   | `l`        | Move to **Later** & advance (in `Stream`/`Inbox`; no-op or notify in `Later`) |
   | `d`        | Move to **Done** & advance (in `Stream`/`Inbox`/`Later`)                      |
   | `x`        | Safe-delete & advance (via `ArticleDeletePort`)                               |
   | `J` or `]` | Next article in queue (without changing state)                                |
   | `K` or `[` | Previous article in queue (without changing state)                            |
   | `q` / `b`  | Return focus to / reveal `QueueView`                                          |

   _(Note on `j`/`k` vs `J`/`K` inside reading mode: `j`/`k` are commonly expected for line/scroll movement by Vim users, whereas `J`/`K` or `]`/`[` cleanly separate article-hopping from scrolling—preserving Reader R5's intent while avoiding collision with scroll keys. Confirm exact letter preference before implementation.)_

3. **Boox hardware page-turn keys (`PageUp`/`PageDown`/`ArrowUp`/`ArrowDown`, desktop AND mobile/Boox)** — matching `obsidian-reader` (`src/reader/view.ts:4066–4095`), explicitly **not** disabled on `Platform.isMobile`:
   - Within an article in reading (`preview`) mode: `PageDown`/`ArrowDown` steps down one vertical screenful with 32px overlap (`nextScreenPosition`); `PageUp`/`ArrowUp` steps up one vertical screenful.
   - At a true start/end boundary: a **fresh, non-repeat** press navigates once to Previous/Next article (final Next returns to/reveals the queue; first Previous stays put). A re-entrancy guard plus `event.repeat` check prevents held keys from cascading across articles.
   - Respects all input/selection/modal/IME guards below.

4. **Mandatory input guards (from Reader audit R6)**:
   Never trigger single-key shortcuts when:
   - `view.getMode() !== 'preview'` (source / Live Preview editing),
   - focus is inside `<input>`, `<textarea>`, `<select>`, or `[contenteditable]`,
   - an Obsidian modal, menu, prompt, or command palette is open (`.modal-container`, `.menu`, `.suggestion-container`),
   - IME composition is active (`event.isComposing`),
   - a non-collapsed text selection exists (protecting **Keep clipping**),
   - modifier keys (`Ctrl`, `Meta`, `Alt`) are held, or
   - `event.repeat` is true (prevents held keys from cascading across multiple articles/triage moves!).

### 4. Device-specific ergonomics matrix

| Device                                            | Queue placement                                                                       | Triage & advance UX                                                                                                                                                                                                    | Specific constraints to verify on hardware                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Desktop** (macOS / Linux / Windows)             | Left or right sidedock beside `rootSplit` (`ensureSideLeaf`)                          | Vim keys in list & preview, click rows/buttons, end-of-article footer                                                                                                                                                  | Focus handoff between sidedock and `rootSplit`; pop-out windows; no conflict with Obsidian Vim mode or custom hotkeys                                                   |
| **iPad** (`Platform.isTablet`)                    | Sidedock pinned open in landscape during triage; collapsible in portrait / Split View | Direct row tap actions, end-of-article footer, header bail-out menu, external keyboard Vim keys                                                                                                                        | Sidebar width in portrait/Split View; touch + hardware keyboard switching                                                                                               |
| **iPhone** (`Platform.isPhone`)                   | Native mobile left drawer (`WorkspaceMobileDrawer`)                                   | Tap row → drawer collapses → ordinary vertical scroll → end-of-article footer (`Later →` / `Done →`) or header bail-out menu; no need to reopen drawer between articles                                                | `>= 44×44px` tap targets; footer clears mobile bottom toolbar + `env(safe-area-inset-bottom)`; zero floating page buttons                                               |
| **Android Boox** (e-ink, `Platform.isAndroidApp`) | Mobile drawer (narrow) or pinned sidedock (large Boox tablets)                        | High-contrast discrete buttons in list & end-of-article footer; hardware page-turn keys (`PageUp`/`PageDown`/`ArrowUp`/`ArrowDown`) for screenful paging & boundary advance; zero floating buttons or swipe animations | Zero animation/transition flicker; readable button contrast in e-ink Regal/Normal refresh modes; hardware key delivery & boundary-repeat safety on actual Boox firmware |

---

## Proposed module boundaries (fitting `src/README.md`)

Arbor's architecture rule (`src/README.md`, checked by `tests/architecture.test.mjs`) is strict: **features depend on `platform/`, never on another feature's host adapter; `src/main.ts` wires cross-feature interactions.**

Recommended layout for Option 3:

```text
src/
├── platform/
│   └── article-order.ts       # Pure published-date + YYMMDD + title/path comparator (shared by states/ and reading/position.ts)
├── states/
│   ├── states.ts              # ReadingQueues, extended QueueEntry metadata, canonical sorting
│   ├── session.ts             # Pure QueueSession state machine (snapshot, cursor, advance, fallback lookup, no Obsidian import)
│   ├── host.ts                # Fileclass adapter (extended listNotes columns, validated writes)
│   ├── view.ts                # Upgraded QueueView (tabs, counts, quick triage, active highlight, ItemView.scope Vim keys)
│   ├── article-bar.ts         # Quiet end-of-article footer + single header bail-out menu + guarded preview Vim keys
│   ├── commands.ts            # Open queue (ensureSideLeaf), stationary moves, triage-and-advance commands, next/prev commands
│   └── retention.ts           # Existing clipping retention helper (unchanged)
├── reading/
│   ├── native-view.ts         # Remove on-screen Page Up/Down buttons; handle Boox/hardware PageUp/PageDown/ArrowUp/ArrowDown keys + boundary callback
│   ├── screenful.ts           # Existing pure 32px-overlap vertical screenful math (reused by hardware key handler)
│   ├── visible-text.ts        # Add .arbor-queue-footer to EXCLUDED
│   └── position.ts            # Reuse platform/article-order.ts for Inbox fallback
├── marking/
│   └── preview-selection.ts   # Exclude .arbor-queue-footer alongside .arbor-note-pills
├── styles.css                 # Remove .arbor-reading-page-controls/.arbor-reading-page-host pill CSS; add quiet queue & footer styles
└── main.ts                    # Wire QueueSession, QueueArticleBar, hardware-key boundary callback, positionView.flush, and ArticleDeletePort
```

### Suggested incremental delivery slices

1. **Slice 1 — Ordering, metadata & sidedock `QueueView`**: Extract `platform/article-order.ts`, switch `Stream`/`Inbox` to newest-first, add segmented tabs with counts, compact metadata rows, inline list triage actions, active-row highlight, `ensureSideLeaf` + `rootSplit` opening, and `ItemView.scope` Vim bindings.
2. **Slice 2 — Quiet end-of-article footer, auto-advance & remove on-screen pagination**: Build `article-bar.ts` (footer + header bail-out menu + guarded preview shortcuts + commands), remove on-screen Page Up/Down buttons and floating-pill CSS (`native-view.ts`, `styles.css`), exclude `.arbor-queue-footer` from `visible-text.ts` and `preview-selection.ts`, and wire `positionView.flush` in `main.ts`.
3. **Slice 3 — `QueueSession` snapshot layer & Boox hardware keys**: Add pure `src/states/session.ts` with snapshot stability on queue entry, automatic stateless fallback on dog-ear/direct entry, clean end-of-queue handling, and `obsidian-reader`-matching `PageUp`/`PageDown`/`ArrowUp`/`ArrowDown` screenful stepping + fresh-press boundary navigation (active on mobile/Boox as well as desktop).
4. **Slice 4 — Wire safe-delete**: Connect `ArticleDeletePort` once feed suppression (`deleted_urls`) and clipping/link retention protections are implemented (do not wire raw `vault.trash()`).

---

## Open decisions to confirm before implementation

These are small, concrete choices best settled before coding starts:

1. **Focus on desktop wide-screen triage**: When you press `Enter` (or click a row) in the sidedock `QueueView` on desktop, should keyboard focus move to the opened article (so you can immediately page/read/clip and hit `l`/`d`), or stay in `QueueView` for rapid arrowing/skimming? _(Recommendation: `Enter`/click moves focus to the reading leaf so preview shortcuts and scrolling work immediately; `o` or a preview mode could stay in list if ever needed.)_
2. **End-of-queue behavior**: When you triage the **last** article in `Stream`, `Inbox`, or `Later`, should Arbor automatically reveal `QueueView`, stay on an inline "Queue empty — Switch to Inbox / Later" card, or close the tab? _(Recommendation: stay in the leaf showing a calm empty/completion banner or reveal `QueueView`—never silently close the user's leaf or jump into another queue automatically.)_
3. **Default sort for `Later` and `Done`**: Match `Stream`/`Inbox` (newest-first by `published`), keep alphabetical, or add a small per-queue sort toggle?
4. **Desktop preview article-hop keys**: Prefer `J`/`K` (Shift+j/k) or `]`/`[` (or both) for Next/Previous article in reading mode, and `l`/`d`/`x` for Later/Done/Delete?
5. **Mid-article bail-out**: Confirm the single native header-icon menu approach (quiet chrome + zero scrolling required on iPhone/Boox), or prefer footer-only with no header icon.

---

## Verification checklist for the implementing pass

- **Pure unit tests (`node --test`)**:
  - Canonical newest-first ordering (`published` ISO variants, `YYMMDD ` filename fallback, undated items, title/path tie-breaks).
  - `QueueSession` state machine: advance from start/middle/tail, skipping deleted or reclassified neighbours, ignoring new arrivals during active snapshot, stateless fallback on direct entry, and **never advancing on `unconfirmed` or error**.
  - Hardware key handler (`PageUp`/`PageDown`/`ArrowUp`/`ArrowDown`): active on mobile as well as desktop, vertical screenful stepping with 32px overlap inside article, fresh non-repeat press at true start/end boundary triggers Previous/Next/return-to-queue once, `event.repeat` and re-entrancy lock prevent cascading.
  - Shortcut guard matrix: source mode, inputs, modals/menus, IME, non-collapsed text selection, modifiers, and `event.repeat`.
- **Simulated host & architecture tests**:
  - `tests/architecture.test.mjs` confirms zero cross-feature host imports.
  - `visibleText()` and `collectPreviewClipping()` ignore `.arbor-queue-footer` text.
  - `positionView.flush()` runs before `openFile(nextFile)` on advance.
  - Zero on-screen Page Up/Down buttons mounted in desktop or mobile `MarkdownView`.
- **Native desktop sandbox checks** (from `dev` main worktree per `AGENTS.md`):
  - `ensureSideLeaf` opens in sidedock without duplicating leaves; clicking rows reuses `rootSplit` leaf; `Cmd/Ctrl-click` opens new tab.
  - Footer mounts cleanly at bottom of short and long articles (with and without backlinks-in-document / inline properties), survives preview re-render, and never pollutes `bookmark`.
  - Update `specs/features/reading.md` and `specs/features/state-management.md` alongside the implementation to record removal of on-screen pagination buttons and addition of queue navigation.
- **Physical device verification** (required by `specs/vision.md` before claiming device readiness):
  - iPhone: drawer open/close, tap target ergonomics, ordinary vertical scroll, footer clearance above Obsidian's mobile bottom toolbar + `env(safe-area-inset-bottom)`, mid-article bail-out.
  - iPad: landscape pinned sidedock triage + portrait/Split View behavior + ordinary vertical scroll.
  - Android Boox: e-ink contrast, zero animation ghosting, tap responsiveness, hardware page-turn keys (`PageUp`/`PageDown`/`ArrowUp`/`ArrowDown`) stepping screenfuls and advancing cleanly at true boundaries without repeat cascade.

---

## Evidence and limits

- **Inspected Arbor files (`main` at `7d38ad6`)**: `GLOSSARY.md`, `specs/vision.md`, `specs/features/state-management.md`, `specs/features/reading.md`, `specs/features/url-capture.md`, `specs/features/feeds.md`, `docs/planning/open-seams.md`, `docs/planning/supplied-schemas.md`, `docs/research/261124-reader-preservation-audit.md`, `docs/research/261125-reader-view-options.md`, `src/README.md`, `src/main.ts`, `src/settings.ts`, `styles.css`, `src/states/{states,host,view,commands,retention}.ts`, `src/reading/{router,native-view,commands,position,screenful,visible-text}.ts`, `src/marking/preview-selection.ts`, `src/platform/fileclass.ts`.
- **Inspected Obsidian public API**: `obsidian` `1.14.4` TypeScript declarations (`Workspace.ensureSideLeaf`, `Workspace.getMostRecentLeaf`, `Workspace.getLeftLeaf`/`getRightLeaf`, `Workspace.leftSplit`/`rightSplit`, `ItemView.scope`, `Scope`, `View.addAction`, `Platform`).
- **Inspected `obsidian-reader` hardware key handler**: `/Users/wannli/code/obsidian-reader/src/reader/view.ts:3985–4102` (exact `PageUp`/`PageDown`/`ArrowUp`/`ArrowDown` screenful stepping, `atBoundary` fresh-press navigation, and `event.repeat` / `boundaryNavigation` guards, active on mobile).
- **Companion browser simulation**: `docs/research/261201-queue-navigation-visualizer.html` (throwaway interactive HTML prototype covering Options 1–4 across Desktop, iPad, iPhone, and Boox).
- **Limits**: Documentation and design research only. No code was modified, no automated tests were run, and no native Obsidian or physical-device runtime checks were executed for these proposals.
