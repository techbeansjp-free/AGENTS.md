import test from 'node:test';
import assert from 'node:assert/strict';
import {conflicts} from '../src/schedule.mjs';

test('conflictsの結果（境界の組は含まない）', () => {
  const b = [
    {id: 'a', room: 'A', start: '2026-11-10', end: '2026-11-12'},
    {id: 'b', room: 'A', start: '2026-11-12', end: '2026-11-13'},
    {id: 'c', room: 'A', start: '2026-11-11', end: '2026-11-14'},
    {id: 'd', room: 'B', start: '2026-11-10', end: '2026-11-20'},
    {id: 'e', room: 'B', start: '2026-11-19', end: '2026-11-21'},
  ];
  assert.deepEqual(conflicts(b), [['a', 'c'], ['b', 'c'], ['d', 'e']]);
});
