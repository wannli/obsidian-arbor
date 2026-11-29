---
created: 2026-11-24
status: consolidated-draft
---

# Reading interface

## Outcome and agreed behavior

Targets are desktop, iPad, iPhone, and Android Boox. One architecture must account for different pane sizes, touch/keyboard input, and e-ink constraints; device success requires actual device evidence.

A quiet, Obsidian-native reading view of the same Markdown file, not a second document.
Native Obsidian Markdown reading mode is the default for `article`. Previous/Next buttons are always available there and step vertically by a screenful with overlap. These buttons stay within the article and never advance to another note. Horizontal book columns are not part of this selected interaction.
Notes recognised by Fileclass as `article` open in native reading mode by default. Other notes use normal Markdown opening unless reading mode is explicitly requested.
Open as Markdown source switches the current note to Obsidian's native source editor without immediately forcing it back into reading mode.
Switching views does not change type, state, or file location and does not create a copy.

Reader can display other note types without requiring a URL or feed membership.
Expose relevant shared Mark actions, without owning their creation or linking implementations.
State management is a separate interface and spec; do not rebuild the old combined toolbar by assumption.
The exact cross-interface shortcuts are unresolved.

## Preserve from Reader

Preserve reading position, dog-ear return, scrolling, keyboard and touch navigation, and device-local presentation behavior. Preserve page-at-a-time movement and boundary safety, but replace Reader's horizontal columns with the selected vertical screenful buttons in native reading mode.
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

The earlier [view architecture investigation](../../docs/research/261125-reader-view-options.md) recommended a dedicated file view for horizontal book pages. The later [native-host prototype](../../docs/research/261125-native-reading-feasibility.md) found that ordinary native flow supports vertical screenful stepping while forcing horizontal columns breaks native paragraph navigation. Wannes selected native reading mode by default with always-available vertical screenful buttons; no pagination switch is needed. The prototype remains throwaway evidence, not a verified production implementation.
Native opening/escape, durable position, selection mapping, and device behavior still need implementation and isolated-host proof.

See [opening/navigation integration](../../docs/planning/open-seams.md#opening-and-navigation-integration).
Default-view routing, explicit view override lifetime, and changes to controls need a bounded implementation contract.
No native-host behavior has been tested for Arbor.
