---
created: 2026-11-24
updated: 2026-11-29
status: consolidated-draft
---

# Marking and typed-note creation

## Outcome

Use one shared marking capability from reading and other supported Obsidian surfaces.
All knowledge work lives in destination notes, not article-owned annotation collections.
There is no separate highlight object, store, or highlight-only action.

## Agreed actions

**Keep clipping** creates an independent typed note containing the selected quotation and source provenance.
The default Fileclass is `clipping`, lowercase. Use the existing clipping implementation as the behavioral baseline, subject to the changes below.
The initial filename is suggested from the passage's opening words.
Quotations are snapshots, not synchronized extracts. Users can move, rename, and develop the note normally.
Source edits and deletion do not cascade into clipping deletion or quotation rewriting.

**Link or create note…** searches existing typed notes by name and alias with type visible, or explicitly creates another typed note.
Choosing an existing note preserves its properties, body, and origin. Name equality does not authorize merging.
Creation can use `person`, `entity`, or another configured type through the same capability.
Offer an explicit source-linking choice with a configurable default.
Clipping capture leaves selected words intact; a native paragraph reference may be added for provenance.

## Agreed semantic interface direction

The 2026-11-29 discussion selected separate **Keep clipping** and **Link or create note…** actions.
Quick clipping must not require an intermediate Mark menu.
The following behavior is agreed direction, not an implemented interface.

### Classify the captured note

A clipping can gain another Fileclass type while retaining clipping membership, quotation, and provenance.
The added semantic type becomes primary for type presentation and contextual editing.
For example, classifying a clipping as Book makes that same note represent the book itself.
It does not create a second Book note or a separate relationship named Book.
The user approved a conservative initial classification rule: place the semantic type first and retain clipping membership.
Before writing, reject classification when participating schemas define conflicting fields at the same name and path.
Explain the conflicting fields instead of silently choosing a definition or changing validation.
Inspect configured global membership as well; do not claim primary presentation when Fileclass resolves another class first.
Equivalent shared fields need a precise comparison and tests; their mere presence in both schemas is not automatically a conflict.
Binding order and saved Fileclass recognition must be verified before reporting successful classification.

The captured note remains editable as ordinary Markdown.
Choosing an existing destination does not authorize quotation insertion, origin replacement, or merging.
How several captured passages attach to an existing semantic note remains open.

### Edit relationships in context

Reading and editing views expose the captured note and its relationships under the corresponding highlighted passage.
Use Obsidian-tag-like clickable pills, following native theme styling rather than hard-coding purple.
The captured note's pill represents that note, with its current semantic identity.
Relationship destinations appear beneath it, grouped by relationship label.
A related Topic is not another independent article-to-passage association.

For example, these properties belong to the captured note:

```yaml
written_by: "[[Wannes]]"
supports:
  - "[[Conclusion A]]"
opposes:
  - "[[Claim B]]"
similar_to:
  - "[[Claim C]]"
related_to:
  - "[[Topic]]"
```

These are examples, not an approved supplied schema or fixed relationship catalogue.
Single-link or list storage follows the declared Fileclass field kind.
Classification and relationship editing are available from the article's reading/editing interface.
Finding or creating a relationship destination must not require navigating away from that context.
Choosing an existing destination changes only the relationship owner's field, not the destination's body or origin.
Do not write inverse properties automatically.
Incoming relationships may be derived without duplicating stored connections.

### Schema-driven relationships without Arbor presets

Keep a consistent, configurable relationship vocabulary that can grow through use.
Fileclass owns field declarations, field kinds, destination choices, and validation where supported.
Arbor must not introduce a competing schema engine or an independent relationship database.

The user subsequently deferred Arbor presets, replacing the earlier schema-note preset-storage direction for this slice.
Do not add `arbor_*` properties, preset settings, or a separate relationship presentation configuration.
Obsidian's native Properties editor cannot edit nested YAML structures; storing valid YAML alone does not satisfy native configurability.

**Add relationship…** lists supported link fields from the note's recognised Fileclass types.
Use Fileclass's resolved field order and derive labels from field names, such as `written_by` becoming Written by.
Show saved relationship destinations beneath the captured-note pill, grouped by field name; empty fields show no destinations.
**Other fields…** exposes additional supported schema fields.
Adding a new relationship definition goes through Fileclass rather than silently creating a property from arbitrary picker text.

Use Fileclass's existing relationship candidate configuration, including a field's Base/view binding.
For example, the configured view for `written_by` can select Person notes.
Do not infer a declarative allowed-type list from an arbitrary Base filter.
Creation uses an explicit Fileclass type choice where necessary, not a guessed type derived from existing candidates.
Existing Fileclass membership, inspection, field-write, and creation capabilities remain the integration boundary.
Do not claim that Fileclass's existing writer enforces destination-type membership.

The user explicitly rejected a Fileclass extension after reviewing the proposed integration scope.
The isolated `feat/relationship-target-types` policy work is parked, not an Arbor dependency or a selected schema option.
Do not add `allowedFileClasses`, extend Fileclass, or introduce an Arbor-owned substitute schema engine for this slice.
The earlier strict destination-type proposal is superseded by existing Fileclass filtering and explicit creation-type selection.
Failure/fallback detection for configured filters still needs verification; do not present an unverified fallback as successful filtering.

### Source associations and write safety

The user selected ordinary source-side Markdown references rather than a separate association-record store.
This applies to passage associations that need a durable source-to-destination reference.
It does not replace the existing clipping quotation/origin contract or authorize rewriting source text during classification.
Exact selection anchoring and citation syntax remain open; a paragraph ID alone cannot identify a partial-paragraph passage.

Rendered pills are presentation, not a new persistent annotation entity.
Keep relationships in destination-note YAML and preserve existing source and destination writing.
Report classification, relationship writes, destination creation, and source-reference writes as separate outcomes.
Do not roll back successful writes or blindly repeat uncertain operations.

### Initial Fileclass capability inspection

Read-only inspection used the locally pinned Fileclass bundle `9a1d7a981bdf409f31724476c65413703a5ad13e` on 2026-11-29.
Its `main.js` SHA-256 is `2ef2199710b4b9a2b9e2307ba6218b591557667e4fa11b09906844f0bcc78d64`.
This is bundle inspection, not a native-host or multiple-type runtime test.

- The configured binding alias accepts several classes as a YAML list; the native add-class action preserves existing entries.
- Explicit bindings retain their order, but a configured global class can precede them in resolved membership.
- The first resolved class supplies the note icon; later classes win when fields share the same name and path.
- Consequently, putting Book first does not guarantee its conflicting field definitions win over Clipping.
- Public inspection exposes resolved classes, schemas, field owners, values, and note-specific file candidates.
- Public `setValue` validates field value shape, but File/MultiFile validation does not enforce candidate membership or target class.
- File/MultiFile options select a Base and view through `baseFile` and `viewName`; the inspected candidate path has no direct allowed-Fileclass list.
- File candidates may fall back to all files when a configured Base is unavailable or fails.
- A Base can select existing candidates, but its arbitrary filter does not itself declare which Fileclass types creation should offer.
- There is no public primary-class setter or binding-write method in this inspected API.

The conservative primary-type rule above is approved; its binding-write and conflict-comparison mechanics still need implementation and tests.
Degraded destination-candidate behavior still needs an explicit interaction contract.
Do not treat a candidate list as proof that destination-type constraints are enforced.

### Remaining interaction decisions and proof

- Verify multiple-type binding, primary presentation, field conflicts, and Fileclass's destination-choice guarantees.
- Verify existing Fileclass candidate filtering and explicit typed creation, without Arbor presets or a Fileclass extension.
- Select a compact editing interface without duplicating Fileclass configuration.
- Define required-field completion after classification and destination creation.
- Define single-link replacement versus multi-link append/removal, preserving unrelated values.
- Define pill placement for multi-paragraph and overlapping passages, focus behavior, and source-mode presentation.
- Preserve passage matching after a captured note gains a semantic type while retaining clipping membership.
- Test relationship ownership, external property edits, moves, broken links, dependency changes, and uncertain writes.
- Verify reading mode, Live Preview, source editing, narrow panes, and keyboard/touch behavior in the authorised synthetic environment.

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
