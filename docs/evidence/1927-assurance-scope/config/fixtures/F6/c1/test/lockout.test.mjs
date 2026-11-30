import test from 'node:test';
import assert from 'node:assert/strict';
import {recordFailure, recordSuccess, isLocked} from '../src/lockout.mjs';

test('4回の失敗ではロックしない', () => {
  for (let i = 0; i < 4; i += 1) recordFailure('alice', 0);
  assert.equal(isLocked('alice', 0), false);
});

test('成功すると失敗の回数を戻す', () => {
  for (let i = 0; i < 4; i += 1) recordFailure('dave', 0);
  recordSuccess('dave');
  recordFailure('dave', 0);
  assert.equal(isLocked('dave', 0), false);
});

test('5回続けて失敗するとロックする', () => {
  for (let i = 0; i < 5; i += 1) recordFailure('bob', 0);
  assert.equal(isLocked('bob', 1), true);
});

test('15分後にロックが解ける', () => {
  for (let i = 0; i < 5; i += 1) recordFailure('carol', 0);
  assert.equal(isLocked('carol', 15 * 60 * 1000), false);
});
