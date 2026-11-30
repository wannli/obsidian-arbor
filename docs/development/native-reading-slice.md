---
created: 2026-11-28
status: desktop-native-proof-in-integration-sandbox
---

# Native reading slice: current verification

This slice uses Obsidian's own Markdown reading mode for Fileclass-confirmed articles. Previous/Next screenful buttons are always available on those article panes. A separate command opens the same note in Markdown source mode. It does not implement durable position, dog-ear handoff, queue navigation, or Mark.

`npm run check` passed typechecking, 31 automated tests and a browser-targeted bundle in the independent reading worktree. The tests cover Fileclass membership and screenful clamping, not host view lifecycle or device input.

A separate repository-owned synthetic vault on bwd loaded Fileclass 0.2.15 and Arbor in an isolated Obsidian 1.14.4 process. A second cold launch used the sandbox profile's Obsidian 1.15.1 update. Fileclass recognised `Example article.md` as an article through its public API. Opening it showed `MarkdownView` in preview mode with Arbor's three native pane actions. The sandbox vault path was checked before any UI action. No personal vault was accessed. The isolated app was closed after the check.

**Paging was not verified in that host run.** The native preview DOM remained empty even with 166 bytes of example source on both app versions. It remained empty after disabling Arbor and switching to preview through the host view state on both versions. A long synthetic article likewise had no rendered preview content, so there was no scrollable viewport on which to test the buttons. This is an environment/host observation, not proof that paging works or that Arbor caused the blank preview. Investigate native preview rendering in that sandbox before treating the slice as ready for installation.

## Integrated mbp sandbox follow-up

The single integrated sandbox at `~/worktrees/obsidian-arbor/integration-sandbox/.sandbox/vault` rendered native preview content in Obsidian 1.15.1. A fresh synthetic article sometimes stayed in source mode even though Fileclass recognised it. Instrumentation showed Arbor requested preview before Obsidian's outer `openFile` transition settled; the native request returned with the view still in source mode. Arbor had already recorded the file as handled, so subsequent events could not restore reading mode. The integration fix records the file only after preview is observed and retries a bounded number of times while the same file and leaf remain active.

`node scripts/check-reading-host.mjs` checks the repository-owned vault identity before acting. It creates a temporary article, opens it in a new tab, waits for rendered native preview, clicks the always-visible Next and Previous controls 35 times each, checks movement before boundaries, and removes its file and tab. It ran successfully four consecutive times after the fix. The preceding diagnostic version failed repeatedly before the fix with the newly opened article stranded in source mode; a fresh manual route then entered preview. The test does not access a personal vault or promise physical-device behavior.

No iPad, iPhone or Boox device behavior has been tested. The separate throwaway native-reading prototype used a different sandbox and established only the feasibility of vertical screenful stepping in that environment.

## Position and dog-ear branch: synthetic proof only

`feat/reading-position` adds native-preview bookmark capture/restore, safe pointer handoff, a return command, and a vault-aware URI.
The [reading contract](../../specs/features/reading.md#reading-position-and-dog-ear-contract) defines behavior and limits.

Automated tests cover:

- Text spanning inline formatting, block separation, and exclusion of properties, embeds, and hidden content.
- First-match restore, missing anchors, image-only viewports, selection guards, and explicit citation reveals.
- Debounced capture, navigation/source escape, hidden-page flushing, disposal, and stale asynchronous opens.
- Verified destination-first handoff, failed cleanup, multiple pointers, and newest-Inbox fallback.
- Atomic byte conflicts, dirty buffers, file replacement, reclassification, dependency changes, and aborted writes.
- Preservation of Markdown body bytes, unrelated YAML values, reading state, and extraction state.

These are synthetic DOM and mocked-vault checks, not native Obsidian evidence.
This branch has not rebuilt or installed the canonical sandbox. Sandbox commands require integration into `dev` in the main worktree.

After integration, verify in the canonical synthetic vault:

1. Scroll a long article, close it immediately, reopen it, and verify the saved quotation and restored passage.
2. Repeat after plugin reload and a cold application restart.
3. Open a second article and verify the new pointer before the previous pointer disappears.
4. Use **Return to dog-ear** and its vault-aware URI. Test zero, one, and multiple pointers.
5. Open a native block citation and confirm it takes precedence over the bookmark.
6. Keep a divergent source buffer open in another pane; confirm Arbor preserves it and reports a blocked write.
7. Rename the article, remove the anchor text, and test late images/reflow without claiming exact pixel restoration.
8. Repeat relevant input and lifecycle checks on physical iPad, iPhone, and Boox before claiming device support.
