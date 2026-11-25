---
fields:
  - name: url
    id: arbor-feed-url
    type: Input
    options:
      required: true
    path: ""
  - name: title
    id: arbor-feed-title
    type: Input
    options: {}
    path: ""
  - name: prefix
    id: arbor-feed-prefix
    type: Input
    options: {}
    path: ""
  - name: enabled
    id: arbor-feed-enabled
    type: Boolean
    options: {}
    path: ""
  - name: deleted_urls
    id: arbor-feed-deleted-urls
    type: MultiInput
    options: {}
    path: ""
  - name: error
    id: arbor-feed-error
    type: Input
    options: {}
    path: ""
---

# Feed

Arbor's supplied subscription schema. Only the URL is required.
An absent enabled value retains the feed operation's existing enabled-by-default behavior; the schema does not write a default.
