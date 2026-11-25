# Native reading feasibility — THROWAWAY

**Question:** Can Arbor enhance Obsidian's native `MarkdownView` reading mode without losing pagination, passage resume, selection provenance, or normal file navigation?

This is a native-host experiment, not a UI design mockup or a production Reader. It uses the actual Obsidian view, not an HTML imitation or a second rendering engine. Nothing here is imported by `src/main.ts`.

## Run

Use the repository-owned sandbox, never a personal vault. From this branch:

```sh
npm run sandbox:setup
npm run sandbox:open -- --debug
```

Once the isolated Obsidian window is open, run in another terminal:

```sh
npm run proof:native-reading
```

The last command builds a separate proof plugin, creates synthetic Markdown fixtures, and exercises the running sandbox through its loopback debugger. It refuses a different vault. Setup verifies the sandbox ownership marker and checks containment before writes. Existing fixture content must match exactly; it never replaces edited notes.

The separate plugin is loaded only for the run. It is not added to the enabled-plugin list. The runner unloads it and removes its commands and experimental classes at the end. Only synthetic vault/profile/workspace state and local evidence persist under `.sandbox/`. Reading anchors remain in memory; no bookmark or quotation is saved.

For a focused rerun, use `-- --only=anchor-reflow-and-mode-switch` or another case name from `run.mjs`. A focused run replaces `report.json`; preserve a full report before doing that.

## What the variants test

| Variant | Technique | Boundary |
| --- | --- | --- |
| Public-container columns | CSS columns on `previewMode.containerEl` | Public Obsidian element plus browser CSS; does not assume a whole-document child. |
| Internal-wrapper columns | CSS columns on `.markdown-preview-sizer` | Explicit, unsupported dependency on the native wrapper. No native function is patched. |
| Constrained internal columns | Same wrapper; constrain images, code, and tables | Fairer book-page candidate with contained wide/tall content. Still unsupported wrapper coupling. |
| Native screenfuls | Instant vertical scroll steps with 32px overlap | Browser geometry locates the scroll viewport heuristically. This is **not horizontal book pagination**. |

The column scan updates its extent while native sections render. Coverage counts fully visible paragraph-start markers, not just DOM text or intersecting paragraph boxes. It also checks the final paragraph. This does not certify every glyph or arbitrary document structure.

Each column citation trial first moves to passage 150. It then calls native `openLinkText` for passage 73 and waits up to eight seconds for the actual marker to enter view. It does not intercept links or repair native navigation. Native flow provides the corresponding control.

## Other observations

- A controlled unique plain-text anchor is found in source, brought into rendered output, and aligned using a DOM Range. Wide, narrow, and landscape desktop geometry are recorded. The runner waits for the native pane to resize, not just the emulated browser dimensions.
- Passing a source-line number to `applyScroll` is observed behavior, **not a documented unit guarantee**. A bounded feedback loop handles initial native position restoration. This is not a generic Markdown bookmark implementation.
- Standard DOM selections test formatted quotation text, two equal quotations in different source paragraphs, and rejection of a foreign embedded-note quotation. Postprocessor contexts establish current section provenance. They do not supply a generic Markdown character-offset map or authorize a Mark write.
- Native link clicks, Back, paragraph citations, source-mode escape, metadata link counts, and an existing backlinks leaf are inspected. Metadata counts and pane presence do not prove the visible backlinks UI.
- The source note, enabled-plugin list, installed Arbor artifacts, Fileclass code/settings, and supplied schemas are hashed before and after.
- The report records sampled failures and limitations as well as successes. Process exit zero means the observation run completed, **not that every architecture candidate passed**.

## Evidence and limits

Local output: `.sandbox/evidence/native-reading/report.json` and bounded screenshots. Evidence is ignored and not published with the branch.

See [the dated findings](../../docs/research/261125-native-reading-feasibility.md) for the verdict, observed host version, source references, and remaining decisions.

This is Linux desktop evidence. Narrow desktop geometry is not iOS, Android, touch selection, suspension, or physical Boox evidence. The experiment does not implement article routing, persistent reading position, dog-ears, Mark writes, source linking, feed/state navigation, or production controls. It never opens a personal vault, changes mover rules, or selects the production architecture.
