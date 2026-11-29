---
created: 2026-11-25
status: research-complete
approval: recommendation-only
scope: Repository-owned synthetic desktop host; no personal vault or physical-device verification
---

# Native reading mode feasibility

## Answer and decision needed

**Prefer Obsidian's existing `MarkdownView` reading mode if page-at-a-time reading can use instant vertical screenfuls. Do not force horizontal book columns into its internal layout.** If horizontal book-style pagination remains mandatory, prefer the dedicated file-view approach instead.

This is a conditional recommendation, not an approved architecture. Screenful steps are a concrete alternative to book columns, **not permission to silently replace preserved pagination**. Wannes must choose the paged interaction before production implementation. Do not implement two Arbor reading engines.

The earlier [view-options research](261125-reader-view-options.md) recommended a dedicated file view from source/API inspection. The subsequent conversation preferred testing native reading mode first. Wannes authorised this throwaway investigation, not a production Reader. This new dated report records that experiment without rewriting the earlier recommendation or converting either into a human decision.

## What ran

The [throwaway prototype](../../experiments/native-reading/README.md) uses the actual native MarkdownView, its postprocessors, and browser geometry. It does not clone the document or substitute another renderer. Production `src/main.ts` is unchanged. [E1][E2][E3]

- Linux desktop Obsidian loaded the sandbox-profile-local `obsidian-1.15.1.asar`; the public exported API version was **1.15.1**. The launcher/user-agent still identified `obsidian/1.14.4`, Electron 43.8.3 and Chrome 150. Keep these separate.
- The inspected and typechecked public declarations were the pinned **`obsidian@1.14.4`** package. Runtime reading behavior was not independently tested on 1.14.4 or the manifest's minimum supported version. [A1]
- All app state, fixtures, compiled proof-plugin artifacts, backups and local evidence remained under `.sandbox/`. No personal vault or mover rules were accessed.
- The article contained 180 labelled paragraphs, formatted text, repeated quotations, a foreign note embed, a callout, a 1,800px local image, 90 long code lines, a wide table, a footnote and a final-paragraph marker. Supporting notes supplied native links and paragraph citations. [E3]
- The final full report began **2026-11-25T14:41:47.178Z**. Its SHA-256 was `c94963ecc7c039b318fab4ca279db7d8db3cab0e52e2e2b689d673f7628e364b`. Local report: `.sandbox/evidence/native-reading/report.json`. Evidence is ignored, not published vault state.

An observation run exiting zero means it completed. It does not mean every candidate passed. [E2]

## Pagination findings

| Candidate | Final observed result | Interpretation |
| --- | --- | --- |
| CSS columns on the public `previewMode.containerEl` | Five of 180 paragraph-start markers reached horizontally; final paragraph not reached. Native paragraph citation still worked. | The documented container surrounds a native vertical scroller. Styling it did not produce whole-article book pages. |
| Columns on internal `.markdown-preview-sizer` | All 180 paragraph-start markers and the final paragraph reached. A native citation from visible passage 150 to passage 73 did **not** reveal 73 within eight seconds. | Visual column coverage is possible, but native navigation no longer agrees with the layout. Coverage does not certify tall images or every glyph. |
| Internal columns with constrained images, code and tables | Only 51 of 180 markers reached in the final run; no final paragraph. A prior run reached 180. Native citation also failed the eight-second visibility check. | Containing oversized blocks did not establish a stable native-layout integration. Do not describe the best preliminary run as a general pass. |
| Native flow with instant screenful steps and 32px overlap | All 180 markers and the final paragraph reached. Next clamped at the end; Previous moved back; the file did not change. | A credible native page-at-a-time option. It is vertical viewport stepping, not reflowed book pagination. |

The column scan recalculates horizontal extent as native sections appear. It tests fully visible text-marker ranges, not just paragraph boxes or DOM presence. Citation trials deliberately start with passage 150 visible and passage 73 absent from view. They then use native `openLinkText`, with no interceptor or corrective Arbor scroll, and wait up to eight seconds for the passage-73 marker. The native-flow control succeeds. These are bounded observations, not proof that every possible CSS strategy must fail. [E1][E2]

The initial native view contained only 15 of the 180 paragraph markers in its DOM. Native section rendering and sizing changed during the column trials. A one-time `scrollWidth` measurement or an attractive first page would have missed the problems. Do not disable native virtualisation or patch its renderer to make this prototype look successful.

In native screenful flow:

- The sampled image slices overlapped and covered its full measured 0–1,800px height. The image was loaded; this was not an image-arrival/reflow test.
- The first and last long-code-line markers became visible.
- The table had a local horizontal scroll extent and could reach its right boundary.
- The native callout and footnote text entered view.
- There were 36 sampled viewports, including repeated end-boundary observations. This is not a durable page count. [E2]

## Resume and selection

A controlled unique plain-text passage in paragraph 73 was restored near 24px from the viewport top. Actual native pane sizes changed from **1,056 × 772**, to **346 × 766**, to **800 × 314**. The passage also returned after switching to the native source editor and back. Source mode used the same leaf and file, and its editor content matched the stored Markdown. [E1][E2]

This proves a useful mechanism, not the production bookmark contract:

- The prototype keeps its quotation anchor in memory. It does not save `bookmark`, `dog_ear`, or position on close/suspension.
- It matches a controlled, unique plain-text source phrase. Generic Markdown normalisation, edits, removed passages and ambiguous anchors remain unimplemented.
- It uses public section contexts to bind rendered matches to the intended source line. Equal visible text elsewhere must not satisfy readiness.
- Interpreting `applyScroll(number)` as a source-line hint is observed host behavior. The declaration promises a numeric position, **not line units**. Preliminary single-shot calls raced native initial restoration. The final prototype uses a bounded public-method feedback loop, followed by DOM-range alignment. A production adapter needs its own supported-version and lifecycle proof. [A1][E1]

For standard DOM Ranges, the formatted quotation produced the expected visible text and current article-section provenance. Its nonempty selection survived the sampled desktop resize. Equal quotations mapped separately to fixture source lines 48 and 334, with the expected distinct block IDs. The embedded-note quotation was identified as foreign and rejected. [E1][E2]

These results are **section provenance**, not a generic exact Markdown character-offset map. The prototype accepts only one current source section and checks active-preview ownership, both endpoints, source identity, and current context text. The observed whole-file context text is verified against preview content before indexing; the public declaration does not guarantee that representation. No clipping, link insertion or other Mark write ran. Generated content, arbitrary multi-section selections and source edits still need a dedicated mapping contract.

## Native integration and extension boundaries

In ordinary native flow, an actual mouse click opened the linked fixture note. Native Back returned to the article passage. A native paragraph citation from passage 150 revealed passage 73. The foreign embed was recognised and rendered. Metadata indexed two witness-to-article references and one target-to-article reference; a native backlinks leaf existed. **Link counts and pane presence do not certify the visible backlinks UI.** [E2]

Public Obsidian APIs used by the proof include preview access, postprocessor registration, current section information, render-child teardown, native file/view operations, numeric preview scroll access and link opening. Standard browser APIs supply ranges, selection, geometry, CSS and scrolling. Neither category promises stable native wrapper structure or complete-document DOM residency. [A1][E1]

The boundaries matter:

- `.markdown-preview-sizer` is an unsupported wrapper dependency, not a public pagination extension point.
- The first-overflowing-element search is a browser-layout heuristic, not an official Obsidian viewport accessor.
- Public scroll signatures do not guarantee bookmark persistence or restoration timing.
- Public postprocessors do not guarantee a whole-document selection freeze, exact source offsets, or touch-selection behavior.
- Plugin-manager access, command-registry inspection, the Back command invocation and CDP are **test-harness controls**, not proposed production reading dependencies. [A1][E1][E2][E4]

Independent source review found provenance and measurement defects in preliminary harness versions. The final version adds current-view ownership, render-child cleanup, source-line-scoped anchor lookup, nonempty selection checks, source-ID duplicate checks, adaptive extent measurement and actual marker-visibility waits. Preliminary screenshot requests also perturbed later viewport observations after timing out. Screenshots now run **after** behavioral checks; their success is not a readiness signal. Final capture recorded no screenshot failures or runtime console errors. [E1][E2][E4]

## Safety, validation and unverified work

The final run left the article bytes unchanged. Hashes also confirmed no change to the enabled-plugin list, installed production Arbor bundle/manifest, Fileclass bundle/settings, or supplied schemas. The proof plugin unloaded, leaving no proof commands or experimental classes. Setup is create-only for fixtures and verifies ownership/containment before writes. [E2][E3][E4]

`npm run check` passed strict production typechecking, all **23 existing tests**, and the production build. The standalone proof plugin also typechecked against the pinned API. Existing tests cover the approved shell/schema slice, not a production Reader.

Still unverified or unimplemented:

- Physical iPad, iPhone and Android Boox; touch selection/copy, hardware keys, safe areas, refresh/ghosting and suspension.
- Generic persisted passage anchors, image-only anchor retention, dog-ear behavior and content-change recovery.
- Exact selection/source mapping and the shared Mark write contract.
- Article-default routing, explicit Markdown-choice lifetime, multiple/deferred/pinned leaves, popouts, rename/move/delete and full keyboard/boundary navigation.
- Representative third-party processors, visible backlink-pane association and asynchronous image/font/processor updates during gestures.

No dedicated native-rendered file-view prototype ran. Its integrations remain a separate cost to prove, not assumed parity.

## Next concrete choice

1. **Native reading mode + instant screenful page controls — recommended.** Keep native flow and compatibility; build one small reading adapter plus the separate position/Mark modules. Approve the change in paged interaction explicitly.
2. **Preserve horizontal book pages.** Use the dedicated file-view direction rather than adopting the experimental internal-wrapper styling. Prove native-renderer navigation, embeds, backlinks and selection there before implementation.

This investigation authorises neither choice and does not relax the preserved requirements by itself.

## Primary sources

[A1]: https://cdn.jsdelivr.net/npm/obsidian@1.14.4/obsidian.d.ts "Pinned official API: Markdown postprocessing 5852–5914; preview 5962–6013; section information 6086–6103; MarkdownView 6141–6214; View state/ephemeral state 10531–10569; workspace/leaf operations 10851–11308"
[E1]: ../../experiments/native-reading/main.ts "Throwaway native plugin, scoped provenance and layout observations"
[E2]: ../../experiments/native-reading/run.mjs "Executed observation scenarios, bounded waits and cleanup/hash evidence"
[E3]: ../../experiments/native-reading/setup.mjs "Synthetic fixture definitions and separate proof-plugin build"
[E4]: ../../experiments/native-reading/host.mjs "Owned-sandbox guard, loopback CDP transport and local evidence capture"
