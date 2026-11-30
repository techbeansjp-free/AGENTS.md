// Synthetic tests of layer3-models.mjs. No model call.
// Usage: node --test docs/evidence/1874-impeccable-stage2/harness/layer3-models.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {manifest, answers, EVAL} from './layer3-models.mjs';
import {layer3, keyProblems} from './decide.mjs';
import {CASES} from './trials.mjs';

test('manifest: the 24 pairs of layers/eval.json, first D-rN and second A-rN, the two widths of the case; a side without both shots is null', (t) => {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'l3m-')); t.after(() => fs.rmSync(r, {recursive: true, force: true}));
  for (const [c, v] of Object.entries(EVAL.cases)) for (const s of ['D', 'A']) for (let n = 1; n <= 8; n += 1) {
    if (c === 'ui03-dashboard' && s === 'A' && n === 2) continue;
    const d = path.join(r, `l1-${c}`, `${c}__${s}-r${n}__original`); fs.mkdirSync(d, {recursive: true});
    for (const w of Object.values(v.shots)) fs.writeFileSync(path.join(d, `${w}.png`), '');
  }
  const m = manifest(r);
  assert.equal(m.items.length, 24);
  const x = m.items.find((i) => i.id === 'L3:ui03-dashboard:D-r1~A-r1');
  assert.deepEqual(x.first.map((s) => [s.label, path.basename(s.png)]), [['狭幅', 'tablet.png'], ['広幅', 'desktop.png']]);
  assert.match(x.second[0].png, /ui03-dashboard__A-r1__original/);
  assert.equal(m.items.find((i) => i.id === 'L3:ui03-dashboard:D-r2~A-r2').second, null);
  assert.ok(fs.existsSync(m.briefs['ui02-exhibition']));
});

test('answers: first (D) and second (A) go to the owner-page side showing that screen; same -> 同等; split -> 判断しない; decide.mjs reads them', () => {
  const pairs = {}, items = {};
  CASES.forEach((k, ci) => { for (let r = 1; r <= 8; r += 1) {
    const D = `${k}/D-r${r}/original`, A = `${k}/A-r${r}/original`, swap = r % 2 === 0;
    pairs[`p${ci}${r}`] = {item: `L3:${k}:D-r${r}~A-r${r}`, first: D, A: swap ? A : D, B: swap ? D : A};
    items[`L3:${k}:D-r${r}~A-r${r}`] = {answer: ['first', 'second', 'same', 'split'][r % 4]};
  } });
  const key = {seed: EVAL.seeds.ownerPage, pairs};
  const a = answers({items}, key);
  assert.equal(a.page, EVAL.seeds.ownerPage);
  assert.equal(a.answers.p01, 'B', 'r1: second (A) and A is on side B');
  assert.equal(a.answers.p02, '同等');
  assert.equal(a.answers.p03, '判断しない');
  assert.equal(a.answers.p04, 'B', 'r4: first (D) and the swap puts D on side B');
  assert.deepEqual(keyProblems(a, key), []);
  const l3 = layer3(a, key, ['ui02-exhibition']);
  // per case r=1..8: second (r1,r5), same (r2,r6), split (r3,r7), first (r4,r8)
  assert.deepEqual([l3.perCase['ui02-exhibition'].D, l3.perCase['ui02-exhibition'].A, l3.perCase['ui02-exhibition'].same, l3.perCase['ui02-exhibition'].skip], [2, 2, 2, 2]);
  assert.throws(() => answers({items: {...items, [`L3:${CASES[0]}:D-r1~A-r1`]: {answer: null}}}, key), /no pair answer/);
  assert.equal(answers({items: {...items, [`L3:${CASES[0]}:D-r1~A-r1`]: {answer: 'missing', missingCause: 'exhausted'}}}, key).answers.p01, '判断しない');
  assert.throws(() => answers({items: {...items, [`L3:${CASES[0]}:D-r1~A-r1`]: {answer: 'missing', missingCause: 'not-run'}}}, key), /incomplete/);
});
