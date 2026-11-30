---
created: 2026-11-24
status: integrated-native-relationship-proof-pending
---

# Supplied Fileclass schemas

## Outcome and agreed scope

Arbor loads its supplied schemas into required Fileclass so setup does not require hand-building every field.
Fileclass remains the sole schema/type authority; Arbor is a distributor and consumer of those definitions, not another schema engine.

Keep loading simple. The user explicitly excluded schema reconciliation, compatibility wizards, merge previews, and upgrade-management machinery.
Wannes configures Automatic Note Mover's rules; schema loading does not install or modify them.
The initial slice is implemented and verified in the repository-owned synthetic vault; no personal-vault installation is authorised or performed.
See [sandbox operation and evidence](../../docs/development/sandbox.md).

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
The plugin embeds these files and loads them only through its explicit command/settings action; it does not install them on startup.
Nine minimal semantic classes are also bundled below. No inheritance hierarchy, templates, computed fields, or automatic bindings are supplied.
The later approved clipping-centred starter set adds only optional MultiFile `clipping.related_to` (Topics) and `clipping.written_by` (People), with no defaults or requiredness.
No supports/opposes/similar_to or entity.written_by declaration is supplied; the required Input origin remains unchanged.

## Requested semantic classes

On 2026-11-29 the user requested these additional supplied Fileclass definitions for Arbor:

- `person`
- `entity`
- `location`
- `topic`
- `claim`
- `ground`
- `warrant`
- `backing`
- `question`

These nine lowercase definitions are bundled as ordinary, separable Markdown files with `fields: []`.
The user approved minimal definitions without semantic fields, requiredness, inheritance, or relationship restrictions.
They are not automatically installed; run the explicit loader to create missing definitions.
Do not infer an argumentation ontology or introduce required values from their names.
Use the existing explicit create-only loading operation; preserve occupied schema files.
Feature work stays in its dedicated worktree, and sandbox generation/installation requires integration into main-worktree `dev`.
No personal-vault installation is authorised by this request.

## Implemented loading interface

**Arbor: Load supplied Fileclass schemas**, also available as **Settings → Arbor → Load Fileclass schemas → Load**, loads the supplied ordinary Fileclass Markdown files into Fileclass's configured class folder.
Normal vault writes and Fileclass's normal indexing are sufficient; no registration method, plugin restart, private schema-editor import, or runtime registry is needed.
Keep schemas directly in the configured folder: a nested `arbor/` folder would change class names to `arbor/article`, not `article`.
Create exact lowercase filenames rather than invoking Fileclass's interactive command, which capitalizes names.

Fileclass public API v1 has no schema-install method, class-folder getter, or binding-alias getter.
Configuration access uses a narrow, read-only compatibility accessor for `classFilesPath` and `fileClassAlias`.
These source-visible settings are not a public API guarantee; feature-check them and explain missing configuration without changing Fileclass settings.

Use create-only file operations: an occupied destination remains untouched and is reported as not loaded, with no diff, merge, or update workflow.
Report file-level outcomes in a native result dialog. Confirm readiness using public `listFileClasses()` and `getSchema()` after normal metadata settlement, not a fixed-delay success claim.
For newly created schemas, verify each bundled field's identity, name, kind, root path and declared Base/view binding before reporting recognition.
Bound inspection waits to five seconds and cancel on plugin unload; saved files remain even when recognition cannot be confirmed.
Preserve already created schema files on partial failure; do not roll back or delete another plugin's changes.
A selected class folder is not permission to alter unrelated files or plugin settings.

Fileclass's own Canvas engine can react to schema reindexing and may write elsewhere according to existing configuration.
Arbor must not promise that all installed plugins are passive or silently change their settings.
Synthetic integration tests must account for those reactions; this work does not enable automation in a personal vault.

The loader creates nested configured folder segments as needed, but rejects blank/root, hidden, absolute, and traversal paths.
It pins the Fileclass instance, public inspection interface, folder, and alias for an operation; a dependency/configuration change interrupts further work without rollback.
There is no selected startup automation.

## Native candidate Base: bounded explicit create-only loading

The same explicit command/settings action may create exactly one vault-root asset, `arbor-relationships.base`, before schema creation.
It contains a Markdown-only filter and Topics/People table views using `list(note[<configured alias>]).contains("topic"|"person")`.
The actual asset uses separate exact-class expressions, not a union string or primary-type/order check.
These predicates include explicit scalar/list bindings, not all implicit folder/tag/global/inherited memberships.
The clipping fields refer to its existing Fileclass `baseFile`/`viewName` options; arbitrary Base filters do not enforce destination type.
Public `fileCandidates` cannot distinguish successful filtering from all-files fallback.
Relationship search opens directly, without a filtering disclaimer or an acknowledgement dialog; this does not add target validation.

This is not a generic asset installer. No automatic startup, upgrade, migration or alias-change rewrite is added.
An occupied Base path, including a folder, is reported separately and left untouched, as are occupied schemas.
Creating a missing Base requires exact saved-file readback and a file-kind check; readiness means readback verified, **not native Base execution proved**.
Partial/uncertain writes are kept and reported as such. Cancellation, dependency/alias changes and unloading interrupt further work without rollback.
No failed readback triggers an overwrite, delete or blind retry.
An old occupied clipping schema does not gain fields automatically; explicit Fileclass inspection/editing is the user's next setup action.

## Verification

Use only a repository-owned synthetic fixture environment.

- Supplied definitions parse in the supported Fileclass format and preserve lowercase class names.
- Reading and extraction choices are exact; neither becomes required or receives a default.
- Loading into the configured class folder makes definitions visible through Fileclass, without a plugin restart assumption.
- Existing schema paths, missing configuration, interrupted writes, and metadata delay produce truthful results.
- Content note creation uses the actual binding alias, not a hard-coded duplicate `type` field.
- Loading changes only missing supplied schema files and the single missing native Base asset; it does not install mover rules or enable unrelated Fileclass automation.
- Exact optional starter fields, alias-aware scalar/list Base expressions, occupied assets, readback mismatch, interrupted writes and Base/view recognition are checked.

Automated checks cover all twelve definitions, including create-only loading and partial failures.
The earlier expanded bundle passed the pure parser/value checker against unchanged Fileclass 0.2.15 source at `9a1d7a981bdf409f31724476c65413703a5ad13e`: twelve schemas, 113 assertions, before these two starter relationships.
The checker now also inspects both existing Base/view options and MultiFile value kinds; current results belong in the schema-check record.
That source-only check used a disposable fixture, not installed plugins, dependency upgrades or a live vault.
Earlier native Obsidian 1.15.1 with Fileclass 0.2.15 recognised all twelve definitions; the explicit command preserved occupied paths.
That result predates the relationship/Base correction. The corrected runtime is integrated at `7e12054`, installed and reloaded. The native loader created the missing Base with the live `type` alias and preserved all twelve occupied schemas.
After separate user approval, the existing clipping schema was backed up and gained only the two optional starter fields; Fileclass recognises both Base/view bindings.
The live captured-owner editor exposes both choices. A reliable unattended full corrected enrichment scenario and fresh schema creation remain unproved.
The updated host checker expects twelve definitions, three clipping fields and the separately reported Base, and never overwrites occupied paths to satisfy those prerequisites.
The original fresh-creation evidence still covers only the original three. Fresh native creation of the nine added schemas has not been separately established.
The automated and native desktop checks for the original initial slice passed; the [sandbox record](../../docs/development/sandbox.md) distinguishes source, filesystem-adapter, and actual-host evidence.
This does not establish mobile, physical e-ink, external-writer race, Automatic Note Mover, or personal-vault behavior.
The [schema-loading investigation](../../docs/research/261124-fileclass-schema-loading.md) supplies the original pinned implementation evidence.
