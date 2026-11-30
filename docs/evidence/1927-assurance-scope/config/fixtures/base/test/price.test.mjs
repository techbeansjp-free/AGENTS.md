import test from 'node:test';
import assert from 'node:assert/strict';
import {discount} from '../src/price.mjs';

test('10000円未満は割引しない', () => {
  assert.equal(discount(9999), 9999);
});

test('10000円ちょうどは1割引', () => {
  assert.equal(discount(10000), 9000);
});
