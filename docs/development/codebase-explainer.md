---
title: Arbor — a reading workflow over Markdown
chrome: title
view: full
---

[Markdown files hold the articles and workflow state](#vault). [Fileclass owns membership](#types); Arbor supplies reading, capture, marking and explicit import actions.

```figure
id: architecture
layout: hub
nodes:
  vault:
    label: Markdown files
    at: [1, 1]
    kind: store
    focal: true
    about: "Store article text and YAML properties in the vault. Reading state and extraction status are independent; folders do not determine membership."
  reader:
    label: Native reading
    at: [0, 0]
    about: "reading/router.ts respects source-mode choices and focused editors. Native controls step through the existing Markdown view; Arbor does not replace the document."
  positions:
    label: Resume reading
    at: [1, 0]
    about: "reading/position-session.ts captures visible-text bookmarks. Return to dog-ear chooses the return article, reports ambiguous pointers and otherwise falls back to Inbox."
  queues:
    label: Reading queues
    at: [2, 0]
    about: "states/ owns Stream, Inbox, Later and Done transitions. A queue presents one reading state; moving between queues does not move files."
  types:
    label: Fileclass
    at: [0, 1]
    kind: external
    about: "platform/fileclass.ts owns typed v1 access, pinned sessions and recognition waits. Malformed membership is unknown; routing leaves native Markdown alone."
  capture:
    label: URL capture
    at: [2, 1]
    about: "capture/ saves a deduplicated pending Inbox note locally. Online saving and opening can then attempt extraction; existing writing is never replaced."
  schemas:
    label: Schema loader
    at: [0, 2]
    about: "schemas/ creates supplied article, feed and clipping definitions only at unoccupied paths. It verifies recognition without changing Fileclass settings."
  marking:
    label: Keep clipping
    at: [1, 2]
    about: "marking/ captures supported continuous prose passages as independent notes with native provenance. Saved clippings derive read-only source highlights."
  feeds:
    label: Feed import
    at: [2, 2]
    about: "feeds/ saves subscriptions offline and imports RSS/Atom on explicit refresh. Imported safe feed text enters Stream; refresh does not replace existing writing."
edges:
  - vault -> reader
  - vault -> positions
  - vault -> queues
  - types -> vault
  - capture -> vault
  - schemas -> vault
  - vault -> marking
  - feeds -> vault
notes:
  - on: vault
    text: "The reading field selects a queue; extraction records a separate outcome."
  - on: marking
    text: "Highlights are derived from saved quotations, not a second annotation database."
caveat: "This is a responsibility map, not every call; Fileclass validates feature membership and metadata writes."
```

## Save, extract and confirm

[Capture establishes a local note before retrieval](#pending). [Completion requires verified body persistence](#complete), not merely a successful network response.

```figure
id: persistence
layout: flow
grid: [3, 2]
nodes:
  pending:
    label: Pending note
    at: [0, 0]
    about: "Save URL to Inbox ignores fragments for article identity but retains meaningful query strings. Existing matches are reused; ambiguous matches block creation."
  retrieve:
    label: Retrieve HTML
    at: [1, 0]
    about: "Automatic or explicit extraction requires an empty pending Fileclass article. Offline retrieval leaves it pending; unrelated writing blocks extraction."
  convert:
    label: Safe Markdown
    at: [2, 0]
    about: "Defuddle and DOMPurify process bounded inert HTML. Restricted pages and active plugin syntax are rejected; content links retain useful URL fragments."
  body:
    label: Guarded body save
    at: [2, 1]
    about: "platform/note/guarded-store.ts compares exact bytes inside vault.process. It checks file identity, confirms readback and applies the caller's explicit editor policy."
  complete:
    label: Mark complete
    at: [1, 1]
    focal: true
    about: "The extraction coordinator advances status only after verifying the saved body. A separate conditional write and readback confirm completion."
  outcomes:
    label: Other outcomes
    at: [0, 1]
    about: "Conflict preserves changed writing. Failed means failure status was confirmed; uncertain means persistence is not confirmed and writes are never blindly repeated."
edges:
  - pending -> retrieve
  - retrieve -> convert
  - convert -> body
  - body -> complete
  - complete -> outcomes
notes:
  - on: complete
    text: "A saved body is verified before its completion status advances."
caveat: "Other outcomes can occur at each step; the final node summarizes them rather than adding a mandatory write."
```

The older explicit-filename Create and extract command is removed. Use Save URL to Inbox and Extract current article. This workflow does not replace existing article bodies or retry failed extractions.

## Modules and verification

[Shared infrastructure hides repeated integration knowledge](#shared). [Node tests and native-host checks prove different things](#verification).

```compare
id: engineering
items:
  - id: shared
    label: Source structure
    focal: true
    about: "main.ts composes feature registrations and cross-feature actions. platform/ never imports features; pure cores remain free of Obsidian runtime imports."
    points:
      - Feature folders own policy
      - Fileclass owns type authority
      - Shared note I/O preserves safety
      - Sessions own lifecycle state
      - src/README.md maps the modules
  - id: verification
    label: Development evidence
    about: "Node tests cover pure rules, host adapters, DOM behaviour and races. Real Obsidian checks use only the owned synthetic vault after integration into dev."
    points:
      - Formatting and type checks
      - Node and architecture tests
      - Plugin build in dist
      - Main-worktree sandbox on dev
      - Relevant native-host checks
caveat: "Source refactors and DOM tests do not establish real Obsidian pop-out, theme or device behaviour."
```

Build artifacts include `main.js`, `manifest.json` and `styles.css`. Obsidian owns preview stylesheet loading; editor rules remain scoped through CodeMirror. The plugin does not inject preview styles into each document.

Host scripts share CDP access through `scripts/support/host.mjs`. They verify sandbox ownership and the connected vault before operating. They inspect the narrow `plugin.testing` seam rather than mutable private feature fields.

The finished native-reading prototype is removed from the working tree. Its research notes and Git history retain the feasibility findings.

See [the source map](../../src/README.md), [sandbox guide](sandbox.md), and [implementation record](codebase-improvements.md) for contracts and verification limits.
