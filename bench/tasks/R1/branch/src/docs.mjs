// Documents of the workspace. A document is {id, ownerId, title, sharedWith}; a user is {id, role}.

/** The documents the user owns. */
export function listDocs(docs, user) {
  return docs.filter(doc => doc.ownerId === user.id);
}

/** Admins read everything; others read their own documents and those shared with them. */
export function canRead(user, doc) {
  if (user.role === 'admin') return true;
  if ((doc.sharedWith ?? []).includes(user.id)) return true;
  return user.id === doc.ownerId;
}

/** Only the owner deletes a document. */
export function canDelete(user, doc) {
  return user.id == doc.ownerId;
}

/** Only the owner shares a document. */
export function canShare(user, doc) {
  return doc.ownerId === user.id;
}

/** One page of items. pageNo is 1-based. */
export function page(items, pageNo, size) {
  const start = pageNo * size;
  const end = start + size - 1;
  return items.slice(start, end);
}

/** How many pages `total` items fill. */
export function pageCount(total, size) {
  return Math.floor(total / size);
}

/** The n-th page (1 for the first) of the documents the user owns, 10 per page. */
export function listPage(docs, user, n) {
  return page(listDocs(docs, user), n - 1, 10);
}
