---
title: Arbor improvements — Claude × Gemini
created: 2026-11-29
chrome: full
view: full
source: "Recommendation synthesis · 2026-11-29 · dev 4562959 · Not an approved implementation plan"
---

Adopt the shared infrastructure proposed by both reviews, then simplify feature wiring and stateful lifecycles. Preserve the existing safety rules; do not treat every difference as duplication to erase.

## 01 · What the reviews agree on

[Claude gives the more complete maintenance inventory](#claude-review); [Gemini gives the more concrete destination and migration plan](#gemini-review). [Use their common core, with explicit policy choices](#synthesis-review), rather than implementing either report verbatim.

```compare
id: reviews
items:
  - id: claude-review
    label: Claude
    about: "Twelve recommendation groups cover infrastructure, structure, tooling, tests, scripts, language and documentation. The report distinguishes deliberate policy differences from accidental drift."
    points:
      - Broadest cleanup inventory
      - Stronger safety caveats
      - Small helpers before larger moves
      - Explicit human decisions
      - Separate fileclass, note and support folders
  - id: gemini-review
    label: Gemini
    about: "A concrete directory tree and phased plan make the end state easy to picture. The report also flags highlight invalidation as a separate UX issue."
    points:
      - Clearest proposed directory tree
      - Shared platform folder
      - Concrete controller extractions
      - Explicit drift and flicker findings
      - Infrastructure before folder moves
  - id: synthesis-review
    label: Recommended synthesis
    focal: true
    about: "Combine the shared infrastructure work with Claude's broader maintenance checklist. Keep behaviour changes separate from structural changes. Directory names and line counts are not success criteria."
    points:
      - Small, policy-aware shared modules
      - Feature folders and pure cores
      - Lifecycle refactors backed by tests
      - No forced class hierarchy
      - Behaviour changes in separate commits
caveat: "These are independent reviews of older dev snapshots, not independent proof that every proposed change is safe."
```

Claude reviewed `c081331`; Gemini reviewed `855151d`. Current `dev` is `4562959`, with multi-paragraph clipping changes after both snapshots. I checked the current wiring, stores, routing, highlight invalidation, feed adapter and tooling. Current typechecking and Node tests pass. I did not rerun real Obsidian host checks.

## 02 · The architecture worth implementing

[One Fileclass module is the highest-value change](#fc-module). [A guarded note store removes the clearest misplaced dependency](#notes-module): reading position currently imports a store named for article extraction.

```figure
id: proposed-architecture
layout: layers
grid: [3, 3]
nodes:
  root-module:
    label: Plugin wiring
    at: [1, 0]
    about: "Keep settings, feature registration and cross-feature callbacks visible here. Move routing, modals and domain rules out of main.ts."
  reading-module:
    label: Reading + states
    at: [0, 1]
    about: "Keep native reading, bookmarks and routing distinct from reading-state transitions. A queue is a view of a reading state, not a competing state model."
  capture-module:
    label: Capture + feeds
    at: [1, 1]
    about: "Group URL capture and extraction together initially. Keep feed import separate, with shared infrastructure rather than imports into capture adapters."
  marking-module:
    label: Marking + schemas
    at: [2, 1]
    about: "Use separate feature folders for marking and supplied schemas. Marking contains clipping capture and derived highlights; schemas owns create-only schema loading."
  fc-module:
    label: Fileclass
    at: [0, 2]
    focal: true
    about: "Own typed access, version checks, pinned sessions and recognition waits. Expose unknown membership explicitly so each feature can apply its own safe policy."
  notes-module:
    label: Note operations
    at: [1, 2]
    about: "Own frontmatter parsing, guarded writes, file identity and safe path allocation. Preserve exact-byte checks and the distinct open-editor policies."
  support-module:
    label: Small utilities
    at: [2, 2]
    about: "Share URL validation, error text, timing, queue mechanics and resource limits where semantics match. Do not move feature policy into a generic utility folder."
edges:
  - root-module -> reading-module
  - root-module -> capture-module
  - root-module -> marking-module
  - reading-module -> fc-module
  - capture-module -> notes-module
  - marking-module -> support-module
notes:
  - on: fc-module
    text: "All features share one definition of valid Fileclass access."
  - on: notes-module
    text: "Bookmark writes must not depend on an extraction adapter."
caveat: "Feature groups are compressed for readability; every feature may use each shared module, and schemas remains its own folder."
```

Recommended layout: `platform/` for shared infrastructure, with internal `fileclass/`, `note/` and small utility modules as needed. Use `capture/`, `feeds/`, `reading/`, `states/`, `marking/` and `schemas/` for features. Keep pure logic free of `obsidian`; use `host.ts`, `view.ts`, `commands.ts` and `modals.ts` consistently. Add a short `src/README.md` describing allowed dependencies.

This combines Gemini's single infrastructure home with Claude's concern-based modules. It is a proposal, not a decision to rename files now. Avoid blanket bans on feature imports when a small, explicit domain interface is more direct than routing everything through `main.ts`.

## 03 · The implementation sequence

[Establish contracts before sharing code](#baseline-step). [Separate the infrastructure migration from file moves](#structure-step), then [test lifecycle changes individually](#lifecycle-step).

```figure
id: implementation-order
layout: flow
grid: [3, 3]
nodes:
  baseline-step:
    label: Protect contracts
    at: [0, 0]
    about: "Coordinate with active work and record a fresh baseline. Add tests for membership outcomes, frontmatter edge cases, editor policies and uncertain writes before moving their implementation."
  helper-step:
    label: Share mechanics
    at: [1, 0]
    about: "Extract error text, abortable delay, timeout cleanup and existing repeated queue mechanics. Preserve operation ordering, rejection recovery and per-feature timeout budgets."
  fileclass-step:
    label: Unify Fileclass
    at: [2, 0]
    focal: true
    about: "Migrate one feature at a time, starting with reading states and finishing with marking. Share session validation and typed operations without collapsing unknown into false for write-sensitive workflows."
  note-step:
    label: Unify note I/O
    at: [2, 1]
    about: "Centralize frontmatter, guarded stores, filename handling and URL mechanics. Keep behaviour corrections explicit and separately tested; extraction links retain useful fragments."
  structure-step:
    label: Move and wire
    at: [1, 1]
    about: "Resolve the legacy capture choice, extract routing, settings and modals, then move files in a content-free commit. Update test paths and host scripts at the same time."
  lifecycle-step:
    label: Simplify sessions
    at: [0, 1]
    about: "Extract reading-position sessions, preview selection collection and highlight scheduling. Preserve stale-work guards, selection protection, bookmark-only updates and unload draining."
  tooling-step:
    label: Standardize checks
    at: [0, 2]
    about: "Use one isolated formatting commit after conflicting feature work lands. Add format checks and unused-code checks; share test fixtures and host-script connection code."
  finish-step:
    label: Verify and document
    at: [1, 2]
    about: "Update terminology, manifest and stale development docs. Run Node, build and synthetic-vault host checks before accepting the refactor. Treat flicker work as a separate follow-up."
edges:
  - baseline-step -> helper-step
  - helper-step -> fileclass-step
  - fileclass-step -> note-step
  - note-step -> structure-step
  - structure-step -> lifecycle-step
  - lifecycle-step -> tooling-step
  - tooling-step -> finish-step
notes:
  - on: fileclass-step
    text: "Reduce repeated integration knowledge before reorganizing features."
  - on: structure-step
    text: "Do not mix mass moves, formatting and behaviour changes."
caveat: "These are dependency phases, not time estimates or permission to modify application code."
```

### The complete implementation checklist

References below use Claude's R numbers and Gemini's numbered sections. Each item is recommended unless marked conditional.

| Work | What to implement | Completion test | Review sources |
| --- | --- | --- | --- |
| Fileclass access | One typed module for version validation, safe configuration, pinned sessions, bounded reads, schema access and membership waits. Keep field editing specific to marking. | Plugin/API/config changes invalidate sessions; unknown membership is not silently accepted. | Claude R1; Gemini 3.1 |
| Frontmatter | One splitter and `yaml`-based parser/serializer with documented strict and tolerant read modes. Centralize reserved property checks. | Cover BOM, CRLF, absent/empty frontmatter, malformed YAML, non-mappings and duplicate keys. Preserve body bytes on updates. | Claude R2; Gemini 3.4 |
| Guarded note store | Move extraction's reusable store to shared infrastructure. Reuse it for bookmarks, feed content and clipping source anchors where contracts match. | Reject identity or byte changes; reject divergent editors; confirm persistence; never retry an uncertain write. | Claude R3; Gemini 3.5 |
| URLs | Share HTTP(S) validation, relative resolution and credential rejection. Make article identity normalization distinct from content-link handling. | Identity dedup handles fragments consistently; extracted links retain anchors; query strings remain meaningful. | Claude R4/R9; Gemini 3.2/3.3 |
| Filenames | Share portable name sanitization and free-path allocation. Add the missing feed reserved-name guard. | Cover Windows device names, empty names, length limits and collisions. Never overwrite or retry uncertain creates. | Claude R4; Gemini 3.7/6 |
| Timing and queues | Share error text, delay, bounded waits, timer cleanup and proven serial-queue mechanics. Name latest-request checks where this helps. | A rejected job does not poison later jobs; abort and stale-result tests pass. Timeout does not imply cancellation of the underlying operation. | Claude R4/R7; Gemini 3.8 |
| Transport and limits | Share the `requestUrl` response adapter, byte/node/depth budgets and bookmark length. Share tree walking only where traversal semantics match. | Preserve feed versus article content handling and byte-aware resource checks. | Claude R4; Gemini 3.8 |
| Small duplication | Reuse `clippingOriginLink`; share line-to-offset arithmetic and notification formatting. | Existing origin parsing, offset and notification behaviour stays intact. | Claude R4; Gemini 3.6 |
| Main and routing | Extract the router, settings, modals and command wiring. Move Stream-to-Later retention into the state module. Name drain-before-stop explicitly. | Preserve focused source editors, source-mode choices, routing retries and position-write draining on unload. | Claude R5/R12; Gemini 4 |
| Feature layout | Group by feature, correct capture command names, update imports and document dependency direction. | Reading no longer imports extraction host code; features no longer import schema loading just to read configuration. | Claude R6; Gemini 2 |
| Stateful functions | Extract preview selection collection, a position session, highlight cache/scheduler and feed import steps. Give extraction and Markdown projection named steps. | Test behaviour through existing feature interfaces plus focused internal seams. Do not require a class for stateless work. | Claude R7; Gemini 5.1/5.2 |
| Formatting | Recommend Prettier, a 100-character target and a check command; enable unused locals/parameters after resolving findings. | One isolated formatting diff; checks pass without unrelated semantic edits. A width target is not a hard guarantee for every line. | Claude R8; Gemini 5.2 |
| Test support | Share the esbuild harness, a minimal Obsidian stub, fake vault and fake Fileclass. Keep scenario data local to each test. | Fakes still exercise capability differences and failure paths, rather than hiding them in a permissive universal mock. | Claude R10 |
| Host scripts | Move CDP connection code into `scripts/support/`; stop importing the throwaway experiment. Prefer public commands; add a narrow test interface only when necessary. | Real host checks no longer depend on incidental private fields moved out of `main.ts`. | Claude R10 |
| Names and docs | Define queue as a reading-state view; add bookmark and dog-ear terms. Standardize Fileclass names and update stale development, settings and manifest text. | Code, UI and docs use the same concepts; settings does not duplicate a long status narrative. | Claude R11/R12 |
| Highlight invalidation | Conditional follow-up: classify changes and avoid full clear/rebuild for changes proven irrelevant. | No flicker on irrelevant edits; deletes, renames, reclassification, config changes and failed verification cannot leave stale marks. | Gemini 6/7 |
| Highlight styling | Conditional: move preview styles to Obsidian-loaded `styles.css`; keep editor-scoped rules where required. Update build and sandbox copying. | Test preview, source, theme changes and pop-out documents before removing injected styles. | Claude R12 |
| Legacy cleanup | Conditional: remove the older explicit-name capture command if approved. Once scripts are independent, archive or remove the prototype. Review genuinely unused exports. | Do not remove test seams or small pure modules simply because they are short. | Claude R9/R10/R12; Gemini 3.2/5.3 |

## 04 · Decisions with real tradeoffs

[Remove the legacy command if explicit naming is not needed](#capture-choice). [Use separate URL policies for identity and rendered links](#url-choice); [standardize the YAML implementation without silently changing read tolerance](#yaml-choice).

```compare
id: policy-decisions
items:
  - id: capture-choice
    label: Legacy capture
    about: "Save URL already supplies deduplication and pending extraction. Remove the older Create and extract command unless manual filenames are a product requirement. Keep it only as a thin wrapper if needed."
    points:
      - Recommend removal
      - Requires product approval
      - Otherwise reuse the shared flow
  - id: url-choice
    label: URL identity
    focal: true
    about: "Recommend ignoring fragments for article identity, matching current Save URL and feed behaviour. Keep fragments in extracted content links. This does not require rewriting existing notes."
    points:
      - Identity ignores fragments
      - Content links keep anchors
      - No bulk metadata migration
  - id: yaml-choice
    label: YAML policy
    about: "Recommend the existing yaml package for shared pure parsing. Write eligibility rejects ambiguous data. Tolerant display reads remain explicit; parser consolidation needs compatibility tests."
    points:
      - One parser implementation
      - Strict mutation eligibility
      - Explicit tolerant reads
caveat: "These recommendations need approval before they change behaviour or remove a command."
```

[Use conventional feature folders without imposing a class on every feature](#layout-choice). [Coordinate formatting with active work](#format-choice); [separate highlight UX changes from the structural refactor](#highlight-choice).

```compare
id: delivery-decisions
items:
  - id: layout-choice
    label: Layout and names
    about: "Recommend platform plus six feature folders. Keep host/view/commands/modals names consistent. Keep screenful.ts as a pure module unless a move genuinely improves locality."
    points:
      - Small common interfaces
      - Functions or classes as needed
      - Queue means a state view
  - id: format-choice
    label: Tooling and history
    about: "Recommend Prettier with a 100-character target after overlapping work lands. Remove the old prototype only after script imports and its proof command are resolved."
    points:
      - Isolated formatting commit
      - Coordinate active work first
      - Prototype cleanup is conditional
  - id: highlight-choice
    label: Highlight follow-up
    focal: true
    about: "Keep fail-closed invalidation during the structural refactor. Later avoid rebuilding for proven irrelevant edits; do not retain unverified marks just to make the display smoother."
    points:
      - Preserve safety first
      - Measure remaining flicker
      - Optimize in a separate change
caveat: "The reviews' worktree counts are historical; worktree existence alone does not establish active work or readiness to merge."
```

## 05 · Where I would not follow the reviews literally

- **Shared code does not automatically fix bugs.** Version validation, filename guards, trimmed class comparisons and fragment policy each need explicit regression tests.
- **Unknown is not false everywhere.** Reading routing leaves Markdown alone. Deduplication must not create a duplicate when membership is unknown. Recognition waits may retry inspection, not writes.
- **Do not force identical timeout budgets.** Share cancellation and timer mechanics; retain operation-specific deadlines. A timeout cannot undo a write already in flight.
- **Do not collapse editor policies.** New-note writes can forbid source editors. Bookmark and pending-extraction writes can allow only matching saved buffers.
- **Do not chase a target line count.** Neither a tiny `main.ts` nor a projected line reduction proves a better interface. The reports' savings are estimates.
- **Do not delete `reading/article.ts` until routing's fail-soft policy has a named home.** A generic membership helper alone does not replace its whole contract.
- **Do not replace highlight map comparison with a string merely because it is shorter.** First define ordering, identity and equality requirements; benchmark only if this is a real bottleneck.
- **Do not merge all CSS blindly.** Preview DOM and CodeMirror rules have different scopes. Test pop-outs and host loading before removing document injection.
- **Do not assume the flicker report is unchanged.** Current code preserves marks for bookmark/dog-ear-only source edits. Unrelated edits can still reach full invalidation; verify that residual case separately.

## 06 · What must remain true

The refactor succeeds only if it preserves the following contracts:

- Fileclass remains the sole authority for membership. Paths and YAML `type` never substitute for it.
- Conditional updates compare exact bytes and file identity. Callers retain their required readback and editor-confirmation checks.
- An uncertain write stays visible and is never blindly retried or silently rolled back.
- Pure cores remain testable without Obsidian. Shared modules reduce caller knowledge rather than add pass-through layers.
- Reading respects native Markdown, focused editors and explicit source-mode choices.
- Highlight rendering rejects ambiguous or stale anchors and does not disrupt an active selection.
- Unload stops new work while already captured position writes receive their existing best-effort drain.
- Sandbox generation remains restricted to `dev` in the main worktree and the repository-owned synthetic vault. Ownership and symlink guards remain intact.

For each implementation slice, run `npm run check`. At integration, rebuild the sandbox from `dev` and run the relevant schema, reading, clipping, capture and extraction host checks. The current Node baseline is green; it is not proof of real-host behaviour.

## Sources and limits

- Claude: `~/worktrees/obsidian-arbor/claude-fable-5.2-codebase-recommendations/docs/research/261129-claude-fable-5.2-codebase-recommendations.md`.
- Gemini: `~/worktrees/obsidian-arbor/codebase-review/docs/development/gemini-4-neon-codebase-review.md`.
- Current-code checks: `src/main.ts`, `src/reading/article.ts`, `src/article-extraction-host.ts`, `src/clipping-highlight-host.ts`, `src/feed-host.ts`, URL/parser/limit call sites, `package.json` and `tsconfig.json`.
- This synthesis recommends work. It does not approve architecture decisions, delete commands, merge feature branches or modify application code.

The overview groups features and omits repetitive import arrows. The checklist retains all recommendation groups, including low-priority and conditional items. No quantitative effort or savings scores were invented.
