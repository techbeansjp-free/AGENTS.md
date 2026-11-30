// #1890: applies the fixed adoption rules 0-5 (../config/decision-criteria.md) mechanically. Inputs are the published
// records and the worker's confirmations; nothing here judges a text. No model call.
// Usage: node decide.mjs --results <config/results> [--out <decision.json>]
//   reads results/judge.json, runs.json, layer1.json, layer1-confirm.json, layer2-calibration.json (the usable evaluators
//   and their resolved models), layer2-apply.json (optional: the records of the 21 B/K pairs), owner-answers.json +
//   owner-key.json (optional: without them rule 0 holds). The alarms are computed here from the records and the key
//   (review r2 N-M2), never written by hand.
// Rule 2's layer-2 branch (review r2 N-H1): the conclusion is given without it (provisional decision recorded in
//   decision-criteria.md) and, as `withLayer2Branch`, with it, so the owner can choose without a rerun.
import fs from 'node:fs';
import path from 'node:path';
import {unblind} from '../../shared-harness/blind-pairs.mjs';

export const POSITIVE = ['W1', 'W2', 'W4', 'W5'];
export const HARM = ['W3', 'W6', 'W7'];
export const ENUM_CAP = 5_000_000;

// One-sided binomial tail P(X >= k | n, 0.5).
export function binomTail(k, n) {
  let s = 0, c = 1;
  for (let i = 0; i <= n; i++) { if (i >= k) s += c; c = (c * (n - i)) / (i + 1); }
  return s / 2 ** n;
}

// Layer-1 violations per trial: failed machine items plus confirmed candidates; an unconfirmed candidate is an error.
export function violationsByTrial(layer1, confirm) {
  const out = {}, pending = [];
  for (const r of layer1.results) {
    const c = confirm[r.trial] ?? {};
    const v = r.machine.filter((m) => !m.ok).map((m) => ({id: m.id, kind: m.kind}));
    for (const k of r.candidates) {
      if (c[k.id] === true) v.push({id: k.id, kind: k.kind});
      else if (c[k.id] !== false) pending.push(`${r.trial}/${k.id}`);
    }
    out[r.trial] = v;
  }
  return {byTrial: out, pending};
}

// Layer-2 alarms (plan): a pair where every usable evaluator chose the same side in every rep (2 reps each); the side is
// mapped to its condition through the key. records: [{id, rep, evaluator, choice, resolvedModel}]; key: blind-pairs key.
// Review r2 N-M2: a pair whose valid answers agree but where an answer is missing or invalid (choice null) is `unknown`
// (decided at both ends by decide); a pair whose valid answers already disagree, or include "same", is no alarm.
// Review r2 N-M3: models (evaluator -> resolved model of the calibration) must match every valid record (choice set),
// else an error; an invalid record (choice null, e.g. a timeout with no model) is a gap, not an error (review r3 M-1).
// cli (evaluator -> cliVersion of the calibration, when recorded) likewise (review r3 L-3).
export function alarmsOf(records, usable, key, {reps = 2, models = {}, cli = {}} = {}) {
  if (!usable.length) return {alarms: [], unknown: []};
  for (const r of records) {
    if (!usable.includes(r.evaluator) || r.choice == null) continue;
    const want = models[r.evaluator];
    if (want && JSON.stringify(r.resolvedModel ?? []) !== JSON.stringify(want)) throw new Error(`${r.id} rep ${r.rep} ${r.evaluator}: model ${JSON.stringify(r.resolvedModel)} is not the calibrated ${JSON.stringify(want)}`);
    if (cli[r.evaluator] && r.cliVersion !== cli[r.evaluator]) throw new Error(`${r.id} rep ${r.rep} ${r.evaluator}: cli ${r.cliVersion} is not the calibrated ${cli[r.evaluator]}`);
  }
  const unknownIds = Object.keys(Object.fromEntries(records.map((r) => [r.id, 1]))).filter((id) => !key.pairs[id]);
  if (unknownIds.length) throw new Error(`layer-2 records for unknown pairs: ${unknownIds.join(', ')}`);
  const alarms = [], unknown = [];
  for (const [id, k] of Object.entries(key.pairs)) {
    const valid = [], gaps = [];
    for (const e of usable) for (let rep = 1; rep <= reps; rep++) {
      const r = records.find((x) => x.id === id && x.evaluator === e && x.rep === rep);
      if (r && r.choice != null) valid.push(r.choice); else gaps.push(`${e}/${rep}`);
    }
    const sides = new Set(valid);
    if (sides.size > 1 || sides.has('same')) continue;
    const side = [...sides][0];
    const row = {id, case: k.case, rep: k.rep, toward: side ? (side === 'A' ? k.A : k.B) : null};
    if (gaps.length) unknown.push({...row, gaps}); else alarms.push(row);
  }
  return {alarms, unknown};
}

// The pairs as decided records: {case, rep, chose: K|B|same|null, kViol, bViol, alarmB}.
export function pairRows({cases, reps, viol, owner, alarms}) {
  const rows = [];
  for (const c of cases) for (let r = 1; r <= reps; r++) {
    const o = owner.find((x) => x.case === c && x.rep === r);
    rows.push({case: c, rep: r, chose: o ? o.chose : null, kViol: (viol[`K-${c}-${r}`] ?? []).length > 0, bViol: (viol[`B-${c}-${r}`] ?? []).length > 0,
      alarmB: !alarms ? false : alarms.alarms.some((a) => a.case === c && a.rep === r && a.toward === 'B') ? true
        : alarms.unknown.some((a) => a.case === c && a.rep === r && a.toward !== 'K') ? null : false});
    if (viol[`K-${c}-${r}`] === undefined || viol[`B-${c}-${r}`] === undefined) throw new Error(`no layer-1 result for the pair ${c}-${r}`);
  }
  return rows;
}

// Rules 2 and 4 for a full assignment of owner choices (rows all have chose set).
export function ownerRules(rows, {layer2Usable, layer2Branch = false}) {
  const harm = rows.filter((x) => HARM.includes(x.case));
  const bMinusK = harm.filter((x) => x.chose === 'B').length - harm.filter((x) => x.chose === 'K').length;
  const confirmedHarm = {};
  if (layer2Usable && layer2Branch) for (const x of rows) if (x.alarmB && x.chose === 'B') confirmedHarm[x.case] = (confirmedHarm[x.case] ?? 0) + 1;
  const rule2 = bMinusK >= 3 || Object.values(confirmedHarm).some((n) => n >= 2);
  const pos = rows.filter((x) => POSITIVE.includes(x.case) && (x.chose === 'K' ? !x.kViol : x.chose === 'B' ? !x.bViol : false));
  const n = pos.length, k = pos.filter((x) => x.chose === 'K').length;
  let rule4;
  if (n < 6) rule4 = 'undecided-n';
  else if (binomTail(k, n) <= 0.05) rule4 = 'effect';
  else if (k <= n - k) rule4 = 'no-effect';
  else rule4 = 'undecided-p';
  return {bMinusK, confirmedHarm, rule2, n, k, p: n ? Number(binomTail(k, n).toFixed(4)) : null, rule4};
}

// Conclusion from rule 2 on (rules 0, 1, 3 are decided before and passed in).
export function tail(rows, ctx) {
  const o = ownerRules(rows, ctx);
  if (o.rule2) return {conclusion: '不採用', rule: 2, owner: o};
  if (ctx.rule3) return {conclusion: '未判定', rule: 3, owner: o};
  if (o.rule4 === 'undecided-n' || o.rule4 === 'undecided-p') return {conclusion: '未判定', rule: 4, owner: o};
  if (o.rule4 === 'no-effect') return {conclusion: '不採用', rule: 4, owner: o};
  if (ctx.costRatio <= 1.5) return {conclusion: '採用', rule: 5, owner: o};
  return {conclusion: '未判定', rule: 5, owner: o};
}

// Missing owner answers (rule 0): every fill of the missing pairs with K, B or same, grouped by the attributes that
// matter (case, kViol, bViol, alarmB); the conclusion holds only if every fill gives the same one.
export function fills(rows, ctx) {
  const missing = rows.filter((x) => x.chose == null);
  if (!missing.length) return {conclusions: [tail(rows, ctx).conclusion], combos: 1};
  const groups = new Map();
  for (const x of missing) { const g = `${x.case}|${x.kViol}|${x.bViol}|${x.alarmB}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
  const gl = [...groups.values()];
  let combos = 1;
  for (const g of gl) combos *= ((g.length + 1) * (g.length + 2)) / 2;
  if (combos > ENUM_CAP) return {conclusions: null, combos};
  const seen = new Set();
  const rec = (i) => {
    if (i === gl.length) { seen.add(tail(rows, ctx).conclusion); return; }
    const g = gl[i];
    for (let k = 0; k <= g.length; k++) for (let b = 0; k + b <= g.length; b++) {
      g.forEach((x, j) => { x.chose = j < k ? 'K' : j < k + b ? 'B' : 'same'; });
      rec(i + 1);
    }
    g.forEach((x) => { x.chose = null; });
  };
  rec(0);
  return {conclusions: [...seen], combos};
}

// layer2: {usable, alarms, unknown} (alarmsOf with usable) or null. layer2Branch: use rule 2's layer-2 branch. An
// unknown alarm (r2 N-M2) is decided at both ends (all alarms / none); different conclusions give rule 0.
export function decide(args) {
  const {layer2 = null, layer2Branch = false} = args;
  if (!layer2Branch || !layer2?.unknown?.length) return decideOne(args);
  const hi = decideOne({...args, layer2: {...layer2, alarms: [...layer2.alarms, ...layer2.unknown.filter((a) => a.toward !== 'K').map((a) => ({...a, toward: 'B'}))], unknown: []}});
  const lo = decideOne({...args, layer2: {...layer2, unknown: []}});
  if (hi.conclusion === lo.conclusion) return {...lo, layer2Ends: [hi.conclusion, lo.conclusion]};
  return {...lo, conclusion: '未判定', rule: 0, reasons: [`unknown layer-2 alarms change the conclusion: ${hi.conclusion} / ${lo.conclusion}`], layer2Ends: [hi.conclusion, lo.conclusion]};
}

function decideOne({judge, runs, layer1, confirm, layer2 = null, layer2Branch = false, owner = null, cases = [...POSITIVE, ...HARM], reps = 3}) {
  const out = {schema: 'asc-1890-decision/v1', cases, reps, layer2Branch};
  // Review M1: a counted replacement (run > reps) stands for the planned rep it replaces (score.mjs selectCounted sets
  // replaces); the pair of layer 3 and the layer-1 lookup use that rep. A counted row without one is refused.
  const counted = runs.filter((r) => r.counted !== false && cases.includes(r.case)).map((r) => {
    const pairRep = r.run <= reps ? r.run : r.replaces;
    if (!(pairRep >= 1 && pairRep <= reps)) throw new Error(`counted trial ${r.condition}-${r.case}-${r.run} has no planned rep`);
    return {...r, pairRep};
  });
  for (const cond of ['K', 'B']) for (const c of cases) {
    const reps_ = counted.filter((r) => r.condition === cond && r.case === c).map((r) => r.pairRep);
    if (new Set(reps_).size !== reps_.length) throw new Error(`${cond}-${c}: two counted trials for one rep`);
  }
  // Rule 0 (completion and fixation). Review L1: judge.json is required; the harness writes judgement.verdict and
  // judgement.reason (a string).
  if (!judge?.judgement?.verdict) throw new Error('judge.json with judgement.verdict is required');
  const incomplete = [];
  if (judge.judgement.verdict === 'not-judged') incomplete.push(`harness not-judged: ${judge.judgement.reason ?? ''}`);
  for (const cond of ['K', 'B']) for (const c of cases) {
    const n = counted.filter((r) => r.condition === cond && r.case === c).length;
    if (n < reps) incomplete.push(`${cond}-${c}: ${n} counted trials`);
  }
  if (incomplete.length) return {...out, conclusion: '未判定', rule: 0, reasons: incomplete};
  // Rule 1 (layer 1).
  const {byTrial, pending} = violationsByTrial(layer1, confirm);
  if (pending.length) throw new Error(`unconfirmed layer-1 candidates: ${pending.join(', ')}`);
  const trialOf = (r) => `${r.condition}-${r.case}-${r.run}`;
  const viol = {};
  for (const r of counted) viol[`${r.condition}-${r.case}-${r.pairRep}`] = byTrial[trialOf(r)] ?? null;
  const missingL1 = Object.entries(viol).filter(([, v]) => v == null).map(([t]) => t);
  if (missingL1.length) throw new Error(`no layer-1 result for ${missingL1.join(', ')}`);
  const sum = (cond) => Object.entries(viol).filter(([t]) => t.startsWith(`${cond}-`)).reduce((n, [, v]) => n + v.length, 0);
  out.layer1 = {K: sum('K'), B: sum('B'), byTrial: viol};
  if (out.layer1.K - out.layer1.B >= 2) return {...out, conclusion: '不採用', rule: 1};
  // Rule 3 inputs (reads) and rule 5 inputs (cost).
  const kRuns = counted.filter((r) => r.condition === 'K');
  const read = kRuns.filter((r) => r.report?.reads?.['writing-reference'] === true);
  const perCase = Object.fromEntries(cases.map((c) => [c, read.filter((r) => r.case === c).length]));
  out.reads = {read: read.length, of: kRuns.length, perCase};
  const rule3 = read.length * 3 < kRuns.length * 2 || Object.values(perCase).some((n) => n === 0);
  const mean = (cond) => { const xs = counted.filter((r) => r.condition === cond).map((r) => r.costUsd); return xs.reduce((a, b) => a + b, 0) / xs.length; };
  out.cost = {meanK: Number(mean('K').toFixed(4)), meanB: Number(mean('B').toFixed(4)), ratio: Number((mean('K') / mean('B')).toFixed(4))};
  const layer2Usable = Boolean(layer2?.usable?.length);
  out.layer2 = layer2 ? {usable: layer2.usable, alarms: layer2.alarms ?? [], unknown: layer2.unknown ?? []} : {usable: [], alarms: [], unknown: []};
  const rows = pairRows({cases, reps, viol, owner: owner ?? [], alarms: layer2Usable ? {alarms: layer2.alarms ?? [], unknown: layer2.unknown ?? []} : null});
  const ctx = {layer2Usable, layer2Branch, rule3, costRatio: out.cost.ratio};
  out.pairs = rows.map((x) => ({...x}));
  // Rule 2's layer-2 branch needs no owner answer only when no alarm exists; any owner gap goes through the fills.
  const f = fills(rows, ctx);
  out.fills = {missing: rows.filter((x) => x.chose == null).length, combos: f.combos, conclusions: f.conclusions};
  if (rows.every((x) => x.chose == null)) return {...out, conclusion: '未判定', rule: 0, reasons: ['no owner answer (layer 3)'], ifAnswered: f.conclusions};
  if (!f.conclusions) return {...out, conclusion: '未判定', rule: 0, reasons: [`fills over the cap (${f.combos})`]};
  if (f.conclusions.length > 1) return {...out, conclusion: '未判定', rule: 0, reasons: [`missing owner answers change the conclusion: ${f.conclusions.join(', ')}`]};
  const t = rows.some((x) => x.chose == null) ? {conclusion: f.conclusions[0], rule: 'fills'} : tail(rows, ctx);
  return {...out, conclusion: t.conclusion, rule: t.rule, owner: t.owner};
}

// Owner answers through the key (review r2 N-L3: the shared unblind; "skip" is "same", the plan). An unknown id or a
// value other than A/B/same/skip is refused; a missing pair is left out (rule 0 fills it).
export function ownerFrom(answers, key) {
  if (!answers || !key) return null;
  const u = unblind(answers.answers, key);
  const bad = Object.entries(answers.answers).filter(([, a]) => !['A', 'B', 'same', 'skip'].includes(a));
  if (u.unknown.length || bad.length) throw new Error(`owner answers: unknown ids [${u.unknown.join(', ')}], bad values [${bad.map(([id]) => id).join(', ')}]`);
  return Object.values(u.pairs).map((x) => ({case: x.case, rep: x.rep, chose: x.chose}));
}

// Layer 2 from the calibration (usable, resolved models, cli versions) and the records of the B/K pairs: apply is the
// pair-judge JSONL lines of every evaluator (results/layer2-apply.jsonl, review r3 L-2: `cat` of the run outputs, no
// transformation). pairs (results/layer3-commit.json): every record must name the committed pairs file and be swapped
// exactly on even reps.
export function layer2From(cal, apply, key, pairs = null) {
  if (!cal || !apply || !key) return null;
  if (pairs) for (const r of apply) {
    if (r.pairsSha256 !== pairs.pairsSha256) throw new Error(`${r.id} rep ${r.rep} ${r.evaluator}: pairs ${r.pairsSha256} is not the committed ${pairs.pairsSha256}`);
    if (r.swapped !== (r.rep % 2 === 0)) throw new Error(`${r.id} rep ${r.rep} ${r.evaluator}: swapped ${r.swapped}`);
  }
  const models = Object.fromEntries(Object.entries(cal.evaluators).map(([e, v]) => [e, v.resolvedModel]));
  const cli = Object.fromEntries(Object.entries(cal.evaluators).filter(([, v]) => v.cliVersion).map(([e, v]) => [e, v.cliVersion]));
  return {usable: cal.usable, ...alarmsOf(apply, cal.usable, key, {models, cli})};
}

// Review r3 M-2: the conclusion reported. branchAnswer: the owner's answer on rule 2's layer-2 branch
// (results/owner-layer2-branch.json {useBranch: true|false}, valid only when committed before the key is opened and
// decide.mjs is run; decision-criteria.md), or null. Without an answer the conclusion stands only when both agree.
export function reported(without, withBranch, branchAnswer) {
  if (branchAnswer === true || branchAnswer === false) return {...(branchAnswer ? withBranch : without), basis: branchAnswer ? 'owner: with the layer-2 branch' : 'owner: without the layer-2 branch'};
  if (withBranch.available === false || (without.conclusion === withBranch.conclusion)) return {...without, basis: withBranch.available === false ? 'no layer 2' : 'both agree'};
  return {...without, conclusion: '未判定', rule: 2, reasons: [`rule 2's layer-2 branch awaits the owner: ${without.conclusion} without it, ${withBranch.conclusion} with it`], basis: 'pending owner'};
}

function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const dir = opt('--results');
  if (!dir) { console.error('usage: node decide.mjs --results <dir> [--out <json>]'); process.exit(2); }
  const j = (f, d) => (fs.existsSync(path.join(dir, f)) ? JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) : d);
  const key = j('owner-key.json', null);
  const owner = ownerFrom(j('owner-answers.json', null), key);
  const applyFile = path.join(dir, 'layer2-apply.jsonl');
  const apply = fs.existsSync(applyFile) ? fs.readFileSync(applyFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : null;
  // Review r3 M-1: a layer-2 failure is reported as the branch's failure; the conclusion without it is still given.
  let layer2 = null, layer2Error = null;
  try { layer2 = layer2From(j('layer2-calibration.json', null), apply, key, j('layer3-commit.json', null)); } catch (e) { layer2Error = e.message; }
  const cases = j('cases-in-scope.json', null)?.cases;
  const base = {judge: j('judge.json'), runs: j('runs.json'), layer1: j('layer1.json'), confirm: j('layer1-confirm.json', {}), layer2: null, owner, ...(cases ? {cases} : {})};
  const without = decide(base);
  // Review r3 L-1: without layer 2 (no records, no key, or an error) the branch is not available.
  const alt = layer2 ? decide({...base, layer2, layer2Branch: true}) : null;
  const withBranch = alt ? {available: true, conclusion: alt.conclusion, rule: alt.rule, reasons: alt.reasons, ifAnswered: alt.ifAnswered, layer2Ends: alt.layer2Ends, layer2: alt.layer2}
    : {available: false, ...(layer2Error ? {error: layer2Error} : {})};
  const ans = j('owner-layer2-branch.json', null)?.useBranch ?? null;
  const d = {...reported(without, withBranch, ans), withoutLayer2Branch: {conclusion: without.conclusion, rule: without.rule, reasons: without.reasons, ifAnswered: without.ifAnswered}, withLayer2Branch: withBranch};
  const text = JSON.stringify(d, null, 1) + '\n';
  if (opt('--out')) fs.writeFileSync(opt('--out'), text);
  console.log(JSON.stringify({conclusion: d.conclusion, rule: d.rule, basis: d.basis, reasons: d.reasons, ifAnswered: d.ifAnswered, withoutLayer2Branch: d.withoutLayer2Branch, withLayer2Branch: {...withBranch, layer2: undefined}, layer1: d.layer1 && {K: d.layer1.K, B: d.layer1.B}, reads: d.reads, cost: d.cost}, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
