---
created: 2026-11-24
status: consolidated-draft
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

## Proposed verification

Test the public state operation against real serialized note contents:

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
Eligibility beyond `article`, the state interface layout, and any additional transition defaults remain unresolved.
Research state names and properties remain deferred; the reading field does not choose their representation.
