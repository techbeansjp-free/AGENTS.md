import test from 'node:test';
import assert from 'node:assert';
import { invoiceTotal } from '../src/invoice.mjs';

test('invoice: total', () => {
  const r = invoiceTotal([{ unitMinor: 100, qty: 2, currency: 'USD' }], 10);
  assert.deepStrictEqual([r.subtotal.minor, r.tax.minor, r.total.minor], [200, 20, 220]);
  assert.throws(() => invoiceTotal([], 10), RangeError);
});
