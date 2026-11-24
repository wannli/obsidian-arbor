---
created: 2026-11-24
status: research
scope: Straightforward loading of shipped schema files, not reconciliation, migration, or updates
---

# Loading Arbor’s bundled schemas into Fileclass

Editorial clarification during this research burst: the agreed reading/extraction fields belong on `article`; no additional class hierarchy or fields are selected. Creation date is recorded in frontmatter to follow repository convention.

## Answer

**Ship ordinary Fileclass Markdown schema notes and create them in the user’s configured class-files folder.** Fileclass discovers these files itself. No schema registry, installation API, plugin restart, generated Base, or CLI is necessary. This uses the documented file format and the same Vault creation mechanism as Fileclass’s own class-creation command. [S1][S2][S3]

The main configuration-access gap is discovery: the versioned public API exposes neither the class folder nor the binding alias. Arbor can read `plugin.settings.classFilesPath` and `plugin.settings.fileClassAlias` through an explicit, narrow, read-only compatibility boundary, or ask the user for them. These settings are source-visible, **not a public API-v1 guarantee**. [S4][S5]

## Evidence and pins

- Discovery: `wannli/fileclass-inline` README at `de542f9edaba9092f05b5026c235ec0e1105ebf7` links to `mdelobelle/fileclass` and identifies reviewed release 0.2.15 / public API v1. It is discovery evidence, not the authority for schema behavior. [S0]
- Latest upstream source inspected: `ad6718471c19048c9cfc49f254a1baef8de8f6e6`, committed 2026-09-01. All S1–S17 citations pin this revision.
- GitHub’s latest-release endpoint returned **0.2.15**, published 2026-08-17. Its tag resolved to `9a1d7a981bdf409f31724476c65413703a5ad13e`; release comparisons below use that immutable commit. [R1]
- Inspection used HTTPS source archives and primary docs downloaded under `/tmp/arbor-fileclass-research.fTEf8r`. No subagents, vault access, runtime installation, Git operations, application implementation, or runtime tests were used.
- These findings establish source-supported behavior, not tested behavior in the user’s Obsidian environment. They do not establish the installed plugin version, actual folder/alias, existing filenames, or other plugins’ configuration.

## Supported simple integration

1. Require Fileclass to be enabled. For public inspection methods, feature-detect API major 1 and the methods actually used.
2. Obtain the configured class folder and alias without changing Fileclass settings. A blank class folder is a setup blocker, not permission to choose one.
3. Create the bundled `.md` notes, with complete YAML frontmatter, inside that folder using Obsidian’s Vault file operations. Create the configured folder if needed and authorized. Keep the supplied filenames’ exact case.
4. Let Fileclass’s normal metadata/index events settle. Verify the expected names and resolved fields with `listFileClasses()` / `getSchema(name)`; file creation returning is not proof the schema cache is ready.
5. Bind subsequent notes using the configured alias and exact recognized class name. Schema loading itself does not require creating or editing content notes. [S2][S3][S4][S5]

This is a create-only path, not an overwrite policy. If a destination already exists, leave it untouched and report that this simple loading operation cannot install that file. No merge, comparison engine, ownership marker, version negotiation, or automatic update machinery is proposed.

A manual copy of the same files into the configured folder uses the same discovery model, once Obsidian observes them. Arbor does not need to invoke Fileclass’s interactive **create a class** command: that command prompts, capitalizes names, and opens an editor rather than loading a supplied definition. [S1][S2]

## Schema-file format, identity, and directory

- A schema is a Markdown note with YAML frontmatter. Top-level `fields` is an array of `{name, id, type, options, path}` objects. This is Fileclass’s documented Metadata Menu-compatible format, not JSON Schema. [S1][S6]
- `name` and `id` must be nonempty strings. A missing/invalid one skips that field with a parse error. Bundle stable IDs. Root fields use `path: ""`; nested fields use parent IDs joined by `____`. [S6]
- Use exact documented field type spellings. Missing type becomes `Input`; unknown types become `Input` with a nonfatal error. Merely seeing a class in the index does not prove every field parsed correctly. [S6]
- The parser accepts `options` as an array or object; otherwise it uses an empty array. `fields` absent or not an array becomes an empty field set. The body is not used to declare fields. [S3][S6]
- `classFilesPath` is vault-relative, normalized without a leading slash and with a trailing slash. Its default is blank; blank disables class scanning. The binding key defaults to `fileClass`. [S5]
- Every Markdown note below the configured folder is considered a schema, including notes in subfolders. Source derives the name from the **relative path without `.md`**, not just the basename: `Classes/arbor/article.md` under `Classes/` becomes `arbor/article`. Avoid an accidental namespace by putting files directly in the class folder unless a namespace is deliberately chosen. [S3][S7]
- Names preserve case. A directly created `clipping.md` remains `clipping`; only the interactive creation command capitalizes the first letter. Do not substitute `Clipping` for the agreed lowercase default. [S2][S7]

## Inheritance, options, and values

A class can `extends` one parent by its exact class name. The resolver follows a cycle-guarded ancestor chain. Fields resolve root-to-child; the nearest declaration wins for the same field name and nesting path, retaining its ancestor’s position. `excludes` names root fields and accumulates toward ancestors; `fieldsOrder` can override resolved ordering. A missing parent supplies no fields. Inheritance is available but is **not required** to load bundled schemas, and this note does not choose an Arbor hierarchy. [S1][S8]

Class options include `icon`, `extends`, `excludes`, `fieldsOrder`, `version`, tag/path/bookmark bindings, Base/view references, and note-creation destinations/templates. `version` is parsed metadata, not an installation protocol. Field options depend on type. Inheritance resolves fields; it does not generally merge parent class options, although icon resolution explicitly searches ancestors. [S3][S7]

Relevant value representations:

| Need | Fileclass representation |
| --- | --- |
| One string from fixed choices | `Select` or `Cycle`; `options: [stream, inbox, later, done]` is an inline list. |
| Several selected strings | `Multi`; YAML list value. This is distinct from a single-choice state. |
| Structured choice options | `options: {sourceType: ValuesList, valuesList: {"1": stream, "2": inbox}}`. |
| Other value sources | `ValuesListNotePath` reads nonempty lines; `ValuesFromBase` reads a Base view, optionally a column. Neither is needed for shipped fixed choices. |
| Optional value | Omit `required` or keep it false. Missing, null, and empty-string values validate as empty. |
| Required value | `required: true` belongs **inside the options object**, not on the field entry. |

Array options and legacy index-to-value objects are supported. For structured choices, use the explicit `sourceType` / `valuesList` wrapper: an unwrapped object is interpreted as the choices themselves, so adding unrelated option keys there can accidentally create choices. Choice values are strings; membership compares exact string values. An empty resolved choice list means unconstrained input, not “nothing is allowed.” [S9][S10][S11]

`Input`, `Number`, `Boolean`, date/time, link/media, object/list, and structured-text types also exist. Their availability does not settle any additional Arbor fields. Parsing a type is not proof it has editable or computed support; for example, Formula/Lookup are recognized names but outside supported computed behavior. [S1][S6][S12]

### Agreed Arbor facts only

- Fileclass remains the single type authority. Arbor behavior roles are article, feed, and clipping; the default clipping class name is lowercase `clipping`.
- `reading` is optional, with no default, and permits `stream`, `inbox`, `later`, `done`.
- `extraction` is optional, with no default, and permits `pending`, `complete`, `failed`.
- Inline single-choice definitions can express those state sets on the agreed `article` class without auxiliary files. This does not choose an inheritance hierarchy, any further fields, or further requiredness.
- **Default clipping is an Arbor behavior choice, not Fileclass’s global-class setting or a schema field default.** Loading schemas does not populate values. Fileclass’s insert-missing operation writes empty type-specific values (`""` for Select/Cycle), not the first choice or a declared application default. Do not use that operation to manufacture state defaults. [S5][S12][S13]

## Public API and configuration access

`app.plugins.plugins.fileclass.api` is the documented public surface. It can inspect classes/resolved schemas, explain note bindings, validate, edit note values, insert missing fields, and open a schema editor. **It has no create/install/import-schema method, no configuration getter, and no reindex/reload method.** `getSchema()` returns normalized class options and resolved fields, not the schema file path or the plugin’s global settings. `vaultInfo()` gives the vault location, not the class folder. Internal schema-write helpers are not exposed as API installation methods. [S4][S14]

The source-visible settings live on the same plugin instance: `settings.classFilesPath` and `settings.fileClassAlias`. Read them live if using this compatibility boundary; do not change settings or persist assumptions across plugin reloads. Without accepting that boundary, the supported alternative is user-supplied configuration. Do not infer the directory from a class name or hard-code `fileClass` as the binding key. [S4][S5][S14]

## Recognition and reload

Fileclass builds its index after layout readiness. It scans Markdown files under the configured directory and reads their frontmatter through Obsidian’s metadata cache. Vault `create`, `modify`, `delete`, and `rename` events affecting class notes schedule a rebuild; metadata-cache `resolved` does too. Rebuilds are debounced by 400 ms. Both its index and the workspace emit `fileclass:indexed` after rebuilding. [S3][S14]

An early event can precede frontmatter availability, so wait for normal metadata settlement and verify with the public schema inspection methods. The workspace event is source-visible and described in the schema docs, but it is not a method on the versioned API. No manual internal `index.rebuild()` call, fixed-delay-only readiness claim, restart, or plugin reload is necessary. All schemas are rescanned, so an independently created parent becomes available on a subsequent rebuild. [S1][S3][S14]

## Automation and side effects

- Indexing does not insert new fields into existing content notes. Explicit add-class actions insert missing fields by default; that setting describes the command flow, not a watcher that fills every note after a raw alias write. Avoid those commands when merely loading schemas. [S1][S13][S19]
- **Canvas engine:** enabled by default. Every schema reindex queues Canvas processing. Existing Canvas-family bindings can therefore cause automatic frontmatter writes elsewhere, even if Arbor’s files do not declare Canvas fields. These writes are diff-guarded, not guaranteed absent. [S5][S15]
- Base syncing and schema-canvas generation are explicit actions, not automatic consequences of schema-file creation. No generated view is needed here. [S14][S16]
- Schema auditing runs once after the initial build; rename warnings and explicit audits can produce notices and write `<class folder>/fileclass.log` (and rotated archives) when logging is enabled, as it is by default. Do not promise that the plugin never writes anything beyond installed files. [S1][S5][S14]
- Other plugins may react to Vault file creation. Their actual behavior was not inspected. The user manages Automatic Note Mover rules; this work neither configures them nor proposes replacements.

## Material comparison with Reader / real unknowns

Latest source and release 0.2.15 have identical schema parser, field parser, settings, and index files. Their public API file differs only in the Bases-adapter import; relevant startup/event wiring also differs only in that import. Both export **API `1.1`**. The docs’ “currently `1.0`” text is stale, not evidence of a new schema-install feature. Latest source still declares plugin version 0.2.15 and minimum Obsidian 1.12.7. [S4][S14][S17][S18][R1][R2]

Reader’s pinned bridge accepts API major 1, checks required methods, and already reads `settings.fileClassAlias` through a narrow compatibility boundary. That remains consistent. It does **not** establish a public class-directory getter or a schema installation contract. No material latest-source change alters the simple file-loading route. [R3]

The remaining blockers are concrete: enabled Fileclass/compatible Obsidian, a configured writable class folder, an agreed way to obtain folder and alias, and unobstructed destination filenames. The remaining bundled schema contents, class hierarchy, and other fields/requiredness remain human decisions. The initial behavior-role mappings `article`, `feed`, and `clipping` are already agreed and configurable. Runtime event ordering and other-plugin reactions remain untested. None requires a reconciliation framework to answer this loading question.

## Immutable sources

[S0]: https://github.com/wannli/fileclass-inline/blob/de542f9edaba9092f05b5026c235ec0e1105ebf7/README.md
[S1]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/docs/content/schema.md
[S2]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/commands/createFileClass.ts
[S3]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/schema/fileclassIndex.ts
[S4]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/api/fileclassApi.ts
[S5]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/settings/settings.ts
[S6]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/schema/field.ts
[S7]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/schema/fileClass.ts
[S8]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/schema/inheritance.ts
[S9]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/fields/options.ts
[S10]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/fields/validate.ts
[S11]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/fields/valuesIo.ts
[S12]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/fields/support.ts
[S13]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/commands/insertMissingFields.ts
[S14]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/main.ts
[S15]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/fields/canvas/canvasEngine.ts
[S16]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/views/baseSync.ts
[S17]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/manifest.json
[S18]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/docs/content/cli.md
[S19]: https://github.com/mdelobelle/fileclass/blob/ad6718471c19048c9cfc49f254a1baef8de8f6e6/src/ui/addFileClassModal.ts#L40-L82
[R1]: https://github.com/mdelobelle/fileclass/tree/9a1d7a981bdf409f31724476c65413703a5ad13e
[R2]: https://github.com/mdelobelle/fileclass/blob/9a1d7a981bdf409f31724476c65413703a5ad13e/src/api/fileclassApi.ts
[R3]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/src/host/fileclass/fileclass.ts#L21-L97
