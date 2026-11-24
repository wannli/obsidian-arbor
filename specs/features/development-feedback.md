---
created: 2026-11-24
status: consolidated-draft
---

# Development feedback and error investigation

## Outcome and agreed authority

Steer Arbor feature development and report feedback from inside the app.
Automatically capture Arbor-related errors and investigate them without requiring Wannes to collect logs and restate context.
Prepare fixes in isolated workspaces and run tests automatically.
Human approval is required before activating a new plugin version.

Automatic investigation is not permission to modify the real vault, ontology, or schemas.
Feature feedback may become a proposal, not an approved feature or permission to implement it.
No monitoring service is running merely because this spec exists.

## User-visible behavior

Provide in-app feedback and feature-direction entry points.
Show what was captured, what is being investigated, what evidence exists, and what needs a human decision.
Distinguish reproduction, an inconclusive investigation, a prepared fix, completed verification, and availability for activation.
Status must reflect evidence rather than an agent's unsupported claim.
Repeated errors should be grouped instead of flooding the user.

The proposed Markdown development inbox, its location, and the external tracker bridge were not chosen.
Exact screens, status labels, notification rules, and feedback storage remain open.

## Privacy and isolation

The accepted direction excludes note contents and sensitive material from automatic feedback by default.
Collect only relevant diagnostic context and provide explicit inspection before additional material is shared.
Third-party exception prose can contain private text; redaction alone is not a complete privacy boundary.
Development fixes use disposable synthetic vaults and isolated code workspaces.
Human review of a fix does not authorize new content access.

## Proposed evidence-producing loop

Capture an error → retain bounded diagnostic evidence → queue an investigation → reproduce or report uncertainty → prepare a candidate fix → run checks → request activation approval.
This is a proposed operational decomposition, not a selected queue, host, agent harness, or deployment system.
Preserve source evidence and distinguish deterministic validation from probabilistic evaluation.
Approval should identify the tested artifact; the mechanism remains to be designed.

## Proposed verification

- Capture relevant failures and group repeats without including fixture secrets or note contents.
- Survive unavailable investigation workers without blocking reading or losing acknowledged feedback.
- Test restart, duplicate reports, invalid agent output, budgets, and a reachable stop path.
- Reject unauthorized changes and activation without approval.
- Inject a known-bad fix and demonstrate that the relevant independent checks fail.
- Show inconclusive and untested environments honestly rather than labeling them fixed.

Reader's existing diagnostics are prior art, not an approved Arbor telemetry or Sync setup.
See the [automation seam](../../docs/planning/open-seams.md#feedback-and-automation) before implementation or installation.
