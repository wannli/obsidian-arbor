---
created: 2026-11-24
updated: 2026-11-30
status: integrated-native-relationship-proof-pending
---

# Marking and contextual enrichment

## Current decision: clipping-centred, not source-side associations

The user corrected the shipped model after rejecting source footnotes: “never asked for that”.
This explicitly supersedes the earlier interpretation permitting source-side passage-to-destination associations.
The approved flow is:

1. **Keep clipping** captures a passage into an independent note with quotation and `origin`.
2. Optionally classify **that same captured note** as person, claim, Book or another configured Fileclass.
3. Edit a **named relationship field on that captured owner**, then find or create its destination.

The captured quotation, native origin and retained clipping membership are the only passage association.
A related Person/Topic is not an independent article-to-passage association.
There is no separate highlight entity, association record or annotation store.

Arbor must not create source footnotes, source-side duplicated quotations, destination-link records or arbitrary passage attachments.
The generic **Link or create note…** command, editor-menu/header action and source-link preference are removed.
A passage without a captured owner must go through Keep clipping before enrichment.
Directly attaching another passage to an existing Book/semantic note, multiple origins, merging and quotation insertion are **deferred**.

Do not delete, rewrite or migrate earlier footnotes or other saved content.
Ordinary authored Markdown links and footnotes remain ordinary Markdown. Old generated footnote shapes no longer create highlights or pills.
Retired saved preferences remain inert; unrelated settings saves do not remove them automatically.

The user authorised integration and sandbox deployment. `dev` now includes the correction at `7e12054`, based on `de5bb83`.
The main-worktree check passed 338 tests; sandbox artifacts match the build and Arbor was reloaded in the existing isolated app.
The generic passage command is absent. Existing content/schema/Fileclass/configuration hashes are unchanged.
The loader created the missing Base using the actual `type` binding alias. After separate user approval, the existing clipping schema gained the two optional starter fields, with its old content backed up.
The live captured-owner editor now offers direct named actions, searchable keyboard type selection, inline autosaved fields and compact saved-relationship chips.
Follow-up lifecycle and native-tag spacing fixes are installed at runtime `2b94b0c`, with 356 automated tests passing.
Focused native fixture checks verify autosave, type selection, exact-link removal and unchanged existing files; native paragraph comparisons confirm no added line spacing.
A reliable full unattended relationship/native-layout smoke remains outstanding; see the [deployment record](../../docs/development/sandbox.md#corrected-sandbox-deployment).

## Initial clipping implementation

**Keep clipping** remains a quick command, header action and editor-menu action, without an intermediate Mark menu.
The default Fileclass is lowercase `clipping`; use Fileclass's configured binding property.
Capture snapshots the supported selection, preserves its Markdown quotation and records a native source paragraph link in `origin`.
The filename is suggested from the opening words, with create-only collision handling.
A unique existing paragraph ID is reused; otherwise capture may add a native paragraph ID.
The source is compared against the selection snapshot before saving. No selected words are replaced.
Existing clipping retention, reading-position and dog-ear behavior remain separate and preserved.

Quotations are snapshots, not synchronized extracts. Source edits/deletion do not rewrite or delete captured notes.
Users can move, rename and develop a clipping as ordinary Markdown.
Creation follows Obsidian's new-note folder and verifies the returned file through moves, without inventing placement rules.

Supported selections are continuous ordinary prose, including partial boundaries and adjacent paragraphs.
Formatting such as emphasis, inline code and supported entities preserves the original quotation syntax.
CRLF source offsets are preserved. Duplicate IDs, stale/dirty buffers and ambiguous/unsupported selections are refused rather than guessed.
Lists, tables, blockquotes, embeds, HTML, math and unsupported selected link/footnote syntax remain outside the capture slice.
Generated type/relationship controls are excluded from captured text, offsets and bookmarks.
Selections starting or ending inside a generated control are unsupported.

Required completion follows saving. Closing keeps the captured note and any saved values without a synthetic incomplete property.
A failed or uncertain operation retains successful writes and explains what needs inspection. There is no rollback or blind retry.

## Classify the captured note

Classification gives the captured note another Fileclass while retaining clipping membership, quotation and `origin`.
The semantic type becomes primary for presentation and contextual editing.
A captured note classified as Book **is the book note itself**. No second Book note or relationship named Book is created.
Book is an example configured by the user, not an additional supplied class.

Place the semantic binding first, retaining other explicit bindings and clipping membership.
Reject conflicting field definitions at the same name/path before writing.
Compare type/options precisely, ignoring generated field IDs and object-key order; preserve array order and option values.
Missing options and an empty options object are equivalent.
Inspect the global class: do not claim semantic-primary success when Fileclass would prepend another baseline.
Do not change global settings or silently materialise implicit bindings.
Verify saved bindings and Fileclass's actual resolved primary class, including after required completion.
A previously resolved origin must still resolve to the original source after a move; report uncertainty rather than repairing or rolling back.

Classification alone never writes the source article.
Required-field cancellation preserves the saved semantic binding, clipping membership, quotation and values.

## Named relationships belong to the captured owner

The contextual editor uses the captured note's name as its title, without an explanatory banner or an Open note action.
Focus the searchable type dropdown on open. Typing filters types; arrows browse, and Enter applies the chosen type without a separate Classify button.
Tab moves to the next control without applying a draft type.
Show every supported named relationship as a button, such as **Written by** or **Related to**.
Tab through these buttons; Enter opens that relationship's destination picker immediately.
The search placeholder and creation form retain that owner/field context.
There is no general passage-to-existing-note picker.
Captured membership is rechecked for field access, relationship writes and destination creation.
Stale owner paths, lost membership, dirty buffers, changed field definitions and replaced destinations block unsafe continuations.

Existing destinations retain their body, origin, properties and identity.
Only the chosen field on the captured owner changes. No inverse property is written.
An occupied single File field requires explicit **Replace link** confirmation.
MultiFile append/removal preserves unrelated saved values.
Display saved relationships as compact grey phrase chips with readable destination names, not raw wikilink syntax.
Each chip has a small, keyboard-accessible × labelled for the exact relationship it removes.
The cross opens removal confirmation; cancellation changes nothing.
Show other supported schema fields inline in the same editor, using Fileclass choices, validation and setters.
Do not hide them behind an Other fields action or require Save buttons.
Autosave valid edits after a short pause, and flush on blur, Enter or close without rebuilding focused controls.
Serialize field writes and coalesce pending drafts. Advance the expected field value only after confirmed readback.
Flush edits before classification or relationship changes. Stop on stale or uncertain writes, show the actual failure, and never retry automatically.
Plugin unload cancels pending drafts; confirmed writes remain saved.
Unsupported or ambiguous nested name-only edits direct the user to Fileclass.

Destination creation is explicit: choose a type and a portable name.
Arbor uses its existing create-only mechanism on public Fileclass API v1; API 1.2 `createNote` is not required.
No template, defaults, quotation or origin is inferred for a relationship destination.
Required completion happens after creation. Closing retains the note and saved values.
If creation succeeds but the later owner-field write fails, keep the destination and report the separate relationship outcome.
Closing/unloading the parent prevents late automatic attachment; uncertain writes are not retried or rolled back.

## Approved supplied starter relationships

Only these two relationships are supplied, both on `clipping`:

| Field | Kind | Candidate view | Required/default |
| --- | --- | --- | --- |
| `related_to` | MultiFile | Topics: explicitly bound `topic` notes | Neither |
| `written_by` | MultiFile | People: explicitly bound `person` notes | Neither |

The existing required Input `origin` remains unchanged.
No supports/opposes/similar_to declarations are supplied; users may define other fields in Fileclass themselves.
No written_by field is added to entity, and no book class or inheritance hierarchy is introduced.
Classified captured notes retain these relationship declarations through their clipping membership.

The explicit loader can create `arbor-relationships.base` at the vault root, with Topics and People views.
Its native Bases filters use `list(note[<configured binding alias>]).contains(<exact class>)`.
The list wrapper handles explicit scalar and multi-type bindings without relying on YAML order or substring matches.
The clipping fields use Fileclass's existing `options.baseFile` and `options.viewName` bindings.
This is native candidate configuration, not a new schema engine or target-type validator.

The Base predicates cover explicit bindings. Implicit membership via tags/folders/global rules or inherited classes is not promised by these starter views.
A later alias change does not rewrite an occupied Base; inspect and edit it deliberately.
Loading is bounded and create-only. Existing schemas and Base paths, including directories, remain untouched.
An old clipping schema will **not** gain the two fields automatically; inspect and explicitly edit it in Fileclass if desired.
See [schema loading](schema-loading.md) for exact effects, readback and partial outcomes.

Fileclass public v1 `fileCandidates` exposes no success/fallback status.
A missing/failed Base may silently return all files.
Open relationship search directly, without a filtering disclaimer or an acknowledgement dialog.
Keep confirmations for replacing or removing saved relationships.
A new destination's explicit type is not proof that it matches an arbitrary Base.
No `allowedFileClasses`, Fileclass extension or Arbor-owned target enforcement is added.

## One action-only preset

A schema note may declare one native Properties-compatible flat list:

```yaml
arbor_relationships:
  - related_to
```

The list foregrounds/orders actions only. It declares no fields and hides no saved values.
Combine participating class lists in Fileclass order, without repeated names.
An absent/empty list uses supported fields in resolved order.
Show other declared relationships as buttons after foreground actions, without another dropdown or navigation step.
Unknown preset names cannot invent properties. Invalid list shapes are explained rather than treated as schemas.
There is no visibility whitelist or `arbor_visible_relationships` property.
**Every saved relationship remains displayed**, regardless of the preset.

## Derived clipping highlights

### Inline type controls

Render one native tag-like, purple/theme-coloured pill labelled by the captured note's actual primary Fileclass: person, clipping, etc.
Place it inline immediately after the final matched highlighted fragment, not in a row below the paragraph.
Use the surrounding text's font and native tag size/line-height metrics.
Painted tag padding must not increase prose line spacing; retain normal row spacing when owner controls wrap.
For multi-paragraph quotations, only the end of the final matched fragment owns the control.
There is no visible captured-note title, trailing plaintext type or separate **Edit…** button.
Click, Enter or Space on the type pill opens the same captured-owner contextual editor.
Accessible labels/tooltips include note name and path so equal types remain distinguishable.

Highlight styling, including the underline, remains unchanged.
Passage clicks in reading mode and modified editor clicks still open captured notes; overlaps retain the existing chooser.
Ordinary editor clicks keep caret behavior. Source hyperlinks keep their native destination and do not contain nested interactive controls.
When a fragment ends inside a native source hyperlink, its control follows that link boundary to avoid nesting a button inside the anchor.

Each saved relationship destination is one grey pill containing the complete phrase, such as **written by Truth** or **related to Zen**.
Place these pills inline beside the captured owner's purple type pill, not in a separate row below it.
There is no separate field label, colon, destination-only purple pill or vertical grouping rule.
The whole grey pill opens its destination, retaining keyboard, modified-click and selection safeguards.
MultiFile values each get their own complete relationship pill; saved values outside action presets remain visible.
Each owner retains a distinct nested group and accessible identity; relationships never become a detached article-level flat list.
Overlaps ending at the same point keep separate owner groups at that point. Different endpoints retain their own inline positions.
Relationships can wrap within an owner's group on narrow panes; no visibility setting removes them.

The reverse index is ephemeral and reads clipping notes' quotation/origin plus effective Fileclass fields.
It does not scan source footnotes or use source-side association records.
Reading and editor adapters share the renderer; CodeMirror uses inline StateField widgets at matched offsets, without document edits.
File changes, dependency/configuration changes, moves and unload invalidate stale identities and dispose decorations/subscriptions/styles.

## Verification and native-proof limits

`npm run check` covers capture and named enrichment, same-note identity, preserved source/destination bytes,
classification conflicts, required completion/cancellation, list/single edits, dirty/stale/uncertain outcomes,
authored/legacy footnote preservation without association indexing, action-only presets, inline DOM and real CM6 controls,
multi-paragraph/overlapping owners, native links, selection offsets, keyboard activation, wrapping styles and unload cleanup.
Pure Fileclass parser/value checks use unchanged pinned 0.2.15 source, not the rejected extension branch.

The rewritten `npm run test:typed-notes:host` is syntax-tested and has been attempted after setup, but **does not yet pass reliably**.
Integration, `sandbox:update`, reload and the separately approved schema edit are complete. Occupied definitions are not upgraded automatically.
The unattended scenario still fails on initial reading-control timing. The live captured-owner form was separately verified to expose both relationship choices without changing that note.
Occupied old schemas are a visible prerequisite, not permission for the check to overwrite them.
The scenario captures through Keep clipping, edits that same owner, uses named destinations and checks no later source writes.
It checks the two supplied candidate views against deliberate scalar/multi-type/wrong-type fixtures,
inline type controls in reading/Live Preview/source modes, all saved groups, existing-destination preservation and unload/reload.
Future results use `.sandbox/evidence/native-reading/clipping-centred-host.json`.

### Historical evidence, not current proof

The earlier native pass at runtime commit `2f81ec9` used main.js SHA-256
`406ae991b5fe3d49bfed831e8a6af0a0f4ce19f2ecd8589c287533e74dd1a892`.
That scenario included the now-rejected source-footnote flow and below-paragraph title/Edit controls.
Its `typed-notes-host.json` and screenshots remain historical evidence only; they do not verify this corrected model or inline placement.
Earlier Keep clipping/highlight evidence remains evidence for its tested artifact, not a fresh pass for this branch.

Native layout, native focus/physical keyboard/touch, the supplied Base views, real required-field forms,
popouts, Automatic Note Mover, Sync/concurrent writers and physical iPad/iPhone/Boox still need relevant proof.
No cross-file atomicity, cross-device uniqueness, arbitrary filter enforcement or personal-vault behavior is promised.
