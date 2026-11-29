---
created: 2026-11-24
status: verification-record
---

# Schema bundle checks

This records the schema-only milestone on 2026-11-24. The following dependency/tooling descriptions describe that milestone, not the later plugin scaffold.
For current setup and native-host evidence, see the [sandbox guide](sandbox.md).

## What exists

The approved bundle is `schemas/article.md`, `schemas/feed.md`, and `schemas/clipping.md`.
`package.json` and its lockfile provide schema-validation tooling only; they do not select an Obsidian runtime framework or declare a plugin release.
The sole development dependency is YAML 2.9.1. There are no package lifecycle scripts.

## Repeatable bundle tests

From the repository root:

```sh
npm ci --ignore-scripts
npm test
```

Nine Node test-runner cases check the three exact class names, field declarations and kinds, requiredness, lack of defaults/extra schema options, exact state choices, and distinct field identifiers.
These inspect actual supplied Markdown files through a YAML parser, not duplicate generated fixtures.
They do not launch Fileclass or certify its runtime indexing.

## Pinned Fileclass source compatibility

The additional checker imports an explicitly supplied, reviewed module containing Fileclass's pure parser, choice resolver, and value validators.
The source remains outside Arbor; no Fileclass implementation is vendored or added as a runtime dependency.

The 2026-11-24 check used release **0.2.15**, immutable revision:
`9a1d7a981bdf409f31724476c65413703a5ad13e`.
The [loading investigation](../research/261124-fileclass-schema-loading.md) pins the relevant sources and explains their behavior.

Reproduction recipe, from the repository root, with `curl`, `tar`, and npm available:

```sh
scratch=$(mktemp -d)
sha=9a1d7a981bdf409f31724476c65413703a5ad13e
curl -fsSL "https://api.github.com/repos/mdelobelle/fileclass/tarball/$sha" \
  -o "$scratch/fileclass.tar.gz"
mkdir "$scratch/source"
tar -xzf "$scratch/fileclass.tar.gz" --strip-components=1 -C "$scratch/source"
printf '%s\n' \
  "export { parseFileClass, fileClassNameFromPath } from '$scratch/source/src/schema/fileClass.ts';" \
  "export { resolveValues } from '$scratch/source/src/fields/values.ts';" \
  "export { validateField, isRequired } from '$scratch/source/src/fields/validate.ts';" \
  > "$scratch/entry.ts"
npm exec --yes --package=esbuild@0.28.2 -- esbuild "$scratch/entry.ts" \
  --bundle --platform=node --format=esm --outfile="$scratch/fileclass-pure.mjs"
npm run test:schemas:fileclass -- "$scratch/fileclass-pure.mjs"
```

This recipe executes reviewed upstream code in Node; do not substitute an untrusted module.
No vault path, Obsidian APIs, server, or installed plugin is needed for these pure-code checks.
An explicit missing module argument fails with usage guidance rather than silently skipping compatibility checks.

The 68 assertions check:

- Three declarations parse without errors or silently skipped fields.
- Filenames resolve to exact lowercase class names.
- Reading/extraction choices resolve exactly; valid values pass and legacy/unknown/case-changed values fail.
- Missing optional values pass; missing required subscription URL or clipping origin fails.
- All article fields remain optional.
- False Boolean values, list-valued links/URLs, and existing publication strings are accepted.
- A plain Input field does not validate HTTP(S): the feed operation still owns URL validation.

## Expanded semantic bundle: source-only result

The later `feat/link-or-create` bundle includes the original three plus nine minimal semantic classes with `fields: []`.
The compatibility checker was rerun against unchanged Fileclass **0.2.15** source at the exact revision above:
**12 schemas parsed, 113 assertions passed**.
The source came from that immutable local Git object into a disposable `.sandbox/tests/` fixture, removed afterward.
Fileclass's checked-out worktree and installed artifacts were untouched; no extension branch or upgraded dependency was used.
This establishes source-format/value compatibility only, not native loading of the expanded bundle.
See the [loading spec](../../specs/features/schema-loading.md) for the current create-only behavior and native-proof boundary.

## Corrected starter relationships: source-only result

The final approved bundle adds only optional MultiFile `clipping.related_to` and `clipping.written_by`, bound through existing Fileclass Base/view options.
The unchanged pinned 0.2.15 parser/value checker passed again: **12 schemas, 125 assertions**.
It checks exact Base/view bindings and MultiFile values as well as the preserved declarations.
This run exported the immutable local Git revision into a disposable `.sandbox/tests/` directory, used the local esbuild binary, and removed the fixture afterward.
No Fileclass worktree or installed plugin was modified. No replacement schema engine or target-type extension was used.
The native Base predicates/readback are covered separately by Arbor tests; the source-only checker does not execute native Bases or certify target enforcement.
Current full `npm run check`: **341 tests passed**, plus formatting, unused-code, typechecking and build.
The corrected runtime is now integrated into `dev` at `7e12054`, installed and reloaded in the owned sandbox.
The missing native Base was created using the live binding alias; existing schemas remain unchanged. Full corrected relationship/native-layout proof is pending, and historical reports are not proof of it.

## Recorded results and limits

On 2026-11-24, Node **v26.13.1**, npm **11.20.0**, YAML **2.9.1**:

- `npm install --ignore-scripts`: one dependency added, audit reported zero vulnerabilities at that time.
- `npm test`: **9 passed, 0 failed, 0 skipped**.
- Pure Fileclass compatibility: **3 schemas parsed, 68 assertions passed**.
- No live Fileclass, Obsidian, Automatic Note Mover, personal vault, mobile device, or Sync interaction was exercised.

Initial bundling used esbuild 0.28.2 already installed in the inspected Reader checkout, against the same pinned source.
The standalone reproduction recipe was also executed before publication.
These are source-format and value-validation results only; live schema loading and recognition remain unverified.
