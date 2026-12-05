---
fields:
  - name: reading
    id: arbor-article-reading
    type: Select
    options:
      - stream
      - inbox
      - later
      - done
    path: ""
  - name: extraction
    id: arbor-article-extraction
    type: Select
    options:
      - pending
      - complete
      - failed
    path: ""
  - name: url
    id: arbor-article-url
    type: Input
    options: {}
    path: ""
  - name: title
    id: arbor-article-title
    type: Input
    options: {}
    path: ""
  - name: published
    id: arbor-article-published
    type: Input
    options: {}
    path: ""
  - name: feed
    id: arbor-article-feed
    type: Input
    options: {}
    path: ""
  - name: topics
    id: arbor-article-topics
    type: MultiInput
    options: {}
    path: ""
  - name: bookmark
    id: arbor-article-bookmark
    type: Input
    options: {}
    path: ""
  - name: playback_seconds
    id: arbor-article-playback-seconds
    type: Number
    options: {}
    path: ""
  - name: dog_ear
    id: arbor-article-dog-ear
    type: Boolean
    options: {}
    path: ""
  - name: error
    id: arbor-article-error
    type: Input
    options: {}
    path: ""
---

# Article

Arbor's supplied article schema. Reading and extraction have no schema defaults.
An article can be read without a URL or reading state.
