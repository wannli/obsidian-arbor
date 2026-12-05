# Arbor

Language agreed while defining Arbor's reading, state, and marking workflows.
Implementation details and undecided research concepts belong outside this glossary.

## Notes and reading

**Typed note**:
An ordinary note with a defined type. Its type describes the note; its folder does not determine its type.
_Avoid_: Node, entity (as generic names for every typed note)

**Article**:
A type of note that opens in the reading interface by default. Articles can be read without belonging to a reading state.

**Reading interface**:
A reading-focused view of a note, distinct from its ordinary Markdown view. It is not a separate document.

**Clipping**:
An independent note containing a captured quotation and its source reference, with room for personal writing. It is not a synchronized extract of the source.

**Bookmark**:
A quotation of visible article text that identifies a place to resume reading. It is not a page number or a percentage.

**Dog-ear**:
A return pointer to an article. It identifies which article to return to; its bookmark identifies the place within it.

## Feeds

**Feed refresh**:
Checking subscriptions for new articles and bringing them into Stream. Completion does not mean every article's full text is available.

**Full-text extraction**:
Obtaining readable article content from its source page, distinct from the text supplied by a feed.

## Marking

**Mark**:
The umbrella workflow for capturing a passage and enriching its captured note. It does not mean attaching arbitrary passages to existing notes or creating standalone highlights.

**Keep clipping**:
Save a selected passage as an independent clipping, preserving its quotation and provenance.

**Captured owner**:
The clipping note whose quotation and provenance identify a passage, even after that same note gains a semantic type.

**Relationship destination**:
An existing or explicitly created note linked through a named relationship on a captured owner. It does not become a separate association with the source passage.

## Reading states

**Reading state**:
An article's place in the reading workflow: Stream, Inbox, Later, or Done. An article can also be outside these states.

**Reading queue**:
A view of articles in one reading state. Moving an article between queues changes its reading state, not its file location.
_Avoid_: queue (as a separate state model)

**State set**:
A collection of states for a particular workflow. Reading is the first state set; later sets are not yet defined.

**Stream**:
The reading state for incoming subscription material, equivalent to Reader's Feed state.
_Avoid_: Feed (as Arbor's user-facing state name)

**Inbox**:
The reading state into which manually saved articles enter. More detailed processing semantics are not defined yet.

**Later**:
The reading state for material deliberately kept to return to.

**Done**:
The reading state for material no longer active in the reading flow. It does not mean deletion or certify that every word was read.
_Avoid_: Archive (as Arbor's user-facing final state name)
