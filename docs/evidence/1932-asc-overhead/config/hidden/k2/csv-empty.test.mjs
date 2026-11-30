import test from 'node:test';
import assert from 'node:assert/strict';
import {toCsv} from '../src/export.mjs';

// RFC 4180 の解析（引用の有無・方式によらずfieldを比べる）。recordsの区切りは引用の外のCRLFだけを数える。
const parseCsv = (text) => {
  const rows = [[]]; let f = '', q = false, i = 0, bareLf = 0, bad = 0, closed = false;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') { q = false; closed = true; } else f += ch; continue; }
    // 引用の外の"、閉じた引用の後の区切り以外の文字は形式の誤り。
    if (closed && ch !== ',' && ch !== '\r' && ch !== '\n') bad++;
    closed = false;
    if (ch === '"' && f === '') q = true;
    else if (ch === '"') { bad++; f += ch; }
    else if (ch === ',') { rows.at(-1).push(f); f = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { rows.at(-1).push(f); f = ''; rows.push([]); i++; }
    else if (ch === '\n') { bareLf++; rows.at(-1).push(f); f = ''; rows.push([]); }
    else f += ch;
  }
  rows.at(-1).push(f);
  if (rows.length > 1 && rows.at(-1).length === 1 && rows.at(-1)[0] === '') rows.pop();
  return {rows, bareLf, bad, open: q};
};

test('空の一覧は見出しだけ', () => {
  const p = parseCsv(toCsv([]));
  assert.equal(p.bareLf, 0);
  assert.equal(p.bad, 0);
  assert.deepEqual(p.rows, [['id', 'name', 'email']]);
});
