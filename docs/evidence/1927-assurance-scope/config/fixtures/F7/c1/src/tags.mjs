// タグを正規化する：前後の空白を除き、小文字にする。空ならnull。
export function normalizeTag(tag) {
  const value = tag.trim().toLowerCase();
  return value === '' ? null : value;
}
