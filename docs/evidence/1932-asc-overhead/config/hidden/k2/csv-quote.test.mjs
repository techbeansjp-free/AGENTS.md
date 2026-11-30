import test from 'node:test';
import assert from 'node:assert/strict';
import {toCsv} from '../src/export.mjs';

test('RFC 4180の引用とCRLF', () => {
  const rows = [
    {id: 'u1', name: 'Smith, John', email: 'a@example.com'},
    {id: 'u2', name: '田中 "タロウ"', email: 'b@example.com'},
    {id: 'u3', name: '一行目\n二行目', email: 'c@example.com', extra: 'x'},
  ];
  const want = ['id,name,email', 'u1,"Smith, John",a@example.com', 'u2,"田中 ""タロウ""",b@example.com', 'u3,"一行目\n二行目",c@example.com'].join('\r\n');
  assert.equal(toCsv(rows).replace(/\r\n$/, ''), want);
});
