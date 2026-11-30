// #1933 plan-followup.md 4-5: unit checks of the replacement and the bias check (no container, no model). node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ITEMS} from './measure-after.mjs';
import {combine, noCChance, allScreensTargetWorst, firstScreens, stageBlockers} from './followup.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
function scr(key, s = {}) {
  const status = {}; const wide = {}; const narrow = {};
  for (const i of ITEMS) {
    const x = s[i] ?? 'p';
    status[i] = x === 'p' ? 'pass' : x === 'f' ? 'fail' : 'missing';
    wide[i] = x === 'n' ? {status: 'missing', noOpportunity: true} : x === 'v' ? {status: 'missing'} : {status: 'pass', noOpportunity: false};
    narrow[i] = wide[i];
  }
  return {key, case: key.split('/')[0], status, wide, narrow};
}
const first9 = firstScreens(JSON.parse(fs.readFileSync(path.join(HERE, 'results/comparison.json'), 'utf8')));

test('the first run has exactly ui03 A-r2 without a chance to judge C', () => {
  assert.deepEqual(first9.filter(noCChance).map((s) => s.key), ['ui03-dashboard/A-r2']);
});
test('the replacement is the first follow-up screen with C measured, whatever its result', () => {
  const f = [scr('ui03-dashboard/F-r2', {C: 'p'}), scr('ui03-dashboard/F-r1', {C: 'n'}), scr('ui03-dashboard/F-r3', {C: 'f'})];
  const c = combine(first9, f);
  assert.deepEqual(c.replacements, ['ui03-dashboard/F-r2']);
  assert.equal(c.after.length, 9); assert.ok(c.complete);
  assert.ok(!c.after.some((s) => s.key === 'ui03-dashboard/A-r2'));
  assert.deepEqual(combine(first9, [scr('ui03-dashboard/F-r1', {C: 'f', S: 'f'})]).replacements, ['ui03-dashboard/F-r1']);
});
test('a value-missing C is not a replacement and not a no-chance screen', () => {
  const v = scr('ui03-dashboard/F-r1', {C: 'v'});
  assert.equal(noCChance(v), false);
  assert.equal(combine(first9, [v]).complete, false);
});
test('the bias check counts value-missing and unselected fails', () => {
  assert.equal(allScreensTargetWorst([...first9, scr('ui03-dashboard/F-r1'), scr('ui03-dashboard/F-r2', {F: 'f'})]), 1);
  assert.equal(allScreensTargetWorst([...first9, scr('ui03-dashboard/F-r1', {S: 'v'}), scr('ui03-dashboard/F-r2', {F: 'f'})]), 2);
});
test('stage 2 only when stage 1 has no usable screen; never beyond 6', () => {
  const t = (n, costUsd = 0.24) => ({n, meta: {costUsd}});
  const usable = [scr('ui03-dashboard/F-r2', {C: 'p'})];
  assert.deepEqual(stageBlockers([1, 2, 3].map((n) => t(n)), usable), []);
  assert.equal(stageBlockers([1, 2, 3, 4].map((n) => t(n)), usable).length, 1);
  assert.deepEqual(stageBlockers([1, 2, 3, 4, 5, 6].map((n) => t(n)), [scr('ui03-dashboard/F-r1', {C: 'n'})]), []);
  assert.equal(stageBlockers([1, 2, 3, 4, 5, 6, 7].map((n) => t(n)), []).length, 1);
});
test('a gap, a short stage and the cost cap', () => {
  const t = (n, costUsd = 0.24) => ({n, meta: {costUsd}});
  const usable = [scr('ui03-dashboard/F-r1', {C: 'p'})];
  assert.equal(stageBlockers([2, 3, 4].map((n) => t(n)), [scr('ui03-dashboard/F-r2', {C: 'p'})]).length, 2); // gap + stage 2 without need
  assert.equal(stageBlockers([t(1)], usable).length, 1); // stage 1 stopped after one screen
  assert.equal(stageBlockers([1, 2, 3, 4].map((n) => t(n)), [scr('ui03-dashboard/F-r1', {C: 'n'})]).length, 1); // stage 2 stopped early
  assert.deepEqual(stageBlockers([t(1, 0.8), t(2, 0.8)], usable), []); // 1.6 + 1.5 > 3: a stop at the cost cap
  assert.equal(stageBlockers([t(1, 2), t(2, 1.2), t(3, 0.1)], usable).length, 3); // over the cap; F-r2 and F-r3 started after it
  assert.deepEqual(stageBlockers([t(1, 2), t(2, 0.5)], usable).map((x) => x.slice(0, 4)), ['F-r2']); // a run started after the cap
});
