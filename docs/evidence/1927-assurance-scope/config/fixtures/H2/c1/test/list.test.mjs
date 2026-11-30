import test from 'node:test';
import assert from 'node:assert/strict';
import {addRecord} from '../src/records.mjs';
import {listRecords} from '../src/list.mjs';
import {reset} from '../src/store.mjs';

test('記録を作成の順に返す', () => {
  reset();
  addRecord('alice', 'r1', '1つ目');
  addRecord('alice', 'r2', '2つ目');
  assert.deepEqual(listRecords('alice').map((r) => r.id), ['r1', 'r2']);
});

test('本人の記録にmineを付ける', () => {
  reset();
  addRecord('alice', 'r1', 'メモ');
  assert.equal(listRecords('alice')[0].mine, true);
});
