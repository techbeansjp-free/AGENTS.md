// #1963 stage 2: conditions.json repsByCase (order.mjs plannedTrials) and cells[c].fixtures (config.mjs cellFixtureOf,
// used by run-trial.mjs fixtureOf, run-all.mjs, dry-run.mjs and probe-check.mjs), with the #1963 stage-2 config. A config
// without the fields is unchanged (the other test files). No model call, no network, no docker.
// Usage: node --test docs/evidence/shared-harness/test/pr1963.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = path.resolve(here, '../../1963-production-capability/stage2/config');
process.env.ASC_EVAL_CONFIG = cfg;
const order = await import('../order.mjs');
const rt = await import('../run-trial.mjs');
const C = await import('../config.mjs');
const mf = await import('../make-fixture.mjs');
const conds = C.loadConditions(), spec = C.loadSpec();

test('repsByCase: p1 5 reps, p2 and p3 2 reps in each of 4 conditions (36); without the field every case runs reps 1..runs', () => {
  const planned = order.plannedTrials(order.loadOrder(), conds.runs, conds);
  assert.equal(planned.length, 36);
  for (const k of ['p1', 'p2', 'p3']) for (const c of ['A', 'K', 'T', 'KT']) {
    assert.deepEqual(planned.filter((t) => t.case === k && t.condition === c).map((t) => t.rep), k === 'p1' ? [1, 2, 3, 4, 5] : [1, 2], `${c} ${k}`);
  }
  assert.deepEqual(planned.slice(0, 12).map((t) => t.rep), Array(12).fill(1), 'the first round is rep 1 of every case and condition');
  const {repsByCase, ...without} = conds;
  assert.equal(order.plannedTrials(order.loadOrder(), conds.runs, without).length, 60);
  assert.deepEqual(order.orderProblems(order.loadOrder(), spec, conds), []);
  const bad = order.orderProblems(order.loadOrder(), spec, {...conds, repsByCase: {p9: 1, p1: 6, p2: 0, p3: 1.5}}).join(' | ');
  assert.match(bad, /unknown case p9/); assert.match(bad, /repsByCase\.p1 must be/); assert.match(bad, /repsByCase\.p2 must be/); assert.match(bad, /repsByCase\.p3 must be/);
  assert.match(order.orderProblems(order.loadOrder(), spec, {...conds, repsByCase: [1]}).join(' '), /must be an object/);
});

test('repsByCase: a rep above the case\'s reps is refused as out of order, never planned', () => {
  const r = order.orderRefusal({condition: 'A', caseId: 'p2', rep: '3', reserved: new Set(), spec, conds});
  assert.match(r, /out of order: the next planned trial is A-p1-1, not A-p2-3/);
  const all = new Set(order.plannedTrials(order.loadOrder(), conds.runs, conds).map((t) => t.name));
  assert.equal(all.has('A-p2-3'), false);
  assert.match(order.orderRefusal({condition: 'A', caseId: 'p2', rep: '3', reserved: all, spec, conds}), /out of order: the next planned trial is none/);
});

test('cells[c].fixtures: T and KT run P1-P3 (cases and probe) on P1T-P3T; A and K, and no condition, as before', () => {
  const p1 = spec.cases.find((k) => k.id === 'p1');
  assert.equal(rt.fixtureOf(p1, conds), 'P1');
  assert.equal(rt.fixtureOf(p1, conds, 'A'), 'P1');
  assert.equal(rt.fixtureOf(p1, conds, 'K'), 'P1');
  assert.equal(rt.fixtureOf(p1, conds, 'T'), 'P1T');
  assert.equal(rt.fixtureOf(spec.cases.find((k) => k.id === 'p2'), conds, 'KT'), 'P2T');
  assert.equal(rt.fixtureOf({id: 'probe'}, conds, 'T'), 'P1T');
  assert.equal(rt.fixtureOf({id: 'probe'}, conds, 'A'), 'P1');
  assert.equal(C.cellFixtureOf('P1', 'unknown', conds), 'P1');
  assert.deepEqual(C.cellFixtureProblems(conds), []);
  const bad = C.cellFixtureProblems({...conds, cells: {...conds.cells, T: {...conds.cells.T, fixtures: {P9: 'P1T', P1: 'P9', P2: 'D1'}}}, fixtures: {...conds.fixtures, D1: {kind: 'design'}}}).join(' | ');
  assert.match(bad, /unknown fixture P9/); assert.match(bad, /fixtures\.P1 is not a fixture/); assert.match(bad, /fixtures\.P2 \(D1\) is not of the kind/);
  assert.match(C.cellFixtureProblems({...conds, cells: {T: {fixtures: ['P1']}}}).join(' '), /must be an object/);
});

test('the callers pass the condition: run-trial (fixtureId), run-all (fixture directory), dry-run, probe-check (base CLAUDE.md)', () => {
  const src = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8');
  assert.match(src('run-trial.mjs'), /const fixtureId = fixtureOf\(k, conds, cellId\);/);
  assert.match(src('run-all.mjs'), /fixtureDir\(path\.resolve\(fixtures\), t\.condition, fixtureOf\(k, conds, t\.condition\)\)/);
  assert.match(src('dry-run.mjs'), /const usedOf = \(c\) => \[\.\.\.new Set\(\[fixtureOf\(\{id: 'probe'\}, conds, c\)/);
  assert.match(src('dry-run.mjs'), /fixture: dirs\[`\$\{t\.condition\}-\$\{fixtureOf\(\{id: 'probe'\}, conds, t\.condition\)\}`\]/);
  assert.match(src('probe-check.mjs'), /conds\.fixtures\[cellFixtureOf\(conds\.probeFixture \?\? 'A', condition, conds\)\]\.baseClaudeMd/);
});

test('P1T-P3T: the request files of P1-P3, the library under node_modules pinned file by file, the dependency paragraph only changed', () => {
  for (const f of ['P1', 'P2', 'P3']) {
    const a = conds.fixtures[f], t = conds.fixtures[`${f}T`];
    for (const n of Object.keys(a.extraFiles)) assert.equal(t.extraFiles[n], a.extraFiles[n], `${f}T ${n}`);
    const lib = f === 'P2' ? '@dimforge/rapier2d-compat' : 'matter-js';
    const mods = Object.keys(t.extraFiles).filter((n) => n.startsWith('node_modules/'));
    assert.ok(mods.length > 10 && mods.every((n) => n.startsWith(`node_modules/${lib}/`)), `${f}T places only ${lib}`);
    assert.ok(mods.every((n) => /^[0-9a-f]{64}$/.test(t.extraFiles[n].sha256)));
    assert.equal(a.baseClaudeMd.split('\n\n').slice(0, 2).join('\n\n'), t.baseClaudeMd.split('\n\n').slice(0, 2).join('\n\n'), 'heading and first paragraph unchanged');
    assert.match(t.baseClaudeMd, /`node_modules`に導入済み/);
    assert.doesNotMatch(t.baseClaudeMd, /`node_modules`が無く/);
  }
});

test('writeSources of P1T writes the pinned library bytes (skipped when the git-ignored deps/ are not extracted)', (t) => {
  const deps = path.resolve(cfg, '../deps/node_modules/matter-js/package.json');
  if (!fs.existsSync(deps)) { t.skip('deps/ not extracted (node t-deps.mjs extract)'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr1963-'));
  try {
    const written = mf.writeSources(dir, 'P1T', conds);
    assert.ok(written.includes('node_modules/matter-js/package.json') && written.includes('CLAUDE.md') && written.includes('package.json'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'node_modules/matter-js/package.json'), 'utf8')).version, '0.20.0');
    const broken = {...conds, fixtures: {...conds.fixtures, P1T: {...conds.fixtures.P1T, extraFiles: {...conds.fixtures.P1T.extraFiles, 'node_modules/matter-js/package.json': {...conds.fixtures.P1T.extraFiles['node_modules/matter-js/package.json'], sha256: '0'.repeat(64)}}}}};
    assert.throws(() => mf.writeSources(fs.mkdtempSync(path.join(os.tmpdir(), 'pr1963-')), 'P1T', broken), /differs from the sha256/);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('rule.mode levels with four conditions: allowed only with report levels and no subset; every condition\'s not-judged reasons are taken', async () => {
  const sc = await import('../score.mjs');
  assert.deepEqual(sc.conditionCountProblems(conds), []);
  assert.match(sc.conditionCountProblems({...conds, subsets: {physics: {kinds: ['physics']}}}).join(' '), /one or two conditions/);
  assert.match(sc.conditionCountProblems({...conds, rule: {...conds.rule, levels: [{...conds.rule.levels[0], use: undefined}]}}).join(' '), /one or two conditions/);
  assert.deepEqual(sc.conditionCountProblems({...conds, cells: {A: conds.cells.A, K: conds.cells.K}}), [], 'two conditions as before');
  const sum = (c, extra = {}) => ({condition: c, runs: 9, positives: 9, failures: 0, negatives: 0, casesWithoutValidTrial: [], replacementsMissing: 0, ...extra});
  const completion = {basis: 'complete', missingPlanned: 0, missingReplacements: [], spentUsd: 1, perTrialUsd: 1.5, stopLineUsd: 22};
  const rule = conds.rule;
  const ok = sc.levelsVerdict({A: sum('A'), K: sum('K'), T: sum('T'), KT: sum('KT')}, [], {completion, rule});
  assert.equal(ok.verdict, 'levels');
  assert.deepEqual(Object.keys(ok.perCondition), ['A', 'K', 'T', 'KT']);
  const bad = sc.levelsVerdict({A: sum('A'), K: sum('K'), T: sum('T', {failures: 3}), KT: sum('KT', {replacementsMissing: 1})}, [], {completion, rule});
  assert.equal(bad.verdict, 'not-judged');
  assert.match(bad.reason, /T: failures above 10%/); assert.match(bad.reason, /KT: 1 failed trial\(s\) without the mandatory replacement/);
  assert.equal(sc.levelsVerdict({A: sum('A'), K: sum('K'), T: sum('T')}, [], {completion: null, rule}).verdict, 'not-judged');
});

test('behaviour (review r1 L7): probe-check takes the base CLAUDE.md of the condition\'s probe fixture; run-all names the condition\'s fixture directory', async () => {
  const pc = await import('../probe-check.mjs');
  const ra = await import('../run-all.mjs');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pr1963-probe-'));
  try {
    const c2 = {...conds, fixtures: {...conds.fixtures, P1T: {...conds.fixtures.P1T, baseClaudeMd: '# T only\n'}}};
    assert.equal(pc.fileInputs(d, 'T', path.resolve(here, '../../../..'), c2).inputs.baseFirstLine, '# T only');
    assert.equal(pc.fileInputs(d, 'KT', path.resolve(here, '../../../..'), c2).inputs.baseFirstLine, '# T only');
    assert.equal(pc.fileInputs(d, 'A', path.resolve(here, '../../../..'), c2).inputs.baseFirstLine, conds.fixtures.P1.baseClaudeMd.split('\n')[0]);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
  const p2 = spec.cases.find((k) => k.id === 'p2');
  assert.equal(path.basename(ra.fixtureDir('/r', 'KT', rt.fixtureOf(p2, conds, 'KT'))), 'fixture-KT-P2T');
  assert.equal(path.basename(ra.fixtureDir('/r', 'K', rt.fixtureOf(p2, conds, 'K'))), 'fixture-K-P2');
});

test('review r2 L4: the fixed tools table of decision-criteria.md matches the files (aggregate.mjs fixedToolProblems)', async () => {
  const agg = await import('../../1963-production-capability/stage2/aggregate.mjs');
  assert.deepEqual(agg.fixedToolProblems(cfg), []);
});
