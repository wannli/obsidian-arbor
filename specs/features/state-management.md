---
created: 2026-11-24
status: implemented-queue-navigation-bounded-desktop-proof
---

# State management

## Outcome and agreed behavior

Manage states separately from the reading interface.
Reading is the first state set; research and other state sets are later work, not a reason to build a general workflow engine now.

| Reading state | Agreed meaning |
| --- | --- |
| Stream | Incoming subscription material; equivalent to Reader's Feed state. |
| Inbox | Entry state for manually saved articles. |
| Later | Material deliberately kept to return to. |
| Done | No longer active in the reading flow; not deletion or proof that all content was read. |

These labels do not require every note to pass through every state.
The agreed YAML field is `reading`, with allowed values `stream`, `inbox`, `later`, and `done`.
Fileclass defines and validates this field on `article`; it is independent of the `extraction` field.
For example, `reading: inbox` and `extraction: complete` can coexist.
The field is optional with no schema-level default. Manual URL capture sets Inbox; feed import sets Stream.
An article without reading state remains readable and unqueued.
Automatic Note Mover owns physical placement. Wannes manages its rules; Arbor does not install or change them.

## Separation from feeds and reading

Feeds owns the existing expiry and retention behavior; state management provides the agreed state-changing operation it needs.
Reading owns presentation and position, not the definition of reading states.
A note can be readable without belonging to a queue, as in the Reader baseline.

Do not impose a universal rule that all state changes are manual: preserved feed expiry and annotation retention have automatic effects.
The exact interaction between those effects and Arbor's new marking flow remains unresolved.

## Queue interface

The selected architecture is a hybrid QueueSession with stateless canonical fallback.
See the [navigation handover](../../docs/research/261201-queue-navigation-options.md) for the evaluated alternatives.
Use **Arbor: Open reading queues** to reveal the existing pane or create it in the native left sidedock.
On phones and narrow mobile windows, this uses Obsidian's native drawer.
It defaults to Inbox and saves the selected queue in the workspace layout. If a queued article is already open, the sidebar initially follows that article instead.
The switcher shows Inbox, Stream, Later, and Done, in that order. Shortcuts `1` and `2` select Inbox and Stream respectively. Tabs use native inbox, waves, bookmark, and archive icons, with tooltips and accessible names. Only Later shows a count; triage queues and Done show no totals.

Fileclass supplies article membership through its public inspection methods.
The article class defaults to `article` and is configurable in Arbor settings.
Folders, a legacy `type` field, and old `status` values do not establish membership or queue placement.

All four queues sort newest-first by valid published date, then a leading YYMMDD filename date, then title/path.
Undated entries use timestamp zero. A missing or blank title falls back to the filename.
Rows show feed, day-first English dates such as `27 Nov`, opened-before and extraction cues instead of the raw path; the path remains in the title tooltip.
The active reading leaf's article is highlighted, falling back to the most recent root reading leaf when focus is in a sidebar. On initial mount, a newly active article, or a change to its reading state, the sidebar selects that article's queue and keyboard cursor and scrolls its row into view without opening anything or taking focus away from the article. Both same-leaf `file-open` and `active-leaf-change` events trigger following. If the native sidebar is collapsed, revealing the row waits until the view has visible layout; ordinary later resizes do not reset user scroll. Deliberately browsing another queue remains possible: background metadata redraws preserve that choice, scroll position and keyboard cursor until the active article or its state changes. Unqueued and unrelated notes do not force a queue switch.
Opening a row reuses that root leaf and moves focus to the article; Cmd/Ctrl-click requests a new tab.
Opening does not change reading state.
Rows use normal-colour, non-underlined titles, smaller muted metadata directly beneath the title, compact spacing and native hover/focus backgrounds instead of repeated divider lines. Native links, two-line title limits and roving keyboard focus remain. Narrow panes show only the overflow button. A named container query reveals applicable Later/Done/Trash quick actions only when the queue pane itself reaches 32em; window width no longer decides sidebar density. Phones retain overflow-only actions. The menu retains all queue destinations and Trash. Controls align with the first title line; coarse-input targets remain 44px.
List triage stays in the list and retains the cursor at the next surviving row. If the triaged row is also the currently open article, following its changed reading state selects its destination queue instead.
Four existing command-palette move actions remain stationary, including for unqueued articles.

Scoped list shortcuts are j/k or arrows, gg/G, Enter/o, l/d, 1–4, h or brackets, and r.
Tab remains native focus traversal so every touch control also remains keyboard-accessible.
Preview shortcuts are l/d for triage, J/K or brackets for article traversal, and q/b for the queue.
Inputs, editing, selections, IME composition, modifiers, menus/modals and key-repeat suppress preview actions.

A shared `ReadingQueues` module lists queues and explicitly changes state without a mounted reading view.
Its Obsidian adapter uses Fileclass's validated `setValue` operation for the `reading` field.
It rereads saved frontmatter before reporting success.
Unconfirmed writes remain unconfirmed; Arbor does not repeat or roll them back automatically.
The writer preserves unrelated field values and prose, but does not promise byte-identical YAML formatting.
No cross-device reservation or transactional guarantee is claimed.

Metadata and Fileclass index events refresh the lists automatically. There is no visible Refresh button or separate refresh row; scoped `r` still refreshes manually.
Missing dependencies appear as errors, not empty queues.
Missing or unsupported reading values stay unqueued until explicitly changed.
No bulk actions, feed refresh or filters are added. Article re-extraction is a separate confirmed action in the article bars, not a queue-list refresh.
Trash is disabled unless an ArticleDeletePort is supplied, with an explanation in its tooltip. The delete shortcut remains unavailable without that service. There is no separate article-action menu launcher.
Production now supplies the feed-owned safe-deletion service. It preserves feed suppression and clipping/link retention; no raw trash fallback exists. See [manual safe deletion](feeds.md#manual-safe-deletion).

## Article traversal and triage

Queue entry captures a per-reading-leaf ordered snapshot.
New arrivals do not enter that traversal; deleted or reclassified neighbours are skipped.
Leaving the snapshot invalidates it.
Dog-ear return, direct links and restart use canonical ordering without requiring queue entry.

On desktop, iPhone and iPad alike, native Markdown preview exposes six direct icon actions through Obsidian's existing top/floating action interface: `‹ Later Done Trash Re-extract ›`. They use the public `view.addAction` API, registered in reverse because Obsidian prepends actions. The former in-document row beneath the title/before properties and the redundant “Article queue actions” menu launcher are removed. Unrelated native editing, clipping, bookmark and menu controls remain. The native strip can scroll horizontally in narrow panes instead of shrinking touch targets or losing actions. It explicitly uses start alignment rather than the host's mobile end alignment so overflowing leading controls remain reachable; all host action widths are preserved. Own coarse-input targets remain 44px. These controls persist when Obsidian virtualizes the Markdown document header.

The end-of-article footer retains the identical action order and guarded behavior. It is icon-only by default; only footer Later and Done gain visible labels when its own container reaches 28em. Tooltips and accessible names identify every action; disabled states are shared by native top actions and footer. Neither shows a queue indicator or numerical progress. Sidebar quick actions and their overflow move menu remain independent. The footer sits in the native end slot before backlinks and before trailing reading space, not after the preview sizer. Preview rerenders remount it without changing native sections or padding. A single native 16px spacing token separates the last button row from backlinks. `npm run test:queue-layout:host` checks native top controls, absence of the obsolete row/menu, footer spacing and Later-only counts in the owned sandbox.
Later and Done remain visible in every queue, but the button for the current state is disabled. Re-extract opens a confirmation before retrieving or replacing existing text; cancellation leaves the note unchanged and does not navigate. Native top actions and the footer share the same per-article extraction job and guard against changes to the active article. Navigation includes Previous and Next. Queue reveal remains available through the command palette and `q`/`b`, not a queue indicator or redundant action-menu button.
A fresh Next at the tail reveals the same queue; Previous at the start stays put.
The article leaf is never silently closed or switched to a different queue.

In-article triage computes candidates before mutation, flushes/drains reading position, and advances only after confirmed success.
Unconfirmed, rejected or blocked writes stay on the article and report the problem.
Neighbours are revalidated after mutation; concurrent actions cannot cascade.
The separate triage-and-next and next/previous commands share these operations.
Start triaging Inbox/Stream and Read Later capture a queue snapshot.
Safe-delete results advance only after deletion or a protected result that confirms movement out of the source queue.

## Verification

The complete follow-up passes **489 automated tests**. Simulated native action registration mirrors Obsidian's observed prepend behavior and checks desktop/phone/tablet action order, absence of the old document-header row and menu launcher, shared disabled/deletion/extraction semantics, stable focus on refresh, stale-action rejection, auxiliary-click suppression and preservation of unrelated host controls. The actual public `addAction` implementation was inspected read-only to establish ordering. A CSS-cascade regression also reproduces the real core mobile `justify-content: flex-end` rule, verifies the scoped start-alignment/scrolling override and nonshrinking host buttons, and checks disposal restores native alignment. The owned sandbox artifacts match the build, but isolated app startup still stalls in a macOS keychain call before debugger attachment; new native layout checks and physical iPhone/iPad behavior remain unverified. Earlier native evidence below applies to the previous control placement, not this interface.

The active-article-following follow-up is covered by simulated-host tests for initial queue/cursor selection, scroll-to-current without focus theft, same-leaf opens, tab changes, active-leaf priority over a stale root leaf, deliberate queue browsing, non-article navigation, and preservation of scroll/keyboard position on metadata redraw. Native reload and visual verification of this follow-up remain blocked by isolated Obsidian startup in a macOS keychain call; previous native evidence below does not certify this build.

The safe-delete follow-up is installed and reloaded in the owned sandbox. Native Trash clicks remove disposable articles and advance without closing the reading tab, retain clipping/link-protected sources in Done, and refuse missing feed provenance. Later/Done labels are visible at 492px bar width and hidden at 282px bar width in a 390px viewport; both article bars remain single-row without overflow. The native layout checker passes with enabled Trash, the correct header/footer mounts, Later-only counts and a measured 16px button-to-backlinks gap. Narrow-width evidence is viewport emulation, not a physical-phone test. See `.sandbox/evidence/native-reading/safe-delete-host.json`; the earlier checker invocation without an eligible open article was a prerequisite failure, followed by this successful owned-fixture run.

An earlier native desktop check, before the direct top-action interface replaced the document-header row, passed the queue flow with both article bars. A 430px viewport with emulated coarse input showed only row overflow actions and 44×44px targets. First-line icon alignment measured 0px difference for one- and two-line titles, on desktop and at that narrow width. The top bar appeared below the inline title and before properties, and now uses the same single control row as the footer. It detaches when Obsidian virtualizes the native header away and returns with that header. This is not physical-phone certification. Local reports and screenshots use `.sandbox/evidence/native-reading/queue-navigation-responsive.json` and `queue-navigation-phone-*.png`.

Automated tests exercise the shared operation against serialized note contents, the Fileclass adapter against a test host, and queue interactions against a simulated Obsidian interface:

- Recognized reading states can be listed and explicitly changed without overwriting unrelated properties or prose.
- Moving a file does not itself redefine its state.
- Done is not implemented as trash or a mandatory folder move.
- Missing or unsupported values remain explainable and do not authorize destructive behavior.
- Feed-triggered state changes use the same rules without depending on a mounted reading interface.

The new Arbor field is selected; conversion of Reader's `status: feed` and `status: archive` is not.
Existing Reader data is not rewritten automatically.

## Open details

See [typed schemas and persisted state](../../docs/planning/open-seams.md#typed-schemas-and-persisted-state) and
[feed retention and marking](../../docs/planning/open-seams.md#feed-retention-and-marking).
Eligibility beyond the configured article class and any additional automatic transition defaults remain unresolved.
The hybrid queue interface and its defaults are selected. A bounded native desktop flow passed five consecutive runs in the owned sandbox on Obsidian 1.15.1 with Fileclass 0.2.15. It exercised sidedock mounting, root-leaf focus, visible end footer, snapshot stability against a new arrival, Later/Done auto-advance, direct-entry fallback, list triage, and native keyboard bindings. Fixture setup waits for Fileclass to index all initial rows before capturing the session. The desktop native header menu is outside the renderer DOM, so its contents are not certified by this CDP run. Physical devices, popouts, Sync, and the full marking integration remain unverified. Local evidence is under `.sandbox/evidence/native-reading/queue-navigation-*`.
The simulated host tests are not evidence of a successful native Obsidian run.
Research state names and properties remain deferred; the reading field does not choose their representation.
