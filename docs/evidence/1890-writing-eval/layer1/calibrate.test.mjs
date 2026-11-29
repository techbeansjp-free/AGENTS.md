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
  });
}
