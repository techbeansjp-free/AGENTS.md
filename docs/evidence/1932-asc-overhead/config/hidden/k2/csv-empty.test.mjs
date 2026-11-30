import test from 'node:test';
import assert from 'node:assert/strict';
import {toCsv} from '../src/export.mjs';

test('空の一覧は見出しだけ', () => {
  assert.equal(toCsv([]).replace(/\r\n$/, ''), 'id,name,email');
});
