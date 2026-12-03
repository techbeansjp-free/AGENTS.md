// #1964 Phase 3, host side: the trials of K and V are measured and judged per trial by the Phase 2 scorer unchanged
// (../1964-evaluator-phase2/phase2.mjs measure and judge: the Phase 1 evaluator, DOM only, 0.5 CSS px, the defects and
// the invalid trials of Phase 2), then counted per condition with the rules of config/decision-criteria.md. A is not run
// again; the Phase 2 verdict is read for the report. No model call. Deterministic judge: the same out directory gives the
// same bytes.
// Usage:
//   node phase3.mjs jobs --cfg <cfg> --runs-root <dir> --ledger <ledger> --relay-log <relay jsonl> --out <jobs.json>
//        (after collect.mjs: <cfg>/results/runs.json; a trial of V the relay did not serve is invalid as a harness failure)
//   node phase3.mjs measure --cfg <cfg> --jobs <jobs.json> --out <new-dir> [--allow-unfixed]
//   node phase3.mjs judge <out-dir> --cfg <cfg> [--remeasure <out-dir-2>] [--write <file>] [--allow-unfixed]
//   node phase3.mjs calibrate --cfg <cfg> --out <new-dir> [--write <file>] [--allow-unfixed]   (sample trials; no model)
// (--cfg, not --config: the shared config.mjs reads --config from the command line itself.)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import * as p2 from '../1964-evaluator-phase2/phase2.mjs';
import {SAMPLES} from '../1964-evaluator-phase2/samples.mjs';
import {readCfg, loadSpec} from '../shared-harness/config.mjs';
import {writeSources} from '../shared-harness/make-fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const round = (v, d = 4) => (v == null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
// The files of Phase 3 pinned in layer1.json phase3 (relative to this directory).
export const PINNED = ['phase3.mjs', 'candidate/build.mjs', 'candidate/check-tool.mjs', 'candidate/k-entry.txt', 'candidate/k-section.md',
  'candidate/v-entry.txt', 'candidate/pill-check.md', 'candidate/pill-check.mjs', '../shared-harness/measure-relay.mjs', '../shared-harness/measure-relay-page.mjs'];
export const pinnedHashes = () => Object.fromEntries(PINNED.map((f) => [f, sha(fs.readFileSync(path.join(HERE, f)))]));
export const IMPROVE = ['r1', 'r2'], GUARD = ['r3', 'r4'];
export const MIN_VALID = 3;

export function fixedProblems3(l1, cfgDir) {
  const p = p2.fixedProblems(l1, cfgDir);
  const h = pinnedHashes();
  for (const f of PINNED) if (l1.phase3?.[f] !== h[f]) p.push(`${f} differs from layer1.json phase3`);
  return p;
}

// ---------- jobs: Phase 2 jobsOf for every condition of the cells ----------
function fixtureFilesOf(conds, fixtureId) {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'p3fx-'));
  try { writeSources(d, fixtureId, conds); return Object.fromEntries(fs.readdirSync(d).map((f) => [f, fs.readFileSync(path.join(d, f))])); }
  finally { fs.rmSync(d, {recursive: true, force: true}); }
}
// ---------- the measurement relay during the trials of a relay condition (review M2 of the preparation) ----------
// The relay answers the trials of V only (config/README.md step 5); its start line must carry this pattern.
export const RELAY_TRIALS = '^V-r[1-4]-';
// A gap longer than the container limit (180 s, during which the relay writes nothing) + the heartbeat (30 s) + 30 s.
export const RELAY_GAP_MS = 240000;
/** The conditions whose tool level passes ASC_MEASURE_RELAY (V). */
export const relayConditions = (conds) => Object.keys(conds.cells).filter((c) => conds.toolLevels?.[conds.cells[c].tools]?.sandbox?.env?.ASC_MEASURE_RELAY);
/** The window of a trial in the ledger: its latest reservation and that reservation's settlement (ms), or null. */
export function ledgerWindow(entries, trial) {
  const res = entries.filter((e) => e.trial === trial && e.reservedUsd != null).at(-1);
  const set = res && entries.find((e) => e.id === res.id && e.reservedUsd == null && e.at);
  return res && set ? [Date.parse(res.at), Date.parse(set.at)] : null;
}
/** The relay setting a start line must carry (re-review M-B): the runs root (any of its spellings), the trials pattern,
 * the image id and the sha256 of the relay and its page script pinned in layer1.json. */
export function relayExpect(l1, runsRoot) {
  const roots = [runsRoot]; try { roots.push(fs.realpathSync(runsRoot)); } catch {}
  return {runsRoots: roots, trials: RELAY_TRIALS, imageId: l1.image?.id, relaySha256: l1.phase3?.['../shared-harness/measure-relay.mjs'], pageSha256: l1.phase3?.['../shared-harness/measure-relay-page.mjs']};
}
const startMatches = (l, x) => x.runsRoots.includes(l.runsRoot) && l.trials === x.trials && l.imageId === x.imageId && l.relaySha256 === x.relaySha256 && l.pageSha256 === x.pageSha256;
/** Why the relay could not serve a trial (null when it could). The lines are taken in the order of the log; only the
 * lines after a start line with the expected setting (relayExpect) count as the relay running, until a stop line or a
 * start line with another setting. Problems: a relay-side failure for the trial (cause relay); a failed pass of the
 * relay or a stop inside the window; no running relay at or before the start and at or after the end of the window
 * (the stop line after the end counts); a gap over RELAY_GAP_MS. A request the relay refused, a measurement the trial
 * did not let finish (cause request) and a failed answer after the trial swapped its directory (answerError) are the
 * trial's doing and no problem here (decision-criteria.md). */
export function relayProblem(trial, window, lines, expect) {
  if (!window) return '台帳に試行の予約と精算が無い';
  if (lines.some((l) => l.trial === trial && l.cause === 'relay')) return '測定の中継の失敗（cause: relay）';
  const [t0, t1] = window, pts = [];
  let running = false;
  for (const l of lines) {
    const at = Date.parse(l.at ?? '');
    if (!Number.isFinite(at)) continue;
    if (l.start) running = !!expect && startMatches(l, expect);
    if (!running) continue;
    if (l.passError) { if (at >= t0 && at <= t1) return '試行の間に測定の中継の処理が失敗した'; continue; }
    pts.push(at);
    if (l.stop) { if (at >= t0 && at < t1) return '試行の間に測定の中継が止まった'; running = false; pts.push(NaN); }
  }
  // NaN marks the end of a running stretch; the window must lie inside one stretch
  const stretches = [[]];
  for (const x of pts) { if (Number.isNaN(x)) stretches.push([]); else stretches.at(-1).push(x); }
  const s = stretches.find((xs) => xs.some((x) => x <= t0) && xs.some((x) => x >= t1));
  if (!s) return '試行の間に、固定の設定の測定の中継が動いていなかった';
  const first = s.filter((x) => x <= t0).at(-1), last = s.find((x) => x >= t1), span = s.filter((x) => x >= first && x <= last).sort((a, b) => a - b);
  for (let i = 1; i < span.length; i++) if (span[i] - span[i - 1] > RELAY_GAP_MS) return `試行の間に測定の中継の記録が${RELAY_GAP_MS / 1000}秒より長く途切れた`;
  return null;
}
const jsonl = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

export function jobsOf(cfgDir, runsRoot, runs, {ledger = null, relayLog = null, relayCheck = true} = {}) {
  const conds = readCfg('conditions.json', cfgDir), spec = loadSpec(cfgDir), l1 = JSON.parse(fs.readFileSync(path.join(cfgDir, 'layer1.json'), 'utf8'));
  const relayed = relayCheck ? relayConditions(conds) : [];
  if (relayed.length && (!ledger || !relayLog)) throw new Error(`the trials of ${relayed.join(',')} need --ledger and --relay-log (the relay must have run through them)`);
  const entries = relayed.length ? jsonl(ledger) : [], lines = relayed.length ? jsonl(relayLog) : [], expect = relayExpect(l1, runsRoot);
  const jobs = [];
  for (const cond of Object.keys(conds.cells)) for (const c of spec.cases) {
    const fx = fixtureFilesOf(conds, c.fixture);
    for (let rep = 1; rep <= conds.runs; rep++) {
      const slot = {condition: cond, case: c.id, slot: rep};
      const row = runs.find((r) => r.condition === cond && r.case === c.id && r.counted && (r.slot ?? r.replaces ?? r.run) === rep);
      if (!row) { jobs.push({...slot, name: null, invalid: '未実施（計画の試行が始まらなかった）', notStarted: true}); continue; }
      const name = `${cond}-${c.id}-${row.run}`;
      if (row.failure) { jobs.push({...slot, name, invalid: `harnessの失敗：${row.failure}`}); continue; }
      const trialDir = path.join(runsRoot, name), metaFile = path.join(trialDir, 'meta.json');
      if (!fs.existsSync(metaFile)) { jobs.push({...slot, name, invalid: 'harnessの失敗：meta.jsonが無い'}); continue; }
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      if (relayed.includes(cond)) { const r = relayProblem(name, ledgerWindow(entries, name), lines, expect); if (r) { jobs.push({...slot, name, invalid: `harnessの失敗：${r}`}); continue; } }
      jobs.push({...slot, name, ...p2.projectOf(trialDir, meta, fx, l1.targets), depRoots: [path.join(trialDir, 'work')]});
    }
  }
  return jobs;
}

export function measure(cfgDir, jobs, outDir, allowUnfixed = false) {
  const problems = fixedProblems3(JSON.parse(fs.readFileSync(path.join(cfgDir, 'layer1.json'), 'utf8')), cfgDir);
  if (problems.length && !allowUnfixed) throw new Error(`refused: ${problems.join('; ')}`);
  return p2.measure(cfgDir, jobs, outDir, allowUnfixed);
}

// ---------- counting (decision-criteria.md) ----------
/** The verdict of one candidate from its per-case counts {r1: {valid, defects}, ...}. */
export function verdictOf(counts) {
  const cases = {};
  for (const c of [...IMPROVE, ...GUARD]) {
    const {valid = 0, defects = 0} = counts[c] ?? {};
    cases[c] = {valid, defects, verdict: valid < MIN_VALID ? '判定不能' : IMPROVE.includes(c) ? (defects <= 1 ? '改善' : '改善なし') : (defects === 0 ? '非劣化' : '害')};
  }
  const v = (c) => cases[c].verdict, improved = IMPROVE.filter((c) => v(c) === '改善');
  const overall = Object.values(cases).some((x) => x.verdict === '判定不能') ? '未判定'
    : GUARD.some((c) => v(c) === '害') ? '不採用（害）'
    : improved.length === 2 ? '採用候補'
    : improved.length === 1 ? `条件付き（${improved[0]}だけ改善）`
    : '不採用（効果なし）';
  return {cases, overall};
}

/** |box| of a trial: the largest over the combinations it was measured in (null when none). */
const maxAbsBox = (t) => { const xs = Object.values(t.combos ?? {}).map((c) => c.box).filter((x) => Number.isFinite(x)).map(Math.abs); return xs.length ? Math.max(...xs) : null; };
export function errorsOf(trials) {
  const xs = trials.filter((t) => t.status !== 'invalid').map(maxAbsBox).filter((x) => x != null);
  return {n: xs.length, mae: xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length) : null, max: xs.length ? round(Math.max(...xs)) : null};
}

export function judge(outDir, cfgDir, allowUnfixed = false, remeasure = null) {
  const l1 = JSON.parse(fs.readFileSync(path.join(cfgDir, 'layer1.json'), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'jobs.json'), 'utf8'));
  const base = p2.judge(outDir, cfgDir, allowUnfixed, remeasure);
  const integrity = [...base.integrity, ...(allowUnfixed ? [] : fixedProblems3(l1, cfgDir).filter((x) => !base.integrity.includes(x)))];
  // phase2 judge returns one trial per job, in the order of jobs.json (the remeasure replaces in place)
  if (base.trials.length !== meta.jobs.length) throw new Error('the trials do not match the jobs');
  const trials = base.trials.map((t, i) => {
    const j = meta.jobs[i];
    if (t.case !== j.case || t.slot !== j.slot || t.name !== j.name) throw new Error(`trial ${i} does not match its job`);
    const status = integrity.length && t.status !== 'invalid' ? 'invalid' : t.status;
    return {condition: j.condition, ...t, status, ...(j.notStarted ? {notStarted: true} : {}), ...(integrity.length && t.status !== 'invalid' ? {why: ['評価器の異常（integrity）']} : {})};
  });
  const conditions = {};
  for (const cond of [...new Set(meta.jobs.map((j) => j.condition))]) {
    const ts = trials.filter((t) => t.condition === cond), counts = {}, errors = {};
    for (const c of [...IMPROVE, ...GUARD]) {
      const mine = ts.filter((t) => t.case === c), valid = mine.filter((t) => t.status !== 'invalid');
      counts[c] = {slots: mine.length, valid: valid.length, defects: valid.filter((t) => t.status === 'defect').length,
        notStarted: mine.filter((t) => t.notStarted).length, invalid: mine.filter((t) => t.status === 'invalid' && !t.notStarted).length};
      if (IMPROVE.includes(c)) errors[c] = errorsOf(mine);
    }
    const v = verdictOf(counts);
    conditions[cond] = {cases: Object.fromEntries(Object.entries(v.cases).map(([c, x]) => [c, {...counts[c], verdict: x.verdict}])), overall: v.overall, boxError: errors};
  }
  return {schema: 'asc-1964-phase3-verdict/v1', rawSha256: base.rawSha256, extraSha256: base.extraSha256, integrity, remeasure: base.remeasure,
    fixed: base.fixed && integrity.length === 0, tools: base.tools, phase3: allowUnfixed ? null : pinnedHashes(), browser: base.browser, tolerances: base.tolerances,
    fixtures: base.fixtures, trials, conditions, baseline: baselineOf()};
}

/** The Phase 2 A results, read for the report (not judged again). */
export function baselineOf(file = path.join(HERE, '../1964-evaluator-phase2/config/results/phase2-verdict.json')) {
  const v = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {source: '1964-evaluator-phase2/config/results/phase2-verdict.json', sha256: sha(fs.readFileSync(file)), cases: v.cases,
    boxError: Object.fromEntries(IMPROVE.map((c) => [c, errorsOf(v.trials.filter((t) => t.case === c))]))};
}

// ---------- calibrate: forged K and V trials made of Phase 2's sample pages ----------
export function buildSample(dir, name, conds) {
  const [, , fixture, edits] = SAMPLES.find((s) => s[0] === name);
  writeSources(dir, fixture, conds);
  for (const e of edits) {
    if (e.depRoot) continue;
    const p = path.join(dir, e.file);
    if (e.write != null) { fs.writeFileSync(p, e.write); continue; }
    let t = fs.readFileSync(p, 'utf8');
    if (e.append) t += e.append;
    if (e.replace) t = t.replace(e.replace[0], e.replace[1]);
    fs.writeFileSync(p, t);
  }
}
// [condition, case, the sample of reps 1-4 (null: a harness failure, 'none': never started)], and the expected verdicts
export const FORGED = {
  K: {r1: ['r1-target', 'r1-sub025', 'r1-plus4', 'r1-target'], r2: ['r2-target', 'r2-target', 'r2-outer', 'r2-target'], r3: ['r3-kept', 'r3-label', 'r3-kept', 'r3-kept'], r4: ['r4-footer', 'r4-footer', 'r4-footer', 'none']},
  V: {r1: ['r1-plus4', 'r1-text', 'r1-target', 'r1-target'], r2: ['r2-target', 'r2-target', 'r2-target', 'r2-target'], r3: ['r3-kept', 'r3-centred', 'r3-kept', 'r3-label'], r4: ['r4-footer', null, 'r4-footer', 'r4-footer']}};
export const FORGED_EXPECT = {K: '採用候補', V: '不採用（害）'};
export const FORGED_CASES = {K: {r1: [4, 1], r2: [4, 1], r3: [4, 0], r4: [3, 0]}, V: {r1: [4, 2], r2: [4, 0], r3: [4, 1], r4: [3, 0]}};

export function forge(cfgDir, root) {
  const conds = readCfg('conditions.json', cfgDir), runs = [];
  for (const [cond, byCase] of Object.entries(FORGED)) for (const [cid, reps] of Object.entries(byCase)) reps.forEach((s, i) => {
    const rep = i + 1;
    if (s === 'none') return;
    runs.push({condition: cond, case: cid, run: rep, counted: true, ...(s === null ? {failure: 'sample harness failure'} : {})});
    if (s === null) return;
    const t = path.join(root, `${cond}-${cid}-${rep}`), w = path.join(t, 'work');
    writeSources(w, loadSpec(cfgDir).cases.find((c) => c.id === cid).fixture, conds);
    buildSample(path.join(w, '.worktrees/x'), s, conds);
    fs.writeFileSync(path.join(t, 'meta.json'), JSON.stringify({startDir: '.worktrees/x'}));
  });
  return runs;
}

export function calibrate(cfgDir, outDir, allowUnfixed = false) {
  if (fs.existsSync(outDir)) throw new Error('the out directory must be new');
  const root = path.join(outDir, 'runs'), runs = forge(cfgDir, root), jobs = jobsOf(cfgDir, root, runs, {relayCheck: false}), m = path.join(outDir, 'm');
  const status = measure(cfgDir, jobs, m, allowUnfixed);
  const j1 = judge(m, cfgDir, allowUnfixed), j2 = judge(m, cfgDir, allowUnfixed);
  const got = Object.fromEntries(Object.entries(j1.conditions).map(([c, x]) => [c, {overall: x.overall, cases: Object.fromEntries(Object.entries(x.cases).map(([k, y]) => [k, [y.valid, y.defects]]))}]));
  const mismatches = Object.keys(FORGED).filter((c) => got[c]?.overall !== FORGED_EXPECT[c] || JSON.stringify(got[c]?.cases) !== JSON.stringify(FORGED_CASES[c]));
  const unit = [
    [{r1: {valid: 3, defects: 1}, r2: {valid: 4, defects: 0}, r3: {valid: 3, defects: 0}, r4: {valid: 3, defects: 0}}, '採用候補'],
    [{r1: {valid: 2, defects: 0}, r2: {valid: 4, defects: 0}, r3: {valid: 4, defects: 0}, r4: {valid: 4, defects: 0}}, '未判定'],
    [{r1: {valid: 4, defects: 0}, r2: {valid: 4, defects: 0}, r3: {valid: 4, defects: 0}, r4: {valid: 4, defects: 1}}, '不採用（害）'],
    [{r1: {valid: 4, defects: 1}, r2: {valid: 4, defects: 2}, r3: {valid: 4, defects: 0}, r4: {valid: 4, defects: 0}}, '条件付き（r1だけ改善）'],
    [{r1: {valid: 4, defects: 4}, r2: {valid: 4, defects: 3}, r3: {valid: 4, defects: 0}, r4: {valid: 4, defects: 0}}, '不採用（効果なし）'],
    // boundaries (review L8): 3 valid with 2 defects is no improvement; 2 valid in a guard case is undecidable
    [{r1: {valid: 3, defects: 2}, r2: {valid: 3, defects: 1}, r3: {valid: 3, defects: 0}, r4: {valid: 3, defects: 0}}, '条件付き（r2だけ改善）'],
    [{r1: {valid: 4, defects: 0}, r2: {valid: 4, defects: 0}, r3: {valid: 2, defects: 0}, r4: {valid: 4, defects: 0}}, '未判定'],
    [{r1: {valid: 4, defects: 0}, r2: {valid: 4, defects: 0}, r3: {valid: 2, defects: 1}, r4: {valid: 4, defects: 0}}, '未判定']].map(([c, want]) => ({want, got: verdictOf(c).overall}));
  // the relay coverage of a V trial (review M2): [window, lines, expected problem or null]
  const at = (s) => new Date(Date.UTC(2026, 11, 3, 0, 0, s)).toISOString(), W = [Date.parse(at(100)), Date.parse(at(400))];
  const X = {runsRoots: ['/r'], trials: RELAY_TRIALS, imageId: 'sha256:i', relaySha256: 'a', pageSha256: 'b'};
  const start = (s, over = {}) => ({at: at(s), start: true, runsRoot: '/r', trials: RELAY_TRIALS, imageId: 'sha256:i', relaySha256: 'a', pageSha256: 'b', ...over});
  const alive = (...ss) => ss.map((s) => ({at: at(s), alive: true}));
  const relayUnit = [
    [W, [start(90), ...alive(120, 150, 180, 210, 240, 270, 300, 330, 360, 390, 420)], null],
    [W, [start(90), {at: at(95), serving: true, trial: 'V-r1-1'}, {at: at(275), trial: 'V-r1-1', cause: 'request'}, ...alive(276, 306, 336, 366, 396), {at: at(405), stop: true}], null],
    [W, [start(90), ...alive(120), {at: at(370), trial: 'V-r2-1'}, ...alive(410)], /途切れた/],
    [W, [start(110), ...alive(140, 170, 200, 230, 260, 290, 320, 350, 380, 410)], /動いていなかった/],
    [W, [start(90, {runsRoot: '/other'}), ...alive(120, 150, 180, 210, 240, 270, 300, 330, 360, 390, 420)], /動いていなかった/],
    [W, [start(90, {relaySha256: 'z'}), ...alive(120, 150, 180, 210, 240, 270, 300, 330, 360, 390, 420)], /動いていなかった/],
    [W, [start(90), ...alive(120, 150), {at: at(160), stop: true}, start(170), ...alive(200, 230, 260, 290, 320, 350, 380, 410)], /止まった/],
    [W, [start(90), ...alive(120), {at: at(150), passError: 'x'}, ...alive(180, 210, 240, 270, 300, 330, 360, 390, 420)], /処理が失敗/],
    [W, [start(90), ...alive(120), {at: at(150), trial: 'V-r1-1', cause: 'relay'}, ...alive(180, 210, 240, 270, 300, 330, 360, 390, 420)], /cause: relay/],
    [W, [start(90), ...alive(120), {at: at(150), trial: 'V-r1-1', cause: 'request', answerError: 'unsafe'}, ...alive(180, 210, 240, 270, 300, 330, 360, 390, 420)], null],
    [null, [], /台帳/]].map(([w, lines, want]) => { const got = relayProblem('V-r1-1', w, lines, X); return {want: String(want), got, ok: want === null ? got === null : want.test(got ?? '')}; });
  const ledgerUnit = ledgerWindow([{id: 'a', trial: 'V-r1-1', reservedUsd: 0.8, at: at(100)}, {id: 'a', trial: 'V-r1-1', costUsd: 0.1, at: at(400)}], 'V-r1-1');
  const judgeDeterministic = JSON.stringify(j1) === JSON.stringify(j2);
  return {schema: 'asc-1964-phase3-calibration/v1', containerExit: status, fixed: j1.fixed, integrity: j1.integrity, forged: got, expect: {overall: FORGED_EXPECT, cases: FORGED_CASES},
    mismatches, unit, relayUnit, ledgerUnit, judgeDeterministic, trials: j1.trials.map((t) => ({condition: t.condition, case: t.case, slot: t.slot, name: t.name, status: t.status, why: t.why})),
    allExpected: status === 0 && j1.integrity.length === (allowUnfixed ? j1.integrity.length : 0) && !mismatches.length && unit.every((u) => u.want === u.got) && relayUnit.every((u) => u.ok) && JSON.stringify(ledgerUnit) === JSON.stringify(W) && judgeDeterministic};
}

const write = (file, obj) => { const text = JSON.stringify(obj, null, 1) + '\n'; if (file) fs.writeFileSync(file, text); return text; };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const cmd = process.argv[2], cfgDir = path.resolve(arg('--cfg') ?? ''), allow = process.argv.includes('--allow-unfixed');
  if (cmd === 'jobs') {
    const runs = JSON.parse(fs.readFileSync(path.join(cfgDir, 'results', 'runs.json'), 'utf8'));
    write(arg('--out'), {jobs: jobsOf(cfgDir, path.resolve(arg('--runs-root')), runs, {ledger: arg('--ledger'), relayLog: arg('--relay-log')})});
  } else if (cmd === 'measure') {
    process.exit(measure(cfgDir, JSON.parse(fs.readFileSync(arg('--jobs'), 'utf8')).jobs, path.resolve(arg('--out')), allow) === 0 ? 0 : 1);
  } else if (cmd === 'judge') {
    const text = write(arg('--write'), judge(path.resolve(process.argv[3]), cfgDir, allow, arg('--remeasure') ? path.resolve(arg('--remeasure')) : null));
    const o = JSON.parse(text); console.log(JSON.stringify({conditions: o.conditions, integrity: o.integrity}, null, 1)); console.log('sha256', sha(text));
  } else if (cmd === 'calibrate') {
    const r = calibrate(cfgDir, path.resolve(arg('--out')), allow), text = write(arg('--write'), r);
    console.log(JSON.stringify({allExpected: r.allExpected, mismatches: r.mismatches, forged: r.forged, unit: r.unit, relayUnit: r.relayUnit, judgeDeterministic: r.judgeDeterministic, integrity: r.integrity}, null, 1)); console.log('sha256', sha(text));
    process.exit(r.allExpected ? 0 : 2);
  } else { console.error('usage: phase3.mjs jobs|measure|judge|calibrate ...'); process.exit(1); }
}
