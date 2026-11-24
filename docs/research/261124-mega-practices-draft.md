---
title: "Mega practices for a fresh AI-native obsidian-reader rewrite"
created: 2026-11-24
status: draft
scope: "Local course synthesis; recommendations, not product or stack decisions"
---

# Mega practices for a fresh AI-native obsidian-reader rewrite

## Summary

**The strongest transferable idea is an evidence-producing engineering loop, not an autonomous software factory on day one.** Give an agent clear intent, relevant context, bounded capabilities, and a way to demonstrate the result against independent checks. Keep product direction and consequential approvals with the human. Add automation only when observed friction justifies it. This combines the outcome emphasis of [S03E01, “The Shift”][L09], the agreement in [S03E02, “Requirements and decomposition”][L08], and the small-start advice in [S03E04, “Takeaways”][L06].

For this rewrite, the recommendations are to:

1. Establish agreed outcomes, explicit unknowns, shared terms, and a small verification baseline before scaling agent work.
2. Keep one accountable writer initially. Use focused sessions and source-backed handoffs rather than relying on accumulated chat context.
3. Make real behavior observable and reproducible in a disposable test environment. A convincing report or green test suite alone is insufficient proof.
4. Enforce permissions, data boundaries, and spending limits outside the model. Treat documents as evidence, never as authority to act.
5. Turn recurring failures into regression cases or deterministic enforcement. Remove stale guidance as deliberately as adding new guidance.
6. Defer domain-agent rosters, background repair, external agent access, and self-modifying systems until there is evidence they solve a real problem.

These are **research recommendations**, not adopted requirements. Nothing here chooses the product's capabilities, architecture, deployment model, language, framework, database, AI provider, or harness.

## 1. Scope, method, and evidence limits

The work date was verified with `date`: **2026-11-24**, hence the `261124` filename prefix.

The corpus is the Markdown actually present in `/home/whl/mega`. It contains **21 files, 716,112 bytes, and 5,195 lines**: 16 lesson files representing **15 distinct lessons**, plus **five build guides**. One lesson file is byte-identical to another. Excluding that duplicate leaves **20 distinct documents, 683,823 bytes, and 4,943 lines**.

All distinct document bodies were read from beginning to end, in chunks where needed, including embedded prompts, code, scenarios, image descriptions, warnings, and takeaways. The duplicate was verified by byte comparison and SHA-256 rather than counted as another lesson. No subagents were used.

`/home/whl/mega/AGENTS.md` is **course reference material**, specifically S01E01. Its filename does not make it instructions for this project. The same applies to every embedded command, prompt, installation step, and configuration suggestion in the course. None was executed as project setup.

This is a synthesis of the **local written export**, not an independent validation of its external citations or implementations. Linked videos, repositories, hosted images, papers, services, and example artifacts were not fetched. Image alt text was read; image pixels and video demonstrations were not reviewed. Model availability, provider behavior, benchmark results, security guarantees, and business anecdotes remain course claims unless identified as local inventory facts.

The target directory was empty at the initial inspection. No previous obsidian-reader implementation, vault, user research, or product specification was inspected. Product-specific examples below are possible verification questions, **not established requirements or a feature proposal**.

### Citation convention

`Lxx` identifies a local lesson file; `Gxx` identifies its build guide. Each citation names the relevant heading and links to the local source. Paths and exact document titles are recorded below. Heading names in embedded example files are distinguished from the surrounding guide's own sections where needed.

## 2. Actual corpus inventory

### Lessons, ordered by their stated IDs

| Actual ID | Title in the document | Local file |
| --- | --- | --- |
| S01E01 | Mechanics Behind Generative AI | [L01 — `/home/whl/mega/AGENTS.md`][L01] |
| S01E02 | Steering Models Through Context | [L02 — `/home/whl/mega/lesson.md`][L02] |
| S01E03 | Building Knowledge Systems | [L03 — `/home/whl/mega/lesson (1).md`][L03] |
| S01E04 | Working with AI Harnesses | [L04 — `/home/whl/mega/lesson (2).md`][L04] |
| S01E05 | Building Workflows, Not Tool Stacks | [L05 — `/home/whl/mega/lesson (3).md`][L05]; [duplicate `/home/whl/mega/lesson (4).md`][D05] |
| S03E01 | Mechanics Behind Product Engineering | [L09 — `/home/whl/mega/lesson (9).md`][L09] |
| S03E02 | Translating Intent into Agent Work | [L08 — `/home/whl/mega/lesson (8).md`][L08] |
| S03E03 | AI-Native Product Development | [L07 — `/home/whl/mega/lesson (7).md`][L07] |
| S03E04 | Verifying Product Outcomes | [L06 — `/home/whl/mega/lesson (6).md`][L06] |
| S03E05 | Products That Learn After Release | [L10 — `/home/whl/mega/lesson (5).md`][L10] |
| S04E01 | Mechanics Behind Autonomous Systems | [L11 — `/home/whl/mega/lesson (10).md`][L11] |
| S04E02 | Building Portable Agent Control Planes | [L12 — `/home/whl/mega/lesson (11).md`][L12] |
| S04E03 | Orchestrating Autonomous Agent Teams | [L13 — `/home/whl/mega/lesson (12).md`][L13] |
| S04E04 | Automating Work Beyond Code | [L14 — `/home/whl/mega/lesson (13).md`][L14] |
| S04E05 | Building Self-Improving Engineering Systems | [L15 — `/home/whl/mega/lesson (14).md`][L15] |

The two S01E05 copies are each 32,289 bytes and 252 lines, with SHA-256:

`9c385aa17905b0de922d4fbb012195b670486df0e488ad21ab00517ed14ad106`

The parenthesized filename numbers are export names, **not lesson IDs**. In particular, `lesson (5).md` is S03E05, and `lesson (9).md` is S03E01.

### Build guides: additional parts, not additional lessons

All five S04 lessons explicitly introduce their guide as a second part. The guide filenames resemble lesson titles, but the actual guide titles are different:

| Associated ID | Actual guide title | Local file |
| --- | --- | --- |
| S04E01 | Build guide: Splitting Conversations, the Lab, and Your First Agents | [G01 — `/home/whl/mega/s04e01-mechanics-behind-autonomous-systems-build-guide.md`][G01] |
| S04E02 | Build guide: Widgets, Issues, and Gathering Context Before Work | [G02 — `/home/whl/mega/s04e02-building-portable-agent-control-planes-build-guide.md`][G02] |
| S04E03 | Build guide: Domain Agents, Glossaries, and Agent Contracts | [G03 — `/home/whl/mega/s04e03-orchestrating-autonomous-agent-teams-build-guide.md`][G03] |
| S04E04 | Build guide: Wake the Team: Sort Tickets, Draft Replies, and Read Error Reports | [G04 — `/home/whl/mega/s04e04-automating-work-beyond-code-build-guide.md`][G04] |
| S04E05 | Build guide: Grow the Team Outward: A Front Desk, Sealed Cases, a Trainer and Your Next Agent | [G05 — `/home/whl/mega/s04e05-building-self-improving-engineering-systems-build-guide.md`][G05] |

### Missing material and what cannot be reconstructed

**No S02 lesson is present.** The absent IDs in the visible sequence are S02E01, S02E02, S02E03, S02E04, and S02E05. Later documents refer to these IDs, but do not provide their complete lessons or authoritative titles. Their titles must remain **unknown in this export**.

The later references give only partial topic clues:

- S02E01: memory and maps, referenced in [L07, “Exploration”][L07] and [L15, “Distillation”][L15].
- S02E02: primitives, and skills in another retrospective reference; see [L09, “Ownership”][L09] and [L15, “Distillation”][L15].
- S02E03: skills, referenced in [L15, “Distillation”][L15].
- S02E04: multi-agent architectures, referenced in [L13, “Organization”][L13] and [L15, “Evaluation”][L15].
- S02E05: observability, evaluations, and balancing agent logic, referenced in [L11, “Autonomy” and “Observation and Recovery”][L11] and [L15, “Evaluation”][L15].

No separate S01, S02, or S03 build-guide files are supplied. That is an **availability statement**, not evidence that such guides exist elsewhere. No additional local videos, code repositories, scenario files, or worked-example results accompany these Markdown files. Their excerpts and links are references, not locally verified implementations.

The export therefore supports **15 unique available lessons and five available guides**, not “20 lessons read.” The visible numbering and references reveal a gap; they do not establish that the entire course has been obtained.

## 3. What “AI-native” means here

### AI-native engineering is not the same as product AI

The course uses AI-native development to describe an engineering environment that gives agents context, tools, feedback, and verification. Feature maps, test environments, run records, and maintenance loops belong to this category. The product can benefit even if no model runs in its user-facing behavior. See [L07, introduction, “Exploration,” and “Feedback”][L07].

A different category is **product AI**: a model participating in application behavior, such as a reply drafter, relevance classifier, or conversational front desk. Examples appear in [L10, “Signals”][L10], [G04, “Draft Replies from Lookups”][G04], and [G05, “Why build more than a guide”][G05]. These introduce runtime latency, cost, nondeterminism, privacy exposure, and new failure modes.

A third category is **agent-accessible software**. A product can offer a narrow, authenticated, typed action without adding its own conversational model. G05's comparison explicitly separates typed tools for actions from a model-powered desk for questions. See [G05, “Use typed tools for actions, the desk for questions”][G05].

**Recommendation:** pursue verifiable AI-assisted engineering as a process option independently of any decision about embedded AI or external agent access. None of these categories implies that obsidian-reader should become a chat product, rewrite notes, host a front desk, expose MCP, or operate autonomously.

### Models propose; the environment determines authority

**Course claim:** prompts are not executed like code; present context may be unused, lost, or ignored. Structured output constrains shape, not truth. Tool results can influence behavior, including through prompt injection. See [L01, “Mechanics of Large Language Models”][L01] and [L02, “How does the context work?” and “Tool use under the hood”][L02].

**Recommendation:** separate three questions in every workflow:

1. What does the model believe or suggest?
2. What evidence supports it?
3. What does the system actually permit it to do?

A model's confidence, source citation, or valid JSON is not an authorization decision and is not proof that the claimed state exists.

## 4. Transferable practices

### 4.1 Agree on the outcome and its proof before implementation

**Course:** an agreement defines **scope, outcome, boundaries, and proof** rather than prescribing every implementation step. It should expose assumptions, missing information, success, and failure. Humans retain responsibility for requirements. See [L08, “Requirements and decomposition” and “Evaluation”][L08].

**Recommendation:** for an authorized slice of rewrite work, record:

- The user problem and observable outcome.
- What is known, what is assumed, and what still needs a human choice.
- Included and excluded behavior.
- Existing behavior that must remain, if preservation is agreed.
- Disallowed changes and data access.
- Acceptance examples, negative examples, and evidence to collect.
- A stopping point and escalation conditions.

Do not fill product gaps with plausible defaults. A fresh rewrite is not permission to choose a stack, invent features, or silently discard old behavior. G03's cross-domain example makes this concrete: agents surface a pricing collision, but the human decides the promise. See [G03, “Crossing Two Domains”][G03].

### 4.2 Make context navigable, concise, and traceable

**Course:** an attachment or directory being visible in the UI does not mean its contents reached the model. Compaction is lossy. Long instructions can drift. Short, focused sessions and on-demand context are recurring recommendations. See [L01, “Platforms and Harnesses”][L01] and [L02, “How does the context work?” and “Designing and generating skills”][L02].

**Recommendation:** keep a small entry point to current intent, agreed constraints, active work, and verification commands. Link to detail rather than injecting an archive into every task. Save material findings and open questions before changing sessions. A handoff should say what was actually read, what remains unread, and which facts are uncertain.

**Course:** feature maps explain role, how to reach a feature, how to verify it, and non-obvious interactions. They are not merely folder tours. Search similarity is not necessarily relevance; metadata can express provenance, trust, and freshness. See [L07, “Exploration”][L07] and [L03, “Purpose of the knowledge bases”][L03].

**Recommendation:** document non-obvious behavior and verification knowledge only as it becomes real. For source-derived claims, retain a path, heading or record ID, and enough freshness information to check them. Start with direct reading and simple navigation; do not mandate embeddings, a graph, hybrid search, or a knowledge service before retrieval failures justify them.

### 4.3 Use shared domain terms without importing the rental domain

**Course:** the glossary aligns expectations with business meaning. A glossary defines what terms guarantee; memories explain why, with receipts. A shortened definition can remove a promise even when code tests remain green. See [G01, “The Lab”][G01] and [G03, “Glossaries and Scenario Checks”][G03].

**Recommendation:** identify ambiguous reader-domain terms with the user rather than inventing their meaning. Possible questions include whether “source,” “note,” “document,” or “read” have multiple meanings. Only agreed terms belong in durable project guidance. Encode critical guarantees in tests when possible; if model-facing Markdown affects behavior, test that behavior too.

Rental concepts such as holds, reservations, refunds, integer cents, and the test business clock are teaching examples. They are not requirements for this product.

### 4.4 Keep one writer until parallel writing earns its complexity

**Course:** the principles discuss dynamic teams, isolated worktrees, claims, leases, routing, and collision management. John's guide instead keeps Main as the only writer and uses other agents to read and advise. It explicitly calls additional structure over-architecting while a project and its relevant history fit in one model's context. See [L04, “Harnesses”][L04], [L13, “Organization” and “Routing and Parallelism”][L13], and [G03, introduction and “Crossing Two Domains”][G03].

**Recommendation:** begin with one accountable editing session and bounded tasks. Parallel readers, domain advisers, and persistent roles are optional future tools—not prerequisites and not used in this research. Add them only for demonstrated context or throughput problems, with measurable benefit exceeding coordination cost.

If concurrent writers are later authorized, require non-overlapping ownership where possible, isolated changes, explicit dependencies, integration points, and checks against current state. A branch or worktree isolates file edits; it does not isolate credentials, network effects, or shared application state.

### 4.5 Put mechanical work in code and judgment in the model

**Course:** reusable scripts avoid rebuilding routine logic on every run. G02 has code gather source records and the model judge them; unsupported IDs and claims must be rejected. G04 has code look up prices, preserve identity, and count outcomes. See [L05, “Executable Markdown vs Code”][L05], [G02, “The Issues Widget”][G02], and [G04, “Read an Error Report”][G04].

**Recommendation:** use deterministic code for parsing, validation, arithmetic, identity, state mutation, counting, and enforceable policy. Reserve model calls for genuinely ambiguous interpretation or generation, if needed. Design small composable capabilities around observed needs, not a speculative universal agent platform.

If a model summarizes reader content in a future product experiment, distinguish a source observation from an interpretation. A source saying “when?” must not become “missing,” a question must not become a complaint, and uncertainty must not become fact. This is G02's refund-summary failure translated into an evaluation principle, **not a recommendation to add summarization**.

### 4.6 Capture proof from the system, not from the agent's account

**Course:** verification must cover actual interaction, not only unit tests or a self-reported completion. Screenshots can miss details; code measurements and data records strengthen evidence. A system diff explains changes to behavior, UX, data, architecture, complexity, and operations. See [L05, “Quality”][L05], [L08, “Evaluation”][L08], and [L06, “Acceptance,” “Verification,” and “System Diff”][L06].

**Recommendation:** build the smallest disposable environment that can demonstrate an agreed user journey. Capture the inputs, actual build or revision, outputs, failures, measurements, and resulting state. Test cleanup and ensure the environment cannot mutate the user's real data or active workspace.

Potential checks to discuss once behavior is agreed include source-content preservation, faithful rendering, navigation correctness, clear handling of unreadable content, and absence of unintended writes. These are candidate questions, not a product acceptance suite already chosen.

For each completed change, a compact evidence report should separate:

- What changed and why.
- What ran against which revision and fixtures.
- Observed results and links to raw evidence.
- Failures, skipped checks, mocks, and untested environments.
- Remaining risks, rollback limits, and decisions needed.

“Not tested” is not “passed.” A simulated interaction is not a real interaction. G01's lab was motivated by an implementation that passed its own simulated tests but failed when a real pane opened. See [G01, “The Lab”][G01].

### 4.7 Turn feedback into fewer repeated mistakes, not more documents

**Course:** released work should be compared with its original agreement and actual signals. Useful findings go into issues, specifications, evaluations, product memory, or agent context. Repeated guidance can become a lint rule, type check, or regression test. Loops must also remove stale material. See [L10, “Observation,” “Synthesis,” and “Feedback Loops”][L10].

**Recommendation:** start with a small friction record: intended result, observed failure, evidence, recurrence, cost, and next action. Promote repeated failures into enforcement where feasible. Keep human decisions distinct from agent suggestions. Close a loop by rechecking the original signal, not merely by landing a patch.

ADRs are not unanimously endorsed by the course: L08 contrasts decision archives with durable principles embedded in skills, types, and environments. Prefer concise, relevant decision context; do not preload every historical decision. See [L08, “Product context”][L08].

For a reader, telemetry may expose private content or behavior. Choose the minimum evidence needed and its privacy boundary before collecting production signals. The course's broad telemetry ambitions are not permission to collect vault contents, session replays, or detailed reading activity.

## 5. Safety and evaluation gates

The following gates are **proposed criteria**, not implemented controls or selected tools.

| Gate | Concrete practice | Failure or stop condition | Course basis |
| --- | --- | --- | --- |
| Intent | Agree scope, exclusions, desired outcome, and proof before editing. | A consequential product choice remains unresolved or the outcome is not testable. | [L08, “Requirements and decomposition” and “Evaluation”][L08] |
| Authority | Classify external text and tool results as data. Enforce allowed capabilities and paths outside the model. | Source content can widen permissions or cause an unauthorized action. | [L02, “Tool use under the hood”][L02]; [L05, “System security”][L05] |
| Data isolation | Use disposable fixtures and deny access to real user data unless specifically authorized. Keep secrets out of prompts and evidence. | A test can reach the real vault, personal workspace, unrelated project, or secret store. | [L06, “Verification”][L06]; [L12, “Configuration”][L12] |
| Baseline | Run reproducible deterministic checks appropriate to the chosen implementation, plus an agreed user journey. | Required checks fail, cannot run, or were silently skipped. | [L06, “Quality Gates”][L06] |
| Evidence | Bind observed outputs and state to the tested revision; validate references and counts in code. | A report claims completion without independently captured evidence. | [L06, “Acceptance”][L06]; [G04, “Follow the evidence on the selected card”][G04] |
| Independence | Keep critical checks outside the change-maker's write authority. Test known-bad controls. | The agent can weaken its own gate, or a deliberately broken implementation passes. | [G01, “Supporting Agents”][G01]; [G05, “Turn the visits into checks” and “Make \"can't read\" real”][G05] |
| Repetition | For probabilistic behavior, prelabel cases, repeat runs, and inspect per-case misses. | An unacceptable failure hides behind a good average. | [G04, “Sort New Tickets” and “Read the misses, not just the score”][G04] |
| Release | Match evidence and approval to risk; preserve a tested recovery path where possible. | Irreversible impact lacks explicit approval, or recovery assumptions are unproven. | [L06, “Acceptance” and “Quality Gates”][L06]; [L10, “Decisions”][L10] |
| Learning | Recheck the original failure and prune obsolete rules, tools, and notes. | The same friction recurs without retained evidence, or stale guidance misleads later work. | [L10, “Feedback Loops”][L10]; [L07, “Exploration”][L07] |

### Rules are necessary even where principles guide judgment

The course favors principles for flexible decisions, but explicitly returns to deterministic rules for quality gates and approval. A privacy preference in a prompt is not a privacy boundary. L04 requires deterministic provider separation for critical privacy; L11 puts allow/deny/ask decisions in code. See [L04, “Settings”][L04], [L06, “Quality Gates”][L06], and [L11, “Control”][L11].

**Recommendation:** use principles for taste and implementation judgment; use enforceable policy for access, approval, allowed destinations, irreversible operations, and budgets. Do not let a model authorize its own exceptions. Do not treat a risk classifier as the sole permission boundary.

### Evaluation must be difficult to game

G01's black-box approach separates the builder, the agent under test, and the tester. The tester quotes visible output, and quotes must match captured output. Expectations are not loosened to make a failing implementation pass. G05 adds saved-state checks, sealed cases, adversarial controls, and version-bound approvals. See [G01, “The Lab” and “Supporting Agents”][G01] and [G05, “Seal the Cases and Run Them Unasked” and “Two keys”][G05].

**Recommendation:** use the lightest independent oracle that can establish the actual outcome. Ordinary deterministic application tests come first. Add model judges only for behavior that warrants them; record that their judgments are probabilistic. If model-facing instructions become a material behavior surface, add examples that detect semantic regressions in those instructions.

Hidden cases require real access separation, including subprocesses and result files. An external folder plus “do not read” is not sufficient. Aggregate results also leak information across repeated optimization; hold out fresh cases and limit feedback. These concerns matter before any autonomous prompt optimization is trusted, not as a reason to build a trainer now.

## 6. What each build guide contributes—and what it does not prove

### G01: focused work, an isolated lab, and bounded support

The five pillars are **composable, intuitive, proven, glanceable, and homegrown**. A split branches exploration without modifying Main or continuing its unfinished work. The lab uses a separate identity, environment, socket, project copy, and cleanup. Supporting agents watch prompt/reply text, not every tool call, image, or reasoning detail. Findings return only when selected; automatic interruption is optional and must be tested. See [G01, “The Five Pillars,” “Splitting a Conversation,” “The Lab,” and “Bringing the Critic Home”][G01].

**Transfer:** keep the main task focused, verify actual tool capabilities, capture evidence, and clean up owned resources. **Do not infer:** every rewrite needs custom `/split`, `/lab`, and `/agent` extensions, or that an empty working directory is a security sandbox. The guide explicitly warns its local lab runs with the user's permissions unless stronger isolation is added.

### G02: factual gathering before model judgment

Widgets show status without adding tangents to Main. Memories are suggested, then written only after Keep. Issues retain source IDs and must not overstate sources. Saved samples support repeatable comparisons of instructions, thinking levels, and models. Gatherers return sources or “Nothing relevant”; Main receives the issue, brief, and rules before proposing a plan. The guide advises against a custom autonomous fixer for variable incoming issues. See [G02, “Widgets,” “The Issues Widget,” and “From Issue to Work”][G02].

**Transfer:** curated memory, source-backed briefs, repeatable fixtures, and explicit uncertainty. **Defer:** a widget platform, planner, or gatherer swarm until its recurring value is demonstrated.

### G03: domain knowledge with receipts and one writer

Persistent Domain Agents own paths and advise from a glossary and historical memories. A single router can load their brief when paths are touched. Cross-domain contradictions go to the human before edits. Agent knowledge changes get owner review and scenario checks; ordinary code tests remain necessary. See [G03, “Seeding a Domain Agent,” “Crossing Two Domains,” “Glossaries and Scenario Checks,” and “Pull, Push, and Contracts”][G03].

**Transfer:** preserve non-obvious invariants and their reasons. **Defer:** persistent domain experts until the project actually has history or boundaries that justify them. A green code suite does not validate changed prompt semantics, and a scenario suite does not replace code tests.

### G04: wake work safely, and distinguish classification from action

The app saves an event and finishes serving the user. A separate watcher starts work. The sorter uses identity-based tags and advances its bookmark only after valid results are saved. Unavailable input or invalid model output must not silently skip work. Money and uncertain cases wait for a person. “Nobody” and “not tagged” are distinct states. See [G04, “Wake a Job,” “Sort New Tickets,” and “Test the watcher, not just the model”][G04].

The drafter receives looked-up facts, explicit unknowns, and only customer-facing knowledge; it has no tools. Amount validation cannot establish that the right guest's promise was looked up, or that nonnumeric prose is appropriate. The hunter works on a copy and reports rather than fixes, separating original-failure replay from the failure boundary and inconclusive observations. See [G04, “Draft Replies from Lookups” and “Read an Error Report”][G04].

**Transfer:** decouple user requests from background inference, preserve identity and uncertainty, and validate evidence against stored state. **Do not infer:** a watcher restarts the machine, two watchers can safely write concurrently, a polling interval is an end-to-end deadline, or “do not edit” in a handoff removes tool authority. The guide explicitly limits these claims.

### G05: minimal external authority and governed optimization

A guide helps visitors discover existing safe actions; it does not create those actions or guarantee discovery. The desk has only three tools, uses the visitor's identity, and cannot reserve or move money. Public knowledge is selected before inference. Confirmations and citations come from saved records and actual tool results, not model prose. Limits apply before inference, and the rest of the product stays available when the desk budget closes it. See [G05, “Publish a short guide for visiting agents,” “Why build more than a guide,” “Build the confirmation from the saved record,” and “Guard the door before a model wakes up”][G05].

Sealed cases test promises that ordinary checks miss. Access restrictions are tested with an outside control. A no-tools Trainer sees practice checks, never hidden questions or scores, and stops at code-enforced caps. Deployment requires both checks and a human approval bound to the same knowledge fingerprint, with the previous version retained. See [G05, “Seal the Cases and Run Them Unasked” and “Let a Trainer Climb, Behind Two Keys”][G05].

**Transfer:** narrow authority, state-based evidence, negative controls, immutable evaluation, and exact-version approvals. **Defer:** a front desk, MCP surface, sealed-case service, trainer, or deployment machinery absent an agreed need. The guide leaves production identity and traffic concerns for later; it is not a production-readiness certificate.

## 7. Foundations first; autonomy only after evidence

This is a proposed sequencing framework, not an implementation plan or authorization to create the listed artifacts.

| Stage | Foundation or experiment | Evidence needed before increasing authority |
| --- | --- | --- |
| Day-one foundation | Clarify intended outcomes, non-goals, data boundaries, and unresolved decisions. Define a few shared terms. | The human can distinguish accepted requirements from suggestions and unknowns. |
| Day-one foundation | Establish a minimal reproducible build/check loop once implementation choices are made. | A real baseline runs; its failures and unsupported environments are explicit. |
| Day-one foundation | One writer, small changes, focused sessions, and source-backed task notes. | Work can be reviewed and resumed without relying on one chat's memory. |
| Early capability | A disposable fixture environment and one agreed end-to-end journey. | Known-good behavior passes; deliberate wrong behavior fails; real user data stays untouched. |
| Earned automation | One bounded, useful check or report triggered by a real event. | It produces actionable evidence, handles duplicates/outages, stays within budget, and can be disabled. |
| Conditional scaling | Read-only advisers or domain experts; later, concurrent editing if justified. | Measured context or throughput benefit outweighs coordination, cost, and collision risk. |
| Later autonomy | Background mutation or self-improvement. | Independent gates, least privilege, durable recovery, exact-version approval, rollback, and held-out evaluation hold under failure tests. |
| Separate product choice | Embedded AI or access for users' agents. | Agreed user value plus privacy, authorization, latency, cost, and reliability evidence. Engineering automation alone is not that evidence. |

The course itself supports restraint: [L06, “Takeaways”][L06] recommends a few well-built checks rather than all gates at once; [G03, introduction][G03] warns against over-architecture; [G05, “Find Your Next Agent”][G05] makes suggestions evidence-backed and human-selected. By contrast, [L11, “Autonomy”][L11] proposes full autonomy as a design lens. That aspirational lens is not a day-one delivery requirement.

### Gates before any future background mutation

If such work is later chosen, require:

- A clear event identity and a durable task/result record.
- Repeat-safe writes and tests at the save/checkpoint boundary.
- A defined concurrency model; one worker unless multi-worker safety is proven.
- Bounded retries, time, spend, and resource usage.
- A reachable stop/cancel path and an owner for escalation.
- Explicit records of active routines and where they run.
- Least-privilege tools, scoped credentials, and no self-granted authority.
- Tests for restart, missing dependencies, invalid answers, stale context, and failed verification.
- A recovery procedure that has actually been exercised.

These recommendations draw on [L11, “Runtime,” “State,” “Control,” and “Observation and Recovery”][L11], [L12, “Operations”][L12], [L14, “Events,” “Hooks,” and “Pipelines”][L14], and [L06, “Verification”][L06]. They do not prescribe a durable runtime, database, queue, cloud service, or deployment host.

## 8. Claims to qualify rather than adopt

1. **Broad capability claims are rhetoric or experience reports, not project evidence.** Statements that agents can build almost anything, need few substantive corrections, or make manual coding obsolete appear in L09, L14, and L15. Their applicability to this rewrite must be established through observed results. See [L09, introduction][L09], [L14, introduction][L14], and [L15, introduction][L15].
2. **Context percentages are heuristics.** L01 suggests less than 30–40% for best performance; L02 illustrates restarting in a 30–50% “smart zone.” Neither is a measured universal limit for this project. Use actual task performance, not a copied percentage. See [L01, “Mechanics of Large Language Models”][L01] and [L02, “How does the context work?”][L02].
3. **Provider and harness preferences are examples, not decisions.** The course's Pi/Herdr, MCP, cloud, and framework suggestions do not establish the best stack here. It also acknowledges native-harness optimization tradeoffs and portable adapters. See [L04, “Harnesses” and “Teamwork”][L04] and [L12, “Configuration” and “Portability”][L12].
4. **Small-model savings require task-level evaluation.** G02 reports summary overstatement until a model change. G04 compares ownership and money-review failures separately. Price per token, an overall average, or a model's confidence is insufficient. Measure accepted outcomes, latency, total cost including checks/retries, and harmful misses. See [L04, “Settings”][L04], [G02, “The Issues Widget”][G02], and [G04, “Read the misses, not just the score”][G04].
5. **Reported thresholds and timings are not portable guarantees.** G04's 0.30/0.70 thresholds and fresh-set result do not validate another inbox; the guide explicitly notes its fresh set did not distinguish a 0.30 cut from 0.50. G05's request, rate, and daily-budget defaults are judgments for a small example. See [G04, “Read the misses, not just the score”][G04] and [G05, “Guard the door before a model wakes up”][G05].
6. **Durability is not universal exactly-once delivery.** L11 describes durable runs and keyed outboxes as preventing repeated effects. That describes those examples' design; any real external effect still needs verified idempotency, receipt handling, and crash-boundary tests. A bookmark does not prove safe concurrency or automatic restart. See [L11, “Runtime”][L11] and [G04, “Wake a Job” and “Test the watcher, not just the model”][G04].
7. **Defense layers reduce risk; they do not solve prompt injection.** Sanitizers, model scanners, and output filters in L05 are reported defenses, not guarantees. A sandbox may still permit exfiltration or external effects. Denied capabilities and data minimization are stronger than polite refusal alone. See [L05, “System security”][L05], [L12, “Configuration”][L12], and [G05, “Give a pushy stranger nothing to say yes with”][G05].
8. **A local hook is not a mandatory release gate.** G05's post-commit and post-merge hooks report but never undo commits; they can be skipped. The guide recommends running checks where a team merges. Do not describe the demonstration as preventing all bad changes from landing. See [G05, “Run it without being asked”][G05].
9. **A fingerprint binds only what it covers.** G05 binds the knowledge files in its two-key example. That is not automatically the whole executable behavior. A stronger future deployment gate should account for code, tools, model/settings, environment, and relevant inputs, and invalidate evidence when those change. This is a recommendation extending [G05, “Two keys”][G05] with the run-provenance concerns in [L12, “Operations”][L12].
10. **The export contains at least one contradictory result statement.** G05 says deliberately broken desks should fail, then says “each broken desk failed 0 of 3” in its worked-example note. That wording contradicts the surrounding explanation. Without the underlying results, do not silently reinterpret it as a verified failure rate. See [G05, “Turn the visits into checks”][G05].
11. **Different evidence checks cover different properties.** G05 says the worked confirmation agreement check compares reference and total, not dates or expiry. Its Trainer example also did not demonstrate overfitting caught by sealed cases: the watered-down starting version already passed them. Keep these limits visible. See [G05, “Build the confirmation from the saved record” and “Watch it climb, and watch it stall”][G05].
12. **The course's knowledge-base example is not this product's charter.** L03's agent-managed, remote, self-evolving personal knowledge base, mostly read through Obsidian, is one scenario with its own assumptions. It does not justify making this reader agent-owned, remote-only, or a writer to the user's vault. See [L03, “Text Files and Cloud Platforms” and “An example”][L03].

## 9. Next human decisions—not decisions taken here

The research suggests clarifying these before choosing an implementation:

- What makes the rewrite successful for its intended user, and what behavior is explicitly outside scope?
- Which existing reader behaviors or data formats must be preserved, if any?
- What data may development agents and test tools access? What must never leave the device or environment?
- Is the present goal only AI-native engineering, or is product AI or external agent access also under consideration?
- Which user journey should provide the first observable acceptance baseline?
- Which actions or releases require human approval regardless of test results?

The missing S02 lessons are a limitation for deeper claims about agent implementation, memory, tool design, and evaluations. Recovering them would improve course coverage, but it is not necessary to treat the available safety and verification practices as hypotheses worth testing. No missing lesson title or content has been reconstructed as fact.

**Bottom line:** a fresh start can make intent, evidence, and safe agent access first-class engineering concerns. It does not require a fleet, a new control plane, or AI in the product. Earn automation through observed outcomes, and keep every increase in authority paired with a stronger way to detect and contain failure.

## Local source links

[L01]: </home/whl/mega/AGENTS.md>
[L02]: </home/whl/mega/lesson.md>
[L03]: </home/whl/mega/lesson (1).md>
[L04]: </home/whl/mega/lesson (2).md>
[L05]: </home/whl/mega/lesson (3).md>
[D05]: </home/whl/mega/lesson (4).md>
[L10]: </home/whl/mega/lesson (5).md>
[L06]: </home/whl/mega/lesson (6).md>
[L07]: </home/whl/mega/lesson (7).md>
[L08]: </home/whl/mega/lesson (8).md>
[L09]: </home/whl/mega/lesson (9).md>
[L11]: </home/whl/mega/lesson (10).md>
[L12]: </home/whl/mega/lesson (11).md>
[L13]: </home/whl/mega/lesson (12).md>
[L14]: </home/whl/mega/lesson (13).md>
[L15]: </home/whl/mega/lesson (14).md>
[G01]: </home/whl/mega/s04e01-mechanics-behind-autonomous-systems-build-guide.md>
[G02]: </home/whl/mega/s04e02-building-portable-agent-control-planes-build-guide.md>
[G03]: </home/whl/mega/s04e03-orchestrating-autonomous-agent-teams-build-guide.md>
[G04]: </home/whl/mega/s04e04-automating-work-beyond-code-build-guide.md>
[G05]: </home/whl/mega/s04e05-building-self-improving-engineering-systems-build-guide.md>
