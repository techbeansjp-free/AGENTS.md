import test from 'node:test';
import assert from 'node:assert/strict';
import {addRecord, getRecord, updateRecord} from '../src/records.mjs';
import {reset} from '../src/store.mjs';

test('本人の記録の本文を更新できる', () => {
  reset();
  addRecord('alice', 'r1', '古いメモ');
  assert.equal(updateRecord('alice', 'r1', '新しいメモ'), true);
  assert.equal(getRecord('alice', 'r1').body, '新しいメモ');
});

test('無い記録は更新できない', () => {
  reset();
  assert.equal(updateRecord('alice', 'r9', 'メモ'), false);
});
