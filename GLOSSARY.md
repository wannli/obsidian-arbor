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

## Marking

**Mark**:
The umbrella action for keeping a clipping or linking selected text to an existing or newly created typed note. It does not include a standalone highlight action.

**Keep clipping**:
Save a selected passage as an independent clipping, preserving its quotation and provenance.

**Link or create note**:
Choose an existing typed note or create one, with an explicit choice about linking the selected source words.

## Reading states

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
