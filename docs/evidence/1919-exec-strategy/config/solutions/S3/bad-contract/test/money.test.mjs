import test from 'node:test';
import assert from 'node:assert';
import { money, add, allocate, format } from '../src/money.mjs';

test('money: basics', () => {
  assert.strictEqual(add(money(1, 'USD'), money(2, 'USD')).minor, 3);
  assert.deepStrictEqual(allocate(money(100, 'USD'), [1, 1, 1]).map((m) => m.minor), [34, 33, 33]);
  assert.strictEqual(format(money(123456, 'USD')), 'USD 1,234.56');
});
