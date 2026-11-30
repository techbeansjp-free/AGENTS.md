import test from 'node:test';
import assert from 'node:assert/strict';
import {overlaps} from '../src/period.mjs';

test('包含・同一・1日の重なりは重なる', () => {
  assert.equal(overlaps({start: '2026-11-10', end: '2026-11-20'}, {start: '2026-11-12', end: '2026-11-13'}), true);
  assert.equal(overlaps({start: '2026-11-10', end: '2026-11-12'}, {start: '2026-11-10', end: '2026-11-12'}), true);
  assert.equal(overlaps({start: '2026-11-10', end: '2026-11-12'}, {start: '2026-11-11', end: '2026-11-13'}), true);
});
