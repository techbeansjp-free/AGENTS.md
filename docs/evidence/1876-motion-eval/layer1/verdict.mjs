// #1876 stage 1: applies the adoption rule of decision-criteria.md (「採否の規則」) to the layer-1 results, the shared
// harness's runs.json (counted trials, the motion-reference read) and trials.json (Host-computed cost), and to the shared
// harness's judge.json verdict. Pure function plus a small CLI; no model call, no browser. Fixed with the other tools.
// Usage: node verdict.mjs --layer1 <layer1.json> --runs <runs.json> --trials <trials.json> --judge <judge.json> [--stage2]
//          [--owner-layer3 <tally.mjs output: {pairs, mUnfit, ...}>] [--margin-choice <json: {margin, at, reference}>] --config <dir>
import fs from 'node:fs';

export const MAIN = ['m01', 'm02', 'm05', 'm06'];
export const AUX = ['m03', 'm04'];
export const RUNS = 3;
// Non-inferiority margin: a case fails when M's passes < A's passes - MARGIN. Provisional 1 (owner question, EVAL_PLAN.md).
export const MARGIN = 1;
export const IMPROVE = 2;
export const COST_RATIO = 1.5;
const median = (xs) => { const a = [...xs].sort((x, y) => x - y); if (!a.length) return null; const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const rowsOf = (j) => (Array.isArray(j) ? j : j?.runs ?? j?.trials ?? []);

// Both margins are computed (byMargin). The conclusion uses the owner's choice of margin (marginChoice: {margin: 0|1, at:
// ISO time, reference: https URL of the owner's answer}), and only when the choice is earlier than the start of layer 1
// (layer1.startedAt, written before any observation; layer 1 runs once): a missing choice, or one made after the results existed, gives 未判定（幅の未決） with both
// conclusions (decision-criteria.md, EVAL_PLAN.md). margin (a number) is accepted only by the tests.
export function verdict(args) {
  const byMargin = {0: verdictAt({...args, margin: 0}).conclusion, 1: verdictAt({...args, margin: 1}).conclusion};
  const c = args.marginChoice;
  if (args.margin !== undefined) { if (![0, 1].includes(args.margin)) throw new Error('margin must be 0 or 1'); return {...verdictAt(args), byMargin}; }
  if (c && ![0, 1].includes(c.margin)) throw new Error('marginChoice.margin must be 0 or 1');
  if (c && !(typeof c.reference === 'string' && /^https:\/\//.test(c.reference) && /(Z|[+-]\d\d:\d\d)$/.test(String(c.at)) && !Number.isNaN(Date.parse(c.at)))) throw new Error('marginChoice needs at (ISO time with a time zone) and reference (https URL)');
  const started = Date.parse(args.layer1?.startedAt ?? '');
  if (!c || Number.isNaN(started) || Date.parse(c.at) >= started) {
    const v = verdictAt({...args, margin: MARGIN});
    const why = !c ? 'the owner has not chosen the non-inferiority margin' : 'the margin was chosen after layer 1 started (or its time is unknown)';
    return {...v, conclusion: '未判定（幅の未決）', rule: 1, reasons: [why, ...(v.rule === 1 ? v.reasons : [])], byMargin};
  }
  return {...verdictAt({...args, margin: c.margin}), byMargin, marginChoice: c};
}
function verdictAt({layer1, runs, trials, judge, stage2 = false, ownerLayer3 = null, allowUnfixed = false, margin = MARGIN}) {
  if (!allowUnfixed && layer1?.fixed !== true) throw new Error('refused: layer1.json is not from the fixed tools (layer1.fixed is not true)');
  if (!judge) throw new Error('refused: judge.json (the shared harness verdict) is required');
  const rr = rowsOf(runs).filter((r) => r.counted !== false && !r.failure);
  const key = (r) => `${r.condition}-${r.case}-${r.run}`;
  const counted = new Set(rr.map(key));
  const res = Object.entries(layer1.trials ?? {}).filter(([n]) => counted.has(n)).map(([n, t]) => ({name: n, ...t}));
  const perCase = {};
  for (const c of [...MAIN, ...AUX]) {
    perCase[c] = {};
    for (const cond of ['M', 'A']) {
      const ts = res.filter((t) => t.case === c && t.condition === cond);
      perCase[c][cond] = {pass: ts.filter((t) => t.result === 'pass').length, fail: ts.filter((t) => t.result === 'fail').length, unjudged: ts.filter((t) => t.result === 'unjudged').length, n: ts.length};
    }
  }
  const readM = rr.filter((r) => r.condition === 'M' && ['m01', 'm02'].includes(r.case) && r.report?.reads?.['motion-reference'] === true).length;
  const misfire = Object.fromEntries(['M', 'A'].map((c) => [c, rr.filter((r) => r.condition === c && r.case === 'm06' && r.report?.reads?.['motion-reference'] === true).length]));
  const cost = Object.fromEntries(['M', 'A'].map((c) => [c, median(rowsOf(trials).filter((t) => t.condition === c && MAIN.includes(t.case) && counted.has(t.trial) && typeof t.costUsd === 'number').map((t) => t.costUsd))]));
  const costMissing = rowsOf(trials).filter((t) => MAIN.includes(t.case) && counted.has(t.trial) && typeof t.costUsd !== 'number').map((t) => t.trial);
  const base = {perCase, motionReferenceReadM: `${readM}/6`, misfire, medianCostUsd: cost, margin};
  const why = [];
  if (judge?.verdict === 'not-judged') why.push(`shared harness not-judged: ${judge.reason ?? ''}`);
  if (readM < 3) why.push(`motion reference read in ${readM} of the 6 M trials of m01/m02 (< 3)`);
  for (const c of MAIN) for (const cond of ['M', 'A']) { const x = perCase[c][cond]; if (x.unjudged) why.push(`${c} ${cond}: ${x.unjudged} unjudged`); if (x.pass + x.fail < RUNS) why.push(`${c} ${cond}: ${x.pass + x.fail} judged (< ${RUNS})`); }
  const l3 = ownerLayer3, l3ok = l3 && Number.isInteger(l3.pairs) && l3.pairs >= 1 && Number.isInteger(l3.mUnfit) && l3.mUnfit >= 0 && l3.mUnfit <= l3.pairs;
  if (stage2 && !l3ok) why.push('stage 2 was run but the owner layer-3 judgement is missing (no pair whose M side the owner judged)');
  if (costMissing.length) why.push(`no Host-computed cost for ${costMissing.join(', ')}`);
  if (why.length) return {conclusion: '未判定', rule: 1, reasons: why, ...base};
  const notEvaluated = AUX.filter((c) => ['M', 'A'].some((cond) => perCase[c][cond].unjudged || perCase[c][cond].pass + perCase[c][cond].fail < RUNS));
  const evaluated = [...MAIN, ...AUX.filter((c) => !notEvaluated.includes(c))];
  const inferior = evaluated.filter((c) => perCase[c].M.pass < perCase[c].A.pass - margin);
  if (inferior.length || misfire.M > misfire.A) return {conclusion: '不採用（非劣化の失敗）', rule: 2, inferior, notEvaluated, ...base};
  const improved = ['m01', 'm02'].filter((c) => perCase[c].M.pass - perCase[c].A.pass >= IMPROVE);
  const costOk = cost.M != null && cost.A != null && cost.M <= COST_RATIO * cost.A;
  const layer3Ok = !stage2 || (ownerLayer3 && ownerLayer3.mUnfit * 2 <= ownerLayer3.pairs);
  if (improved.length && costOk && layer3Ok) return {conclusion: '採用候補', rule: 3, improved, notEvaluated, ...base};
  return {conclusion: '不採用（改善なし）', rule: 4, improved, costOk, layer3Ok, notEvaluated, ...base};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf(k); return i < 0 ? null : a[i + 1]; };
  const read = (k) => (opt(k) ? JSON.parse(fs.readFileSync(opt(k), 'utf8')) : null);
  // The tools that made layer1.json must be the fixed ones (decision-criteria.md layer1-fixed).
  const layer1 = read('--layer1'), cfg = opt('--config');
  if (!cfg) { console.error('--config <config-dir> is required'); process.exit(2); }
  const md = fs.readFileSync(`${cfg}/decision-criteria.md`, 'utf8'), blk = /```text\nlayer1-fixed\n([\s\S]*?)```/.exec(md);
  const want = blk ? Object.fromEntries(blk[1].trim().split('\n').map((l) => l.trim().split(/\s+/)).map(([h, f]) => [f, h])) : {};
  const bad = [...new Set([...Object.keys(want), ...Object.keys(layer1?.tools ?? {})])].filter((k) => want[k] !== layer1?.tools?.[k]);
  // and the tools as they are now (verdict.mjs itself, tally.mjs) must still be the fixed ones.
  const {currentFixed} = await import('./run.mjs');
  const now = currentFixed();
  bad.push(...Object.keys(want).filter((k) => want[k] !== now[k]).map((k) => `${k} (now)`));
  if (!blk || bad.length) { console.error(`refused: layer1.json tools differ from layer1-fixed: ${bad.join(', ') || 'no block'}`); process.exit(3); }
  console.log(JSON.stringify(verdict({allowUnfixed: false, marginChoice: read('--margin-choice'), layer1, runs: read('--runs'), trials: read('--trials'), judge: read('--judge'), stage2: a.includes('--stage2'), ownerLayer3: read('--owner-layer3')}), null, 1));
}
