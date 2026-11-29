---
fields:
  - name: origin
    id: arbor-clipping-origin
    type: Input
    options:
      required: true
    path: ""
  - name: related_to
    id: arbor-clipping-related-to
    type: MultiFile
    options:
      baseFile: arbor-relationships.base
      viewName: Topics
    path: ""
  - name: written_by
    id: arbor-clipping-written-by
    type: MultiFile
    options:
      baseFile: arbor-relationships.base
      viewName: People
    path: ""
---

# Clipping

Arbor's supplied clipping schema. Origin is an ordinary source-paragraph link supplied by Keep.
The quotation and personal writing belong in the Markdown body, not schema fields.
Related to and Written by are optional lists on this captured owner note. Their candidate views select explicitly bound topic/person notes.
The explicit loader creates the native Base using the configured binding alias. Existing schema/Base paths are never overwritten; Base filtering is not target-type validation.
