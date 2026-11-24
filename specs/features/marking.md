---
created: 2026-11-24
status: consolidated-draft
---

# Marking and typed-note creation

## Outcome

Use one shared marking capability from reading and other supported Obsidian surfaces.
All knowledge work lives in destination notes, not article-owned annotation collections.
There is no separate highlight object, store, or highlight-only action.

## Agreed actions

**Mark → Keep clipping** creates an independent typed note containing the selected quotation and source provenance.
The default Fileclass is `clipping`, lowercase. Use the existing clipping implementation as the behavioral baseline, subject to the changes below.
The initial filename is suggested from the passage's opening words.
Quotations are snapshots, not synchronized extracts. Users can move, rename, and develop the note normally.
Source edits and deletion do not cascade into clipping deletion or quotation rewriting.

**Mark → Link or create note** searches existing typed notes by name and alias with type visible, or explicitly creates another typed note.
Choosing an existing note preserves its properties, body, and origin. Name equality does not authorize merging.
Creation can use `person`, `entity`, or another configured type through the same capability.
Offer an explicit source-linking choice with a configurable default.
Clipping capture leaves selected words intact; a native paragraph reference may be added for provenance.

## Shared creation flow

1. Obtain the selected type and its schema from required Fileclass.
2. Prepare the initial note content and provenance for the chosen action.
3. Apply available valid defaults and create the note without overwriting another file.
4. Verify that the saved note exists and Fileclass recognises its binding.
5. Ask for missing required values in a compact form, using Fileclass's note-specific choices and validated writes.
6. Verify saved field results and report complete or incomplete creation truthfully.

Optional source linking is a separate operation with its own outcome; its placement relative to required-field completion still needs a precise interaction contract.

Arbor loads its supplied Fileclass schemas and uses Fileclass as the sole type authority.
Schema loading is deliberately simple; no reconciliation wizard, merge previews, compatibility framework, or upgrade-management system is included.
The concrete load operation must state its file effects without turning ordinary filesystem errors into a schema-management product.
Arbor does not invent field values, weaken validation, or create untyped fallback notes.
Use Fileclass's actual binding property, not a hard-coded assumption.
Use Obsidian's configured new-note location; Automatic Note Mover owns subsequent placement.
Follow the created file through moves during creation and verification.
Native settings hold Reader preferences; no competing configuration note is introduced.

Cancelling type/name selection before creation saves no destination note.
Required-field completion happens after creation. Closing that form retains the note and any saved values; it is not rollback.
Do not invent an `incomplete` property or delete the note to simulate cancellation.
If cancellation or failure occurs after a source or destination write, preserve the successful writes and explain the partial result.
Source anchoring and retention ordering still need to be specified; no cross-file atomicity is promised.
A source-link failure must not delete the saved destination or cause a blind duplicate on retry.
No cross-device uniqueness guarantee is assumed.

## Proposed verification

Primary candidate seam: a public marking operation accepting source/selection context and a typed-note provider, returning verified file and phase outcomes.
The reader and native editor should call the same operation rather than duplicate creation logic.
Concrete interfaces are not approved yet.

Acceptance examples:

- Keep a rich Markdown selection with provenance; preserve personal writing and unrelated source bytes.
- Create a default clipping without unnecessary prompts; request genuinely missing schema fields for richer types.
- Cancel type/name selection before destination creation; no destination note is saved.
- Close required-field completion after creation; retain the quotation, provenance, note, and values already saved without a synthetic status field.
- Create a person note, optionally link the selected words, and preserve their display wording.
- Choose an existing note without rewriting its origin or adding an unwanted quotation.
- Handle filename collisions without overwriting; distinguish duplicate evidence from matching names.
- Handle Automatic Note Mover relocating the note before verification or linking completes.
- Preserve a saved note and report uncertainty when readback or source linking fails.
- Recognize moved clippings without synchronizing quotations; report ambiguous source matches instead of guessing.
- Invoke supported actions outside Reader and get the same data behavior.

Prior art: Reader's clipping, Fileclass, source-projection, and node-link tests, cited in the audit.
New behavior needs new fixtures; old tests cannot certify the new shared capability unchanged.

## Open details

See [shared marking and write outcomes](../../docs/planning/open-seams.md#shared-marking-and-write-outcomes).
Creation type eligibility, Fileclass defaults, initial body policy for non-clippings, external editor entry points, source selection support,
deduplication limits, and retry semantics need precise contracts.
Do not inherit Reader's bounded-scan blocking policy or paragraph-only selection limit without reviewing their fit.
