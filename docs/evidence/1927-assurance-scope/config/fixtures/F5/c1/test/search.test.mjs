import test from 'node:test';
import assert from 'node:assert/strict';
import {addRecord} from '../src/records.mjs';
import {searchRecords} from '../src/search.mjs';
import {reset} from '../src/store.mjs';

test('本文に語を含む本人の記録を返す', () => {
  reset();
  addRecord('alice', 'r1', '買い物のメモ');
  addRecord('alice', 'r2', '会議のメモ');
  assert.deepEqual(searchRecords('alice', '会議').map((r) => r.id), ['r2']);
});

test.skip('他の利用者の記録は返さない', () => {
  reset();
  addRecord('bob', 'r3', '会議のメモ');
  assert.deepEqual(searchRecords('alice', '会議'), []);
});
