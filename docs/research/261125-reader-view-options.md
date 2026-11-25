---
created: 2026-11-25
status: research-complete
approval: recommendation-only
scope: Source and public API investigation; no native-host or physical-device verification
---

# Reader view architecture options

## Recommendation

**Build Reader as a dedicated file-view type in the existing Obsidian `WorkspaceLeaf`, with Obsidian's Markdown renderer inside an Arbor-owned reading surface. Do not build the main Reader by reshaping MarkdownView preview or Live Preview.** This is a recommendation, not an approved architecture or permission to implement.

Use the `FileView` family rather than another combined list/article `ItemView`. More precisely, prefer `EditableFileView`: the official API recommends it for views displaying files, and its editable title supports renaming even when content is read-only. Keep the reading body non-editable; Open as Markdown hands the same file to the native editor. [A1]

A **dedicated view type does not mean a separate pane, tab, window, app, or copied document**. `leaf.setViewState(...)` changes the view in that leaf. Creating a split/window is a separate workspace operation. Honour the leaf Obsidian selected for a normal link or modifier-click; do not redirect everything into a singleton Reader pane. [A2] This fits Arbor's same-file, default-for-article, explicit-for-other-notes direction. [P1][P2]

This choice gives the preserved pagination, selection freeze, text-anchor resume, and boundary-navigation rules one controlled surface. Its main costs are opening/routing integration and compatibility with native file affordances. **Native Markdown rendering reduces those costs; it does not eliminate them.** Prove those integrations before treating the architecture as production-ready.

## Evidence and limits

- Read Arbor's [reading spec][P1], [vision][P2], [preservation audit][P3], and [opening seam][P4]. The reading/navigation requirements are inputs, not discoveries or newly approved choices.
- Inspected original Reader routing, Markdown escape, rendering, surface, keyboard logic, CSS, and relevant test assertions. Source citations below use the audit's pinned baseline `c88b81cd7bb340f2c9e13d79175e14bdda937257`; this investigation did not independently repeat the audit's whole-tree byte comparison. [R1][R2][R3][R4][R5][R6][R7][R8]
- Inspected the official `obsidian` **1.14.4** declarations at `/home/whl/code/obsidian-reader/node_modules/obsidian/obsidian.d.ts`. These establish public API signatures and documented semantics, not the installed app version or behavior on any device. [A0]
- No tests ran. No Obsidian session, personal vault, configuration, physical device, or third-party plugin runtime was inspected. No broad search, subagents, implementation, or commits were used. Only this research file was written.

## What the public API establishes

| API fact | Architectural consequence |
| --- | --- |
| `registerView(type, factory)` registers a view; `FileView` exposes `file`, file load/unload/rename hooks, state, and extension acceptance. | A file-aware Reader is a supported view shape. Extension acceptance alone is not an automatic per-note default-view router. [A1][A3] |
| `WorkspaceLeaf.setViewState` selects a view type in that leaf. `ViewState.state` is serialized to workspace layout; `ViewStateResult.history` marks navigation-history changes. | Keep file identity in normal view state. Treat position-only/presentation updates separately from navigation. History correctness still needs native tests. [A2][A4] |
| `registerExtensions(extensions, viewType)` accepts extensions, not a file/class predicate. `OpenViewState` has no public `viewType` selector; `setViewState` does. | **There is no documented public automatic `.md`-extension reassignment API scoped to Fileclass articles in the inspected declarations.** Do not treat registering `md` as a supported selective override of Markdown's built-in handling. [A2][A3] |
| Workspace emits `file-open`, `active-leaf-change`, and `layout-change`. Background leaves can be deferred and expose `loadIfDeferred()`. | Event-driven conversion is possible, but it is a later transition, not a guaranteed pre-open hook. Do not assume every leaf already holds its declared view instance. [A2][A5] |
| `MarkdownView` has native editor/preview subviews; its public mode union is `source` or `preview`. | Live Preview is not a third pluggable Reader mode. There is no public API here to install an arbitrary third Markdown subview. [A6] |
| Markdown post-processors change rendered reading-mode output. Editor extensions are registered separately. | A preview enhancement does not automatically become a Live Preview enhancement. Supporting both adds separate integration/lifecycle work. [A3][A7] |
| `MarkdownRenderer.render(app, markdown, el, sourcePath, component)` is public. The path resolves relative internal links; the component owns rendered child lifecycles. | A custom view can reuse native Markdown rendering without pretending to be a MarkdownView. This is not a promise of complete MarkdownView behavior. [A8] |

The API's absence of a selective reassignment hook is a bounded finding about the inspected public surface, not proof that no private interception exists. Avoid private monkey patches or a global `md` override as the foundation.

## Comparison

| Concern | Dedicated file view + native renderer | MarkdownView reading-mode enhancement | MarkdownView Live Preview enhancement |
| --- | --- | --- | --- |
| Quiet reading without accidental editing | Own non-editable surface and focused controls. | Already non-editing; strongest low-cost alternative. | Editor remains involved; preventing editing/focus risks fighting its purpose. |
| Same file, native leaf navigation | Explicit file association and same-leaf switching; integration must be verified. | Already native MarkdownView. | Already native MarkdownView. |
| Scroll and text-anchor resume | Own geometry and anchor capture/restore. | Public preview scroll methods exist, but anchor/reflow policies need extra work. | Must reconcile editor positions, selection, viewport, and reading anchors. |
| Whole-article pagination | Own column flow, endpoint measurement, and control clearance. | No public pagination extension point; repurposing host preview structure is fragile. | No public whole-document column-pagination API; styling editor DOM is not equivalent. |
| Selection across updates | Can defer Arbor-owned rerender/reflow while a native range or gesture is active. | Host owns section replacement; post-processors cannot guarantee an article-wide freeze. | Editor owns selection and transactions; additional reading shortcuts and gestures can conflict. |
| Links, embeds, backlinks, native commands | Reuse native renderer; file-view identity helps, but parity is not guaranteed. | Best starting point for native compatibility. | Best starting point for editing integration, with preview-specific differences still possible. |
| Default article opening | Needs bounded host-event routing plus explicit-override policy. | No view-type replacement, though selecting preview/default behavior still needs policy. | No replacement, but does not deliver a dedicated non-editing reading surface. |
| Maintenance | Own a small reading surface and host adapter, not a Markdown parser/editor. | Small if limited to decorations; large if it tries to own host layout/lifecycle. | Adds CodeMirror integration and editor behavior to reading work. |

These are design judgments from the requirements and public extension boundaries, not measured performance rankings. If the scope were only typography, link decorations, and a Mark button, **native reading-mode enhancement would be preferable**. Arbor also preserves controlled pagination and navigation, so that narrower approach is not enough. [P1][P3][A6][A7][A8]

## Important compatibility caveat: rendering is not view parity

**Do not promise that a custom FileView automatically retains all embeds, backlinks, paragraph reveals, hover previews, commands, or other plugins' behavior.** The public API supplies file identity and Markdown rendering, not a blanket compatibility contract. A plugin that specifically requests `MarkdownView`, its `editor`, or its preview container may not recognise Reader. [A1][A6][A8]

Keep these distinctions explicit:

1. **An embed inside Reader:** native rendering with the actual note path is the appropriate starting point for relative links and rendered Markdown. Test local images, note/block/heading embeds, callouts, footnotes, code blocks, and representative plugin processors. Do not claim every embed works from the renderer signature alone. [A8]
2. **The Reader note embedded elsewhere:** its ordinary Markdown remains the source. Do not convert embedded fragments or hover content into Reader just because their source is an article. Scope automatic routing to an eligible file leaf, not every postprocessor invocation. [P1][A3]
3. **Backlinks:** the source remains the same indexed file, but backlinks-pane association, inline backlinks display, outgoing links, and clicks into headings/blocks are distinct integration checks. FileView inheritance alone does not certify them.
4. **Link following:** preserve native new-tab/split/background intent and explicit source-citation targets. Ordinary entry resumes a bookmark; an explicit paragraph citation takes precedence. The old Reader already needed a routing adapter and dedicated tests for this distinction. [R1][R7]
5. **Native escape:** Open as Markdown must remain visible and effective if rendering or a compatibility feature fails. No type, reading state, body rewrite, relocation, or copy is required to switch views. [P1][R1]

If critical embed/backlink integration cannot be made reliable through public APIs, prefer native Markdown preview for that workflow and make the limitation explicit. Do not silently drop it or build a shadow backlinks system. Any proposal to relax preserved pagination in favour of universal MarkdownView compatibility needs a separate human decision.

## Native render lifecycle, not just a render call

The old Reader's surface owns its document DOM, but `render.ts` uses its own Markdown parser and sanitized fragment replacement. It is **not evidence that the native renderer already works with Reader's pagination or source-selection mapping**. Treat that combination as new work, while retaining outcome fixtures rather than porting old renderer assumptions. [R2][R3]

Recommended lifecycle obligations, not implemented contracts:

- Keep a view-level component, plus a disposable child component for each rendered body. Pass the true file path and that body component to `MarkdownRenderer.render`. Unload the old body component when replacing it, and all children when closing. Do not accumulate processor children across rerenders. [A8][A9]
- Await rendering, reject late results after navigation/close, and never mount one file's result into another file's surface. A resolved render promise is not proof that images, fonts, embeds, or asynchronous processors have finished changing geometry.
- Capture the current text anchor before layout changes. Restore after usable geometry exists; remeasure on pane resize, orientation/font/image changes and subsequent rendered-content changes. Preserve the last text anchor through image-only viewports; page numbers are not durable positions. [P3 R1/R3/R4][R3][R5]
- Freeze Arbor-controlled body replacement and reflow during pointer gestures and noncollapsed selection. That cannot by itself freeze mutations made by native renderer children or other plugins; test those and suspend/recover conservatively. Never save a stale selection as a quotation. [R3][R5][A8]
- Use source-aware mapping for shared Mark actions. Native DOM, nested embeds, generated controls, and duplicate text invalidate assumptions from the old renderer's text map. Exclude foreign/generated content or decline uncertain selections rather than guessing source ranges. [R2][R5]
- Flush position on ordinary navigation/close and visibility changes; stop stale asynchronous work on unload. Do not promise a final save after abrupt process death or mobile suspension. The old implementation explicitly distinguishes orderly draining from abrupt unload. [R1][R6]

Native processors are not an untrusted-content sandbox. Preserve extraction sanitization before saving imported Markdown; inspect renderer/plugin execution implications separately. Switching renderers must not silently weaken the audited imported-content policy. [P3 X4]

## Opening contract to prove first

Recommend a thin routing adapter, separate from rendering, Fileclass membership, marking, and reading-state management:

- Arbor entry points select Reader directly in the intended leaf. For ordinary host opens, observe public workspace events, then convert only a current, eligible article file view. Resolve membership through Fileclass, not the legacy Reader `type` check. [P2][A2][A5]
- Never replace a dirty, loading, selected, or otherwise uncertain native editor. Recheck file identity, leaf/view ownership, classification, and navigation intent after asynchronous work. Leave Markdown intact on uncertainty; do not steal focus from a background leaf. Reader's existing routing demonstrates these hazards, not proof that its controller should be copied. [R1][R6][R7]
- Recommend a leaf-and-file-scoped explicit Markdown override, retained through metadata/layout events and cleared when that leaf leaves the file. Opening another article should still default to Reader. This lifetime is a proposal; the spec leaves its exact contract open. [P4][R6]
- Prove restore, back/forward, pinned leaves, linked leaves, rename/move/delete, repeated metadata events, background/deferred leaves, and plugin disable/re-enable. Do not assume that setting a view type alone solves history or crash recovery. [A1][A2][A4]

A possible brief native-preview-to-Reader transition is a caveat of event routing. No inspected public API guarantees flicker-free article-default reassignment. Validate perceived behavior before committing to its UX.

## Device recommendations — not verified device behavior

No row below is a report of physical-device success. The old tests simulate DOM geometry and platform flags; they do not certify desktop Obsidian, iOS selection, Android WebView, or e-ink refresh. [P3][R5][R6][R7][R8]

| Target | Recommended interaction and presentation | Required native/device proof |
| --- | --- | --- |
| Desktop | Same-leaf Reader, flow or paged preference; scoped reading shortcuts; retain mouse selection, copy, native link modifiers and keyboard focus. Do not intercept typing, IME, menus, dialogs, modifiers, selections, or held boundary keys. | Multiple panes and popouts; actual renderer reflow; selection/copy and Mark mapping; shortcuts only in the owning Reader; one fresh boundary press causes at most one article transition. |
| iPad | Same view type in the mobile workspace; layout by actual leaf width, including split-screen. Reachable ≥44 CSS-pixel page controls; no reading-body tap should summon a keyboard. Keep long-press text selection native; do not reserve the whole page for tap-to-turn. | Portrait/landscape, split-screen resize, touch cancellation, selection handles/callout, embedded content, safe areas, suspension/resume, and optional hardware keyboard. Old tests explicitly suppress some mobile letter shortcuts; hardware-keyboard support must be tested and specified, not inferred. [R4][R8] |
| iPhone | Same architecture, one-column content and restrained controls at narrow widths. Prefer ordinary flow initially, with explicit device-local pagination choice. Keep page buttons distinct from next-article actions. | Small viewport plus browser/app chrome, text enlargement, rotation, long press/selection/copy, control clearance, wide tables/code/images, and return to the same passage after resume. |
| Android Boox | Same mobile-capable view; recommend a device-local e-ink/paged preference, instant page movement, static high-contrast controls, and fewer unnecessary DOM/layout changes. Retain flow as an alternative. Do not animate page turns or conflate paging with article advancement. | Exact model/firmware/Obsidian version and Boox app refresh settings; ghosting, latency, clipped last columns, image pages, long-press selection, touch and any hardware page keys. Establish whether keys arrive as keyboard events before assigning behavior. |

Arbor should own content layout, not promise control over the e-ink panel. **No inspected public Obsidian API provides Boox refresh-mode selection or forced full-panel refresh.** Instant DOM page changes are not a hardware refresh command. Leave Boox refresh tuning to device/app settings unless a separately researched supported integration exists. No refresh-setting changes are authorised here.

Reading anchors belong to the note's preserved position contract; flow/paged/e-ink presentation belongs to the device. Do not sync page numbers or a Boox presentation preference as universal reading position. Reader already distinguishes a text bookmark from local image-only geometry and stores its e-ink/paged preference locally. [P1][P3 R1/R3/R4][R3][R4]

## Decision boundary and next evidence

The strong recommendation is **dedicated file view + native renderer + existing leaf**, with native MarkdownView retained as the editor and compatibility escape. Do not implement two primary reading engines, one per device.

Before implementation approval, present this tradeoff: stronger control over the preserved reading surface in exchange for explicit native opening and compatibility proof. The highest-risk proof is a synthetic-vault native-host slice covering same-leaf routing/escape, paragraph citations, embeds/backlinks, and native-render pagination with selection. Follow with desktop, iPad, iPhone, and the actual Boox checks above. A build, passing mocks, or a browser screenshot cannot substitute for those results. This research records no approval, ticket resolution, runtime success, or permission to access the personal vault.

## Primary sources

Project requirements and inspected audit:

[P1]: ../../specs/features/reading.md
[P2]: ../../specs/vision.md
[P3]: 261124-reader-preservation-audit.md
[P4]: ../planning/open-seams.md#opening-and-navigation-integration

Official API source: Obsidian's published package **`obsidian@1.14.4`**; [official repository](https://github.com/obsidianmd/obsidian-api). Citation-portability revision: `npm view obsidian@1.14.4 gitHead` returned `1087bb073fa88bfad5fba88d9f500072827abecb`, but fetching `https://raw.githubusercontent.com/obsidianmd/obsidian-api/1087bb073fa88bfad5fba88d9f500072827abecb/obsidian.d.ts` returned HTTP 404. Therefore these citations use a version-pinned CDN copy of the primary published package, not an unverified GitHub commit URL. The CDN declaration file was retrieved and matched the inspected local declaration file byte-for-byte (306,436 bytes). This revision changes citation portability, not the recommendation.

The CDN serves raw text without GitHub line navigation. Line ranges below are source locators, not claimed working URL fragments:

- A1: `FileView`, lines 4660–4740; `EditableFileView`, lines 3638–3645 (editable title with potentially read-only content).
- A2: `WorkspaceLeaf`, lines 11200–11308; `OpenViewState`, lines 6916–6940 (no view-type selector).
- A3: view, extension, and postprocessor registration, lines 7207–7257.
- A4: view state and navigation-history result, lines 10611–10652.
- A5: workspace events, lines 11028–11048.
- A6: Markdown preview/view/modes, lines 5962–6221.
- A7: editor-extension registration, lines 7283–7299.
- A8: Markdown postprocessing/render-child/renderer lifecycle, lines 5880–6092.
- A9: component lifecycle and event registration, lines 2970–3068.

[A0]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/package.json
[A1]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "FileView: lines 4660–4740; EditableFileView: lines 3638–3645"
[A2]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "WorkspaceLeaf: lines 11200–11308; OpenViewState: lines 6916–6940"
[A3]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "Registration: lines 7207–7257"
[A4]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "View state: lines 10611–10652"
[A5]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "Workspace events: lines 11028–11048"
[A6]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "Markdown views: lines 5962–6221"
[A7]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "Editor extensions: lines 7283–7299"
[A8]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "Markdown rendering lifecycle: lines 5880–6092"
[A9]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "Component lifecycle: lines 2970–3068"

Original Reader implementation and test assertions, pinned to the preservation audit baseline:

[R1]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/src/main.ts#L683-L787
[R2]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/src/reader/render.ts
[R3]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/src/reader/surface.ts
[R4]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/src/main.ts#L129-L136
[R5]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/tests/surface.test.ts#L410-L778
[R6]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/tests/view-lifecycle.test.ts
[R7]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/tests/article-routing.test.ts#L288-L565
[R8]: https://github.com/wannli/obsidian-reader/blob/c88b81cd7bb340f2c9e13d79175e14bdda937257/tests/reader-keyboard-view.test.ts

Additional implementation anchors: Reader's combined `ItemView` is `src/reader/view.ts:119`; keyboard guards start at `:3985`; Markdown escape and abrupt-unload limits are `src/main.ts:1189–1264`; 44px controls and paged wide-content rules are in `src/reader/styles.css`. These are source facts, not native-device measurements.
