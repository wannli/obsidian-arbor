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

The current adapter supports one continuous selection across top-level prose paragraphs.
Selections may start or end partway through a paragraph. Quotations retain paragraph breaks and supported inline formatting.
All selected paragraphs must be adjacent in the source; headings or other blocks between them are not silently omitted.
It supports ordinary text, emphasis, strong text, strikethrough, inline code, and explicit HTTP(S)/mailto Markdown links.
Reading mode requires a current public section context and exact agreement between the rendered paragraph and its Markdown projection.
DOM offsets distinguish repeated words. Partial formatted selections retain their enclosing formatting in the quotation.
Editor selections use exact Markdown offsets and must include complete formatting delimiters.

Lists, tables, blockquotes, embeds, HTML, math, comments, native links, relative links, and reference links are unsupported in this slice.
Stale or unsupported selections fail without a source or destination write.
These limits avoid guessing provenance or silently losing formatting; they do not settle broader selection support.

### File effects and outcomes

1. Inspect Fileclass and the configured clipping schema before writing.
2. Compare the saved source against the captured snapshot in `vault.process`.
3. Reuse a unique native ID on the first selected paragraph, or append one without replacing selected words.
   Later paragraphs need no extra IDs. A single quotation block preserves the entire selected passage.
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

Run `npm run test:clipping-capture:host` against the owned debug sandbox to exercise actual reading-mode and source-mode capture commands.
It checks three-paragraph quotations, partial boundaries, formatting, a first-paragraph origin, and unchanged source text apart from its ID.
It also checks all three paragraphs in reading mode, Live Preview, and source mode, including navigation from the last paragraph.
Fixtures are create-only and cleanup checks their identities. Evidence is `.sandbox/evidence/native-reading/clipping-capture-host.json`.
Command-palette selection lifetime, header focus, real required-field forms, and mover behavior remain unverified.
Touch selection, narrow layouts, popouts, and physical iPad/iPhone/Boox remain unverified.
The feature worktree must not generate or update the sandbox. Integrate into `dev` in the main worktree before native-host verification.

## Derived clipping highlights

The user approved visual source-passage highlights derived from saved clippings, in reading mode and the editor.
The `feat/clipping-highlights` branch implements this direction without source edits or separate highlight records.

### Matching and updates

Fileclass supplies clipping membership using Arbor's configured clipping class.
The saved clipping's native `origin` resolves its source note and paragraph ID.
Its first top-level quotation supplies the snapshot text; personal writing and later quotations are not indexed.
Source matching uses the same bounded Markdown projection as clipping capture.
A single-paragraph passage must occur exactly once within its uniquely identified source paragraph.
A multi-paragraph passage must match a suffix of that paragraph, every complete intervening paragraph, and a prefix of the last paragraph.
Paragraphs must be contiguous, with no intervening non-prose blocks. Paragraph boundaries disambiguate repeated words at the selection edges.
Every part must match before any paragraph receives a highlight; missing or changed parts invalidate the entire derived passage.
Missing IDs, ambiguous single-paragraph quotations, duplicate IDs, unsupported content and stale render contexts produce no highlight.
Equal text in another paragraph is never a fallback.
Clipping edits change only this derived presentation; source edits never rewrite the quotation.

The reverse index exists only in memory.
Vault and metadata events refresh it after create, edit, rename, move, delete or reclassification.
A short delayed recheck allows Fileclass's index to settle after native metadata events.
Source-body, link-metadata and clipping changes clear stale indicators rather than displaying unverified matches.
Bookmark/dog-ear-only source changes keep existing highlight nodes and update cached source offsets without repainting.
Background metadata-resolution refreshes publish only changed clipping references, preventing bookmark-save flicker.
Source and clipping identities are checked so replacements cannot inherit an old match.
A Fileclass reload or clipping-class change invalidates the presentation.
**Arbor: Refresh clipping highlights** explicitly repeats the read-only lookup.

### Native interactions

Reading mode decorates source-backed paragraph text, preserving inline formatting.
Its comparison ignores trailing whitespace left by native paragraph-ID removal; it does not ignore leading or internal text differences.
Click a highlighted passage to open its clipping. Ctrl/Cmd/Shift-click requests a new tab.
A focused reading-mode highlight also opens with Enter.
Text dragging and active selections do not open notes or trigger a repaint.
Updates deferred during selection apply after the selection collapses.
Existing source hyperlinks retain their original destinations; Arbor does not create nested links.

The editor uses Obsidian's host-provided CodeMirror 6 with read-only decorations.
Ordinary clicks still place the caret, and text remains editable.
Ctrl/Cmd-click opens a clipping in a new tab; keyboard-focused highlight activation uses Enter.
Decorations recompute against the current editor buffer, including unsaved edits, without issuing document changes.
Overlapping passages offer the clippings that cover the clicked segment rather than choosing arbitrarily.

**Arbor: Open clippings in current note** provides command-palette access in both modes, including passages inside source links.
A single match opens directly; multiple matches use a searchable native picker with note names and paths.
Highlights use native theme colors plus an underline, not a separate theme or styling preference.
The color resolves the current `--highlight-background` variable, then the older `--text-highlight-bg`, with a translucent fallback when neither exists.
Per-document preview styles support popouts and are removed on unload.
Pending reads, render children, editor subscriptions, selection listeners, timers and open pickers are invalidated or cleaned up on unload.

### Verification limits

Automated tests cover source/quotation mapping, original CRLF editor offsets, duplicate and overlapping matches, identity races, and index updates.
DOM tests cover text selection, keyboard/click activation, preserved source hyperlinks, popout cleanup and delayed-read cancellation.
Tests instantiate real CodeMirror 6 editors to check decorations, ordinary caret clicks, modifier-click navigation and edit-driven removal without document changes.
These are simulated Obsidian adapters, not native desktop or device evidence.

The feature is integrated into `dev` and installed in the owned sandbox.
A native desktop regression check now exercises two saved clippings against Obsidian's actual renderer, including its trailing paragraph-ID whitespace.
Run `npm run test:clipping-highlights:host` against the already-open debug sandbox.
It verifies automatic highlights on open, nontransparent theme colors in reading mode and the editor, unchanged source bytes during refresh, click-through, and reopening.
Frame sampling and node identity checks catch highlight disappearance during bookmark-only metadata updates.
Fixtures are create-only, per-run synthetic notes; the checker removes only the file identities it created.
Its report is `.sandbox/evidence/native-reading/clipping-highlights-host.json`.
The original sandbox articles were also checked: both Example article 1 clippings, all three LionsRoar clippings, and the dev.to clipping appeared in their related articles.

Broader native live-preview/source interactions, off-screen lazy-render coverage, Fileclass event timing, narrow panes, theme contrast, touch selection, and physical iPad/iPhone/Boox still need verification.
Sandbox generation and installation still run only from main-worktree `dev`.
