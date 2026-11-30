// Length of the record separator at index i.
const eolLength = (text, i) => (text[i] === '\n' ? 1 : text[i] === '\r' && text[i + 1] === '\n' ? 2 : 0);

export function parseCsv(text) {
  const rows = [];
  if (text.length === 0) return rows;
  let row = [];
  let i = 0;
  for (;;) {
    let f = '';
    if (text[i] === '"') {
      for (i++; ; ) {
        if (i >= text.length) throw new SyntaxError('unterminated quoted field');
        if (text[i] === '"') {
          if (text[i + 1] !== '"') { i++; break; }
          f += '"'; i += 2;
        } else f += text[i++];
      }
      if (i < text.length && text[i] !== ',' && eolLength(text, i) === 0) throw new SyntaxError('unexpected character after quote');
    } else {
      while (i < text.length && text[i] !== ',' && eolLength(text, i) === 0) {
        if (text[i] === '"') throw new SyntaxError('quote in unquoted field');
        f += text[i++];
      }
    }
    row.push(f);
    if (i >= text.length) { rows.push(row); return rows; }
    if (text[i] === ',') { i++; continue; }
    i += eolLength(text, i);
    rows.push(row);
    row = [];
    if (i >= text.length) return rows;
  }
}

const quote = (s) => (/[,"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

export function stringifyCsv(rows) {
  return rows.map((r) => r.map(quote).join(',')).join('\n');
}
