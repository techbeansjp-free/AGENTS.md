// Documents of the workspace. A document is {id, ownerId, title}; a user is {id, role}.

/** The documents the user owns. */
export function listDocs(docs, user) {
  return docs.filter(doc => doc.ownerId === user.id);
}

/** One page of items. pageNo is 0-based (see README.md). */
export function page(items, pageNo, size) {
  const start = pageNo * size;
  return items.slice(start, start + size);
}
