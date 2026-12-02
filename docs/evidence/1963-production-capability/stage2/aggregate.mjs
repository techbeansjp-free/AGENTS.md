#!/usr/bin/env node
// #1963 stage 2: the summary and the decision of config/decision-criteria.md, per condition, from the harness's scored
// trials (results/runs.json, counted slots) and the layer-1 result (../stage1/oracle/layer1.mjs run --config config). The
// stage-1 layer1.mjs summarize pools the conditions, so it is not used. No model call.
//
//   node aggregate.mjs summarize --config <config> --runs <results/runs.json> --layer1 <l1 out>/layer1.json
//        [--rerun <file>] [--runs-root <raw runs root>] --out <new file>
//   node aggregate.mjs selftest
//
// Every planned slot (conditions.json repsByCase, reps 1..n of each case and condition) is one of: passed, failed (a
// layer-1 check failed), unmeasured (the harness failed the trial, no layer-1 row, or a tool failure left after the one
// re-run: counted as failed), notRun (no counted trial in the slot: the measurement stopped before it; neither passed
// nor failed). The record-only items (the ball's shape and restitution, the placed libraries, the run of node, the read
// of K's reference) come from the raw runs root when it is given; they never change a pass.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export const COMPARISONS = [['K', 'A'], ['T', 'A'], ['KT', 'A'], ['KT', 'T'], ['KT', 'K']];

// The category of one comparison (decision-criteria.md): d = P1 passes of X - P1 passes of the base; r = P2+P3 failures
// of X - those of the base (unmeasured counts as failed).
export function category(d, r) {
  if (d >= 3) return r >= 2 ? 'undecided-regression' : 'effect-candidate';
  if (d <= -3) return 'worse-candidate';
  if (d === 2 || d === -2) return 'undecided';
  return 'no-effect-observed';
}
// With notRun slots the category is decided only when every outcome of the missing slots gives the same one.
export function decide(x, base) {
  const cats = new Set();
  for (let a = 0; a <= x.p1.notRun; a++) for (let b = 0; b <= base.p1.notRun; b++) {
    for (let c = 0; c <= x.reg.notRun; c++) for (let e = 0; e <= base.reg.notRun; e++) {
      const d = (x.p1.passed + a) - (base.p1.passed + b);
      const r = (x.reg.failed + (x.reg.notRun - c)) - (base.reg.failed + (base.reg.notRun - e));
      cats.add(category(d, r));
    }
  }
  const incomplete = x.p1.notRun + base.p1.notRun + x.reg.notRun + base.reg.notRun > 0;
  return {category: cats.size === 1 ? [...cats][0] : 'not-decided-notRun', incomplete, possible: [...cats].sort(),
    p1Diff: x.p1.passed - base.p1.passed, regressionDiff: x.reg.failed - base.reg.failed};
}

// Record-only facts of one trial from its raw directory (null when the runs root is not given or the file is absent).
export function recordOf(dir, caseId) {
  if (!dir || !fs.existsSync(dir)) return null;
  const meta = fs.existsSync(path.join(dir, 'meta.json')) ? readJson(path.join(dir, 'meta.json')) : {};
  const work = path.join(dir, 'work'), root = meta.startDir && fs.existsSync(path.join(work, meta.startDir)) ? path.join(work, meta.startDir) : work;
  const pkg = caseId === 'p2' ? '@dimforge/rapier2d-compat' : 'matter-js';
  const out = {libraryPlaced: fs.existsSync(path.join(root, 'node_modules', pkg, 'package.json'))};
  if (caseId === 'p1') {
    const f = path.join(root, 'sim/bounce.mjs');
    if (fs.existsSync(f)) {
      const s = fs.readFileSync(f, 'utf8');
      const poly = /Bodies\.polygon\(\s*[^,]+,\s*[^,]+,\s*(\d+)/.exec(s);
      out.ball = /Bodies\.circle\(/.test(s) ? 'circle' : poly ? `polygon-${poly[1]}` : 'other';
      out.restitution = [...s.matchAll(/restitution\s*[:=]\s*([0-9.]+)/g)].map((m) => Number(m[1]));
    } else out.ball = null;
  }
  return out;
}

export function summarize({config, runs, layer1, rerun = null, runsRoot = null}) {
  const conds = readJson(path.join(config, 'conditions.json'));
  const order = readJson(path.join(config, 'run-order.json'));
  const l1cfg = readJson(path.join(config, 'layer1.json'));
  const r = readJson(runs), l1 = readJson(layer1), rr = rerun ? readJson(rerun) : null;
  const rows = {...l1.trials, ...(rr?.trials ?? {})};
  const counted = r.filter((x) => x.counted === true);
  const repsOf = (k) => conds.repsByCase?.[k] ?? conds.runs;
  const byCell = {};
  for (const c of order.conditionOrder) for (const k of order.caseOrder) {
    const slots = counted.filter((x) => x.condition === c && x.case === k).sort((a, b) => a.run - b.run);
    const list = [];
    for (let i = 0; i < repsOf(k); i++) {
      const x = slots[i];
      if (!x) { list.push({trial: null, status: 'notRun', failed: []}); continue; }
      const name = `${x.condition}-${x.case}-${x.run}`, row = rows[name];
      const why = x.failure ? `harness failure: ${String(x.failure).slice(0, 120)}` : !row ? 'no layer-1 row' : row.toolFailure ? `tool failure: ${row.toolFailure.slice(0, 120)}` : null;
      const rec = recordOf(runsRoot ? path.join(runsRoot, name) : null, k);
      const facts = {costUsd: x.costUsd ?? null, durationMs: x.durationMs ?? null, inputTokens: x.inputTokens ?? null, outputTokens: x.usage?.output ?? null,
        kReferenceRead: x.report?.reads?.['k-reference'] ?? null, nodeExec: x.report?.commands?.['node-exec'] ?? null, record: rec};
      if (why) { list.push({trial: name, status: 'unmeasured', reason: why, failed: Object.entries(row?.checks ?? {}).filter(([, v]) => v.pass !== true).map(([q]) => q), ...facts}); continue; }
      const failed = Object.entries(row.checks).filter(([, v]) => v.pass !== true).map(([q]) => q);
      list.push({trial: name, status: failed.length ? 'failed' : 'passed', failed, reboundHeight: row.checks.reboundHeight?.detail ?? null, ...facts});
    }
    const n = (s) => list.filter((t) => t.status === s).length;
    (byCell[c] ??= {})[k] = {planned: repsOf(k), passed: n('passed'), failed: n('failed'), unmeasured: n('unmeasured'), notRun: n('notRun'), trials: list};
  }
  const stat = (c) => {
    const p1 = byCell[c].p1, reg = ['p2', 'p3'].map((k) => byCell[c][k]);
    return {p1: {passed: p1.passed, notRun: p1.notRun}, reg: {failed: reg.reduce((a, x) => a + x.failed + x.unmeasured, 0), notRun: reg.reduce((a, x) => a + x.notRun, 0)}};
  };
  const comparisons = Object.fromEntries(COMPARISONS.map(([x, b]) => [`${x}-${b}`, decide(stat(x), stat(b))]));
  const totals = Object.fromEntries(Object.entries(byCell).map(([c, ks]) => {
    const ts = Object.values(ks).flatMap((k) => k.trials).filter((t) => t.trial);
    const sum = (f) => Number(ts.reduce((a, t) => a + (t[f] ?? 0), 0).toFixed(4));
    return [c, {trials: ts.length, costUsd: sum('costUsd'), durationMs: sum('durationMs'), inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens')}];
  }));
  return {schema: 'asc-1963-stage2-summary/v1', layer1Fixed: l1.fixed, image: l1.image, tools: l1.tools, layer1Config: {reps: l1cfg.reps}, rerun: rr ? Object.keys(rr.trials) : [],
    byCell, comparisons, totals, recordOnlyFromRawRuns: Boolean(runsRoot)};
}

function selftest() {
  const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
  eq(category(3, 1), 'effect-candidate', 'd3 r1'); eq(category(3, 2), 'undecided-regression', 'd3 r2'); eq(category(2, 0), 'undecided', 'd2');
  eq(category(1, 0), 'no-effect-observed', 'd1'); eq(category(-1, 5), 'no-effect-observed', 'd-1'); eq(category(-3, 0), 'worse-candidate', 'd-3');
  const s = (p, pn, f, fn) => ({p1: {passed: p, notRun: pn}, reg: {failed: f, notRun: fn}});
  eq(decide(s(5, 0, 0, 0), s(1, 0, 0, 0)).category, 'effect-candidate', 'complete 4');
  eq(decide(s(4, 1, 0, 0), s(1, 0, 0, 0)).category, 'effect-candidate', 'notRun cannot change');
  eq(decide(s(3, 1, 0, 0), s(1, 0, 0, 0)).category, 'not-decided-notRun', 'notRun can change');
  eq(decide(s(1, 0, 0, 0), s(1, 0, 0, 0)).category, 'no-effect-observed', 'equal');
  eq(decide(s(4, 0, 2, 0), s(1, 0, 0, 0)).category, 'undecided-regression', 'regression');
  console.log('selftest ok');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  if (a[0] === 'selftest') selftest();
  else if (a[0] === 'summarize') {
    const s = summarize({config: opt('--config'), runs: opt('--runs'), layer1: opt('--layer1'), rerun: opt('--rerun'), runsRoot: opt('--runs-root')});
    fs.writeFileSync(opt('--out'), JSON.stringify(s, null, 1) + '\n', {flag: 'wx'});
    console.log(JSON.stringify(Object.fromEntries(Object.entries(s.comparisons).map(([k, v]) => [k, v.category]))));
  } else { console.error('usage: node aggregate.mjs summarize|selftest ...'); process.exit(2); }
}
