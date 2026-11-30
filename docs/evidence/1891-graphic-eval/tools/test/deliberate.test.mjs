// node --test docs/evidence/1891-graphic-eval/tools/test/deliberate.test.mjs  (no model call)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {roundChoice, verdictOf, finalOf, deliberationPrompt, run} from '../deliberate.mjs';

const cfg = JSON.parse(fs.readFileSync(new URL('../../config/layers/eval-l3.json', import.meta.url), 'utf8'));

test('verdicts, results and the mapping of answers to K/B', () => {
  const key = {packets: {p1: {method: 'P', round: 1, item: 'L3:g1:K-r1~B-r1', ids: {a: 'g1/K-r1/original', b: 'g1/B-r1/original'}, task: {A: 'a', B: 'b'}}}};
  assert.equal(roundChoice(key, {status: 'valid', packet: 'p1', answer: {choice: 'A'}}), 'K');
  assert.equal(roundChoice(key, {status: 'valid', packet: 'p1', answer: {choice: 'B'}}), 'B');
  assert.equal(roundChoice(key, {status: 'valid', packet: 'p1', answer: {choice: '同等'}}), '同等');
  assert.equal(roundChoice(key, {status: 'invalid', packet: 'p1'}), null);
  assert.equal(verdictOf('K', 'K'), 'K');
  assert.equal(verdictOf('K', 'B'), '同等', 'a side that flips with the sides is no preference');
  assert.equal(verdictOf('同等', '同等'), '同等');
  assert.equal(verdictOf('K', null), null);
  assert.deepEqual(finalOf('K', 'K'), {result: 'K', by: 'agreed'});
  assert.deepEqual(finalOf('同等', '同等'), {result: '同等', by: 'agreed'});
  assert.deepEqual(finalOf(null, 'K'), {result: '判断しない', by: 'missing'});
  assert.equal(finalOf('K', 'B').by, 'needs-deliberation');
  assert.deepEqual(finalOf('K', 'B', {fable: 'B', codex: 'B'}), {result: 'B', by: 'deliberation'});
  assert.deepEqual(finalOf('K', '同等', {fable: '同等', codex: '同等'}), {result: '同等', by: 'deliberation'});
  assert.deepEqual(finalOf('K', 'B', {fable: 'K', codex: 'B'}), {result: '判断しない', by: 'split'});
  assert.deepEqual(finalOf('K', 'B', {fable: 'K', codex: null}), {result: '判断しない', by: 'split'});
  const pr = deliberationPrompt('fable', [{round: 1, choice: 'A', reason: 'r'}], [{round: 1, choice: 'B', reason: 's'}]);
  assert.match(pr, /もう一人の評価者の判断/);
  assert.doesNotMatch(pr, /K-r|B-r|reference|graphic|Fable|Codex|fable|codex/, 'no condition or evaluator name reaches an evaluator');
  assert.equal(cfg.evaluators.fable.model, 'claude-fable-5-2');
  assert.equal(cfg.budget.capUsd, 25);
});

test('run (dry): agreed pairs, missing answers and a deliberation, written as answers with A = K', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd1891-'));
  const packets = path.join(dir, 'packets'), runs = path.join(dir, 'runs');
  const key = {items: [], packets: {}};
  const put = (item, round, pk, firstIsA, fable, codex) => {
    const [K, B] = [`g1/${item.split(':')[2].split('~')[0]}/original`, `g1/${item.split(':')[2].split('~')[1]}/original`];
    key.packets[pk] = {method: 'P', round, item, ids: {a: firstIsA ? K : B, b: firstIsA ? B : K}, task: {method: 'P', A: 'a', B: 'b'}};
    const pd = path.join(packets, `round${round}`, pk); fs.mkdirSync(path.join(pd, 'shots'), {recursive: true}); fs.writeFileSync(path.join(pd, 'TASK.json'), '{}');
    for (const [ev, c] of [['fable', fable], ['codex', codex]]) {
      const d = path.join(runs, ev, `round${round}`, 'P', pk); fs.mkdirSync(d, {recursive: true});
      fs.writeFileSync(path.join(d, 'status.json'), JSON.stringify(c === null ? {packet: pk, status: 'invalid'} : {packet: pk, status: 'valid', answer: {choice: c, reason: 'x'}}));
    }
  };
  for (const [item, f1, c1, f2, c2] of [['L3:g1:K-r1~B-r1', 'A', 'A', 'B', 'B'], ['L3:g1:K-r1~B-r2', 'A', null, 'B', 'B'], ['L3:g1:K-r2~B-r1', 'A', 'B', 'B', 'A']]) {
    key.items.push({id: item, layer: 3, case: 'g1', first: `g1/${item.split(':')[2].split('~')[0]}/original`, second: `g1/${item.split(':')[2].split('~')[1]}/original`});
    const n = key.items.length;
    put(item, 1, `p${n}a`, true, f1, c1);
    put(item, 2, `p${n}b`, false, f2, c2);
  }
  const r = run({cfg, key, packets, runs, out: path.join(dir, 'out'), capUsd: 1, dryRun: true});
  const by = Object.fromEntries(r.rows.map((x) => [x.item, x]));
  assert.equal(by['L3:g1:K-r1~B-r1'].result, 'K', 'both chose K in both rounds (round 2 shows B as A)');
  assert.equal(by['L3:g1:K-r1~B-r2'].by, 'missing');
  assert.equal(by['L3:g1:K-r2~B-r1'].by, 'split', 'Fable K, Codex B; the dry deliberation answers 同等 for Fable and nothing for Codex');
  const ans = JSON.parse(fs.readFileSync(path.join(dir, 'out/answers.json'), 'utf8')), k = JSON.parse(fs.readFileSync(path.join(dir, 'out/key.json'), 'utf8'));
  assert.equal(ans.answers['L3:g1:K-r1~B-r1'], 'A');
  assert.equal(k.pairs['L3:g1:K-r1~B-r1'].A, 'g1/K-r1/original');
  assert.equal(ans.answers['L3:g1:K-r1~B-r2'], '判断しない');
  fs.rmSync(dir, {recursive: true, force: true});
});
