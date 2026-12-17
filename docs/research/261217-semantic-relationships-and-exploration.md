---
created: 2026-12-17
---

# From reading to inquiry: semantic relationships and exploration in Arbor

**Start with a read-only page that brings together everything the reader has kept about a subject.** Keep Arbor's independent clippings. Recover the experience of opening a Reader topic and finding passages from many sources together. Then let the reader follow a connection, inspect its evidence and ask a question across sources.

This is research, not a product decision or a schema change. At `dev` revision `8f4cafe`, the [vision](../../specs/vision.md) defers ontology development, exploration and graph integration. The [marking contract](../../specs/features/marking.md) puts relationships on the captured note, not the source article. The recommendations below preserve that distinction.

## What the vault contains

The 17 December review used the Obsidian CLI to inspect `~/v` read-only. It excluded `temporal/`. Counts use the vault's `type` property, treating a single value and a list alike. Memberships overlap. Local note names below identify primary sources, not files included in this repository. No personal vault fixtures belong in the sandbox.

| Membership  | Notes | Populated fields                              |
| ----------- | ----: | --------------------------------------------- |
| Article     |   696 | 139 `written_by`, 461 `feed`                  |
| Person      |    93 | 52 `origin`                                   |
| Topic       |    73 | 30 `origin`, 2 `parent`                       |
| Feed        |    58 |                                               |
| Clipping    |    44 | 43 `origin`, 20 `written_by`, 16 `related_to` |
| Book        |    36 | 34 `written_by`                               |
| Entity      |    14 | 1 `location`                                  |
| Location    |    12 | 4 `within`                                    |
| Exploration |     7 | 5 `origin`                                    |
| Question    |     1 | Appears to be a test                          |

The 43 clipping origins named 15 sources before the block fragment. These are distinct link strings, not verified unique works. The local `schemas/` definitions for question, claim, ground, warrant and backing had empty field lists. They suggest room for argument mapping, not a commitment to a particular model.

### Two ways of keeping passages

Reader accumulated quotations inside subject notes. The review counted 263 body links containing `#^reader-` across 92 single-type topic, person, book, entity and exploration notes. These are references, not necessarily distinct quotations. `topic/mimetic desire.md` alone had 29 references across four source names:

- _How to know what you really want_
- _Secrets about People: A Short and Dangerous Introduction to René Girard_
- _Mimetic Desire 101_
- _Know How to Spot 'Directional Language'_

Its frontmatter origin names only one source. Reading that field alone would miss most of the picture. Read the citation attached to each legacy passage. Do not silently convert the subject note or its passages into new clippings.

Arbor gives each clipping its own identity. A passage from Adam Phillips's _Is curiosity good for us?_ links to curiosity, John Stuart Mill and Lacan. It can appear under all three without copying the quotation. A derived page can combine those independent notes with legacy passages and leave the reader's own prose intact.

## Which distinctions matter while reading?

The [supplied schemas](../planning/supplied-schemas.md) and local `arbor-relationships.base` provide a starting vocabulary. In the actual vault, `schemas/clipping.md` leaves the `related_to` destination unrestricted. Matching its 19 links by note basename gave 10 topics, five people, three books and one entity, using the first listed type for each match.

| Saved passage or subject                   | Current `related_to` target | What the reader might mean     |
| ------------------------------------------ | --------------------------- | ------------------------------ |
| “Be curious, Freud suggests…”              | Freud                       | Discusses a thinker's position |
| “But I, too, want to be a poet…”           | _Poem from a Single Pallet_ | Excerpt from a work            |
| “Howe may be the most notable poet…”       | Fanny Howe                  | Describes a person             |
| “If I could say I was assigned something…” | Paris Review                | Identifies the interview venue |
| “Where did the people get the idea…”       | justice                     | Concerns a concept             |
| “To live a curious life…”                  | Lacan and John Stuart Mill  | Compares positions             |

**Keep `related_to` for a connection the reader cannot yet explain.** Offer more specific verbs when the reader knows the role. Do not infer the verb from the target type alone.

### Separate encounter, authorship and attribution

Maureen N. McLane's _I would like more gods: Fanny Howe’s Disobedience_ contains the clipping beginning “In 2019 she told an interviewer…”. McLane supplies the surrounding prose. Howe speaks about the space between poetry and theology. McLane then discusses _This Poor Book_. A link to the book does not establish that the quoted words came from it.

The transcript clipping beginning “He says, photography freed the hand…” in _Execution Is Free. How Ambitious Are You?_ links Walter Benjamin through `written_by`. The speaker goes on to compare photography with AI. Treating the whole passage as Benjamin's words would misattribute the analogy.

A small candidate vocabulary, not a capture checklist:

| Store once                   | Derive when exploring                          |
| ---------------------------- | ---------------------------------------------- |
| `origin` → source passage    | Captures encountered here                      |
| `written_by` → author        | Works by this person                           |
| `attributed_to` → person     | Words or ideas attributed to this person       |
| `about` → subject            | Passages discussing this subject               |
| `mentions` → referenced note | Mentions, distinct from substantive discussion |
| `excerpt_from` → work        | Selections from this work                      |
| `published_in` → venue       | Works or interviews published here             |

Show the passage behind each attribution. A whole-note field cannot distinguish every voice in mixed prose. Narrow the selection or explain the distinction in writing rather than assign every sentence to one person.

### When a relationship deserves its own note

A book's author usually needs only a property. A proposition that needs conditions, evidence or objections deserves an addressable claim.

The Girard passages in `topic/mimetic desire.md` discuss proximity to a model, rivalry, differentiation, hierarchy and justice. A possible reading is that imitation can lead to rivalry when people pursue the same good. Differentiation may reduce rivalry. Hierarchy may provide differentiation while raising questions of fairness. These are interpretations to investigate, not facts implied by co-occurrence.

A proposed claim, **Differentiation can reduce mimetic rivalry**, could cite the passages beginning “Models who are close to the subject…” and “Girard’s answer is, essentially, distance and differentiation…”. Keep the secondary source visible. Add a personal interpretation about admiring historical figures, then ask: **Can differentiation be maintained without hierarchy?**

Use `broader` and its inverse for genuine conceptual scope, not every connection. Only `algorithm` and `Legal philosophy` had parents, both Philosophy. The local topic schema declares `parent` twice. Check that ambiguity before building on it. For AI memory, artificial intelligence and memory might both be broader concepts, while data governance may simply be related. [W3C SKOS](https://www.w3.org/TR/skos-reference/) offers useful distinctions without requiring RDF.

## Questions that connect separate reading trails

These are proposed inquiries, not paths already encoded in the vault.

### How do we choose a life when we cannot know what we want?

- `topic/mimetic desire.md` asks whose desires we pursue. Other people may shape what seems worth wanting.
- `person/Ruth Chang.md` suggests that seeing both possible futures might still leave a choice unresolved. `topic/life choices.md` describes commitment as a way to exercise agency.
- Phillips asks whether we can pursue something before knowing its value. His Mill passage offers “experiments in living”.
- `person/Erich Fromm.md` questions whether certainty is even available. The Nietzsche bridge clipping from _The Paradox of “Finding Yourself”_ stresses that nobody else can make the crossing.

The interesting tension is not that all five agree. If commitment helps us choose, how do we tell whether the desire we commit to is borrowed? That question also gives `discernment` a place in the investigation.

### How does technology change what it means to see?

`topic/photography.md` preserves Calvino's distinction between photographing something because it looks beautiful and finding it beautiful because it was photographed. The Jason Liu transcript explicitly compares photography and AI through Benjamin. Follow that passage to _The Work of Art in the Age of Mechanical Reproduction_ and compare the Susan Sontag notes. Does a tool change what seems worth representing? What changes when it generates rather than records?

### How do we inhabit something that is constantly disappearing?

Compare the Borges river quotation in _Life, Loss, and the Wisdom of Rivers_ with Nicholas Spice's “Great music moulds time…” in _Eat your thesaurus, Barthes! How to Think about Music_. One identifies the self with passing time. The other asks how we hold the shape of music after the sounds disappear. Follow `time` to Neruda, then consider `waiting` and `loss`. Shared vocabulary alone would not explain this pairing.

## From a question to an argument

Begin with questions, claims and clippings. An optional exploration can collect questions and longer writing. An exploration `investigates` a question. A claim `answers` it. A passage can `support`, `challenge` or `qualify` a particular claim. The role belongs to the connection, not the quotation in isolation.

For **Is curiosity compatible with purposeful living?**, put two possible answers side by side:

| Possible answer                                     | Passage to inspect in Phillips                                               | Caution                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------ |
| Curiosity helps us discover worthwhile commitments. | Mill's “experiments in living” and the question about pursuing unknown value | Exploration does not guarantee commitment. |
| Curiosity can become avoidance.                     | “One of the things we may fear about our curiosity…”                         | Reporting a fear is not endorsing it.      |

The next question might be **When does exploration need to become commitment?** Introduce a warrant only when the reader wants to explain why a passage bears on a claim. Add backing when that explanation itself needs support. Do not require a full argument while reading.

## Six ways to explore

1. **Living subject page.** Start from `Ontology.base`'s Related block view and type tables. On curiosity, show the six linked passages grouped under one Phillips article. Show Freud, Lacan and Mill as linked people and Phillips as the source author. Display the quotation rather than its truncated filename. Jump to the exact passage, preserve personal prose and offer grouping by source, author or role. Later, allow editing through the existing relationship editor.
2. **Local neighbourhood.** Centre Fanny Howe. Separate works she wrote, passages attributed to her, writing about her and interviews. Label directions, let the reader expand one role at a time and reveal the evidence behind an edge. Support recentering, history, pinning and an equivalent list for small screens and e-ink.
3. **Bridge finder.** Pin photography and AI. Show the transcript analogy and open its timestamp. A curiosity-to-life-choices path through Phillips and Chang would need interpretation. Label the missing link rather than presenting it as stored. Prefer shared questions, explicit comparisons and evidence over short paths through a feed or a popular hub.
4. **Argument map.** Expand competing answers into quotations, commentary, objections and source links. Let one passage participate in several arguments. Show unanswered questions and claims with no challenges recorded, not a score for truth.
5. **Comparison matrix.** Put thinkers in rows and desire, uncertainty, choice and commitment in columns. Open a cell to inspect the passages behind a summary. An empty cell asks what the reader has yet to find, not whether an author had a position. Try Bases before building a dedicated pivot view.
6. **Reading trail.** Show how the Girard material moves from recognizing models to rivalry, hierarchy and justice. Keep publication, capture and reading dates distinct. The `261003` and `261026` source prefixes alone cannot establish reading order.

A global graph would give 461 article-to-feed links considerable visual weight. Hide administrative edges by default when exploring ideas. Keep provenance one action away when checking evidence.

### Discovery during reading

After keeping “We can only be curious … if we are not omniscient”, an optional **Explore** action could show six curiosity passages from one source and the people encountered alongside them. A separate suggestions section could juxtapose Fromm on certainty and Chang on foreknowledge. Show the excerpts and explain the proposed connection. Let the reader connect or dismiss it without interrupting normal reading.

## Trust, identity and implementation boundaries

| Connection | Example                                           | Presentation                                          |
| ---------- | ------------------------------------------------- | ----------------------------------------------------- |
| Authored   | _Poem from a Single Pallet_ → `written_by` → Howe | Solid line and stored field                           |
| Derived    | Clipping → origin article → author Phillips       | Label “encountered in writing by” and show both steps |
| Suggested  | Curiosity might relate to tolerating uncertainty  | Dashed line, explanation and explicit confirmation    |

Use text labels as well as line styles. An authored link records what the reader saved, not an independently verified fact. Never turn similarity into a stored assertion automatically.

Two cases test whether the design preserves evidence:

- `person/Borges.md` cites the river quotation through the Neruda article. `person, clipping/Jorge Luis Borges.md` originates in _The bitter lesson for agent memory_. An independent river clipping names Jorge Luis Borges through a third source. Compare possible identities and quotation variants without merging captures. `Camus` and `Albert Camus` are another candidate pair.
- Two Nietzsche selections point to `261125 MRG - The Paradox of “Finding Yourself”#^arbor-7c9d74d20c78`. One keeps the shorter quotation; the other retains surrounding attribution. Group by source block for inspection, not deletion. Sharing a block does not make selections identical.

Keep Markdown, YAML, native links and block IDs authoritative. Fileclass owns membership, field definitions and validation. Arbor owns capture and reading. Exploration can own traversal and presentation without deciding yet whether it ships separately.

Prototype a rebuildable in-memory index over Obsidian metadata, resolved links, Fileclass membership and legacy passage citations. Retain the source note, predicate, target, evidence location and derivation for each result. Compute inverses rather than writing both directions. No external graph database is needed to test these queries. A future projection to Omnigraph could serve cross-system research without becoming a reading dependency.

## First prototype and sequence

Try a read-only Explore view with **Passages**, **Connections**, **Questions** and **Map** tabs. Start with Passages. Test with invented material in the [repository-owned sandbox](../development/sandbox.md), not copied vault data.

| Synthetic scenario                                   | What the prototype must demonstrate                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| A reviewer quotes a poet and discusses a book        | Separate reviewer, speaker, work and subject.                                  |
| A topic collects legacy excerpts across four sources | Recover per-passage citations alongside new clippings without rewriting files. |
| A thinker considers competing views of curiosity     | Show distinct claims and open the passage behind each interpretation.          |
| Two names and several versions of a quotation        | Compare identities, variants and origins without automatic merging.            |

Deliver subject pages and inverse relationships first, then local navigation and bridge finding. Add questions and claims before argument maps and comparison matrices. Defer semantic suggestions and external integration until the reader can inspect why each connection appears.

The test of success: can the reader move from one saved passage to a meaningful question across authors, then return to the exact evidence for each step?
