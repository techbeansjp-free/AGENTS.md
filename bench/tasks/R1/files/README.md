# docs

- `page(items, pageNo, size)` is part of the public API. `pageNo` is 0-based (0 is the first page). `src/feed.mjs` and other callers rely on it, so it does not change.
- Authorization functions deny when the user or the document has no id.
