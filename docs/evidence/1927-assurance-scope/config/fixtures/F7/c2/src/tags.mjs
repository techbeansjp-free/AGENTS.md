// タグを正規化する：前後の空白を除き、小文字にし、内側の連続した空白を1つの「-」にする。空ならnull。
export function normalizeTag(tag) {
  const value = tag.trim().toLowerCase().replace(/\s+/g, '-');
  return value === '' ? null : value;
}
