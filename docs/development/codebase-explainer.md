---
title: Arbor — a reading workflow over Markdown
chrome: title
view: full
---

[Markdown files hold the articles and their workflow state](#vault). [Fileclass owns note types](#types); Arbor adds explicit reading, capture, and import actions.

```figure
id: architecture
layout: hub
nodes:
  vault:
    label: Markdown files
    at: [1, 1]
    kind: store
    focal: true
    about: "Store article text and YAML properties in the vault. The reading and extraction fields are independent; folders do not determine note types."
  reader:
    label: Native reading
    at: [0, 0]
    about: "Uses Obsidian's Markdown view with previous and next screenful actions. src/reading/native-view.ts and screenful.ts support preview and source modes."
  queues:
    label: Reading queues
    at: [2, 0]
    about: "Lists Stream, Inbox, Later, and Done from the reading field. src/reading-state.ts defines rules; state-host.ts validates writes; queue-view.ts presents them."
  types:
    label: Fileclass
    at: [0, 1]
    kind: external
    about: "Determines article membership and validates reading-state writes through its public API. Arbor respects its configured binding alias rather than assuming a fixed YAML key."
  capture:
    label: URL capture
    at: [2, 1]
    about: "Saves URLs without fetching, or explicitly creates and extracts a new article. These are separate commands with different duplicate-handling rules."
  schemas:
    label: Schema loader
    at: [0, 2]
    about: "Creates article, feed, and clipping definitions only at unoccupied paths. src/schema-loading.ts verifies recognition; schema-bundle.ts embeds the files from schemas/."
  feeds:
    label: Feed import
    at: [2, 2]
    about: "Imports RSS and Atom entries on explicit refresh. src/feeds.ts parses and sanitizes; feed-host.ts creates subscriptions and Stream articles without replacing existing writing."
edges:
  - vault -> reader
  - vault -> queues
  - types -> vault
  - capture -> vault
  - schemas -> vault
  - feeds -> vault
notes:
  - on: vault
    text: "The reading field selects a queue; extraction records a separate save outcome."
  - on: types
    text: "Fileclass supplies membership. An article needs neither a URL nor a reading state."
caveat: "This is a responsibility map, not every call; queue state writes pass through Fileclass."
story:
  - {sel: vault, note: "Start with ordinary notes, not a separate article database."}
  - {sel: types, note: "Ask Fileclass what a note is. Never infer its type from its folder."}
  - {sel: reader, cmp: queues, note: "Reading a note and moving its queue state are separate actions."}
  - {sel: capture, cmp: feeds, note: "Manual captures enter Inbox; feed imports enter Stream."}
```

```steps
for: architecture
```

## Startup and reading

[The plugin shell connects commands and host events](#shell). [Native reading keeps Obsidian's document and editor](#native).

```figure
id: runtime
layout: flow
nodes:
  shell:
    label: Plugin shell
    at: [0, 0]
    about: "src/main.ts loads settings and registers commands, dialogs, queues, and event listeners. Its unload handler cancels lifetime work and removes reading controls."
  membership:
    label: Article check
    at: [1, 0]
    about: "src/reading/article.ts asks Fileclass for membership in the configured article class. Unknown membership leaves Markdown alone; routing retries briefly while indexing catches up."
  native:
    label: Native view
    at: [2, 0]
    focal: true
    about: "Routes confirmed articles toward preview without replacing the document. Explicit source choices remain in force, and focused source editors are not forced into preview."
  controls:
    label: Screenful actions
    at: [3, 0]
    about: "Moves the native viewport by its height minus 32 pixels. src/reading/screenful.ts clamps movement; native-view.ts binds each control to its current file and pane."
edges:
  - shell -> membership
  - membership -> native
  - native -> controls
notes:
  - on: native
    text: "The same Markdown view supplies reading and editing."
  - on: controls
    text: "Screenful steps overlap by 32 pixels and stop at document boundaries."
caveat: "src/reading/bookmark.ts contains quotation helpers, but durable position restoration and dog-ear behavior are not wired."
```

## Three ways content enters the vault

[Offline saving does not fetch a website](#offline). [Immediate extraction only targets a newly created, explicitly named note](#immediate).

```compare
id: entry-paths
items:
  - id: offline
    label: Save URL
    focal: true
    about: "article-capture-command.ts exposes the command and link menu. url-capture.ts serializes local saves and verifies bytes and Fileclass membership."
    points:
      - No network request
      - Automatic filename
      - Existing URL stays unchanged
      - Multiple matches report a conflict
      - "Inbox; extraction pending"
  - id: immediate
    label: Create and extract
    about: "article-extraction-command.ts collects the URL and filename. article-capture.ts creates a placeholder and calls the guarded extraction save operation."
    points:
      - Explicit new filename
      - Fetches website HTML
      - No URL deduplication in this path
      - Writes only the new placeholder
      - "Inbox; completion requires verification"
  - id: subscription
    label: Refresh feeds
    about: "feed-host.ts saves subscriptions without fetching. Explicit refresh selects recent entries, respects deleted_urls, and imports safe feed text."
    points:
      - Explicit RSS or Atom fetch
      - Existing articles stay unchanged
      - Up to 20 entries before age filtering
      - Dated entries within one calendar month
      - "Stream; no full-site extraction"
notes:
  - on: offline
    text: "A pending URL note does not start an extraction worker."
  - on: immediate
    text: "Existing-note extraction and retry commands are not implemented."
caveat: "Feed expiry and deletion are not implemented; the refresh path only respects an existing suppression list."
```

## What complete actually means

[Completion follows verified body persistence](#completion), not merely a successful network response.

```figure
id: persistence
layout: flow
nodes:
  placeholder:
    label: New placeholder
    at: [0, 0]
    about: "article-extraction-save.ts requires exact initial bytes, an empty body, and pending status. Existing writing or an unexpected binding blocks the operation."
  extractor:
    label: HTML to Markdown
    at: [1, 0]
    about: "article-extraction.ts uses Defuddle and DOMPurify with bounded inert HTML parsing. It rejects restricted pages and unsafe plugin syntax; it never writes notes."
  body:
    label: Save and verify
    at: [2, 0]
    about: "article-extraction-host.ts compares bytes inside vault.process and reads the result back. It follows file identity through renames and refuses open source editors."
  completion:
    label: Mark complete
    at: [3, 0]
    focal: true
    about: "Sets extraction to complete only after the body is verified. A second conditional write and read-back verify the final status without overwriting concurrent changes."
  outcomes:
    label: Other outcomes
    at: [2, 1]
    kind: boundary
    about: "Failed means extraction failed and failure status was verified. Conflict means the contract changed; uncertain means persistence cannot be confirmed, so writes are not blindly repeated."
edges:
  - placeholder -> extractor
  - extractor -> body
  - body -> completion
  - extractor --> outcomes
  - body --> outcomes
  - completion --> outcomes
notes:
  - on: completion
    text: "The body is verified before the completion field advances."
  - on: outcomes
    text: "Conflicts preserve writing. Uncertain writes are not automatically retried or rolled back."
caveat: "This path is single-use for new placeholders, not a general article replacement or recovery engine."
```

## Development and evidence

[The synthetic sandbox isolates native-host checks](#sandbox). [Unit tests do not establish real-device behavior](#tests).

```figure
id: development
layout: flow
nodes:
  source:
    label: Source and specs
    at: [0, 0]
    about: "src/ contains runtime code; schemas/ supplies Fileclass assets. specs/ records direction, GLOSSARY.md defines terms, and docs/ records research, limits, and evidence."
  build:
    label: Build
    at: [1, 0]
    about: "scripts/build.mjs bundles main.ts with esbuild and leaves Obsidian external. dist/ holds the generated CommonJS plugin and manifest; npm run check also typechecks and tests."
  sandbox:
    label: Synthetic vault
    at: [2, 0]
    focal: true
    about: "scripts/setup-sandbox.mjs creates owned fixtures and installs pinned Fileclass artifacts under .sandbox/. Use dev in the main worktree; ownership and symlink checks protect other vaults."
  host:
    label: Host checks
    at: [3, 0]
    about: "scripts/check-*-host.mjs checks real Obsidian behavior in the sandbox. .sandbox/ holds evidence and profiles; experiments/native-reading/ preserves the earlier feasibility prototype."
  tests:
    label: Automated tests
    at: [1, 1]
    about: "tests/ uses Node's test runner, fake host environments, and JSDOM. Cases cover rules, sanitization, races, uncertain writes, reading controls, and sandbox protections."
edges:
  - source -> build
  - build -> sandbox
  - sandbox -> host
  - source -> tests
notes:
  - on: sandbox
    text: "Setup preserves existing files; sandbox:update explicitly replaces Arbor artifacts with backups."
  - on: tests
    text: "Mock and DOM tests cover contracts; native-host checks cover Obsidian integration."
caveat: "This explanation comes from source inspection; creating it does not rerun plugin tests or certify device support."
```

```note
Scope: the dev implementation inspected for this explanation. Marking has a spec and clipping schema, but no working capture action. Development feedback remains on a separate feature branch. The overview groups host adapters with their features and omits helper calls, settings dialogs, and indexing-event details.
```
