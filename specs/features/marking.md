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

## Initial clipping implementation

The user selected clipping first, with both reading-mode and editor entry points, in the `feat/marking` worktree.
This implements a bounded first slice, not the whole Mark flow or a permanent paragraph-only contract.

### Use and supported selections

Select a passage, then use **Arbor: Keep clipping** or the scissors action in the Markdown view header.
The editor context menu also offers **Keep clipping** for supported selections.
The action works in ordinary Markdown notes as well as articles.
Configure the clipping class in Arbor settings; its default is lowercase `clipping`.
No name or type prompt interrupts the default capture.

The current adapter supports one top-level prose paragraph.
It supports ordinary text, emphasis, strong text, strikethrough, inline code, and explicit HTTP(S)/mailto Markdown links.
Reading mode requires a current public section context and exact agreement between the rendered paragraph and its Markdown projection.
DOM offsets distinguish repeated words. Partial formatted selections retain their enclosing formatting in the quotation.
Editor selections use exact Markdown offsets and must include complete formatting delimiters.

Lists, tables, blockquotes, cross-paragraph selections, embeds, HTML, math, comments, native links, relative links, and reference links are unsupported in this slice.
Stale or unsupported selections fail without a source or destination write.
These limits avoid guessing provenance or silently losing formatting; they do not settle broader selection support.

### File effects and outcomes

1. Inspect Fileclass and the configured clipping schema before writing.
2. Compare the saved source against the captured snapshot in `vault.process`.
3. Reuse a unique native paragraph ID, or append a generated ID without replacing the selected words.
4. Verify source readback. For recognised articles, preserve the legacy Stream-to-Later retention effect before destination creation.
5. Create a quotation note in Obsidian's configured new-note location, with Fileclass binding and `origin`.
6. Use passage-opening words for its filename; suffix occupied names without overwriting them.
7. Verify saved bytes, Fileclass recognition, and origin resolution using the created file's current identity and path.
8. Request missing required values, then recheck recognition and provenance after completion closes.

The form uses note-specific Fileclass choices, validated setters, and field readback.
Supported root fields include Input, Date, Number, Boolean, Select, Cycle, File, Multi, MultiFile, and MultiInput.
Nested or unsupported fields remain visible with instructions to complete them in Fileclass.
Arbor does not infer schema defaults or choose a first option as a default.

Closing completion retains the note and saved values and reports incomplete creation.
No `incomplete` property, rollback, deletion, or automatic duplicate retry is added.
A failed field write disables further submissions in that form because the write may have succeeded.
Source anchoring or retention can succeed before destination creation fails; those effects are kept and reported.
Moves retain file identity. A broken relative origin after a destination move prevents a complete outcome.

Repeat attempts for the same paragraph/quotation are blocked within the current plugin session, including uncertain attempts.
This is not durable deduplication or a cross-device uniqueness guarantee.
There is no vault-wide clipping scan, quotation synchronization, optional source-link insertion, or link-or-create picker.

### Verification and remaining proof

`tests/clipping.test.mjs` covers selection mapping and shared save outcomes.
`tests/clipping-host.test.mjs` exercises both entry points and required-field completion with simulated Obsidian/Fileclass APIs and DOM ranges.
These tests do not certify actual Obsidian behavior or Automatic Note Mover event ordering.

Native desktop selection, command-palette selection lifetime, header focus, source-save synchronization, real Fileclass forms, and mover behavior still need sandbox checks.
Touch selection, narrow layouts, popouts, and physical iPad/iPhone/Boox remain unverified.
The feature worktree must not generate or update the sandbox. Integrate into `dev` in the main worktree before native-host verification.
