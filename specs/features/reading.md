---
created: 2026-11-24
status: consolidated-draft
---

# Reading interface

## Outcome and agreed behavior

Targets are desktop, iPad, iPhone, and Android Boox. One architecture must account for different pane sizes, touch/keyboard input, and e-ink constraints; device success requires actual device evidence.

A quiet, Obsidian-native reading view of the same Markdown file, not a second document.
Native Obsidian Markdown reading mode is the default for `article`. There are no on-screen pagination buttons or floating page controls. Desktop, iPad and iPhone use ordinary vertical scrolling. Hardware PageUp/PageDown/ArrowUp/ArrowDown keys step vertically by a screenful with 32px overlap, including on mobile/Android Boox. A fresh non-repeat press at a true boundary invokes the queue navigation callback; held keys cannot cascade across articles. Horizontal book columns are not part of this selected interaction.
Notes recognised by Fileclass as `article` open in native reading mode by default. Other notes use normal Markdown opening unless reading mode is explicitly requested.
Open as Markdown source switches the current note to Obsidian's native source editor without immediately forcing it back into reading mode.
Switching views does not change type, state, or file location and does not create a copy.

Reader can display other note types without requiring a URL or feed membership.
Expose relevant shared Mark actions, without owning their creation or linking implementations.
State management is a separate interface and spec; do not rebuild the old combined toolbar by assumption.
State management supplies the quiet end-of-article actions above native backlinks, a single native header bail-out menu, triage shortcuts, and queue traversal. The actions precede native trailing reading space; mobile toolbar clearance uses scroll margin, not a large spacer before backlinks. Reading receives only the boundary callback; it does not import queue state. See the [state-management contract](state-management.md).

## Preserve from Reader

Preserve reading position, dog-ear return, scrolling, keyboard and touch navigation, and device-local presentation behavior. Preserve page-at-a-time movement and boundary safety, but replace Reader's horizontal columns with vertical hardware screenful stepping in native reading mode.
Use the [preservation audit](../../docs/research/261124-reader-preservation-audit.md) for detailed source and test evidence.
This does not preserve highlight-only actions removed by the Arbor direction.
Changes to old queue controls and selection-mode shortcuts need reconciliation, not silent copying.

## Proposed module interface and verification

The reading module receives a note and navigation context, renders it, and reports explicit user actions.
Other modules supply marking and state behavior; their implementation is not hidden in rendering.
This is a proposed seam, not a committed type/interface design.

Acceptance examples:

- Open an article through ordinary Obsidian navigation and reach Reader; explicitly switch to Markdown and remain there.
- Open a different typed note normally, then explicitly open the same file in Reader.
- Change views without rewriting the note body or changing classification.
- Leave and resume at the same passage; reflow, rotation, and pagination retain readable content.
- Preserve existing boundary-navigation and citation-return distinctions from the audited baseline.
- Selection and typing guards prevent reading shortcuts from interrupting writing, menus, or dialogs.

Use deterministic position/navigation fixtures and real Obsidian view-lifecycle checks.
Actual mobile, e-ink, and cross-device claims require relevant device evidence; mocks and screenshots alone do not establish them.

## Open details

The earlier [view architecture investigation](../../docs/research/261125-reader-view-options.md) recommended a dedicated file view for horizontal book pages. The later [native-host prototype](../../docs/research/261125-native-reading-feasibility.md) found that ordinary native flow supports vertical screenful stepping while forcing horizontal columns breaks native paragraph navigation. Wannes initially selected vertical screenful buttons. The later [queue-navigation review](../../docs/research/261201-queue-navigation-options.md) supersedes that control choice: ordinary scrolling plus hardware paging, with no on-screen page buttons. The prototype remains throwaway evidence, not a verified production implementation.
Native opening/escape has an initial implementation. Durable position and dog-ear return are implemented on `feat/reading-position` with synthetic tests; native-host proof remains outstanding. Queue navigation now has synthetic tests for screenful overlap, mobile activation, input/selection guards, fresh boundary presses and re-entrancy. The native reading host script uses keyboard events and checks that page buttons are absent. The implementation is integrated into dev and installed in the repository-owned sandbox. Native desktop queue flow passed five consecutive runs on Obsidian 1.15.1, and hardware paging traversed 22 screenfuls down and back up without page buttons. The paging fixture explicitly requests preview; it does not certify arbitrary source-focus routing. Physical devices remain unverified. Local reports and screenshots are under `.sandbox/evidence/native-reading/queue-navigation-*`.

See [opening/navigation integration](../../docs/planning/open-seams.md#opening-and-navigation-integration).
Default-view routing, explicit view override lifetime, and changes to controls need a bounded implementation contract.
See the [native reading evidence](../../docs/development/native-reading-slice.md) for existing desktop checks and the unverified position/return slice.

## Reading position and dog-ear contract

Wannes approved preserving text-anchor position and dog-ear handoff for this slice.

- Persist a normalized visible-text quotation in `bookmark`, at most 256 UTF-16 units. Never persist pixels or percentages.
- Capture from native preview text, excluding properties, hidden content, controls, embedded notes, and the generated queue footer. Clipping selection likewise excludes footer labels.
- Save after a 300 ms scroll debounce. Flush captured pending state when leaving preview, closing a pane, or hiding the page.
- Restore the first matching passage. Missing text leaves native opening behavior unchanged. Restoration never saves a replacement anchor.
- Explicit native paragraph/line reveals take precedence. Interaction during opening cancels automatic restoration.
- Blank or image-only viewports retain the last textual bookmark. Source editing neither captures nor restores positions.
- On article entry, save and verify `dog_ear: true` before clearing prior pointers. Preserve previous pointers when cleanup is unsafe.
- **Return to dog-ear** opens the sole marked article. Multiple pointers produce an ambiguity notice rather than a chosen winner.
- Without a pointer, return to an eligible Inbox article, ordered by publication date descending, Reader's `YYMMDD ` filename-date fallback, then title/path.
- The vault-aware URI is `obsidian://arbor?vault=VAULT&view=dog-ear`; URL-encode the vault name.
- Position and pointer writes never change reading state, extraction, body content, or unrelated YAML values.

The host supports Fileclass-declared Input `bookmark` and Boolean `dog_ear` fields. Unsupported field kinds block writes.
Writes compare exact saved bytes atomically and reject divergent source-editor buffers, including races inside the write.
Unrelated YAML values are retained; YAML formatting and comments may change during serialization.
Note changes after capture reject that save rather than relocating the anchor against different content.

This is local serialization, not a cross-device singleton or transaction across files.
Plugin unload drains captured writes on a best-effort basis; process termination cannot guarantee a flush.
Exact pixel restoration, durable image-only position, post-open image/reflow compensation, and mobile/e-ink behavior are not certified.
Initial native render retries are bounded to 1.5 seconds; later layout changes remain under native Obsidian behavior.
