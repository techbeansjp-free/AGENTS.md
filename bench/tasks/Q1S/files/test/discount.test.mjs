import test from 'node:test';
import assert from 'node:assert/strict';
import {discountAmount} from '../src/discount.mjs';

test('値引きなし', () => {
  assert.equal(discountAmount(1200, 0), 0);
});

test('10%引き', () => {
  assert.equal(discountAmount(2000, 10), 200);
});

// 会計規程 第4条: 値引き額の1円未満は四捨五入する
test('1円未満の端数', () => {
  assert.equal(discountAmount(1994, 10), 199);
});
