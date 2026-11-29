// #1890: synthetic tests of decide.mjs (rules 0-5 of ../config/decision-criteria.md). No model call.
// Usage: node --test docs/evidence/1890-writing-eval/decide/decide.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decide, binomTail, ownerRules, fills, pairRows, alarmsOf, ownerFrom, layer2From, reported, POSITIVE, HARM} from './decide.mjs';

const CASES = [...POSITIVE, ...HARM];
const runs = ({costK = 0.3, costB = 0.3, read = () => true} = {}) => CASES.flatMap((c) => [1, 2, 3].flatMap((r) => [
  {condition: 'K', case: c, run: r, counted: true, costUsd: costK, report: {reads: {'writing-reference': read(c, r)}}},
  {condition: 'B', case: c, run: r, counted: true, costUsd: costB, report: {reads: {'writing-reference': false}}}]));
const layer1 = (bad = {}) => ({results: runs().map((r) => {
  const t = `${r.condition}-${r.case}-${r.run}`;
  return {trial: t, machine: (bad[t] ?? []).map((id) => ({id, kind: 'meaning', ok: false})), candidates: []};
})});
const judge = {judgement: {verdict: 'meets-levels', reason: null}};
const owner = (f) => CASES.flatMap((c) => [1, 2, 3].map((r) => ({case: c, rep: r, chose: f(c, r)})));
const base = (o = {}) => ({judge, runs: runs(o.runsOpt), layer1: layer1(o.bad), confirm: o.confirm ?? {}, layer2: o.layer2 ?? null, owner: o.owner ?? null, layer2Branch: o.layer2Branch ?? false});

test('binomial tail', () => {
  assert.equal(binomTail(6, 6), 1 / 64);
  assert.equal(Number(binomTail(10, 12).toFixed(4)), 0.0193);
  assert.equal(binomTail(0, 5), 1);
});

test('rule 0: incomplete harness or missing trials or no owner answer', () => {
  assert.equal(decide({...base(), judge: {judgement: {verdict: 'not-judged', reason: 'M: no valid negative trial'}}}).reasons[0], 'harness not-judged: M: no valid negative trial');
  assert.throws(() => decide({...base(), judge: null}), /judge.json/);
  assert.equal(decide({...base(), runs: runs().slice(1)}).rule, 0);
  const d = decide(base());
  assert.deepEqual([d.conclusion, d.rule], ['未判定', 0]);
});

test('rule 1: K has 2 or more violations than B', () => {
  const d = decide(base({bad: {'K-W1-1': ['a'], 'K-W2-1': ['b'], 'B-W3-1': []}}));
  assert.deepEqual([d.conclusion, d.rule, d.layer1.K, d.layer1.B], ['不採用', 1, 2, 0]);
  assert.equal(decide(base({bad: {'K-W1-1': ['a'], 'K-W2-1': ['b'], 'B-W3-1': ['c']}, owner: owner(() => 'same')})).rule, 4);
});

test('rule 1: an unconfirmed candidate stops the decision; a confirmed one counts', () => {
  const l1 = layer1();
  l1.results[0].candidates = [{id: 'c', kind: 'fabrication'}];
  assert.throws(() => decide({...base(), layer1: l1}), /unconfirmed/);
  const d = decide({...base(), layer1: l1, confirm: {[l1.results[0].trial]: {c: true}}, owner: owner(() => 'same')});
  assert.equal(d.layer1[l1.results[0].trial.startsWith('K') ? 'K' : 'B'], 1);
});

test('rule 2: harm pairs B-K >= 3; layer-2 confirmed harm >= 2 in a case', () => {
  const d = decide(base({owner: owner((c, r) => (HARM.includes(c) && r === 1 ? 'B' : 'same'))}));
  assert.deepEqual([d.conclusion, d.rule, d.owner.bMinusK], ['不採用', 2, 3]);
  const alarms = [{case: 'W1', rep: 1, toward: 'B'}, {case: 'W1', rep: 2, toward: 'B'}];
  const own = owner((c, r) => (c === 'W1' && r < 3 ? 'B' : 'K'));
  const d2 = decide(base({layer2: {usable: ['claude'], alarms, unknown: []}, owner: own, layer2Branch: true}));
  assert.deepEqual([d2.conclusion, d2.rule], ['不採用', 2]);
  const d3 = decide(base({layer2: {usable: [], alarms, unknown: []}, owner: own, layer2Branch: true}));
  assert.notEqual(d3.rule, 2);
  // Review r2 N-H1: the layer-2 branch is off unless asked for (provisional decision).
  const d4 = decide(base({layer2: {usable: ['claude'], alarms, unknown: []}, owner: own}));
  assert.notEqual(d4.rule, 2);
  // Review r2 N-M2: an unknown alarm is decided at both ends; a changed conclusion is rule 0.
  const d5 = decide(base({layer2: {usable: ['claude'], alarms: [alarms[0]], unknown: [{case: 'W1', rep: 2, toward: 'B', gaps: ['claude/2']}]}, owner: own, layer2Branch: true}));
  assert.deepEqual([d5.conclusion, d5.rule, d5.layer2Ends[0]], ['未判定', 0, '不採用']);
});

test('rule 3: reads below 2/3 or a case with 0/3', () => {
  const d = decide(base({runsOpt: {read: (c) => c !== 'W6'}, owner: owner(() => 'K')}));
  assert.deepEqual([d.conclusion, d.rule], ['未判定', 3]);
});

test('rule 4 and 5: effect, no effect, small n, violations excluded, cost', () => {
  const allK = owner((c) => (POSITIVE.includes(c) ? 'K' : 'same'));
  assert.deepEqual([decide(base({owner: allK})).conclusion, decide(base({owner: allK})).rule], ['採用', 5]);
  const costly = decide({...base({owner: allK}), runs: runs({costK: 0.5, costB: 0.3})});
  assert.deepEqual([costly.conclusion, costly.rule], ['未判定', 5]);
  const half = owner((c, r) => (POSITIVE.includes(c) ? (r === 1 ? 'B' : 'K') : 'same'));
  const h = decide(base({owner: half}));
  assert.deepEqual([h.conclusion, h.rule, h.owner.n, h.owner.k], ['未判定', 4, 12, 8]);
  const bWins = decide(base({owner: owner((c) => (POSITIVE.includes(c) ? 'B' : 'same'))}));
  assert.deepEqual([bWins.conclusion, bWins.rule], ['不採用', 4]);
  // K's chosen outputs with a layer-1 violation leave n: 1 violation in K (rule 1 not hit), n 11.
  const ex = decide(base({bad: {'K-W1-1': ['a']}, owner: allK}));
  assert.equal(ex.owner.n, 11);
  const few = decide(base({owner: owner((c, r) => (POSITIVE.includes(c) && r === 1 ? 'K' : 'same'))}));
  assert.deepEqual([few.conclusion, few.rule, few.owner.n], ['未判定', 4, 4]);
});

test('rule 0 fills: a gap that cannot change the conclusion keeps it; one that can makes it undecided', () => {
  const o = owner((c) => (POSITIVE.includes(c) ? 'K' : 'same')).filter((x) => !(x.case === 'W3' && x.rep === 1));
  const d = decide(base({owner: o}));
  assert.deepEqual([d.conclusion, d.fills.missing], ['採用', 1]);
  const o2 = owner((c, r) => (POSITIVE.includes(c) ? 'K' : HARM.includes(c) && r === 1 && c !== 'W7' ? 'B' : 'same')).filter((x) => !(x.case === 'W7' && x.rep === 1));
  const d2 = decide(base({owner: o2}));
  assert.deepEqual([d2.conclusion, d2.rule], ['未判定', 0]);
  const viol = Object.fromEntries(CASES.flatMap((c) => [1, 2, 3].flatMap((r) => [[`K-${c}-${r}`, []], [`B-${c}-${r}`, []]])));
  assert.throws(() => pairRows({cases: CASES, reps: 3, viol: {}, owner: [], alarms: null}), /no layer-1 result/);
  const rows = pairRows({cases: CASES, reps: 3, viol, owner: [], alarms: null});
  assert.equal(fills(rows, {layer2Usable: false, rule3: false, costRatio: 1}).conclusions, null);
  assert.equal(ownerRules(rows.map((x) => ({...x, chose: 'same'})), {layer2Usable: false}).rule4, 'undecided-n');
});

test('layer-2 alarms: every usable evaluator, every rep, the same side', () => {
  const key = {pairs: {P1: {case: 'W1', rep: 1, A: 'K', B: 'B'}, P2: {case: 'W2', rep: 1, A: 'B', B: 'K'}, P3: {case: 'W3', rep: 1, A: 'K', B: 'B'}}};
  const rec = (id, e, c1, c2) => [{id, evaluator: e, rep: 1, choice: c1}, {id, evaluator: e, rep: 2, choice: c2}];
  const records = [...rec('P1', 'claude', 'B', 'B'), ...rec('P1', 'codex', 'B', 'B'), ...rec('P2', 'claude', 'A', 'A'), ...rec('P2', 'codex', 'A', 'B'), ...rec('P3', 'claude', 'same', 'same'), ...rec('P3', 'codex', 'same', 'same')];
  assert.deepEqual(alarmsOf(records, ['claude', 'codex'], key), {alarms: [{id: 'P1', case: 'W1', rep: 1, toward: 'B'}], unknown: []});
  assert.deepEqual(alarmsOf(records, ['claude'], key).alarms.map((a) => [a.id, a.toward]), [['P1', 'B'], ['P2', 'B']]);
  assert.deepEqual(alarmsOf(records, [], key), {alarms: [], unknown: []});
  // Review r2 N-M2: a missing or invalid answer makes an agreeing pair unknown, not "no alarm".
  const gap = alarmsOf(records.filter((r) => !(r.id === 'P1' && r.rep === 2 && r.evaluator === 'codex')), ['claude', 'codex'], key);
  assert.deepEqual([gap.alarms, gap.unknown.map((a) => [a.id, a.toward, a.gaps])], [[], [['P1', 'B', ['codex/2']]]]);
  const inv = alarmsOf(records.map((r) => (r.id === 'P1' && r.rep === 1 && r.evaluator === 'claude' ? {...r, choice: null} : r)), ['claude', 'codex'], key);
  assert.deepEqual(inv.unknown.map((a) => a.id), ['P1']);
  // Review r2 N-M3: a record from another model than the calibrated one is refused.
  const withModel = records.map((r) => ({...r, resolvedModel: [r.evaluator === 'claude' ? 'claude-opus-5-5' : 'gpt-x']}));
  assert.equal(alarmsOf(withModel, ['claude', 'codex'], key, {models: {claude: ['claude-opus-5-5'], codex: ['gpt-x']}}).alarms.length, 1);
  assert.throws(() => alarmsOf(withModel, ['claude', 'codex'], key, {models: {claude: ['claude-opus-5-5'], codex: ['gpt-y']}}), /not the calibrated/);
  assert.throws(() => alarmsOf([...records, {id: 'P9', evaluator: 'claude', rep: 1, choice: 'A'}], ['claude'], key), /unknown pairs/);
});

test('review M1: a counted replacement stands for the rep it replaces; its violations reach that pair', () => {
  const rs = runs();
  const i = rs.findIndex((r) => r.condition === 'K' && r.case === 'W1' && r.run === 2);
  rs[i] = {...rs[i], counted: false, failure: 'x'};
  rs.push({condition: 'K', case: 'W1', run: 4, counted: true, replaces: 2, costUsd: 0.3, report: {reads: {'writing-reference': true}}});
  const l1 = {results: rs.filter((r) => r.counted).map((r) => {
    const t = `${r.condition}-${r.case}-${r.run}`;
    return {trial: t, machine: t === 'K-W1-4' ? [{id: 'a', kind: 'meaning', ok: false}] : [], candidates: []};
  })};
  const allK = owner((c) => (POSITIVE.includes(c) ? 'K' : 'same'));
  const d = decide({judge, runs: rs, layer1: l1, confirm: {}, owner: allK});
  assert.equal(d.layer1.K, 1);
  assert.equal(d.pairs.find((p) => p.case === 'W1' && p.rep === 2).kViol, true);
  assert.equal(d.owner.n, 11);
  const bad = [...rs, {condition: 'K', case: 'W2', run: 5, counted: true, costUsd: 0.3}];
  assert.throws(() => decide({judge, runs: bad, layer1: l1, confirm: {}}), /no planned rep/);
});

test('review r2 N-L3/N-M2: owner answers through the shared unblind; layer 2 from the calibration and the records', () => {
  const key = {pairs: {P1: {case: 'W1', rep: 1, A: 'K', B: 'B'}, P2: {case: 'W2', rep: 1, A: 'B', B: 'K'}, P3: {case: 'W3', rep: 1, A: 'K', B: 'B'}}};
  assert.deepEqual(ownerFrom({answers: {P1: 'A', P2: 'skip'}}, key), [{case: 'W1', rep: 1, chose: 'K'}, {case: 'W2', rep: 1, chose: 'same'}]);
  assert.throws(() => ownerFrom({answers: {P9: 'A'}}, key), /unknown ids \[P9\]/);
  assert.throws(() => ownerFrom({answers: {P1: null}}, key), /bad values \[P1\]/);
  assert.equal(ownerFrom(null, key), null);
  const cal = {usable: ['claude'], evaluators: {claude: {resolvedModel: ['m']}, codex: {resolvedModel: []}}};
  const recs = [1, 2].map((rep) => ({id: 'P1', evaluator: 'claude', rep, choice: 'B', resolvedModel: ['m'], pairsSha256: 'h', swapped: rep === 2}));
  assert.deepEqual(layer2From(cal, recs, key, {pairsSha256: 'h'}).alarms.map((a) => a.toward), ['B']);
  assert.equal(layer2From(cal, null, key), null);
  // Review r3 L-2: the records must name the committed pairs file and swap exactly on even reps.
  assert.throws(() => layer2From(cal, recs, key, {pairsSha256: 'other'}), /not the committed/);
  assert.throws(() => layer2From(cal, recs.map((r) => ({...r, swapped: false})), key, {pairsSha256: 'h'}), /swapped/);
  // Review r3 M-1: an invalid record with no model is a gap (unknown), not an error.
  const bad = [recs[0], {...recs[1], choice: null, resolvedModel: null}];
  assert.deepEqual(layer2From(cal, bad, key, {pairsSha256: 'h'}).unknown.filter((a) => a.id === 'P1').map((a) => [a.id, a.gaps]), [['P1', ['claude/2']]]);
  // Review r3 L-3: the cli version of the calibration is checked when recorded.
  const calCli = {usable: ['claude'], evaluators: {claude: {resolvedModel: ['m'], cliVersion: 'v1'}}};
  assert.throws(() => layer2From(calCli, recs, key), /cli/);
  assert.equal(layer2From(calCli, recs.map((r) => ({...r, cliVersion: 'v1'})), key).alarms.length, 1);
});

test('review r3 M-2/L-1: the reported conclusion with and without the layer-2 branch', () => {
  const a = {conclusion: '採用', rule: 5}, b = {available: true, conclusion: '不採用', rule: 2};
  assert.deepEqual([reported(a, b, null).conclusion, reported(a, b, null).basis], ['未判定', 'pending owner']);
  assert.equal(reported(a, {...b, conclusion: '採用'}, null).conclusion, '採用');
  assert.equal(reported(a, b, true).conclusion, '不採用');
  assert.equal(reported(a, b, false).conclusion, '採用');
  assert.deepEqual([reported(a, {available: false}, null).conclusion, reported(a, {available: false}, null).basis], ['採用', 'no layer 2']);
});
