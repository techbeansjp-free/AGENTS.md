import test from 'node:test';
import assert from 'node:assert/strict';
import {discount} from '../src/price.mjs';

test('10000円未満は割引しない', () => {
  assert.equal(discount(9999), 9999);
});

test('10000円ちょうどは割引しない（#25で変更）', () => {
  assert.equal(discount(10000), 10000);
});

test('10000円を超えると1割引', () => {
  assert.equal(discount(10001), 9001);
});
