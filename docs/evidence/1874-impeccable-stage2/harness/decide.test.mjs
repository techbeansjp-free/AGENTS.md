// Synthetic tests of #1874 stage 2 decide.mjs, pages.mjs and the follow-up module's pure parts. No model call, no network.
// Usage: node --test docs/evidence/1874-impeccable-stage2/harness/
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {binomUpper, gate, layer1, layer3, cost, conclude, decide, keyProblems, RULE, EVAL} from './decide.mjs';
import {slots, CASES, REPS} from './trials.mjs';
import {buildPages} from './pages.mjs';
import {mergeFindings, promptOf, OBJECTIVE, PAGE} from '../config/followup/detect-feedback.mjs';

const rowsAll = (fail = {}) => ['A', 'D'].flatMap((c) => CASES.flatMap((k) => REPS.map((r) => ({condition: c, case: k, run: r, counted: true, ...(fail[`${c}-${k}-${r}`] ? {failure: 'x'} : {})}))));
const trialsAll = (status = () => 'delivered', costOf = (c) => (c === 'A' ? 0.3 : 0.45)) => ['A', 'D'].flatMap((c) => CASES.flatMap((k) => REPS.map((r) => ({trial: `${c}-${k}-${r}`, condition: c, case: k, costUsd: costOf(c),
  ...(c === 'D' ? {followUp: {status: status(k, r), findings: 2, editedFiles: [k === 'ui08-existing-ds' ? 'app/billing.html' : 'out/index.html']}} : {})}))));
const l1Files = (res = () => 'pass') => CASES.map((k) => ({pages: ['A', 'D'].flatMap((c) => REPS.map((r) => ({case: k, trial: `${c}-r${r}`, variants: [{variant: 'original', checks: {a: res(k, c, r) === 'pass'}, layer1: {errors: res(k, c, r) === 'err' ? ['e'] : []}}]})))}));
const keyAll = () => {
  const pairs = {};
  // (seed as layers/eval.json; see keyProblems)
  for (const k of CASES) for (const r of REPS) pairs[`p${k.slice(2, 4)}${r}`] = {item: `L3:${k}:D-r${r}~A-r${r}`, first: `${k}/D-r${r}/original`, A: `${k}/D-r${r}/original`, B: `${k}/A-r${r}/original`};
  return {seed: EVAL.seeds.ownerPage, pairs};
};

test('binomUpper: one-sided tail of Binomial(n, 1/2); the plan thresholds (17 of 24, 12 of 16, 13 of 17)', () => {
  assert.equal(binomUpper(0, 5), 1);
  assert.ok(Math.abs(binomUpper(17, 24) - 0.0320) < 0.001);
  assert.ok(binomUpper(16, 24) > 0.05);
  assert.ok(binomUpper(12, 16) < 0.05 && binomUpper(11, 16) > 0.05);
  assert.ok(binomUpper(13, 17) < 0.05 && binomUpper(12, 17) > 0.05);
});

test('slots: a counted replacement takes its slot; two counted rows in a slot are refused; a missing slot is a failure', () => {
  const rows = rowsAll({'D-ui02-exhibition-3': true});
  rows.find((r) => r.condition === 'D' && r.case === 'ui02-exhibition' && r.run === 3).counted = false;
  rows.push({condition: 'D', case: 'ui02-exhibition', run: 9, counted: true, replaces: 3});
  const s = slots(rows).find((x) => x.condition === 'D' && x.case === 'ui02-exhibition' && x.rep === 3);
  assert.equal(s.name, 'D-ui02-exhibition-9'); assert.equal(s.failure, null);
  assert.throws(() => slots([...rows, {condition: 'A', case: 'ui03-dashboard', run: 9, counted: true, replaces: 1}]), /2 counted rows/);
  assert.equal(slots(rowsAll().filter((r) => !(r.condition === 'A' && r.run === 8 && r.case === 'ui03-dashboard'))).find((x) => x.condition === 'A' && x.case === 'ui03-dashboard' && x.rep === 8).failure, 'no counted trial');
});

test('gate: a case is judged with at least 4 delivered of 8; empty and missing are counted apart; page edits are reported', () => {
  const tr = trialsAll((k, r) => (k === 'ui08-existing-ds' ? (r <= 3 ? 'delivered' : 'empty') : k === 'ui03-dashboard' && r <= 2 ? 'failed' : 'delivered'));
  const g = gate(slots(rowsAll()), tr);
  assert.deepEqual(g.judgedCases, ['ui02-exhibition', 'ui03-dashboard']);
  assert.equal(g.perCase['ui08-existing-ds'].delivered, 3); assert.equal(g.perCase['ui08-existing-ds'].empty, 5);
  assert.equal(g.perCase['ui03-dashboard'].missing, 2); assert.equal(g.perCase['ui02-exhibition'].editedPageAfterDelivery, 8);
  // a failed generation slot is missing even if its row says delivered
  const g2 = gate(slots(rowsAll({'D-ui02-exhibition-1': true})), tr);
  assert.equal(g2.perCase['ui02-exhibition'].missing, 1);
});

test('layer1: non-inferiority over the judged cases; unmeasured sides are not counted; a missing screen fails', () => {
  const sl = slots(rowsAll());
  const res = (k, c, r) => (k === 'ui02-exhibition' && c === 'D' && r <= 2 ? 'fail' : k === 'ui03-dashboard' && c === 'A' && r === 1 ? 'fail' : k === 'ui03-dashboard' && r === 2 ? 'err' : 'pass');
  const l = layer1(l1Files(res), ['ui02-exhibition', 'ui03-dashboard'], sl);
  assert.equal(l.aPassDFail, 2); assert.equal(l.aFailDPass, 1); assert.equal(l.notCounted, 1); assert.equal(l.nonInferior, true);
  const l2 = layer1(l1Files((k, c, r) => (c === 'D' && r <= 3 ? 'fail' : 'pass')), ['ui02-exhibition'], sl);
  assert.equal(l2.aPassDFail, 3); assert.equal(l2.nonInferior, false);
  assert.throws(() => layer1([...l1Files(), l1Files()[0]], [], sl), /twice/);
  // review 2 M-1: a D slot that failed or wrote no page fails layer 1 (A passes): counted against D
  const files = l1Files();
  files[0].pages = files[0].pages.filter((p) => p.trial !== 'D-r5');
  const man = {missing: [{case: 'ui02-exhibition', trial: 'D-r5'}]};
  const l3 = layer1(files, ['ui02-exhibition'], slots(rowsAll({'D-ui02-exhibition-6': true})), RULE, man);
  assert.equal(l3.aPassDFail, 2); assert.equal(l3.notCounted, 0);
  // review 3 L-a: a page without a layer-1 record stops the decision
  assert.throws(() => layer1(files, ['ui02-exhibition'], slots(rowsAll()), RULE, {missing: []}), /no record for ui02-exhibition\/D-r5/);
});

test('layer3: the owner answers through the key; same and skip are left out; a one-sided missing screen counts for the shown side', () => {
  const key = keyAll();
  const ids = Object.keys(key.pairs);
  // swap the sides of half the pairs: then "B" is D
  ids.forEach((id, i) => { if (i % 2) { const p = key.pairs[id]; [p.A, p.B] = [p.B, p.A]; } });
  const answers = Object.fromEntries(ids.map((id, i) => [id, i % 2 ? 'B' : 'A']));
  const l = layer3({answers}, key, CASES);
  assert.equal(l.kD, 24); assert.equal(l.n, 24); assert.equal(l.effect, true); assert.equal(l.harm, false);
  const some = Object.fromEntries(ids.map((id, i) => [id, i < 14 ? '同等' : i < 16 ? '判断しない' : (i % 2 ? 'B' : 'A')]));
  const l2 = layer3({answers: some}, key, CASES);
  assert.equal(l2.n, 8); assert.equal(l2.enough, false);
  key.pairs[ids[0]].missing = ['B'];
  key.pairs[ids[2]].missing = ['A', 'B'];
  const l3 = layer3({answers: {...answers, [ids[0]]: undefined, [ids[2]]: undefined}}, key, CASES);
  assert.equal(l3.perCase['ui02-exhibition'].forcedD, 1); assert.equal(l3.perCase['ui02-exhibition'].notCounted, 1);
  assert.throws(() => layer3({answers: {}}, keyAll(), CASES), /missing/);
  const judgedOnly = layer3({answers}, keyAll(), ['ui02-exhibition']);
  assert.equal(judgedOnly.n, 8);
});

test('layer3 business-screen harm (#1867 rule): ui03 or ui08 with A - D >= 3, judged or not; ui02 does not count', () => {
  const key = keyAll();
  const ids = Object.keys(key.pairs);
  // every pair: A screen shown left ('A' = D). Choose B (= A condition) in 3 ui08 pairs, same elsewhere
  const ans = Object.fromEntries(ids.map((id) => [id, '同等']));
  const ui08 = ids.filter((id) => key.pairs[id].item.includes('ui08'));
  const ui02 = ids.filter((id) => key.pairs[id].item.includes('ui02'));
  ui08.slice(0, 3).forEach((id) => { ans[id] = 'B'; });
  const l = layer3({answers: ans}, key, ['ui02-exhibition']);
  assert.deepEqual(l.businessHarmCases, ['ui08-existing-ds']); assert.equal(l.harm, true); assert.equal(l.binomialHarm, false);
  ui08.slice(3, 4).forEach((id) => { ans[id] = 'A'; });
  assert.deepEqual(layer3({answers: ans}, key, ['ui02-exhibition']).businessHarmCases, []);
  const a2 = Object.fromEntries(ids.map((id) => [id, '同等'])); ui02.slice(0, 5).forEach((id) => { a2[id] = 'B'; });
  assert.equal(layer3({answers: a2}, key, CASES).harm, false);
});

test('cost and the conclusion order 0..6', () => {
  const sl = slots(rowsAll());
  const c = cost(sl, trialsAll());
  assert.ok(Math.abs(c.ratio - 1.5) < 1e-9); assert.equal(c.ok, true);
  assert.equal(cost(sl, trialsAll(undefined, (x) => (x === 'A' ? 0.2 : 0.41))).ok, false);
  const g = {judgedCases: ['ui02-exhibition']};
  const l1ok = {nonInferior: true}, l3 = (o) => ({harm: false, enough: true, effect: true, n: 20, kD: 16, kA: 4, pD: 0.006, pA: 0.99, ...o});
  assert.equal(conclude({completion: {basis: 'cap-reached'}, g, l1: l1ok, l3: l3(), c}).step, 0);
  assert.equal(conclude({completion: {basis: 'complete'}, g: {judgedCases: []}, l1: l1ok, l3: l3(), c}).step, 1);
  assert.equal(conclude({completion: {basis: 'complete'}, g, l1: l1ok, l3: null, c}).step, null);
  assert.equal(conclude({completion: {basis: 'complete'}, g, l1: l1ok, l3: l3({harm: true, binomialHarm: true}), c}).step, 2);
  assert.match(conclude({completion: {basis: 'complete'}, g, l1: l1ok, l3: l3({harm: true, businessHarmCases: ['ui03-dashboard']}), c}).why.join(), /業務の画面/);
  assert.equal(conclude({completion: {basis: 'complete'}, g, l1: {nonInferior: false, aPassDFail: 3, aFailDPass: 0}, l3: l3(), c}).step, 2);
  assert.equal(conclude({completion: {basis: 'complete'}, g, l1: l1ok, l3: l3({enough: false, effect: false}), c}).step, 3);
  assert.equal(conclude({completion: {basis: 'complete'}, g, l1: l1ok, l3: l3({effect: false}), c}).step, 4);
  assert.equal(conclude({completion: {basis: 'complete'}, g, l1: l1ok, l3: l3(), c: {...c, ok: false}}).step, 5);
  assert.equal(conclude({completion: {basis: 'complete'}, g, l1: l1ok, l3: l3(), c}).step, 6);
  const d = decide({judge: {completion: {basis: 'complete'}}, runsRows: rowsAll(), trialRows: trialsAll(), layer1Files: l1Files(), pagesManifest: {missing: []}});
  assert.throws(() => decide({judge: {completion: {basis: 'complete'}}, runsRows: rowsAll(), trialRows: trialsAll(), layer1Files: l1Files()}), /manifest/);
  assert.equal(d.conclusion, '層3の答え待ち'); assert.equal(d.rule.minDecided, RULE.minDecided);
});

test('pages: the final screen of each counted slot without *.md; failed slots and missing pages are listed', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1874-pages-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const runs = path.join(root, 'runs');
  for (const r of rowsAll()) {
    const [dir, html] = PAGE[r.case] ? [PAGE[r.case].dir, PAGE[r.case].html] : [];
    if (r.condition === 'A' && r.case === 'ui03-dashboard' && r.run === 4) continue;
    const w = path.join(runs, `${r.condition}-${r.case}-${r.run}`, 'work', dir);
    fs.mkdirSync(w, {recursive: true});
    fs.writeFileSync(path.join(w, html), `<p>${r.condition}${r.run}</p>`);
    fs.writeFileSync(path.join(w, 'DESIGN-NOTES.md'), 'x');
    fs.writeFileSync(path.join(w, 'billing.css'), 'b{}');
  }
  const m = buildPages({runs, out: path.join(root, 'pages'), runsRows: rowsAll({'D-ui02-exhibition-2': true})});
  assert.equal(m.pages.length, 46); assert.equal(m.missing.length, 2);
  assert.ok(fs.existsSync(path.join(root, 'pages/ui08-existing-ds/D-r1/original/index.html')));
  assert.ok(!fs.existsSync(path.join(root, 'pages/ui02-exhibition/A-r1/original/DESIGN-NOTES.md')));
  assert.throws(() => buildPages({runs, out: path.join(root, 'pages'), runsRows: rowsAll()}), /already holds/);
});

test('detect feedback: objective rules only, merged per rule, engine and location; the prompt names engines and widths', () => {
  const runs = [
    {engine: 'static', where: 'static', findings: [{antipattern: 'cramped-padding', name: 'Cramped padding', description: 'd1', file: '/in/index.html', line: 3, snippet: 'x'}, {antipattern: 'overused-font', file: '/in/index.html', line: 1}]},
    {engine: 'browser', where: '1440x900', findings: [{antipattern: 'tiny-text', name: 'Tiny text', description: 'd2', selector: '.ref', snippet: '11.5px'}]},
    {engine: 'browser', where: '800x1280', findings: [{antipattern: 'tiny-text', name: 'Tiny text', description: 'd2', selector: '.ref', snippet: '11.5px'}]},
  ];
  const f = mergeFindings(runs, 'out');
  assert.equal(f.length, 2);
  assert.deepEqual(f.map((x) => x.rule), ['cramped-padding', 'tiny-text']);
  assert.equal(f[0].loc, 'out/index.html:3'); assert.deepEqual(f[1].where, ['1440x900', '800x1280']);
  const p = promptOf('N={{COUNT}}\n{{FINDINGS}}\n{{RULES}}', f);
  assert.match(p, /^N=2/); assert.match(p, /ソースの解析・out\/index\.html:3/); assert.match(p, /描画（1440x900・800x1280）・\.ref/); assert.match(p, /- tiny-text：d2/);
  assert.ok(!p.includes('overused-font'));
  assert.equal(OBJECTIVE.length, 19);
  const many = Array.from({length: 45}, (_, i) => ({...f[0], loc: `out/index.html:${i}`}));
  assert.match(promptOf('{{FINDINGS}}', many), /ほか5件（省略）/);
});

test('keyProblems: the key and answers must belong to the page of layers/eval.json (seed, items, D first)', () => {
  const key = keyAll();
  assert.deepEqual(keyProblems({page: key.seed, answers: {}}, key), []);
  assert.match(keyProblems({page: 'x', answers: {}}, key).join(), /page/);
  assert.match(keyProblems({page: '1', answers: {}}, {...key, seed: '1'}).join(), /seed/);
  const k2 = keyAll(); const id = Object.keys(k2.pairs)[0]; k2.pairs[id] = {...k2.pairs[id], first: k2.pairs[id].B};
  assert.match(keyProblems({page: k2.seed, answers: {}}, k2).join(), /not a D screen/);
  const k3 = keyAll(); delete k3.pairs[Object.keys(k3.pairs)[0]];
  assert.match(keyProblems({page: k3.seed, answers: {zz: 'A'}}, k3).join(), /items differ.*unknown pairs/);
  assert.throws(() => decide({judge: {completion: {basis: 'complete'}}, runsRows: rowsAll(), trialRows: trialsAll(), layer1Files: l1Files(), pagesManifest: {missing: []}, owner: {page: 'bad', answers: {}}, ownerKey: keyAll()}), /owner key/);
});

test('resume (environmentFailures): substitutes and the replacement of a substitute take their slots through the slot field', () => {
  const rows = rowsAll().filter((r) => !(r.condition === 'A' && r.case === 'ui03-dashboard' && [1, 6].includes(r.run)));
  rows.push({condition: 'A', case: 'ui03-dashboard', run: 1, counted: false, environmentFailure: true, failure: 'not settled'});
  rows.push({condition: 'A', case: 'ui03-dashboard', run: 13, counted: false, slot: 1, substitutes: 1, failure: 'x', replacedBy: 17});
  rows.push({condition: 'A', case: 'ui03-dashboard', run: 17, counted: true, slot: 1, replaces: 13});
  rows.push({condition: 'A', case: 'ui03-dashboard', run: 14, counted: true, slot: 6, substitutes: 6});
  const s = slots(rows).filter((x) => x.condition === 'A' && x.case === 'ui03-dashboard');
  assert.deepEqual([s[0].name, s[0].failure, s[5].name, s[5].failure], ['A-ui03-dashboard-17', null, 'A-ui03-dashboard-14', null]);
  assert.equal(slots(rows).filter((x) => x.name).length, 48);
});
