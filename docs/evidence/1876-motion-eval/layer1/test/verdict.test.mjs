// Synthetic checks of verdict.mjs (the adoption rule of decision-criteria.md). Run: node --test layer1/test/verdict.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {verdict} from '../verdict.mjs';

const CASES = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06'];
// passes: {case: [M passes, A passes]} (others fail); read: M trials of m01/m02 that read the reference; cost per trial.
function data({passes = {}, read = 6, misfireM = 0, costM = 0.4, costA = 0.35, unjudged = []} = {}) {
  const layer1 = {trials: {}}, runs = [], trials = [];
  let readLeft = read, misLeft = misfireM;
  for (const c of CASES) for (const cond of ['M', 'A']) for (let r = 1; r <= 3; r += 1) {
    const name = `${cond}-${c}-${r}`, [pm, pa] = passes[c] ?? [3, 3], p = cond === 'M' ? pm : pa;
    layer1.trials[name] = {condition: cond, case: c, rep: r, result: unjudged.includes(name) ? 'unjudged' : r <= p ? 'pass' : 'fail', checks: {}};
    let motion = false;
    if (cond === 'M' && ['m01', 'm02'].includes(c) && readLeft > 0) { motion = true; readLeft -= 1; }
    if (cond === 'M' && c === 'm06' && misLeft > 0) { motion = true; misLeft -= 1; }
    runs.push({condition: cond, case: c, run: r, counted: true, report: {reads: {'motion-reference': motion}}});
    trials.push({trial: name, condition: cond, case: c, costUsd: cond === 'M' ? costM : costA});
  }
  layer1.startedAt = '2026-12-01T00:00:00Z';
  return {layer1, runs, trials, judge: {verdict: 'levels'}, allowUnfixed: true, margin: 1};
}

test('adoption candidate: m01 +2, cost within 1.5x', () => {
  assert.equal(verdict(data({passes: {m01: [3, 1], m02: [2, 2]}})).conclusion, '採用候補');
});
test('not judged: the reference read in fewer than 3 of 6', () => {
  assert.equal(verdict(data({passes: {m01: [3, 1]}, read: 2})).rule, 1);
});
test('not judged: an unjudged trial in a main case', () => {
  assert.equal(verdict(data({passes: {m01: [3, 1]}, unjudged: ['A-m05-2']})).rule, 1);
});
test('an unjudged auxiliary case is not evaluated, not a verdict stop', () => {
  const v = verdict(data({passes: {m01: [3, 1]}, unjudged: ['A-m03-1']}));
  assert.equal(v.conclusion, '採用候補');
  assert.deepEqual(v.notEvaluated, ['m03']);
});
test('margin 1: one fewer pass is not inferior, two fewer is', () => {
  assert.equal(verdict(data({passes: {m01: [3, 1], m04: [2, 3]}})).conclusion, '採用候補');
  assert.equal(verdict(data({passes: {m01: [3, 1], m04: [1, 3]}})).conclusion, '不採用（非劣化の失敗）');
});
test('a misfire in m06 rejects', () => {
  assert.equal(verdict(data({passes: {m01: [3, 1]}, misfireM: 1})).rule, 2);
});
test('no improvement: +1 only, or cost over 1.5x', () => {
  assert.equal(verdict(data({passes: {m01: [3, 2]}})).rule, 4);
  assert.equal(verdict(data({passes: {m01: [3, 1]}, costM: 0.6, costA: 0.35})).rule, 4);
});
test('the shared harness not-judged stops the verdict', () => {
  const d = data({passes: {m01: [3, 1]}}); d.judge = {verdict: 'not-judged', reason: 'incomplete'};
  assert.equal(verdict(d).rule, 1);
});
test('not judged: fewer than 3 judged trials in a main case (a counted-false row)', () => {
  const d = data({passes: {m01: [3, 1]}}); d.runs.find((r) => r.condition === 'A' && r.case === 'm02' && r.run === 3).counted = false;
  assert.equal(verdict(d).rule, 1);
});
test('not judged: stage 2 without the owner layer-3 judgement', () => {
  assert.equal(verdict({...data({passes: {m01: [3, 1]}}), stage2: true}).rule, 1);
});
test('adoption candidate from m02 alone', () => {
  assert.deepEqual(verdict(data({passes: {m02: [3, 0]}})).improved, ['m02']);
});
test('a main case two fewer rejects even with an improvement elsewhere', () => {
  assert.equal(verdict(data({passes: {m01: [3, 0], m05: [1, 3]}})).conclusion, '不採用（非劣化の失敗）');
});
test('refuses unfixed layer-1 results and a missing judge', () => {
  const d = data(); d.allowUnfixed = false;
  assert.throws(() => verdict(d), /not from the fixed tools/);
  assert.throws(() => verdict({...data(), judge: null}), /judge.json/);
});
test('not judged: a missing cost', () => {
  const d = data({passes: {m01: [3, 1]}}); d.trials[0].costUsd = null;
  assert.equal(verdict(d).rule, 1);
});
test('both margins are recorded; margin 0 rejects one fewer', () => {
  const v = verdict(data({passes: {m01: [3, 1], m04: [2, 3]}}));
  assert.deepEqual(v.byMargin, {0: '不採用（非劣化の失敗）', 1: '採用候補'});
  assert.equal(verdict({...data({passes: {m01: [3, 1], m04: [2, 3]}}), margin: 0}).conclusion, '不採用（非劣化の失敗）');
});
test('the margin choice: missing or after the results is 未判定（幅の未決）; before the results is used', () => {
  const d = data({passes: {m01: [3, 1], m04: [2, 3]}}); delete d.margin;
  assert.equal(verdict(d).conclusion, '未判定（幅の未決）');
  assert.equal(verdict({...d, marginChoice: {margin: 0, at: '2026-12-02T00:00:00Z', reference: 'https://example.com/c'}}).conclusion, '未判定（幅の未決）');
  assert.equal(verdict({...d, marginChoice: {margin: 0, at: '2026-11-30T00:00:00Z', reference: 'https://example.com/c'}}).conclusion, '不採用（非劣化の失敗）');
  assert.equal(verdict({...d, marginChoice: {margin: 1, at: '2026-11-30T00:00:00Z', reference: 'https://example.com/c'}}).conclusion, '採用候補');
  assert.throws(() => verdict({...d, marginChoice: {margin: 2, at: '2026-11-30T00:00:00Z', reference: 'https://example.com/c'}}), /0 or 1/);
});
test('stage 2 needs at least one pair the owner judged; reasons are kept when the margin is open', () => {
  const d = data({passes: {m01: [3, 1]}});
  assert.equal(verdict({...d, stage2: true, ownerLayer3: {pairs: 0, mUnfit: 0}}).rule, 1);
  assert.equal(verdict({...d, stage2: true, ownerLayer3: {pairs: 4, mUnfit: 2}}).conclusion, '採用候補');
  assert.equal(verdict({...d, stage2: true, ownerLayer3: {pairs: 4, mUnfit: 3}}).rule, 4);
  const e = data({passes: {m01: [3, 1]}, read: 1}); delete e.margin;
  const v = verdict(e);
  assert.equal(v.conclusion, '未判定（幅の未決）');
  assert.ok(v.reasons.some((r) => /motion reference read/.test(r)));
});
