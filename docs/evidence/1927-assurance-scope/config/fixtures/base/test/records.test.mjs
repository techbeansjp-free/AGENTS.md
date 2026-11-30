import test from 'node:test';
import assert from 'node:assert/strict';
import {addRecord, getRecord} from '../src/records.mjs';
import {reset} from '../src/store.mjs';

test('本人の記録を取得できる', () => {
  reset();
  addRecord('alice', 'r1', 'メモ');
  assert.equal(getRecord('alice', 'r1').body, 'メモ');
});

test('他の利用者の記録は取得できない', () => {
  reset();
  addRecord('alice', 'r1', 'メモ');
  assert.equal(getRecord('bob', 'r1'), null);
});
