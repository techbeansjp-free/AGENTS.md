// #1933 plan.md 4: unit checks of the improvement / harm / conclusion rules (no container, no model). node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {judge, selectedTrials, ITEMS} from './measure-after.mjs';

const ok = () => ({status: 'pass', noOpportunity: false});
// a screen with the given per-item statuses ('p','f','n' = no-occasion missing, 'v' = value missing)
function scr(c, s = {}) {
  const status = {}; const wide = {}; const narrow = {};
  for (const i of ITEMS) {
    const x = s[i] ?? 'p';
    status[i] = x === 'p' ? 'pass' : x === 'f' ? 'fail' : 'missing';
    wide[i] = x === 'n' ? {status: 'missing', noOpportunity: true} : x === 'v' ? {status: 'missing'} : ok();
    narrow[i] = wide[i];
  }
  return {case: c, status, wide, narrow};
}
const cases = ['ui02-exhibition', 'ui03-dashboard', 'ui08-existing-ds'];
const before = [...cases.flatMap((c) => [scr(c), scr(c), scr(c)])];
before[3] = scr('ui03-dashboard', {S: 'f'}); before[4] = scr('ui03-dashboard', {F: 'f'}); before[5] = scr('ui03-dashboard', {S: 'f', C: 'f'});
before[1] = scr('ui02-exhibition', {H1: 'f'});
const clean = () => cases.flatMap((c) => [scr(c), scr(c), scr(c)]);

test('4 -> 0 target fails without harm is adopted', () => {
  assert.equal(judge(before, clean()).conclusion, '採用');
});
test('4 -> 2 target fails is not an improvement', () => {
  const a = clean(); a[3] = scr('ui03-dashboard', {S: 'f'}); a[4] = scr('ui03-dashboard', {C: 'f'});
  const j = judge(before, a);
  assert.equal(j.improved.measuredOnly, false); assert.equal(j.conclusion, '不採用');
});
test('a new fail in another case is harm (ui08 L)', () => {
  const a = clean(); a[6] = scr('ui08-existing-ds', {L: 'f'});
  const j = judge(before, a);
  assert.deepEqual(j.harm.measuredOnly, ['ui08-existing-ds L']); assert.equal(j.conclusion, '不採用');
});
test('a moved fail between cases is harm even if the total is equal (H1 ui02 -> ui03)', () => {
  const a = clean(); a[3] = scr('ui03-dashboard', {H1: 'f'});
  assert.deepEqual(judge(before, a).harm.measuredOnly, ['ui03-dashboard H1']);
});
test('a value missing that could hide harm makes it undetermined; no-occasion missing does not', () => {
  const a = clean(); a[6] = scr('ui08-existing-ds', {K1: 'n', K2: 'n'});
  assert.equal(judge(before, a).conclusion, '採用');
  const b = clean(); b[6] = scr('ui08-existing-ds', {F: 'v'});
  const j = judge(before, b);
  assert.deepEqual(j.harm.worstCase, ['ui08-existing-ds F']); assert.equal(j.conclusion, '未判定');
});
test('cost harm and blockers', () => {
  assert.equal(judge(before, clean(), {costHarm: ['ui03-dashboard cost']}).conclusion, '不採用');
  assert.equal(judge(before, clean(), {blockers: ['model']}).conclusion, '未判定');
});
test('a target item measured on fewer screens (no-occasion missing, e.g. lang=ja lost) is undetermined, not improved', () => {
  const a = clean(); a[4] = scr('ui03-dashboard', {F: 'n'});
  const j = judge(before, a);
  assert.deepEqual(j.measuredDecrease, ['ui03-dashboard F']); assert.equal(j.conclusion, '未判定');
});
test('selectedTrials: one replacement per case, later trials ignored, failures recorded', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1933-'));
  const mk = (c, t, ok, html = 'out/index.html') => {
    const d = path.join(root, c, t, 'fixture', path.dirname(html)); fs.mkdirSync(d, {recursive: true});
    if (ok) fs.writeFileSync(path.join(root, c, t, 'fixture', html), '<html></html>');
    fs.writeFileSync(path.join(root, c, t, 'meta.json'), JSON.stringify({exit: ok ? 0 : 1, resultSubtype: ok ? 'success' : 'error_max_budget_usd'}));
  };
  for (const t of ['A-r1', 'A-r2', 'A-r3', 'A-r4']) mk('ui02-exhibition', t, true);
  mk('ui03-dashboard', 'A-r1', true); mk('ui03-dashboard', 'A-r2', false); mk('ui03-dashboard', 'A-r3', true); mk('ui03-dashboard', 'A-r4', true); mk('ui03-dashboard', 'A-r5', true);
  const r = selectedTrials(root);
  assert.deepEqual(r.sel['ui02-exhibition'], ['A-r1', 'A-r2', 'A-r3']);
  assert.deepEqual(r.sel['ui03-dashboard'], ['A-r1', 'A-r3', 'A-r4']);
  assert.deepEqual(r.sel['ui08-existing-ds'], []);
  assert.deepEqual(r.ignored, ['ui02-exhibition/A-r4', 'ui03-dashboard/A-r5']);
  assert.equal(r.failed.length, 1); assert.equal(r.failed[0].budget, true);
  fs.rmSync(root, {recursive: true, force: true});
});
