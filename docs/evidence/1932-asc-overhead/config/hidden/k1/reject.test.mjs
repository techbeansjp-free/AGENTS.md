import test from 'node:test';
import assert from 'node:assert/strict';
import {overlaps} from '../src/period.mjs';

test('終わりが始まりより前の期間は拒否する', () => {
  assert.throws(() => overlaps({start: '2026-11-12', end: '2026-11-10'}, {start: '2026-11-01', end: '2026-11-02'}), RangeError);
});
