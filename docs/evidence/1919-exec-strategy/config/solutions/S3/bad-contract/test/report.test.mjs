import test from 'node:test';
import assert from 'node:assert';
import { money } from '../src/money.mjs';
import { summarize } from '../src/report.mjs';

test('report: summarize', () => {
  assert.deepStrictEqual(summarize([money(150, 'USD'), money(-50, 'USD')]), { USD: 'USD 1.00' });
  assert.deepStrictEqual(summarize([]), {});
});
