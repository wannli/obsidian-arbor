---
created: 2026-11-24
status: planning-draft
---

# Open seams and proposed Wayfinder frontier

## Destination proposal

Agree separate Arbor module specs and their integration/proof contracts, sufficient to plan a first useful implementation without reopening preserved Reader behavior.
This is a suggested destination for later confirmation, not a published Wayfinder map or blanket approval to build the remaining modules.
The minimal shell/schema-loading slice was separately authorised and is [implemented and checked](../development/sandbox.md).

The [vision](../../specs/vision.md) owns agreed direction.
The [spec index](../../specs/README.md) links feature details; the [audit](../research/261124-reader-preservation-audit.md) owns inspected Reader facts.
Only unanswered questions belong here.

## Typed schemas and persisted state

**Question:** How do Fileclass-backed article/subscription schemas express the existing capture/state contracts without inventing a competing type system?

- Decided: Fileclass is the sole type authority, including articles and subscriptions. Arbor uses recognised membership and its actual binding alias, with configurable behavior mappings; it does not require a parallel `type` declaration.
- Decided: Arbor loads its supplied schemas. The [initial declarations are approved](supplied-schemas.md) and generated as tested assets. The user explicitly rejected reconciliation, compatibility wizards, merge previews, and upgrade-management machinery. Specify only the supported loading operation and file effects.
- Reader currently discovers `type: article` and `type: feed`; compatibility with those existing files and any migration remain separate decisions.
- Decided: `reading` on `article` allows `stream`, `inbox`, `later`, and `done`; it is optional with no schema default. Manual capture sets Inbox and feed import sets Stream. Compatibility with old `status` values and migration are separate questions.
- Decided: `extraction` on `article` allows `pending`, `complete`, and `failed`; it is optional with no schema default. Capture requests set pending when extraction is needed. Its bundled definition is loaded by the explicit setup action, not a worker or startup rewrite.
- Queue eligibility and missing/unknown state handling need a clear contract.
- Native/offline capture must be reconciled with richer required fields and the chosen initial-location behavior.
- The dedicated reading field leaves room for later state sets; research state names, properties, and interaction rules remain deferred.

**Evidence:** [Fileclass schema-loading research](../research/261124-fileclass-schema-loading.md) establishes ordinary schema-file creation plus normal indexing; no installation registry or restart is needed. The [loading spec](../../specs/features/schema-loading.md) now describes the implemented initial slice and its read-only settings-access limitation.

**Completed proof:** The authorised native shell/loading action passed [isolated desktop Obsidian checks](../development/sandbox.md), including recognition without restarting Fileclass and bindings through the nondefault `kind` alias. This does not certify mobile devices, Automatic Note Mover, or personal-vault use.
**Next contract:** Queue eligibility, richer acquisition requirements, and legacy compatibility remain open. Automatic Note Mover rule setup is settled: Wannes manages the rules; Arbor neither installs nor changes them. Do not reopen the rejected schema-management framework.
**Candidate ticket:** Human-led decision, preceded by narrowly scoped factual investigation where necessary.

## Shared marking and write outcomes

**Question:** What is the smallest shared operation that reader and native-editor entry points can use for clipping and linking safely?

- Select supported source/selection inputs and entry points; do not assume the reader's paragraph-only constraints fit all consumers.
- Establish rich schema defaults, type selection, filename behavior, and initial content for non-clipping types.
- Decided: create and verify the note first, then complete missing required fields through Fileclass. Closing completion keeps the note and saved values, without rollback/deletion or an `incomplete` status property. Source anchoring/retention and optional linking still need precise ordering around these phases.
- Define outcomes for creation, relocation by Automatic Note Mover, verification, and optional source linking.
- Preserve uncertainty without overwriting or blindly repeating writes.
- Decide which duplicate/matching protections are necessary; Reader's 200-note/1 MB bounded scan can block capture and is not automatically the right Arbor policy.
- Existing Markdown remains readable when Fileclass is unavailable; exact degraded interface behavior is not specified.

**Next artifact:** Source-to-destination operation examples, partial-failure outcomes, and a proposed public test seam.
**Candidate ticket:** Human-led contract decision after supported integration facts are inspected.

## Feed retention and marking

**Question:** How is existing retention safety preserved across Arbor's separated marking, state, and feed modules?

- Reader promotes Feed sources to Later before saving annotations. Preserving feeds means this effect cannot be silently removed by a generic “marking never changes state” rule.
- Wannes has not separately selected the exact promotion behavior for every new Arbor Mark action.
- Reader protects sources using topics, hosted highlights, incoming clipping references, in-use state, and conservative incomplete coverage.
- Arbor has no new standalone highlights. Retain existing content and references without reintroducing the old annotation feature as a requirement.
- The exact old “protected expiry becomes Archive” behavior needs an explicit mapping to Done and the chosen persisted values.
- Existing unsubscribe preserves provenance; later deletion can fail because the subscription needed for suppression is missing. Preserve this baseline unless a deliberate change is chosen.
- Expiry can depend on publication data or a date-prefixed filename. Initial creation and mover behavior must not silently change age authority or weaken unknown-age protection.

**Manual deletion progress:** The authorised queue Trash implementation now retains annotated/referenced articles in Done, records verified per-subscription suppression before recoverable trash, and blocks uncertain origins/provenance or in-use/conflicting sources. Synthetic negative scenarios are in `tests/article-deletion.test.mjs`; the contract is in the feed spec. This does not settle automatic expiry, unsubscribe or every Mark action's promotion policy.

**Next artifact:** Remaining expiry/promotion contracts and native/device evidence beyond the manual-deletion scenarios.
**Candidate ticket:** Human-led integration decision; depends on relevant state and marking contracts.

## Opening and navigation integration

**Question:** How do article-default Reader routing, explicit Markdown escape, and the separate state interface compose in real Obsidian navigation?

- The [earlier source-only comparison](../research/261125-reader-view-options.md) recommended a dedicated file view. Wannes then authorised a native-reading-mode feasibility prototype, not a production architecture. The [native-host findings](../research/261125-native-reading-feasibility.md) now recommend native Markdown reading mode if instant vertical screenfuls are acceptable; preserve horizontal book pages through the dedicated-view direction otherwise. Internal-wrapper columns reached content but broke native paragraph-citation navigation. The paged interaction still requires a human choice; physical-device evidence remains outstanding.
- Define what counts as a normal open and how long an explicit view choice persists.
- Cover links, tabs, back/forward, moved files, and source-citation entry.
- Preserve reading position, dog-ear behavior, and filtered article navigation without moving state ownership into rendering.
- Reconcile existing queue/selection shortcuts and toolbar controls with separate interfaces and the removal of standalone highlights.

**Next decision:** Native reading mode with instant screenful steps, or preserved horizontal book pages with a dedicated file view. The completed throwaway proof is not permission to change the paged interaction silently.
**Next artifact:** Small opening/navigation contract plus real-host acceptance scenarios for the chosen direction, not a redesign of all reading screens.
**Candidate ticket:** Focused investigation and human-led decision where host constraints require tradeoffs.

## Extraction lifecycle

**Question:** How does the agreed `extraction` property describe saved outcomes across every existing acquisition path?

- Distinguish feed-provided text, native full-text captures, local authored articles, and successfully extracted text.
- Define retry after an earlier complete result, interrupted extraction, and partial content/status saves.
- No `pending` value should imply a guaranteed live worker or authorize replacement.
- Keep ordinary retry separate from explicit body replacement and preserve actual baseline eligibility checks.

**Next artifact:** Outcome table and persisted-note fixtures covering these cases.
**Candidate ticket:** Human-led status-semantics decision; current extraction approach itself is not reopened.

## Feedback and automation

**Question:** What minimum in-app feedback and investigation infrastructure fulfills the accepted autonomy level?

- Decide feedback storage and any GitHub bridge; a Markdown development inbox was only a recommendation.
- Select worker host, access, lifecycle, triggering, spending/time limits, concurrency, stop control, and recovery.
- Define diagnostic payload minimization, redaction limits, and explicit sharing review.
- Bind verification and human activation approval to the same candidate artifact.
- Separate code fixes from real-vault, schema, or ontology mutation authority.

**Next artifact:** One bounded feedback-to-tested-fix journey and explicit operational permission requirements.
**Candidate ticket:** Human-led scope/authority decision; no worker installation is implied.

## Verification and first useful slice

**Question:** Which smallest complete implementation demonstrates the agreed module seams and can be verified before use in the real vault?

- Choose the high-level test seams and proof criteria; current specs propose them but Wannes has not reviewed concrete interfaces.
- Reuse valuable Reader fixtures without claiming old tests certify Arbor.
- Completed for the first loading slice: repository-owned sandbox, guarded fixture setup/update, automated tests, and real desktop-host checks. See [evidence and device limits](../development/sandbox.md).
- Extend those proofs to the next agreed reading slice; do not infer iOS/Boox success from desktop/narrow screenshots.
- Confirm first-release scope, supported versions/platforms, and transition/migration exclusions.
- The authorised minimal shell now uses native Obsidian TypeScript and a browser-targeted esbuild bundle, with no custom UI framework or Node imports in the runtime. This does not settle a complete package/module architecture.

**Next artifact:** Reviewed acceptance matrix and implementation-ready slice, not a blanket backlog for every future feature.
**Candidate ticket:** Human-led release/proof decision after the prerequisite contracts are sufficiently clear.

## Not yet specified

Details of later research, ontology/schema evolution, graph projection, and MCP belong outside the initial implementation scope.
Their future relationship to Arbor can be revisited when a concrete workflow justifies it.
Do not turn their absence into a requirement for generic frameworks now.

## Tracker setup still pending

The private GitHub repository exists and the default triage vocabulary is accepted.
Agent-file choice and the repository-specific setup draft still require review.
No local draft here substitutes for GitHub's native child/dependency relationships once a Wayfinder map is authorized and charted.
Charting must confirm the destination, distinguish live decisions from fog, and avoid treating incomplete specs as ready-for-agent implementation tickets.
