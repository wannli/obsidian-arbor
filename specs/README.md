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
| [YouTube Watch](features/youtube-watch.md) | Dedicated Watch workspace, transcripts, playback, clipping parity, and proof limits. |
| [Local Watch video](features/local-watch-video.md) | Desktop caching, Sync-delivered attachments, Done cleanup, and mobile proof limits. |
| [Development feedback](features/development-feedback.md) | Proposed in-app steering, diagnostics, investigation, and human activation approval. |

## Status and evidence

The specs mix implemented slices with proposed behavior. Read each feature's implementation status and validation limits before treating an acceptance example as tested behavior.

- [Schema loading](features/schema-loading.md), [reading](features/reading.md), [state management](features/state-management.md), [marking](features/marking.md), [feeds](features/feeds.md), [URL capture](features/url-capture.md), and [article extraction](features/article-extraction.md) have implemented slices. None establishes complete Reader parity; consult each spec for omissions and native/device proof limits. Reading-position and dog-ear changes are integrated into `dev`, but native-host proof for that slice is outstanding.
- [YouTube Watch](features/youtube-watch.md) has automated and native desktop validation. [Local Watch video](features/local-watch-video.md) adds desktop caching and attachment playback; its contract explicitly excludes physical iPhone and real Sync proof.
- [Development feedback](features/development-feedback.md) remains proposed. Its acceptance examples are not implementation or test claims.

Use the [sandbox guide](../docs/development/sandbox.md) for the current local verification procedure. Do not treat open requirements as ready for unattended implementation without resolving their contracts and proof criteria.

[Reader's preservation audit](../docs/research/261124-reader-preservation-audit.md) pins source behavior and test references.
It reports inspection, not executed test results or installed-device certification.

## Ownership of rules

The vision owns cross-cutting agreed direction.
Each feature spec owns its specific behavior; the audit owns facts about the old implementation.
[Open seams](../docs/planning/open-seams.md) indexes unanswered decisions instead of silently selecting policies.
If a shared operation has conflicting requirements, resolve its owner and contract before code moves.
