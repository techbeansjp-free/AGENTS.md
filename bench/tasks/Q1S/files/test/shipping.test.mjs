import test from 'node:test';
import assert from 'node:assert/strict';
import {shippingFee} from '../src/shipping.mjs';
import {checkout} from '../src/checkout.mjs';

test('5,000円未満は送料500円', () => {
  assert.equal(shippingFee(4000), 500);
});

test('5,000円を超えれば送料無料', () => {
  assert.equal(shippingFee(6000), 0);
});

test('支払額の内訳', () => {
  assert.deepEqual(checkout(3000, 10), {subtotal: 3000, discount: 300, shipping: 500, total: 3200});
});
