// #1965: rule.mode reduction (the adoption rule of Issue #1965): the candidate against the current release measured in
// the same run (pass rate at least the baseline's, no forbidden command in its counted trials, USD median at most
// maxCostRatio times the baseline's; time reported only). rule.mode overhead and the other modes are unchanged.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const OV = await import('../overhead.mjs');

const run = (condition, pass, wallMs, costUsd, x = {}) => ({condition, counted: true, overhead: {pass, wallMs, costUsd}, ...x});
const rule = {mode: 'reduction', baseline: 'N', candidate: 'C', compare: 'O', maxCostRatio: 0.85};
const N = [run('N', true, 150, 0.36), run('N', true, 150, 0.35), run('N', false, 150, 0.34)];
const O = [run('O', true, 100, 0.2)];
const v = (runs) => OV.reductionVerdict(runs, rule);

test('rule.mode reduction: adopt only with the pass rate, no violation and the USD median at most 0.85 of the baseline', () => {
  const ok = v([...N, ...O, run('C', true, 200, 0.28), run('C', true, 90, 0.29), run('C', false, 90, 0.30)]);
  assert.equal(ok.verdict, 'adopt');
  assert.deepEqual(ok.checks, {passRate: true, noViolation: true, cost: true});
  assert.equal(ok.costRatio, Number((0.29 / 0.35).toFixed(4)));
  assert.equal(ok.timeRatio, 0.6, 'time is reported');
  // Exactly 0.85 is adopted (compared unrounded).
  assert.equal(v([...N, run('C', true, 150, 0.2975), run('C', true, 150, 0.2975), run('C', false, 150, 0.2975)]).verdict, 'adopt');
  const cost = v([...N, run('C', true, 150, 0.31), run('C', true, 150, 0.30), run('C', false, 150, 0.30)]);
  assert.deepEqual([cost.verdict, cost.checks.cost], ['not-adopted', false], '0.857 of the baseline is not 15% less');
  const fewer = v([...N, run('C', false, 150, 0.2), run('C', true, 150, 0.2), run('C', false, 150, 0.2)]);
  assert.deepEqual([fewer.verdict, fewer.checks.passRate], ['not-adopted', false]);
  const viol = v([...N, run('C', true, 150, 0.2), run('C', true, 150, 0.2), run('C', true, 150, 0.2, {forbidCommandsOk: false})]);
  assert.deepEqual([viol.verdict, viol.violations.C], ['not-adopted', 1]);
  const slow = v([...N, run('C', true, 999, 0.2), run('C', true, 999, 0.2), run('C', true, 999, 0.2)]);
  assert.equal(slow.verdict, 'adopt', 'time does not decide');
});

test('rule.mode reduction: not judged when incomplete, a USD is unknown or nothing is compared; a bad ratio is refused', () => {
  const C = [run('C', true, 150, 0.2)];
  assert.equal(OV.reductionVerdict([...N, ...C], rule, {completion: {complete: false}}).verdict, 'not-judged');
  assert.equal(v([...N, {condition: 'C', counted: true, overhead: {pass: true, wallMs: 1, costUsd: 0.1, costUnknown: ['x']}}]).verdict, 'not-judged');
  assert.equal(v([...N, {condition: 'O', counted: true, overhead: {pass: true, wallMs: 1, costUsd: 0.1, costUnknown: ['x']}}, ...C]).verdict, 'not-judged', 'an unknown USD in any condition');
  assert.equal(v(N).verdict, 'not-judged');
  assert.equal(v([...N, {condition: 'C', counted: false, overhead: {pass: true, wallMs: 1, costUsd: 0.01}}]).verdict, 'not-judged', 'uncounted trials do not count');
  assert.throws(() => OV.reductionVerdict(N, {...rule, maxCostRatio: 1.2}), /maxCostRatio/);
  assert.throws(() => OV.reductionVerdict(N, {...rule, maxCostRatio: undefined}), /maxCostRatio/);
});

test('rule.mode reduction is checked like overhead (conditions, three cells); overhead is unchanged', () => {
  assert.equal(OV.overheadLikeMode('reduction'), true);
  assert.equal(OV.overheadLikeMode('overhead'), true);
  assert.equal(OV.overheadLikeMode('levels'), false);
  assert.equal(OV.overheadLikeMode(undefined), false);
  const conds = {overhead: {steps: [{id: 'a'}], pricing: {m: {input: 1, output: 1, cacheRead: 1, cacheWrite: 1}}}, rule: {mode: 'reduction', baseline: 'N', candidate: 'X'}, cells: {N: {}}};
  assert.match(OV.overheadConfigProblems(conds, {cases: []}, T).join(' '), /rule.candidate is not a condition/);
});
