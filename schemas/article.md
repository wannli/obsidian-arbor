---
fields:
  - name: articles_source
    id: articles-articles-source
    type: Input
    options: {}
    path: ''
  - name: articles_edition
    id: articles-articles-edition
    type: Input
    options: {}
    path: ''
  - name: articles_sequence
    id: articles-articles-sequence
    type: Number
    options: {}
    path: ''
  - name: publication
    id: articles-publication
    type: Input
    options: {}
    path: ''
  - name: edition
    id: articles-edition
    type: Input
    options: {}
    path: ''
  - name: reading
    id: arbor-article-reading
    type: Select
    options:
      - stream
      - inbox
      - later
      - done
    path: ''
  - name: extraction
    id: arbor-article-extraction
    type: Select
    options:
      - pending
      - complete
      - failed
    path: ''
  - name: url
    id: arbor-article-url
    type: Input
    options: {}
    path: ''
  - name: title
    id: arbor-article-title
    type: Input
    options: {}
    path: ''
  - name: published
    id: arbor-article-published
    type: Input
    options: {}
    path: ''
  - name: feed
    id: arbor-article-feed
    type: Input
    options: {}
    path: ''
  - name: topics
    id: arbor-article-topics
    type: MultiInput
    options: {}
    path: ''
  - name: bookmark
    id: arbor-article-bookmark
    type: Input
    options: {}
    path: ''
  - name: video_cache_status
    id: arbor-article-video-cache-status
    type: Input
    options: {}
    path: ''
  - name: video_cache_error
    id: arbor-article-video-cache-error
    type: Input
    options: {}
    path: ''
  - name: playback_seconds
    id: arbor-article-playback-seconds
    type: Number
    options: {}
    path: ''
  - name: dog_ear
    id: arbor-article-dog-ear
    type: Boolean
    options: {}
    path: ''
  - name: error
    id: arbor-article-error
    type: Input
    options: {}
    path: ''
---

# Article

Arbor's supplied article schema. Reading and extraction have no schema defaults.
An article can be read without a URL or reading state.

`video_cache_status` records the desktop cache job: `queued`, `downloading`,
`encoding`, `cached`, `failed`, or `not_cached`. `video_cache_error` holds a short
failure reason and is cleared on a new attempt or success. Neither field has a
default. These fields sync with the note; each device still checks its local MP4
before showing **Cached** or using local playback.
