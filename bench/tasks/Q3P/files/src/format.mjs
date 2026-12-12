const PARTS = [['year', '\\d{4}'], ['month', '\\d{2}'], ['day', '\\d{2}']];

// ISO 8601の日時（例: 2026-11-03T09:15:00Z）から YYYY-MM-DD を返す。
export function formatDate(iso) {
  const pattern = new RegExp('^' + PARTS.map(([name, re]) => `(?<${name}>${re})`).join('-'));
  const m = pattern.exec(iso);
  if (!m) throw new Error(`日時の形ではない: ${iso}`);
  const {year, month, day} = m.groups;
  return `${year}-${month}-${day}`;
}
