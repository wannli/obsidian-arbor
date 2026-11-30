---
created: 2026-11-24
updated: 2026-11-25
status: agreed-direction
---

# Arbor: product direction

## Problem

Obsidian Reader has accumulated features, unclear concepts, cluttered interfaces, and workflows and guardrails that are difficult to understand.
Wannes wants to understand the code, configure behavior clearly, and trust tested results before using them in Obsidian.

## Destination

Build Arbor from the ground up as a modular, file-first Obsidian tool.
Preserve Reader behavior that already works, while separating responsibilities and simplifying the interfaces deliberately changed here.
Keep ordinary Markdown, YAML properties, native links, and Obsidian interactions central.
Target desktop, iPad, iPhone, and Android Boox; physical-device behavior needs device evidence, not desktop emulation alone.

This is agreed direction, not approval of a complete architecture or an implementation-ready release scope.
The source of these choices is the Arbor conversation begun on 2026-11-24; source-derived behavior is recorded separately in the preservation audit.
On 2026-11-25 Wannes authorised the minimal plugin shell/schema-loading slice and required its sandbox to stay inside Arbor's folder.
That slice is [implemented and checked](../docs/development/sandbox.md), without authorising personal-vault installation or a complete reading architecture.

## Agreed responsibilities

| Area | Direction |
| --- | --- |
| Reading | A quiet view of a note; default for `article`, explicitly available for other notes, switchable to Markdown. Preserve reading position, pagination, scrolling, and navigation behavior. |
| State management | Separate interface and spec from reading. Reading states are Stream, Inbox, Later, Done. Other state sets are future work. |
| Feeds | Separate module; replicate existing feed functionality, including retention behavior. Stream corresponds to Reader's Feed state. |
| URL capture | Separate module; retain the existing useful manual/native/offline capture behavior. |
| Extraction | Shared URL-to-article capability using the current Defuddle approach initially. Explicit YAML extraction status is agreed. |
| Marking | Shared clipping, linking, and typed-note creation, usable beyond the reading interface. No separate highlights. |
| Development feedback | In-app feedback and feature steering; automatic error capture, investigation, and tested fix preparation. Activation requires human approval. |

Module separation does not imply multiple plugins, packages, services, or a generic plugin framework.
Concrete module interfaces and composition remain to be designed around these responsibilities.

## Files, schemas, and configuration

- Fileclass is required and is the single type authority for articles, subscriptions, clippings, and other typed notes. Arbor configures behavior against Fileclass membership rather than adding a parallel type declaration.
- Fileclass owns schemas, required fields, and validation. Arbor loads its [approved supplied schemas](../docs/planning/supplied-schemas.md) into Fileclass. Keep loading simple: schema reconciliation, compatibility wizards, merge previews, and upgrade-management machinery are explicitly out of scope. The minimal explicit loading action is implemented and verified in the repository-owned desktop sandbox; startup installation is not selected.
- Default creation type: `clipping`, lowercase. Person/entity and other configured types use the same creation capability.
- Support richer schemas. Create the note first, verify its Fileclass binding, then request missing required fields using Fileclass. Closing completion retains the note and saved values; no rollback machinery or synthetic incomplete-state property is added.
- Quotations and personal writing remain ordinary Markdown; classification and structured note metadata use YAML.
- Automatic Note Mover owns placement rules, managed by Wannes; Arbor neither installs nor changes those rules. Initial creation uses Obsidian's configured new-note location.
- Creation locations do not define membership. Follow the created file if another plugin moves it.
- Reader preferences and workflow defaults use native Obsidian settings, not a configuration note.
- Fileclass's actual binding property must be respected; no new universal `fileClass` key is chosen here. Initial behavior mappings use `article` for default reading, `feed` for subscriptions, and `clipping` for Keep; these are configurable roles, not a second type system.

## Marking direction

Keep the existing clipping model: independent quotation snapshots with source provenance, ordinary editing, and no cascading deletion.
The later user correction supersedes the earlier source-link interpretation: Keep clipping → classify that same note if desired → edit a named relationship on the captured owner.
Existing-note lookup and explicit creation are relationship-destination actions only; choosing an existing destination preserves its writing, properties and origin.
Passage association comes only from clipping quotation/origin and retained membership. No source footnotes, generic passage attachment or standalone highlight entity is included.
Knowledge work belongs in the captured note and its relationships, not article-owned annotation collections.
Normal native paragraph-ID capture remains. Existing authored links/footnotes are preserved without migration.
Direct attachment to an existing semantic note, merging and multiple-origin provenance are deferred; see the [current marking contract](features/marking.md).

## Reading state

The agreed YAML field is `reading`; its values and schema scope are defined in the [state-management spec](features/state-management.md).
This is a new Arbor contract, not approval to rewrite existing Reader data.

## Extraction status

The agreed YAML property is `extraction`, with values `pending`, `complete`, and `failed`.
It is independent of reading state. Missing means unspecified, not permission to replace existing content.
`complete` means extracted content was saved and verified. Persisted status does not assert that a worker is currently running.
Recovery, retry, and partially saved-result details remain in the extraction spec.

## AI-native engineering and authority

Make intent, terminology, verification, and non-obvious behavior understandable to both Wannes and development agents.
Use the supplied Mega material as evidence for practices, not authority to choose product features or infrastructure.
Test module outcomes and actual vault results; verify host-specific behavior in isolated Obsidian environments.
Tests use synthetic data, not the personal vault.

Automatic error investigation and fix preparation are authorized as a product capability.
An actual watcher/worker, its access, hosting, budgets, and installation have not been authorized by this document.
Human approval is required before activating a new plugin version.
Autonomous changes to real vault content, ontology, or schemas are not authorized.
Feature feedback may become a proposal automatically, not an approved feature.

## Deferred and excluded from current design

- Ontology development, schema-evolution assistance, research/exploration workflows, knowledge graph integration, and MCP implementation.
- Automatic classification, a graph database, or importing ω's historical identity/synchronization machinery.
- Standalone highlights and a new competing schema editor.
- Migration, personal-vault access/installation, service deployment, and automatic production fix activation. The explicitly authorised synthetic-vault development installation is separate.
- Choosing a stack, production plugin ID, package layout, or complete release scope through documentation alone.

Future ontology work may borrow ω's principles: retain context, let structure develop through use, and avoid turning organisation into an obligation.
That does not import ω's features, schemas, privacy formats, or implementation.

## How to proceed

Audit preserved behavior instead of re-interviewing settled preferences.
Keep a separate spec per area. Document user-approved differences and genuine unresolved seams.
Use the [open-seams draft](../docs/planning/open-seams.md) to scope later Wayfinder decisions, not to claim implementation readiness.
