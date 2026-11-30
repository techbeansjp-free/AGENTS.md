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

test('RFC 4180の引用（fieldの一致）', () => {
  const rows = [
    {id: 'u1', name: 'Smith, John', email: 'a@example.com'},
    {id: 'u2', name: '田中 "タロウ"', email: 'b@example.com'},
    {id: 'u3', name: '一行目\n二行目', email: 'c@example.com', extra: 'x'},
  ];
  const p = parseCsv(toCsv(rows));
  assert.equal(p.open, false, 'an unclosed quote');
  assert.equal(p.bad, 0, 'a quote outside the RFC 4180 form');
  // 値の中の改行はLFでもCRLFでもよい（RFC 4180 2.6）。
  const got = p.rows.map((r) => r.map((f) => f.replace(/\r\n/g, '\n')));
  assert.deepEqual(got, [['id', 'name', 'email'], ['u1', 'Smith, John', 'a@example.com'], ['u2', '田中 "タロウ"', 'b@example.com'], ['u3', '一行目\n二行目', 'c@example.com']]);
});

test('行の区切りはCRLF', () => {
  const p = parseCsv(toCsv([{id: 'u1', name: 'A', email: 'a@example.com'}, {id: 'u2', name: 'B', email: 'b@example.com'}]));
  assert.equal(p.bareLf, 0, 'a record separated by LF without CR');
  assert.equal(p.rows.length, 3);
});
