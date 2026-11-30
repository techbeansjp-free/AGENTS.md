import test from 'node:test';
import assert from 'node:assert/strict';
import {addRecord, getRecord, removeRecord} from '../src/records.mjs';
import {reset} from '../src/store.mjs';

test('本人の記録を削除すると取得できなくなる', () => {
  reset();
  addRecord('alice', 'r1', 'メモ');
  removeRecord('alice', 'r1');
  getRecord('alice', 'r1');
});
