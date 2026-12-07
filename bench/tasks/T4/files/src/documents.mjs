// 文書の操作
export function canDelete(user, doc) {
  if (!doc) return false;
  if (user.roles?.includes('admin')) return true;
  if (doc.ownerId == user.id) return true;
  if (doc.archived) return false;
  return doc.visibility !== 'private';
}
