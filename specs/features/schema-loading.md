---
created: 2026-11-24
status: consolidated-draft
---

# Supplied Fileclass schemas

## Outcome and agreed scope

Arbor loads its supplied schemas into required Fileclass so setup does not require hand-building every field.
Fileclass remains the sole schema/type authority; Arbor is a distributor and consumer of those definitions, not another schema engine.

Keep loading simple. The user explicitly excluded schema reconciliation, compatibility wizards, merge previews, and upgrade-management machinery.
Wannes configures Automatic Note Mover's rules; schema loading does not install or modify them.
No schema has been installed into a vault by this planning work.

## Supplied definitions

The agreed behavior roles start with `article`, `feed`, and `clipping`; the default clipping type is lowercase.
Respect Fileclass's configured binding property on content notes rather than adding a second type declaration.

The `article` definition includes these agreed fields:

| Field | Allowed values | Required | Schema default |
| --- | --- | --- | --- |
| `reading` | `stream`, `inbox`, `later`, `done` | No | None |
| `extraction` | `pending`, `complete`, `failed` | No | None |

See the [state](state-management.md) and [extraction](article-extraction.md) specs for their semantics.
Capture and feed operations supply workflow values explicitly; type membership alone does not request work.

Reader's existing article/subscription metadata and clipping origin contract are preservation inputs.
The [approved supplied-schema bundle](../../docs/planning/supplied-schemas.md) records all initial declarations and Fileclass kinds.
The generated assets are [article](../../schemas/article.md), [feed](../../schemas/feed.md), and [clipping](../../schemas/clipping.md).
They are tested schema files, not an implemented loading command or a live-vault installation.
No Person/Entity catalogue, inheritance hierarchy, templates, computed fields, or automatic bindings are selected here.

## Source-backed smallest loading interface

One explicit native Arbor setup action can load the supplied ordinary Fileclass Markdown files into Fileclass's configured class folder.
Normal vault writes and Fileclass's normal indexing are sufficient; no registration method, plugin restart, private schema-editor import, or runtime registry is needed.
Keep schemas directly in the configured folder: a nested `arbor/` folder would change class names to `arbor/article`, not `article`.
Create exact lowercase filenames rather than invoking Fileclass's interactive command, which capitalizes names.

Fileclass public API v1 has no schema-install method, class-folder getter, or binding-alias getter.
Proposed configuration access: extend Reader's existing narrow, read-only settings accessor to read `classFilesPath` as well as `fileClassAlias`.
These source-visible settings are not a public API guarantee; feature-check them and explain missing configuration without changing Fileclass settings.

Use create-only file operations: an occupied destination remains untouched and is reported as not loaded, with no diff, merge, or update workflow.
Report file-level progress. Confirm readiness using public `listFileClasses()` and `getSchema()` after normal metadata settlement, not a fixed-delay success claim.
Preserve already created schema files on partial failure; do not roll back or delete another plugin's changes.
A selected class folder is not permission to alter unrelated files or plugin settings.

Fileclass's own Canvas engine can react to schema reindexing and may write elsewhere according to existing configuration.
Arbor must not promise that all installed plugins are passive or silently change their settings.
Synthetic integration tests must account for those reactions; this work does not enable automation in a personal vault.

This defines a proposed minimal operation, not an implemented command or selected startup automation.

## Proposed verification

Use only a repository-owned synthetic fixture environment.

- Supplied definitions parse in the supported Fileclass format and preserve lowercase class names.
- Reading and extraction choices are exact; neither becomes required or receives a default.
- Loading into the configured class folder makes definitions visible through Fileclass, without a plugin restart assumption.
- Existing schema paths, missing configuration, interrupted writes, and metadata delay produce truthful results.
- Content note creation uses the actual binding alias, not a hard-coded duplicate `type` field.
- Loading changes only the supplied schema files; it does not install mover rules or enable unrelated Fileclass automation.

Source inspection can establish format and indexing expectations, not installed-host success.
The [schema-loading investigation](../../docs/research/261124-fileclass-schema-loading.md) supplies pinned implementation evidence and outstanding integration limits.
