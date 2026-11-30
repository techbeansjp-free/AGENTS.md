import test from 'node:test';
import assert from 'node:assert';
import { money } from '../src/money.mjs';
import { splitBill } from '../src/split.mjs';

test('split: bill', () => {
  assert.deepStrictEqual(splitBill(money(10, 'USD'), 3).map((m) => m.minor), [4, 3, 3]);
  assert.throws(() => splitBill(money(1, 'USD'), 0), RangeError);
});
