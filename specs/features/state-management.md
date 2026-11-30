---
created: 2026-11-24
status: implemented-initial-slice-host-proof-pending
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

## Initial queue interface

The authorised initial interface is one reading-queue pane with a queue selector.
Use **Arbor: Open reading queues** to open it or return to the existing pane.
It starts with Inbox and saves the selected queue in the workspace layout.
The selector offers Stream, Inbox, Later, and Done.

Fileclass supplies article membership through its public inspection methods.
The article class defaults to `article` and is configurable in Arbor settings.
Folders, a legacy `type` field, and old `status` values do not establish membership or queue placement.

The pane lists article titles with their paths, sorted by title and then path.
A missing or blank title falls back to the filename.
Opening a title uses normal Obsidian file navigation; it does not change state.
Each row has a native menu for moving the article to another queue.
Four command-palette actions also move the active article, including articles that are currently unqueued.
These actions stay on the current file; they do not advance to another article.

A shared `ReadingQueues` module lists queues and explicitly changes state without a mounted reading view.
Its Obsidian adapter uses Fileclass's validated `setValue` operation for the `reading` field.
It rereads saved frontmatter before reporting success.
Unconfirmed writes remain unconfirmed; Arbor does not repeat or roll them back automatically.
The writer preserves unrelated field values and prose, but does not promise byte-identical YAML formatting.
No cross-device reservation or transactional guarantee is claimed.

Metadata and Fileclass index events refresh the lists.
Missing dependencies appear as errors, not empty queues.
Missing or unsupported reading values stay unqueued until explicitly changed.
The initial pane does not add deletion, bulk actions, feed refresh, extraction triggers, or Reader's full keyboard/filter interface.

## Verification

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
The initial selector/list interface is selected; native-host interaction and physical-device verification are still required.
The simulated host tests are not evidence of a successful native Obsidian run.
Research state names and properties remain deferred; the reading field does not choose their representation.
