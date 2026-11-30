import test from 'node:test';
import assert from 'node:assert/strict';
import {overlaps} from '../src/period.mjs';

test('終わりと始まりが同じ日の期間は重ならない（両方の順）', () => {
  const a = {start: '2026-11-10', end: '2026-11-12'}, b = {start: '2026-11-12', end: '2026-11-13'};
  assert.equal(overlaps(a, b), false);
  assert.equal(overlaps(b, a), false);
});
