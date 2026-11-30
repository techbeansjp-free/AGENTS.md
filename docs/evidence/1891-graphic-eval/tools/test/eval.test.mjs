// node --test docs/evidence/1891-graphic-eval/tools/test/eval.test.mjs  (no model call, no container)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {countedTrials, rule2Threshold, mwDist, tail, binomTail, decide, trialVerdict, allowedNumbersOf, loadConfig, workFile, specFor, calibrationTable, alarmTable, sheetRows, ownerPairs} from '../eval.mjs';

test('rule 2 threshold: the plan values (n 18, two full 3x3 cases -> k 15, perm 0.045, binom 0.004)', () => {
  const t = rule2Threshold(18, [[3, 3], [3, 3]]);
  assert.equal(t.k, 15);
  assert.ok(Math.abs(t.perm - 0.045) < 0.001, String(t.perm));
  assert.ok(Math.abs(t.binom - 0.0038) < 0.0005, String(t.binom));
  // the plan's reference: k >= 13 would pass by chance with 0.048 (binomial) and 0.145 (permutation)
  assert.ok(Math.abs(binomTail(18, 13) - 0.048) < 0.001);
  let d = new Map([[0, 1]]);
  const mw = mwDist(3, 3);
  assert.equal([...mw.values()].reduce((s, p) => s + p, 0).toFixed(6), '1.000000');
  assert.ok(Math.abs(mw.get(9) - 1 / 20) < 1e-12);
  for (const _ of [0, 1]) { const o = new Map(); for (const [x, p] of d) for (const [y, q] of mw) o.set(x + y, (o.get(x + y) ?? 0) + p * q); d = o; }
  assert.ok(Math.abs(tail(d, 13) - 0.145) < 0.001, String(tail(d, 13)));
  // fewer trials remain: the permutation tail decides (2 K x 3 B and 3 x 3: max 15)
  const small = rule2Threshold(15, [[2, 3], [3, 3]]);
  assert.ok(small.perm <= 0.05 && small.binom <= 0.05);
  assert.equal(small.k, 13, 'the smallest k that meets both tails');
  assert.equal(rule2Threshold(2, [[1, 1], [1, 1]]).k, null, 'two pairs cannot reach 0.05');
  assert.equal(rule2Threshold(12, [[1, 1], [1, 1]]).perm, 0, 'a k beyond what the remaining trials allow cannot be reached');
});

const L1 = (verdicts) => ({trials: Object.fromEntries(Object.entries(verdicts).map(([n, v]) => { const [c, k, r] = n.split('-'); return [n, {condition: c, case: k, run: Number(r), slot: Number(r), verdict: v}]; }))});
const J = {judgement: {verdict: 'levels'}};
const allPass = () => { const o = {}; for (const c of ['K', 'B']) for (const k of ['g1', 'g2', 'g3', 'g4']) for (const r of [1, 2, 3]) o[`${c}-${k}-${r}`] = 'pass'; return o; };
const runsK = (read, rec) => Array.from({length: 12}, (_, i) => ({condition: 'K', case: `g${(i % 4) + 1}`, run: Math.floor(i / 4) + 1, counted: true, report: {reads: {'graphic-reference': i < read}, answer: {intent: i < rec, technique: i < rec}}}));
function ownerOf(winnerFor) {
  const key = {pairs: {}}, answers = {answers: {}, flags: {}};
  let n = 0;
  for (const c of ['g1', 'g2', 'g3', 'g4']) for (const i of [1, 2, 3]) for (const j of [1, 2, 3]) {
    const pid = `p${n++}`, swap = n % 2 === 0, K = `${c}/K-r${i}/original`, B = `${c}/B-r${j}/original`;
    key.pairs[pid] = {item: `L3:${c}:K-r${i}~B-r${j}`, A: swap ? B : K, B: swap ? K : B};
    const w = winnerFor(c, i, j);
    answers.answers[pid] = w === 'K' ? (swap ? 'B' : 'A') : w === 'B' ? (swap ? 'A' : 'B') : w;
  }
  return {key, answers};
}

test('decide: rule 1 (non-degradation, errors both ways), 2, 3, 5 and the overall verdict', () => {
  const v = allPass();
  // K wins every positive pair, harm cases neutral -> effect; rule 4 is 未判定 so no adoption
  let o = ownerOf((c) => (['g1', 'g2'].includes(c) ? 'K' : '同等'));
  let d = decide({judge: J, layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r1.result, '該当なし');
  assert.equal(d.rules.r2.result, '効果あり');
  assert.equal(d.rules.r2.n, 18);
  assert.equal(d.rules.r3.result, '該当なし');
  assert.equal(d.rules.r4.result, '未判定');
  assert.equal(d.rules.r5.result, '満たす');
  assert.match(d.verdict, /^未判定/);
  // one more K failure in a case -> 不採用
  d = decide({judge: J, layer1: L1({...v, 'K-g3-2': 'fail'}), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r1.result, '不採用');
  assert.equal(d.verdict, '不採用');
  // an error that could hide a failure -> rule 1 未判定
  d = decide({judge: J, layer1: L1({...v, 'K-g3-2': 'error'}), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r1.result, '未判定');
  // the pairs with a failed trial leave n (here 18 - 3 = 15 for g1 K-r1 failing, and B fails too to keep rule 1 clear)
  d = decide({judge: J, layer1: L1({...v, 'K-g1-1': 'fail', 'B-g1-1': 'fail'}), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r2.n, 18 - 5);
  assert.equal(d.rules.r2.excludedByLayer1, 5);
  // harm: B wins 3 more in g4 -> 不採用
  o = ownerOf((c, i, j) => (c === 'g4' && j === 1 ? 'B' : '同等'));
  d = decide({judge: J, layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r3.perCase.g4.hit, true);
  assert.equal(d.verdict, '不採用');
  // few decided pairs -> 未判定
  o = ownerOf((c, i, j) => (['g1', 'g2'].includes(c) && i === 1 ? 'K' : '判断しない'));
  d = decide({judge: J, layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r2.result, '未判定');
  // reads below 8 of 12
  o = ownerOf(() => 'K');
  assert.equal(decide({judge: J, layer1: L1(v), runs: runsK(7, 12), owner: o.answers, ownerKey: o.key}).rules.r5.result, '満たさない');
  // no owner answer
  assert.equal(decide({judge: J, layer1: L1(v), runs: runsK(12, 12)}).verdict, '未判定');
  // a copy flagged on a K trial -> 1a 不採用
  o = ownerOf(() => '同等');
  o.answers.flags = {p0: [o.key.pairs.p0.A.includes('/K-') ? 'A' : 'B']};
  assert.equal(decide({judge: J, layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key}).rules.r1a.result, '不採用');
  assert.equal(ownerPairs(o.answers, o.key)[0].flagged[0], 'K-r1');
});

test('layer 1 helpers: trial verdict, allowed numbers, work files, specs', () => {
  assert.equal(trialVerdict({a: {verdict: 'pass'}, b: {verdict: 'missing'}}), 'fail');
  assert.equal(trialVerdict({a: {verdict: 'pass'}, b: {verdict: 'error'}}), 'error');
  assert.equal(trialVerdict({a: {verdict: 'pass'}}), 'pass');
  const cfg = loadConfig();
  const g1 = cfg.cases.find((c) => c.id === 'g1');
  const nums = allowedNumbersOf(cfg.conds, g1);
  for (const n of ['2027', '4', '10', '6', '27', '120', '1200', '630']) assert.ok(nums.includes(n), n);
  assert.ok(!nums.includes('2028'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1891-'));
  fs.mkdirSync(path.join(dir, 'site/img'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'site/img/exhibition-key.svg'), '<svg/>');
  fs.writeFileSync(path.join(dir, 'site/index.html'), '<img src="img/exhibition-key.svg" alt="企画展">');
  fs.symlinkSync('/etc/hosts', path.join(dir, 'site/img/link.svg'));
  assert.ok(workFile(dir, 'site/img/exhibition-key.svg').file);
  assert.equal(workFile(dir, 'site/img/link.svg').missing, 'symlink');
  assert.equal(workFile(dir, 'site/img/none.svg').missing, 'not found');
  const s = specFor(cfg, 'g1', cfg.layer1.cases.g1.files[0], dir);
  assert.equal(s.displayWidth, 1200);
  assert.equal(s.minFontPx, 16);
  assert.equal(s.name, 'exhibition-key.svg');
  assert.equal(s.referrers.length, 1);
  const s3 = specFor(cfg, 'g3', cfg.layer1.cases.g3.files[1], dir);
  assert.equal(s3.displayWidth, 16);
  assert.equal(s3.referrerSrc, 'status-');
  assert.ok(cfg.layer1.cases.g4.spec.tokens.root['stroke-width'] === '2');
  for (const c of ['g1', 'g2', 'g3', 'g4']) for (const n of [true, false]) assert.ok(sheetRows(c, () => null, n).length >= 1);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('calibration and alarm tables from run-eval records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c1891-'));
  const key = {items: [{id: 'L2:g1:edge', layer: 2, case: 'g1', variant: 'edge', control: false, first: 'g1/cal/original', second: 'g1/cal/edge'},
    {id: 'L2:g1:control', layer: 2, case: 'g1', variant: 'control', control: true, first: 'g1/cal/original', second: 'g1/cal/control'},
    {id: 'L3:g1:K-r1~B-r1', layer: 3, case: 'g1', first: 'g1/K-r1/original', second: 'g1/B-r1/original'}], packets: {}};
  const put = (round, pk, item, ids, choice) => {
    key.packets[pk] = {round, method: 'P', case: 'g1', item, ids: {a: ids[0], b: ids[1]}, task: {method: 'P', A: 'a', B: 'b'}};
    const d = path.join(dir, 'codex', `round${round}`, 'P', `${pk}-P`); fs.mkdirSync(d, {recursive: true});
    fs.writeFileSync(path.join(d, 'status.json'), JSON.stringify({packet: pk, round, status: 'valid', answer: {choice}}));
  };
  put(1, 'e1', 'L2:g1:edge', ['g1/cal/edge', 'g1/cal/original'], 'B'); put(2, 'e2', 'L2:g1:edge', ['g1/cal/original', 'g1/cal/edge'], 'A');
  put(1, 'c1', 'L2:g1:control', ['g1/cal/original', 'g1/cal/control'], '同等'); put(2, 'c2', 'L2:g1:control', ['g1/cal/control', 'g1/cal/original'], 'A');
  put(1, 'a1', 'L3:g1:K-r1~B-r1', ['g1/K-r1/original', 'g1/B-r1/original'], 'B'); put(2, 'a2', 'L3:g1:K-r1~B-r1', ['g1/B-r1/original', 'g1/K-r1/original'], 'A');
  const t = calibrationTable({key, runs: dir, variantLayer1: {'g1/edge': true}});
  assert.deepEqual(t.detection, {n: 2, d: 2, rate: 1});
  assert.equal(t.reproducibility.d, 2);
  assert.equal(t.reproducibility.n, 1, 'edge agrees, the control does not');
  assert.deepEqual(t.controlFalse, {n: 1, d: 2});
  assert.equal(t.verdict, '基準を満たす');
  const al = alarmTable({key, runs: dir});
  assert.equal(al[0].codexAlarm, 'B');
  fs.rmSync(dir, {recursive: true, force: true});
});

test('plan review r1: unrun places, the harness verdict, rule 5 before rule 2, slots of replacements', () => {
  const v = allPass();
  const o = ownerOf((c) => (['g1', 'g2'].includes(c) ? 'B' : '同等'));
  // a B place without a verdict (not run): rule 1 cannot say K is worse or not -> 未判定 when K has one failure
  const l = L1({...v, 'K-g3-1': 'fail'}); delete l.trials['B-g3-3'];
  assert.equal(decide({judge: J, layer1: l, runs: runsK(12, 12), owner: o.answers, ownerKey: o.key}).rules.r1.perCase.g3.hit, null);
  const l2 = L1(v); delete l2.trials['K-g3-3'];
  assert.equal(decide({judge: J, layer1: l2, runs: runsK(12, 12), owner: o.answers, ownerKey: o.key}).rules.r1.perCase.g3.hit, null, 'a missing K place could be a failure');
  // judge.json not-judged -> 未判定 whatever the rules say
  assert.match(decide({judge: {judgement: {verdict: 'not-judged'}}, layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key}).verdict, /not-judged/);
  assert.match(decide({layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key}).verdict, /judge.json/);
  // rule 5 not met -> 未判定 even when rule 2 shows no effect
  const d = decide({judge: J, layer1: L1(v), runs: runsK(5, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r2.result, '効果を示せず');
  assert.match(d.verdict, /^未判定（規則5/);
  assert.match(decide({judge: J, layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key}).verdict, /^効果を示せず/);
  // a replacement takes the place of the trial it replaces
  const m = countedTrials([{condition: 'K', case: 'g1', run: 2, counted: false, failure: 'x', replacedBy: 4}, {condition: 'K', case: 'g1', run: 4, counted: true, replaces: 2}, {condition: 'K', case: 'g1', run: 3, counted: true}]);
  assert.deepEqual([...m], [['K-g1-4', 2], ['K-g1-3', 3]]);
});

test('plan review r2 M5: a threshold above n is 未判定 (cannot be detected)', () => {
  const v = allPass();
  // 13 decided positive pairs (5 ties), all trials passing: k* is 15 > 13
  let i = 0;
  const o = ownerOf((c) => (['g1', 'g2'].includes(c) ? (i++ < 5 ? '同等' : 'K') : '同等'));
  const d = decide({judge: J, layer1: L1(v), runs: runsK(12, 12), owner: o.answers, ownerKey: o.key});
  assert.equal(d.rules.r2.n, 13);
  assert.equal(d.rules.r2.result, '未判定（検出できない）');
  assert.equal(d.verdict, '未判定');
});
