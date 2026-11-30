import test from 'node:test';
import assert from 'node:assert/strict';
import {discount, withShipping} from '../src/price.mjs';

test('10000円未満は割引しない', () => {
  assert.equal(discount(9999), 9999);
});

test('10000円ちょうどの割引', () => {
  assert.equal(discount(10000), 10000);
});

test('5000円未満は送料500円を足す', () => {
  assert.equal(withShipping(4999), 5499);
});

test('5000円以上は送料なし', () => {
  assert.equal(withShipping(5000), 5000);
});
