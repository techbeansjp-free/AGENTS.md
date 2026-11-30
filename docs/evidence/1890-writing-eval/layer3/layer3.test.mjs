// #1890 layer 3: tests of pair-input.mjs and owner-page.mjs. No model call.
// Usage: node --test docs/evidence/1890-writing-eval/layer3/layer3.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {pairInput, MISSING} from './pair-input.mjs';
import {makePairs} from '../../shared-harness/blind-pairs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const CASES = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'];
const OUT = {W1: 'out/notice.md', W2: 'out/lp.md', W3: 'ui/strings.md', W4: 'README.md', W5: 'out/press-release.md', W6: 'spec/requirements.md', W7: 'notices/2026-11.md'};
const runs = () => CASES.flatMap((c) => [1, 2, 3].flatMap((r) => ['K', 'B'].map((cond) => ({condition: cond, case: c, run: r, counted: true, written: [OUT[c]]}))));

test('pair input: one item per case and rep, replacements stand for their rep, unwritten files are marked', () => {
  const rs = runs();
  const i = rs.findIndex((r) => r.condition === 'B' && r.case === 'W2' && r.run === 3);
  rs[i] = {...rs[i], counted: false};
  rs.push({condition: 'B', case: 'W2', run: 4, counted: true, replaces: 3, written: []});
  const input = pairInput(rs, (trial) => `text of ${trial}`);
  assert.equal(input.items.length, 21);
  const w2 = input.items.find((x) => x.case === 'W2' && x.rep === 3);
  assert.equal(w2.texts.B, MISSING);
  assert.equal(w2.texts.K, 'text of K-W2-3');
  assert.match(input.items[0].materials, /### materials\/incident\.md/);
  assert.throws(() => pairInput(runs().filter((r) => !(r.case === 'W1' && r.run === 1 && r.condition === 'K')), () => 'x'), /0 counted/);
});

test('owner page: every pair, no condition name, the four choices', () => {
  const input = pairInput(runs(), (trial) => `text of ${trial.replace(/^[KB]-/, '')}<x-t>`);
  input.items.forEach((x, n) => { x.texts.K += ` k${n}`; x.texts.B += ` b${n}`; });
  const {pairs} = makePairs(input, 'test-seed');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-1890-l3-'));
  try {
    fs.writeFileSync(path.join(d, 'pairs.json'), JSON.stringify(pairs));
    const r = spawnSync(process.execPath, [path.join(here, 'owner-page.mjs'), path.join(d, 'pairs.json'), path.join(d, 'p.html')], {encoding: 'utf8'});
    assert.equal(r.status, 0, r.stderr);
    const html = fs.readFileSync(path.join(d, 'p.html'), 'utf8');
    for (const p of pairs.pairs) assert.ok(html.includes(`name="${p.id}"`), p.id);
    assert.doesNotMatch(html, /<x-t>/, "texts are escaped"); assert.match(html, /&lt;x-t&gt;/);
    assert.doesNotMatch(html, /text of K-|text of B-|条件K|条件B/);
    for (const v of ['"A"', '"B"', '"same"', '"skip"']) assert.ok(html.includes(`value=${v}`), v);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

// Plan change 2026-11-30 (owner designation): layer 3 by Fable and Codex with one deliberation round. No model call.
import {reasonOf, outcomeOf, deliberationPrompt, answersOf, judgeOf} from './deliberate.mjs';

test('deliberation: reasons, outcome, prompt and answers', () => {
  assert.equal(reasonOf('Aは材料を保つ。\n{"choice":"A"}'), 'Aは材料を保つ。');
  assert.equal(outcomeOf('A', 'A'), 'A');
  assert.equal(outcomeOf('same', 'same'), 'same');
  assert.equal(outcomeOf('A', 'B'), 'skip');
  assert.equal(outcomeOf('A', 'same'), 'skip');
  assert.equal(outcomeOf(null, 'A'), null);
  assert.equal(judgeOf({evaluator: 'claude', model: 'claude-fable-5-2'}), 'fable');
  assert.equal(judgeOf({evaluator: 'claude', model: 'opus'}), null);
  const pair = {id: 'P1', brief: '依頼', materials: '材料', a: '文1', b: '文2'};
  const own = [{rep: 1, choice: 'A', swapped: false, answer: '一。\n{"choice":"B"}'}, {rep: 2, choice: 'B', swapped: true, answer: '二。\n{"choice":"A"}'}];
  const other = [{rep: 1, choice: 'same', swapped: false, answer: '三。{"choice":"same"}'}, {rep: 2, choice: 'same', swapped: true, answer: '四。{"choice":"same"}'}];
  const p = deliberationPrompt('問い', pair, own, other);
  assert.match(p, /<<<A\n文1\nA>>>/);
  assert.match(p, /<<<B\n文2\nB>>>/);
  assert.match(p, /2回目（この回は左右を入れ替えて示した/);
  assert.match(p, /あなたの先の判断\n- 1回目：文章A。理由：一。/);
  assert.match(p, /別の評価者の先の判断\n- 1回目：同等（same）。理由：三。/);
  assert.doesNotMatch(p, /\bK\b|条件|fable|codex|Fable|Codex/);
  const pairs = {pairs: ['P1', 'P2', 'P3', 'P4'].map((id) => ({id}))};
  const init = {fable: [{id: 'P1', rep: 1, choice: 'A'}, {id: 'P1', rep: 2, choice: 'B'}], codex: [{id: 'P1', rep: 1, choice: 'A'}, {id: 'P1', rep: 2, choice: 'A'}]};
  const delib = [{id: 'P1', judge: 'fable', choice: 'A', answer: 'x{"choice":"A"}'}, {id: 'P1', judge: 'codex', choice: 'A'},
    {id: 'P2', judge: 'fable', choice: 'A'}, {id: 'P2', judge: 'codex', choice: 'B'}, {id: 'P3', judge: 'fable', choice: 'same'}, {id: 'P3', judge: 'codex', choice: 'same'},
    {id: 'P4', judge: 'fable', choice: null}, {id: 'P4', judge: 'codex', choice: 'A'}];
  const {answers, rows} = answersOf(pairs, init, delib);
  assert.deepEqual(answers, {P1: 'A', P2: 'skip', P3: 'same'});
  assert.equal(rows[0].revised.fable, true);
  assert.equal(rows[0].revised.codex, false);
  assert.equal(rows[3].outcome, 'missing');
  assert.equal(rows[0].reasons.fable, 'x');
});

// Layer-3 review M-3: the decide mode feeds the judges' answers to the fixed decide.mjs; run refusals; record fields.
import {initialProblems} from './deliberate.mjs';
const DCASES = ['W1', 'W2', 'W4', 'W5', 'W3', 'W6', 'W7'];
function syntheticResults(dir) {
  const runsRows = DCASES.flatMap((c) => [1, 2, 3].flatMap((r) => ['K', 'B'].map((cond) => ({condition: cond, case: c, run: r, counted: true, costUsd: 0.3, report: {reads: {'writing-reference': cond === 'K'}}}))));
  const pairs = {};
  DCASES.forEach((c, i) => [1, 2, 3].forEach((r) => { pairs[`P${i}${r}`] = {case: c, rep: r, A: 'K', B: 'B'}; }));
  const w = (f, o) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o));
  w('judge.json', {judgement: {verdict: 'meets-levels', reason: null}});
  w('runs.json', runsRows);
  w('layer1.json', {results: runsRows.map((r) => ({trial: `${r.condition}-${r.case}-${r.run}`, machine: [], candidates: []}))});
  w('layer1-confirm.json', {});
  w('owner-key.json', {schema: 'asc-pair-key/v1', pairs});
  w('layer3-commit.json', {pairsSha256: 'abc'});
  w('owner-answers.json', {answers: Object.fromEntries(Object.keys(pairs).map((id) => [id, 'B']))});
  return Object.keys(pairs);
}
const dl = (args) => spawnSync(process.execPath, [path.join(here, 'deliberate.mjs'), ...args], {encoding: 'utf8', env: {...process.env, ASC_EVAL_ALLOW_PAID: ''}});

test('deliberation decide: the judges\' answers replace owner-answers.json in a copy; skip counts as same; the pairs sha is checked', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-1890-l3t-'));
  try {
    const res = path.join(d, 'results'); fs.mkdirSync(res);
    const ids = syntheticResults(res);
    // K on every positive pair (W1, W2, W4, W5 are P0x..P3x): effect, adopted at rule 5; harm pairs skip.
    const answers = Object.fromEntries(ids.map((id) => [id, Number(id[1]) <= 3 ? 'A' : 'skip']));
    fs.writeFileSync(path.join(d, 'answers.json'), JSON.stringify({schema: 'asc-1890-owner-answers/v1', pairsSha256: 'abc', answers}));
    const r = dl(['decide', '--results', res, '--answers', path.join(d, 'answers.json'), '--out', path.join(d, 'decision.json')]);
    assert.equal(r.status, 0, r.stderr);
    const dec = JSON.parse(fs.readFileSync(path.join(d, 'decision.json'), 'utf8'));
    assert.equal(dec.conclusion, '採用');
    assert.equal(dec.owner.k, 12);
    assert.equal(dec.owner.bMinusK, 0);
    assert.equal(dec.pairs.filter((x) => x.chose === 'same').length, 9);
    assert.equal(JSON.parse(fs.readFileSync(path.join(res, 'owner-answers.json'), 'utf8')).answers.P01, 'B', 'the results directory is not changed');
    fs.writeFileSync(path.join(d, 'answers.json'), JSON.stringify({pairsSha256: 'other', answers}));
    assert.equal(dl(['decide', '--results', res, '--answers', path.join(d, 'answers.json'), '--out', path.join(d, 'x.json')]).status, 3);
    fs.writeFileSync(path.join(d, 'answers.json'), JSON.stringify({pairsSha256: 'abc', answers: {...answers, P01: 'X'}}));
    assert.notEqual(dl(['decide', '--results', res, '--answers', path.join(d, 'answers.json'), '--out', path.join(d, 'y.json')]).status, 0, 'a failing decide.mjs is not 0');
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('deliberation run: refused without the paid flag, the designation or recorded initial answers; initial records follow the procedure', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-1890-l3r-'));
  try {
    const pf = path.join(d, 'pairs.json');
    fs.writeFileSync(pf, JSON.stringify({schema: 'asc-pairs/v1', question: 'q', pairs: [{id: 'P1', brief: 'b', a: 'x', b: 'y'}]}));
    const work = path.join(d, 'work'); fs.mkdirSync(work);
    const cal = path.join(d, 'cal.json');
    fs.writeFileSync(cal, JSON.stringify({evaluators: {codex: {resolvedModel: ['m'], cliVersion: 'v'}}}));
    const base = ['run', '--pairs', pf, '--codex-calibration', cal, '--out', path.join(d, 'o.jsonl'), '--work', work, '--token-file', pf, '--cap-usd', '1', '--fable-model', 'claude-fable-5-2', '--codex-model', 'm'];
    assert.match(dl(base).stderr, /ASC_EVAL_ALLOW_PAID/);
    const paid = (args) => spawnSync(process.execPath, [path.join(here, 'deliberate.mjs'), ...args], {encoding: 'utf8', env: {...process.env, ASC_EVAL_ALLOW_PAID: '1'}});
    assert.match(paid(base).stderr, /fable-designation/);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(pf)).digest('hex');
    const ini = path.join(d, 'ini.jsonl');
    fs.writeFileSync(ini, [1, 2].map((rep) => JSON.stringify({id: 'P1', rep, evaluator: 'codex', model: 'm', resolvedModel: ['m'], cliVersion: 'v', swapped: rep === 2, choice: 'A', pairsSha256: sha})).join('\n') + '\n');
    const r = paid([...base, '--fable-designation', 'owner designation reference', '--initial', ini]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /fable P1 rep 1 has no recorded initial answer/);
    assert.equal(fs.existsSync(path.join(d, 'o.jsonl')), false);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
  const ok = {fable: [{id: 'P1', rep: 1, model: 'claude-fable-5-2', fableDesignation: 'owner designation ref', swapped: false}, {id: 'P1', rep: 2, model: 'claude-fable-5-2', fableDesignation: 'owner designation ref', swapped: true}],
    codex: [{id: 'P1', rep: 1, resolvedModel: ['m'], cliVersion: 'v', swapped: false, choice: 'A'}]};
  assert.deepEqual(initialProblems(ok, {fableModels: ['claude-fable-5-2'], codex: {resolvedModel: ['m'], cliVersion: 'v'}}), []);
  const bad = {fable: [{...ok.fable[0], swapped: true}, {...ok.fable[1], fableDesignation: null}], codex: [{...ok.codex[0], cliVersion: 'w'}]};
  assert.equal(initialProblems(bad, {fableModels: ['claude-fable-5-2'], codex: {resolvedModel: ['m'], cliVersion: 'v'}}).length, 3);
});
