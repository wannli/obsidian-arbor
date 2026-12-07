---
created: 2026-12-06
---

# Defuddle YouTube transcript validation

## Result and limit

**The installed Defuddle 0.19.7 produced a timestamp-bearing YouTube transcript in one successful parent-run CLI probe.** This supports using the existing dependency for Arbor's approved transcript flow. It is not proof that the revised Obsidian runtime, automatic append, playback, or clipping works.

The user approved completing that flow on 2026-12-06. This note records the extraction evidence and its limits. The revised acceptance contract lives in [YouTube Watch](../../specs/features/youtube-watch.md).

## Directly inspected evidence

The documentation worker checked the local date as `2026-12-06 EST`, then inspected:

- [`package.json`](../../package.json): the repository dependency is pinned to `defuddle: 0.19.7`.
- Installed `node_modules/defuddle/package.json`: version `0.19.7`, CLI entry `dist/cli.js`.
- Installed `node_modules/defuddle/dist/defuddle.d.ts`: `.parseAsync(): Promise<DefuddleResponse>` is declared. Its documentation explicitly describes asynchronous YouTube transcript extraction.
- `/tmp/arbor-defuddle-oXqDllZfe5g.json`: parsed locally without reproducing its transcript in this note.

The artifact contains:

| Field or measurement | Observed value |
| --- | --- |
| Reported public source URL | `https://www.youtube.com/watch?v=oXqDllZfe5g` |
| Extracted title | Sam Altman on Why The Future is Getting Harder to Predict |
| `variables` keys | `transcript` |
| `variables.transcript` length | 47,481 JavaScript string characters |
| Whitespace-delimited transcript words | 8,977 |
| Timestamp-pattern occurrences | 270 |

Timestamp occurrences were counted with `\b\d{1,2}:\d{2}(?::\d{2})?\b`. This is a text-pattern count, not a verified count of original caption cues. No word-level timing, alignment accuracy, completeness, language coverage, or broad video coverage is established by these measurements.

The transcript was inspected as the dedicated `variables.transcript` value, not the description or generic `content` field. Its presence and size establish that the result is more than page-title/description extraction. They do not independently prove that every sentence or timestamp matches the video.

## Exact probe and network conditions

The parent session supplied this exact successful command, run from `/Users/wannli/worktrees/obsidian-arbor/youtube-watch`:

```sh
node node_modules/defuddle/dist/cli.js parse "https://www.youtube.com/watch?v=oXqDllZfe5g" --md --json --output /tmp/arbor-defuddle-oXqDllZfe5g.json
```

The documentation worker did not rerun the network request. The following execution history is **parent-reported**, distinct from direct artifact inspection:

1. The first attempt, with the VPN enabled, received HTTP 429.
2. A watch-page diagnostic using the same Defuddle user agent ended at `www.google.com`, with unusual-traffic and CAPTCHA indicators. `Retry-After` was absent. An official oEmbed control returned HTTP 200.
3. The user disabled their own VPN and reran the identical CLI command successfully.
4. No IP-rotation, authentication, session/cookie collection, CAPTCHA solving, or challenge-bypass tooling was used.

The single successful result does not establish that VPN state caused the failure. It demonstrates that extraction can succeed in the tested environment, while network-dependent blocks remain possible. A successful oEmbed title lookup does not imply transcript availability.

Do not encode VPN manipulation or silent retries as an Arbor workaround. Surface blocking/rate-limit failures and leave retry under explicit user control.

## Implementation implications, not runtime claims

The approved implementation should:

- Use the existing Defuddle asynchronous parser and accept only actual nonempty `variables.transcript` as retrieved transcript data.
- Never save a description, generic page fallback, or challenge page as a transcript.
- Start automatic retrieval only for the active Watch video without a saved transcript. Deduplicate in-flight work and completed appends.
- Append through guarded source persistence without replacing existing body, title, frontmatter, or unrelated properties.
- Keep source validation, dirty-editor and stale-snapshot checks, readback verification, and conservative uncertain-write handling.
- Keep playback Number-field validation independent: transcript body append does not require `playback_seconds` and must not create or upgrade that field.
- Offer explicit **Get transcript** retry and **Paste transcript** import when retrieval fails. Support VTT, SRT, and plain text without inventing times.
- Keep saved transcript reading and clipping available offline. Preserve independent watching, transcript-reading, and list positions.
- Use no Smry integration, provider key, server, yt-dlp, or video download manager.

## Still pending

The parent session owns the full automated and native synthetic-vault acceptance for the revised flow. Required checks include active-view autoplay and inactive restored tabs, blocked playback/retrieval, explicit retry/import, duplicate prevention, source preservation, native header actions, and clipping from appended text.

Neither this CLI result nor the historical explicit-load desktop pass validates the revised installed runtime. No updated sandbox or production installation is claimed here. Physical iPhone/iPad/BOOX behavior, e-ink interaction, and real Sync transport remain unverified.

This documentation task made no network requests, accessed no vault, changed no source code, and reproduced no full transcript, challenge response, cookies, tokens, or other secrets. The `/tmp` artifact is local and ephemeral; it is not a committed fixture.
