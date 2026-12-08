---
created: 2026-11-25
status: initial-runtime-verification
---

# Repository-owned Obsidian sandbox

## Scope

The `dev` branch in the main worktree is the source for the local sandbox vault and installed plugins.
It integrates schema loading, native reading controls, queues, URL capture and extraction, feed subscriptions/refresh, marking, and Watch.
The recorded schema-host evidence below covers the original three schemas, not every integrated feature or the expanded schema bundle.
Automatic schema installation is intentionally absent. This guide gives the sandbox procedure first, then records older native evidence. For current feature behavior and proof limits, use the [spec index](../../specs/README.md); do not infer the installed runtime from the historical hashes below.

The plugin ID is `arbor`; its command is **Arbor: Load supplied Fileclass schemas**.
The same action is available in native **Settings → Arbor → Load Fileclass schemas → Load**.
The build embeds the approved Markdown schemas and generates one bounded alias-aware native candidate Base; it does not ship a second YAML engine or import Node filesystem/Electron modules into the mobile-capable plugin.

## Layout and isolation

All sandbox state stays inside the repository's ignored `.sandbox/` directory:

| Path | Purpose |
| --- | --- |
| `.sandbox/vault/` | Synthetic vault with four sample notes and only Fileclass/Arbor installed. |
| `.sandbox/profile/` | Separate Obsidian app identity and vault registry. |
| `.sandbox/home/`, `config/`, `cache/`, `data/` | Isolated application environment. |
| `.sandbox/vendor/` | Pinned Fileclass artifacts and license. |
| `.sandbox/fileclass-source.json` | Immutable source revision and downloaded artifact SHA-256 values. |
| `.sandbox/backups/` | Previous Arbor build files retained before explicit sandbox updates. |
| `.sandbox/evidence/` | Native-host reports and screenshots; local, not committed. |
| `.sandbox/tests/` | Disposable filesystem test fixtures, removed by their tests. |

The fixed-path tooling refuses caller-selected vault paths, nonempty unowned vaults, pre-existing symlinks in sandbox paths, and an app registry that points outside the one owned vault.
A repository-specific ownership marker protects the fixture vault.
Setup preserves existing files; it neither adopts a personal vault nor resets fixture content.
These guards reject existing links; they are not a claim of resistance to a hostile process racing filesystem replacement.

Fileclass is pinned to release **0.2.15**, revision `9a1d7a981bdf409f31724476c65413703a5ad13e`.
The setup seed uses folder `Classes/` and binding alias **`kind`**.
A historical deployment used `classes/` and **`type`** instead; its checks respected those values without changing settings.
Canvas automation and schema logging are disabled only in this initial test fixture.
Runtime Arbor never changes those settings, installs mover rules, or enables unrelated automation.
No Automatic Note Mover is installed in this sandbox, so its behavior is not verified here.

## Build and prepare

Use Node **22.18+** for the development tools and built-in TypeScript stripping used by the loader tests.
From the repository root:

```sh
git switch dev
npm ci --ignore-scripts
npm run check
npm run sandbox:setup
```

`sandbox:setup` and `sandbox:update` reject branches other than `dev` before building or installing sandbox artifacts.
Integrate feature branches into `dev` first. Keep the canonical sandbox in the main worktree, not a feature worktree.
`check` runs strict runtime typechecking, all automated tests, and a browser-targeted CommonJS plugin build.
Artifacts are `dist/main.js`, `dist/manifest.json`, and `dist/styles.css`.
Initial setup downloads the pinned Fileclass artifacts from its primary repository and copies the Arbor build only into the synthetic vault.
It does not load the schema notes: that remains an explicit in-app action.

## Open and exercise

```sh
npm run sandbox:open
```

The launch command creates a separate application environment and supplies only the sandbox profile.
The tested launcher environment is Linux; use `OBSIDIAN_BIN` for a different executable path if needed.
Do not substitute the default profile or a personal-vault URI.
On first open, trust **this authored synthetic vault only** and enable its two fixture plugins.
Then use the command palette or native Arbor settings to load the schemas.

The separate profile can still receive Obsidian's own normal update downloads; isolation is not a promise to suppress the application's updater.
Fresh schema creation was verified in **Obsidian 1.14.4**.
A later cold start through `sandbox:open` loaded the profile-local signed update **1.15.1**, and the occupied-only native check passed there too.
That is not a fresh-creation proof on 1.15.1 and did not upgrade the system package or personal profile.

For an explicit update after changing Arbor:

```sh
npm run sandbox:update
```

Only Arbor's three build artifacts are replaced, with backups of existing artifacts under `.sandbox/backups/`.
Reload/toggle Arbor in the synthetic app to activate that development build; the updater does not silently reload it.
No sample note, schema, Fileclass artifact, or Fileclass setting is rewritten by this update action.

## Native-host smoke checks

Open the isolated app with an opt-in, **loopback-only** debugger:

```sh
npm run sandbox:open -- --debug
```

Then, after trusting the fixture and enabling its plugins:

```sh
npm run test:host
```

The full fresh-creation proof requires an empty class index and never deletes occupied definitions to manufacture that precondition.
After the initial schemas exist, repeat nondestructively:

```sh
npm run test:host -- --occupied
```

The checker verifies the actual app's vault path and ownership marker before UI actions, refuses linked file/evidence destinations, and focuses only the verified sandbox target.
It exercises the registered command, queries Fileclass's public inspection methods, checks sample-note bindings, reloads only Arbor to test modal cleanup, repeats against occupied files, clicks the native settings action, compares protected-file hashes, and records screenshots/errors.
It waits for native focus and handles Settings popouts instead of assuming every dialog belongs to the main vault document.
A temporary identity marker binds a Settings target to the verified sandbox app before its UI is inspected; window titles alone are not trusted.
The reports distinguish fresh creation from occupied-only repeats. Occupied checks also retain and compare the exact tested Arbor artifact hashes.
The current checker expects twelve schemas, three fields on clipping, and the separately reported `arbor-relationships.base` asset.
A stale occupied schema/Base fails the relevant prerequisite; the checker does not replace it to manufacture a pass.
Do not expose the debugger over the tailnet or leave it running as a service: it grants control over the test app.

## Historical marking deployment and evidence

The dated sections below record specific installed builds and checks. They are not the current sandbox setup procedure or proof of later features. For current feature behavior and validation limits, start with the [spec index](../../specs/README.md).

### Corrected clipping-centred native scenario: prepared, not run

The user authorised integration and deployment, and these steps are complete for runtime `7e12054`.
For later updates, coordinate shared integration, then use main-worktree `dev` for `npm run check`, `npm run sandbox:update` and reload.
Explicitly load the twelve schemas and the native Base asset. Occupied paths stay untouched.
Inspect any old clipping schema and deliberately edit it through Fileclass if the two approved optional fields are wanted; do not reset historical notes/footnotes or silently replace schemas/Bases.

The rewritten `npm run test:typed-notes:host` captures a partial-boundary multi-paragraph passage through **Keep clipping**, classifies that same owner and selects **Written by / Related to** before finding or explicitly creating a destination.
It checks explicit multi-type candidate fixtures, a saved relationship outside the action preset, preserved source bytes after capture,
ordinary authored footnotes, unchanged existing destination writing, one inline primary-type control, reading/Live Preview/source modes,
390px desktop wrapping and unload/reload cleanup. Future reports use `.sandbox/evidence/native-reading/clipping-centred-host.json`.
The removed generic passage picker is a failing prerequisite, not a path through the test.

The script is syntax-tested only for this correction. It neither builds nor installs anything.
It verifies the owned vault and fixture identities, creates uniquely named notes plus one temporary schema, and deletes only those owned fixtures.
It requires no global-primary class, does not change Fileclass settings, and leaves a normal Obsidian process alone.
A Base fallback/wrong candidate fails the intended fixture check without claiming arbitrary target enforcement.
Implicit class membership, physical touch/keyboard, native required fields, mover timing, popouts, Sync and real devices remain unproved.

### Corrected sandbox deployment

Runtime `7e12054` is integrated into main-worktree `dev`, built, installed and reloaded in the existing isolated app.
`npm run check` passed all **338 tests**, formatting, strict types and build.
Installed `main.js` SHA-256: `f8c14ed4ec5cef551fda109c47b81ef838e706b5dd95c43b02b908d291490417`.
The manifest and stylesheet also match `dist/`. The previous build is backed up under `.sandbox/backups/1795987373991-arbor`.
Native runtime checks confirm Keep clipping remains registered and the generic passage-attachment command is absent.
Fileclass remains **0.2.15**. No normal Obsidian process or personal vault was touched.

The explicit loader created the missing `arbor-relationships.base` using the actual `type` alias.
A repeated load preserved all thirteen occupied schema/Base paths.
All **38 protected existing note/schema/Fileclass/configuration files** retained their pre-update hashes, including historical footnotes.
The user subsequently approved editing `classes/clipping.md`. It now has optional MultiFile related_to/Topics and written_by/People, with no defaults or requiredness.
The exact old schema is backed up at `.sandbox/backups/1795987694975-clipping-schema/clipping.md`; the schema body and origin declaration were preserved.
Only that schema changed during setup. Fileclass recognises both bindings, and the existing article's captured-owner editor visibly offers **Related to** and **Written by** without changing the captured note.
Evidence: `clipping-relationships-enabled.json` and `clipping-relationships-ui-ready.json` under the native-reading evidence directory.

Follow-up runtime commits `8e25a50` and `405be42` fix detached section attachment and pending views during unchanged index inspection.
The automated suite now passes **341 tests**. Both fixes are installed and reloaded from main-worktree `dev`.
The full unattended native smoke was attempted but still fails on reading-control timing in the synthetic scenario. Direct inspection of the current article editor passed; this is not a claim of a reliable full native pass.

Local evidence: `.sandbox/evidence/native-reading/clipping-centred-installed.{json,png}` and `clipping-centred-deployment.json`.
This proves installation, reload, command removal, alias-aware Base creation, approved schema setup and visible editor choices, not a reliable complete relationship-flow smoke or physical-device behavior.

#### Inline grey relationship pills

Runtime `d032240` replaces the separate label/destination rows with one grey phrase pill per destination, inline beside the purple owner type.
The native reading view was checked with the actual **written by Truth** and **related to Zen** relationships.
Both share their type pill's vertical position, use a neutral grey background distinct from the type colour, and have no standalone label or vertical rule.
All 33 inspected Markdown/Base files retained their hashes; installed artifacts match `dist/`.
Evidence: `.sandbox/evidence/native-reading/inline-grey-relationships.{json,png}`.
The shared reading/CM6 renderer and navigation regressions pass in the **342-test** automated suite.
This focused native check does not replace the still-outstanding reliable full enrichment smoke or physical-device proof.

#### Compact editor and native tag spacing

Runtime `2b94b0c` is installed and loaded, including the separately authored reading-control change `4ad6ef0`.
The installed runtime SHA-256 is `08fe6783ab03978812dae4c09ee87997533ef75802f437c1e53467e1577baa97`; installed artifacts match `dist/`.
The clean main-worktree `npm run check` passed **356 tests**, formatting, typechecking and build.

Focused native desktop checks verify:

- Type search, arrows/Enter for the current type, Tab navigation, and direct opening of both named relationship pickers without a disclaimer or blocker.
- A create-only captured-note fixture autosaved its origin after typing without losing focus. Type selection preserved clipping membership and quotation body.
- Saved relationships render as readable chips with accessible × controls. Confirmed removal changed only the fixture's exact selected link.
- Plain, native-tag and Arbor-decorated three-line paragraphs all measure **72px**, including relationship pills. Previously Arbor measured **73.40625px**.
- Arbor and native tag text both measure **14px**. A long relationship pill wraps inside a 180px paragraph without horizontal overflow.
- All **40 existing Markdown/Base files** retained their hashes; test fixtures were deleted. Fileclass remains 0.2.15.

Evidence is under `.sandbox/evidence/native-reading/`: `compact-editor-before.json`, `compact-editor.{json,png}`, `keyboard-editor-current.{json,png}`, and `inline-pill-spacing{,-before}.json`.
The native write fixture was exercised in a freshly opened and revealed article tab after reload.
These focused checks do not certify reliable refresh of every already-open pane, the full unattended Keep/enrichment smoke, physical devices or arbitrary Base enforcement.

#### Historical typed-note desktop evidence, not current-model proof

The old scenario passed on **Obsidian 1.15.1**, unchanged **Fileclass 0.2.15**, runtime commit `2f81ec9`.
It included the rejected source-footnote model and below-paragraph title/Edit controls, so it does **not** verify this correction.
Its report remains `.sandbox/evidence/native-reading/typed-notes-host.json`, artifact SHA-256 `406ae991b5fe3d49bfed831e8a6af0a0f4ce19f2ecd8589c287533e74dd1a892`.
The earlier command recognised all twelve schemas and preserved occupied paths; it did not prove fresh creation of the nine added schemas or the later relationships/Base.
The native Modal focus-state collision found then remains fixed; its mock regression remains useful, independently of the superseded flow.

## Initial schema-loader evidence and limits

- Clean dependency installation, strict typecheck, and browser bundle passed. Automated suite: **23 passed**, including bundle declarations, create-only loading, occupied files/directories, missing configuration, cancellation, interrupted/uncertain writes, delayed metadata, plugin identity changes, and sandbox containment/update safety.
- Native **Obsidian 1.14.4**, Fileclass **0.2.15 / public API 1.1**: fresh command loading passed; all three lowercase schemas were recognised without restarting Fileclass; sample notes bound through `kind`. Native settings and occupied-path checks passed too.
- Cold launch through the committed launcher and an occupied-only repeat passed on profile-local **Obsidian 1.15.1**. Local reports distinguish these runs: `host-check.json` and `host-check-occupied.json`.
- Repeated loading preserved schema bytes. Sample-note bodies, Fileclass settings, and the enabled-plugin list remained unchanged through the exercised operations.
- Result-dialog cleanup passed on Arbor unload/reload. Desktop and 390px-wide desktop screenshots were inspected; native settings can occupy a separate window.
- No uncaught app exceptions or `console.error` events were observed during the successful checked actions. This is not a claim about all startup history.
- The loader relies on Obsidian's documented `Vault.create` existing-file rejection. The filesystem test adapter uses exclusive `wx`; neither that nor sequential native repetition proves exclusion against external writer/cache races.
- No iPad, iPhone, Android/Boox, physical touch, e-ink refresh, Sync, other-plugin compatibility, or personal-vault behavior is certified.

During harness development, early checks exposed an unfocused `activeDocument`, stale result-dialog matching, a changed native close-control class, and Settings popout/serialization assumptions.
The final checker addresses these rather than counting file creation alone as an end-to-end success.
When the sandbox is already open, use its existing window rather than launching a duplicate: Obsidian may route duplicate invocations through its optional CLI and report that the CLI is disabled. No global CLI setting was changed.
Known generated diagnostic schemas were byte-verified and backed up before explicit fixture resets; the production loading operation has no delete or rollback path.

## Independent review

**Standards:** two actionable issues were found and fixed: filesystem containment for host-check evidence and lifecycle cleanup for result dialogs. The scoped source recheck reported no outstanding findings; the main-agent tests exercised both fixes.

**Spec:** no confirmed violations or unrequested runtime scope were found. The reviewer explicitly retained the external-writer/atomicity limitation described above.
These reviews are distinct from execution evidence and do not certify untested devices.
