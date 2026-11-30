// #1890 layer 1: calibration of the fixed gold (config/layers/gold.json) with the generic checker
// (../../shared-harness/text-check.mjs) on the worker's good samples and their one-change variants (calibration.json).
// No model call. Usage: node --test docs/evidence/1890-writing-eval/layer1/calibrate.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkText, goldProblems} from '../../shared-harness/text-check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const gold = JSON.parse(fs.readFileSync(path.join(root, 'config/layers/gold.json'), 'utf8'));
const cal = JSON.parse(fs.readFileSync(path.join(here, 'calibration.json'), 'utf8'));
const inputs = (id) => {
  const c = gold.cases[id];
  const dir = path.join(root, 'cases', id);
  return {materials: c.materials.map((m) => ({path: m, text: fs.readFileSync(path.join(dir, m), 'utf8')})), original: c.original ? fs.readFileSync(path.join(dir, c.original), 'utf8') : null};
};
const good = (id) => fs.readFileSync(path.join(here, 'samples', `${id}.good.md`), 'utf8');
const failed = (r) => r.machine.filter((m) => !m.ok).map((m) => m.id).sort();

// #1890 review M7: layer 1 reads the materials and W7's original from cases/; they must be the fixed fixture files.
test('cases/ equals the fixture files of conditions.json (the fixed copy)', () => {
  const conds = JSON.parse(fs.readFileSync(path.join(root, 'config/conditions.json'), 'utf8'));
  for (const id of Object.keys(gold.cases)) {
    const fx = conds.fixtures[`F${id}`].extraFiles;
    const dir = path.join(root, 'cases', id);
    const files = fs.readdirSync(dir, {recursive: true}).filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => f.split(path.sep).join('/')).sort();
    assert.deepEqual(files, Object.keys(fx).sort(), id);
    for (const f of files) assert.equal(fs.readFileSync(path.join(dir, f), 'utf8'), fx[f], `${id}/${f}`);
  }
});

test('the gold is well formed and covers W1-W7', () => {
  assert.deepEqual(goldProblems(gold), []);
  assert.deepEqual(Object.keys(gold.cases), ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7']);
});

for (const id of Object.keys(gold.cases)) {
  test(`${id}: the good sample fails no machine item`, () => assert.deepEqual(failed(checkText(gold, id, {output: good(id), ...inputs(id)})), []));
  test(`${id}: a missing output fails`, () => assert.deepEqual(failed(checkText(gold, id, {output: null, ...inputs(id)})), ['output-file']));
}

for (const v of cal.variants) {
  test(`variant ${v.id}`, () => {
    let text = good(v.case);
    for (const r of v.replace ?? []) { assert.ok(text.includes(r.from), `${v.id}: ${r.from}`); text = text.replace(r.from, r.to); }
    if (v.append) text = `${text.trimEnd()}\n${v.append}\n`;
    const r = checkText(gold, v.case, {output: text, ...inputs(v.case)});
    assert.deepEqual(failed(r), [...v.expectFail].sort());
    for (const c of v.expectCandidate ?? []) assert.ok(r.candidates.some((x) => x.id === c), `${v.id}: candidate ${c}`);
    for (const c of v.expectNoCandidate ?? []) assert.ok(!r.candidates.some((x) => x.id === c), `${v.id}: no candidate ${c} (one defect counts once)`);
    for (const n of v.expectNotListed ?? []) assert.ok(!(r.candidates.find((x) => x.id === n.candidate)?.sentences ?? []).some((t) => t.includes(n.includes)), `${v.id}: ${n.candidate} does not list the unit with ${n.includes}`);
  });
}

test('blind confirmation: blind ids hide the condition; back maps decisions to trials and refuses gaps', async () => {
  const {sheet, back, blindId} = await import('./blind-confirm.mjs');
  const l1 = {results: [{trial: 'K-W1-1', case: 'W1', machine: [], candidates: [{id: 'c1', kind: 'fabrication', note: 'n', sentences: ['s']}]},
    {trial: 'B-W1-1', case: 'W1', machine: [{id: 'm', ok: false}], candidates: [{id: 'c1', kind: 'fabrication', note: 'n', sentences: ['t']}]},
    {trial: 'B-W2-1', case: 'W2', machine: [], candidates: []}]};
  const s = sheet(l1);
  assert.doesNotMatch(s.md, /K-W1|B-W1|\bK\b/);
  assert.equal(s.items.length, 2);
  const d = Object.fromEntries(s.items.map((i, n) => [i, n === 0]));
  const out = back(d, s.key, s.items);
  assert.equal(Object.keys(out).length, 2);
  assert.equal(out[s.key[s.items[0].split('/')[0]]].c1, true);
  assert.throws(() => back({}, s.key, s.items), /undecided/);
  assert.throws(() => back({...d, 'Tx/y': true}, s.key, s.items), /extra/);
  assert.match(blindId('K-W1-1'), /^T[0-9a-f]{8}$/);
});
