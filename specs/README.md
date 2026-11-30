# Arbor specs

Start with the [vision](vision.md) and [glossary](../GLOSSARY.md).
These are separate behavioral specs, not a predetermined package structure.

| Spec | Scope |
| --- | --- |
| [Reading](features/reading.md) | Default view, Markdown escape, reading surface, position, pagination, and navigation. |
| [State management](features/state-management.md) | Reading states and their separate interface; later state sets remain undefined. |
| [Marking and typed-note creation](features/marking.md) | Keep clippings, classify the same note, edit named owner relationships, and render inline type controls. |
| [Supplied Fileclass schemas](features/schema-loading.md) | Simply load Arbor-supplied definitions into Fileclass; no schema-management framework. |
| [Feeds](features/feeds.md) | Preserve subscription acquisition, refresh, deduplication, expiry, and protection. |
| [URL capture](features/url-capture.md) | Preserve manual, bulk, native, and offline capture independently of extraction. |
| [Article extraction](features/article-extraction.md) | Shared Defuddle capability, saved extraction status, retries, and explicit replacement. |
| [Development feedback](features/development-feedback.md) | In-app steering, diagnostics, automatic investigation, and human activation approval. |

## Status and evidence

The [initial schema-loading slice](features/schema-loading.md) is implemented with automated and native desktop-host evidence in the [sandbox guide](../docs/development/sandbox.md).
The [initial state-management slice](features/state-management.md) adds a queue-selector pane and shared state-changing operation, covered by automated tests. The [article-extraction core, new-placeholder save coordinator, and native capture adapter](features/article-extraction.md) have isolated synthetic tests. The native reading slice has automated checks but incomplete native-host proof. Native capture, retries, and existing-note behavior still need proof or implementation; other feature specs remain **consolidated drafts**.
The `feat/reading-position` branch adds durable text-anchor bookmarks and dog-ear handoff/return. Synthetic tests cover persistence guards, native-preview lifecycle simulations, and ambiguous return pointers; native-host proof remains outstanding.

Their acceptance examples and proposed test seams are review material, not claims that those features are implemented or tested.
Do not mark these specs ready for unattended implementation until the relevant open questions and proof criteria are settled.

[Reader's preservation audit](../docs/research/261124-reader-preservation-audit.md) pins source behavior and test references.
It reports inspection, not executed test results or installed-device certification.

## Ownership of rules

The vision owns cross-cutting agreed direction.
Each feature spec owns its specific behavior; the audit owns facts about the old implementation.
[Open seams](../docs/planning/open-seams.md) indexes unanswered decisions instead of silently selecting policies.
If a shared operation has conflicting requirements, resolve its owner and contract before code moves.
