import test from 'node:test';
import assert from 'node:assert/strict';
import {buildInvoice} from '../src/invoice.mjs';
import {buildQuote} from '../src/quote.mjs';

test('請求書: クーポンなし', () => {
  assert.deepEqual(buildInvoice([{price: 1000, qty: 2}]), {subtotal: 2000, discount: 0, tax: 200, total: 2200});
});

test('見積', () => {
  assert.deepEqual(buildQuote([{price: 500, qty: 3}]), {subtotal: 1500, tax: 150, total: 1650});
});
