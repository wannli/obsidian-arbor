---
created: 2026-11-24
status: agreed-schema-bundle
---

# Small initial supplied-schema bundle

Wannes approved these declarations for the three original behavior-role schemas and later approved nine minimal semantic schemas for explicit typed creation.
The supplied files are generated in `schemas/` and installed only into the authorised repository-owned synthetic vault for [native-host checks](../development/sandbox.md), not a personal vault.
The [loading spec](../../specs/features/schema-loading.md) owns loading; the [vision](../../specs/vision.md) owns agreed direction.

## Already agreed

- Fileclass is the single type authority; content notes use its actual binding alias.
- Initial role mappings are `article`, `feed`, and `clipping`, with lowercase filenames/names.
- On `article`, `reading` and `extraction` are optional, with no schema defaults.
- Their allowed values are defined in the [state](../../specs/features/state-management.md) and [extraction](../../specs/features/article-extraction.md) specs.
- Creation is note-first. Required completion uses Fileclass and closing it retains the note and saved values.
- Wannes manages Automatic Note Mover rules; Arbor does not add destinations or templates to the supplied schemas.

## Approved initial declarations

| Schema | Field | Fileclass kind | Required | Reason |
| --- | --- | --- | --- | --- |
| `article` | `reading` | Select, fixed agreed values | No | Reading state; no default. |
| `article` | `extraction` | Select, fixed agreed values | No | Extraction outcome; no default. |
| `article` | `url` | Input | No | Local articles remain valid without a URL. |
| `article` | `title` | Input | No | Preserve the existing explicit title/filename fallback contract. |
| `article` | `published` | Input | No | Preserve existing publication strings and exact expiry parsing; a date-widget change is not implied. |
| `article` | `feed` | Input | No | Preserve ordinary subscription-provenance links without introducing query-backed candidates. |
| `article` | `topics` | MultiInput | No | Preserve the existing list of topic-link strings without an invented target catalogue. |
| `article` | `bookmark` | Input | No | Preserve the text-anchor reading-position contract. |
| `article` | `dog_ear` | Boolean | No | Preserve the current-reading pointer independently of position. |
| `article` | `error` | Input | No | Preserve existing extraction error detail until deliberate replacement is specified. |
| `feed` | `url` | Input | Yes | Subscription operations require a URL; runtime HTTP(S) validation still applies. |
| `feed` | `title` | Input | No | Existing title fallback remains available. |
| `feed` | `prefix` | Input | No | Preserve existing imported-title/filename behavior. |
| `feed` | `enabled` | Boolean | No | Existing feed behavior treats an absent value as enabled; no schema write is required. |
| `feed` | `deleted_urls` | MultiInput | No | Preserve per-subscription explicit-deletion suppression. |
| `feed` | `error` | Input | No | Preserve existing subscription error detail. |
| `clipping` | `origin` | Input | Yes | Captured provenance is an ordinary paragraph-link string supplied by Keep. |

The basic text/list kinds are deliberate: they expose the existing values without adding Bases, link-candidate queries, an author/person taxonomy, or hidden conversions.
A Fileclass Input declaration does not replace URL validation or source-link correctness in the relevant operation.
Changing a kind later is possible through Fileclass, but this proposal does not automate schema updates.
No supplied field has a schema default; existing operational defaults remain operation behavior, not startup YAML rewrites.

## What stays outside the schema

Quotation snapshots and personal writing stay in the clipping body.
Article text stays in the article body; no body template is required to identify an article.
Filename, placement, creation time, and normal metadata indexing do not become new persisted fields.
The binding alias itself is not declared again as a competing type field.
No `status`, workflow journal, clipping ID, timestamp, or synthetic incomplete property is added.
Unknown existing YAML remains preserved by operations; this is not an allowlist for deleting other fields.

## Scope limits

The expanded bundle adds lowercase `person`, `entity`, `location`, `topic`, `claim`, `ground`, `warrant`, `backing`, and `question`.
Each declares `fields: []`: no invented meanings, relationship fields, requiredness, defaults, inheritance, or presets.
Other configured Fileclasses remain available for explicit creation; this bundle is not a closed ontology.
No inheritance hierarchy, icons, automatic class bindings, destination rules, templates, computed fields, or generated Bases are needed for this bundle.
Existing Reader data is not migrated by loading these definitions.

## Generated assets and verification

- [article](../../schemas/article.md)
- [feed](../../schemas/feed.md)
- [clipping](../../schemas/clipping.md)

The nine new assets are also under `schemas/`, with the exact lowercase names above.
Bundle, create-only loader and source-format compatibility checks cover all twelve schemas.
The original three had nine declaration tests and 68 pinned-source assertions; that historical result is not native evidence for the expanded bundle.
See [schema verification](../development/schema-checks.md) for those original checks and the [loading spec](../../specs/features/schema-loading.md) for expanded synthetic coverage.
The integrated main-worktree `dev` sandbox now recognises all twelve on native Obsidian 1.15.1 with unchanged Fileclass 0.2.15; the loader preserved occupied definitions.
This is not fresh native creation or physical-device proof for the expanded bundle; see the [sandbox guide](../development/sandbox.md).
This does not change preserved capture/feed/navigation behavior or approve migration of existing notes.
