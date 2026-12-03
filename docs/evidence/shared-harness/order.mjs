// Shared harness: execution order, mandatory replacements, completion and the probe gate. No model call.
// From docs/evidence/1820-write-tools-read/stage2/harness/order.mjs (#1817: reps outermost, caseOrder, conditionOrder;
// probes one per probe cell, rep 1 and the one re-run rep 2, only before the first planned trial; replacements runs+1,
// runs+2, ... after every planned trial; completionStatus = complete or cap-reached without a late probe; #1820:
// probeCompareProblems recomputes every compared probe from its records). Parameterised: the run order, cases and
// conditions come from the config directory; the kinds that must not be adjacent nor last are conditions.json
// nonAdjacentKinds (default negative and design).
import fs from 'node:fs';
import path from 'node:path';
import {scoreEntry, slotPlanOf, plannedSlotOf, environmentFailureProblems} from './score.mjs';
import {collectTrial, workFilesProblem, abandonedSettlement, ABANDONED} from './collect.mjs';
import {settledFilesProblem, reservations as ledgerReservations, settlements as ledgerSettlements} from './ledger.mjs';
import {loadConditions} from './apply-condition.mjs';
import {recheckProbe, compareProbes, checkValues, FACT_KEYS, probeWaivers} from './probe-check.mjs';

import {REPO_ROOT, loadOrder as cfgOrder, loadSpec as cfgSpec, cellFixtureProblems} from './config.mjs';

const repoRoot = REPO_ROOT;
export const loadOrder = () => cfgOrder();
const loadSpec = () => cfgSpec();

export const trialName = (condition, caseId, rep) => `${condition}-${caseId}-${rep}`;

// Problems of an order against the cases and conditions: each case once, negatives and design cases neither adjacent to
// their own kind nor last, the conditions in the order of conditions.json.
export function orderProblems(order, spec, conds) {
  const p = [];
  const ids = spec.cases.map((c) => c.id);
  if (JSON.stringify([...order.caseOrder].sort()) !== JSON.stringify([...ids].sort())) p.push('caseOrder is not a permutation of the cases');
  const kind = (id) => spec.cases.find((c) => c.id === id)?.kind;
  for (const k of conds.nonAdjacentKinds ?? ['negative', 'design']) {
    const is = order.caseOrder.map((id) => kind(id) === k);
    if (is.at(-1)) p.push(`caseOrder ends with a ${k} case`);
    for (let i = 1; i < is.length; i += 1) if (is[i] && is[i - 1]) p.push(`${k} cases are adjacent at ${i}`);
  }
  if (JSON.stringify(order.conditionOrder) !== JSON.stringify(Object.keys(conds.cells))) p.push('conditionOrder is not the conditions of conditions.json');
  // #1932 review M3: conditionOrderByRep [[...], ...] gives each rep its own order of the conditions (rep r uses entry
  // (r - 1) mod length); without it every rep uses conditionOrder.
  if (order.conditionOrderByRep !== undefined) {
    const want = JSON.stringify([...Object.keys(conds.cells)].sort());
    if (!Array.isArray(order.conditionOrderByRep) || !order.conditionOrderByRep.length || order.conditionOrderByRep.some((o) => !Array.isArray(o) || JSON.stringify([...o].sort()) !== want)) p.push('conditionOrderByRep is not a list of orders of the conditions of conditions.json');
  }
  if ('alternateConditions' in order && typeof order.alternateConditions !== 'boolean') p.push('alternateConditions must be true or false');
  if ('limit' in order && !(Number.isSafeInteger(order.limit) && order.limit > 0)) p.push('limit must be a positive integer');
  // #1919: caseConditions names known cases and conditions, each with at least one condition.
  for (const [id, cs] of Object.entries(conds.caseConditions ?? {})) {
    if (!ids.includes(id)) p.push(`caseConditions names an unknown case ${id}`);
    if (!Array.isArray(cs) || !cs.length || cs.some((c) => !(c in conds.cells))) p.push(`caseConditions.${id} must list conditions of conditions.json`);
  }
  // #1963 stage 2: repsByCase names known cases, each with an integer 1..runs (plannedTrials).
  if (conds.repsByCase !== undefined) {
    if (!conds.repsByCase || typeof conds.repsByCase !== 'object' || Array.isArray(conds.repsByCase)) p.push('repsByCase must be an object {case: reps}');
    else for (const [id, n] of Object.entries(conds.repsByCase)) {
      if (!ids.includes(id)) p.push(`repsByCase names an unknown case ${id}`);
      if (!Number.isSafeInteger(n) || n < 1 || n > conds.runs) p.push(`repsByCase.${id} must be an integer from 1 to runs (${conds.runs})`);
    }
  }
  // #1963 stage 2: cells[c].fixtures maps fixtures to fixtures of the same kind (config.mjs cellFixtureOf).
  p.push(...cellFixtureProblems(conds));
  // #1874 resume: the plan change of conditions.json environmentFailures (score.mjs slotPlanOf).
  p.push(...environmentFailureProblems(conds, spec));
  return p;
}

export const conditionOrderOf = (order, rep) => (Array.isArray(order.conditionOrderByRep) && order.conditionOrderByRep.length ? order.conditionOrderByRep[(rep - 1) % order.conditionOrderByRep.length] : order.conditionOrder);
// The planned trials in execution order.
// #1888: run-order.json alternateConditions true: the conditions of the case at position i (0-based) of rep r run in
// conditionOrder when r - 1 + i is even and in the reverse order when it is odd, so each condition runs first equally
// often and the order changes from trial to trial. Without the field the order is as before.
// #1932 review M3: the base order of rep r is conditionOrderOf (conditionOrderByRep, else conditionOrder).
export const conditionsFor = (order, rep, i) => (order.alternateConditions === true && (rep - 1 + i) % 2 === 1 ? [...conditionOrderOf(order, rep)].reverse() : conditionOrderOf(order, rep));
// #1888: run-order.json limit N (a positive integer): only the first N trials of that order are planned (a stage that runs
// the start of the order, e.g. the 4 trials of a pilot whose cases are the first 2 of caseOrder, with the same cases.json).
// #1874 resume: with conditions.json environmentFailures, a listed planned trial is replaced in its place by its substitute
// (score.mjs slotPlanOf; slot: the planned rep it holds).
export function plannedTrials(order = loadOrder(), runs = loadConditions().runs, conds = null) {
  conds = conds ?? loadConditions();
  const plan = slotPlanOf(conds);
  const out = [];
  // #1919: conditions.json caseConditions {case: [condition]} runs a listed case only in its conditions (a case not listed
  // runs in every condition, as before; a config without the field is unchanged).
  const allowed = (caseId, condition) => !conds?.caseConditions?.[caseId] || conds.caseConditions[caseId].includes(condition);
  // #1963 stage 2: conditions.json repsByCase {case: n} plans a listed case only in reps 1..n (n <= runs; e.g. the main
  // case 5 reps, the others 2); a case not listed runs reps 1..runs, and a config without the field is unchanged. Only
  // planning changes: a rep above n is refused as out of order (orderRefusal), never reserved, so the replacements
  // (runs+1, ...) and the counted slots (reps <= runs) need no change.
  const repsOf = (caseId) => conds?.repsByCase?.[caseId] ?? runs;
  for (let rep = 1; rep <= runs; rep += 1) order.caseOrder.forEach((caseId, i) => { for (const condition of conditionsFor(order, rep, i)) {
    if (!allowed(caseId, condition) || rep > repsOf(caseId)) continue;
    const name = plan.slotName(condition, caseId, rep);
    out.push(name === trialName(condition, caseId, rep) ? {condition, case: caseId, rep, name} : {condition, case: caseId, rep: Number(name.split('-').at(-1)), slot: rep, name});
  } });
  return order.limit === undefined ? out : out.slice(0, order.limit);
}

// Probes (#1817 rule 5, Medium-1): only the probe cells; only before the first planned trial is reserved; rep 1, and rep 2
// (the one re-run) only after rep 1 of that condition is reserved.
// #1844 probe 1: conditions.json priorProbes lists the probes that ran under the ledger of budget.priorSpend (a re-fixation
// with a new ledger, run-trial.mjs priorProbeProblems); they count as reserved here, so the one re-run stays the only one.
export function probeRefusal({condition, rep, reserved, order = loadOrder(), conds = loadConditions()}) {
  if (!conds.probeCells.includes(condition)) return `probe refused: ${condition} is not a probe cell (${conds.probeCells.join(', ')})`;
  const started = plannedTrials(order, conds.runs, conds).find((t) => reserved.has(t.name));
  if (started) return `probe refused: measurement has started (${started.name} is reserved)`;
  // #1919 resume (plan change 19): conditions.json probePerFixation true allows one probe per probe cell per fixation:
  // the rep after the highest of priorProbes for the cell (1 without any), and no other probe of the cell in this ledger.
  // A config without the field keeps rep 1 and the one re-run rep 2.
  if (conds.probePerFixation === true) {
    const re = new RegExp(`^${condition}-probe-(\\d+)$`);
    const priorReps = (conds.priorProbes ?? []).map((n) => re.exec(n)).filter(Boolean).map((m) => Number(m[1]));
    const want = priorReps.length ? Math.max(...priorReps) + 1 : 1;
    const ran = [...reserved].filter((n) => re.test(n));
    if (ran.length) return `probe refused: ${ran[0]} already ran under this fixation (conditions.json probePerFixation: one probe per cell per fixation)`;
    return String(rep) === String(want) ? null : `probe refused: the probe of ${condition} under this fixation is rep ${want} (conditions.json probePerFixation; got ${rep})`;
  }
  if (!['1', '2'].includes(String(rep))) return `probe refused: rep must be 1, or 2 for the one re-run (got ${rep})`;
  const prior = conds.priorProbes ?? [];
  if (prior.includes(trialName(condition, 'probe', rep))) return `probe refused: ${trialName(condition, 'probe', rep)} ran under the prior ledger (conditions.json priorProbes)`;
  const seen = (n) => reserved.has(n) || prior.includes(n);
  if (String(rep) === '2' && !seen(trialName(condition, 'probe', 1))) return `probe refused: ${trialName(condition, 'probe', 2)} needs ${trialName(condition, 'probe', 1)} first`;
  return null;
}

// run-trial: may this trial start now, given the names already reserved in the ledger?
export function orderRefusal({condition, caseId, rep, reserved, settled = new Map(), runsRoot = null, spec = loadSpec(), order = loadOrder(), conds = loadConditions()}) {
  if (caseId === 'probe') return probeRefusal({condition, rep, reserved, order, conds});
  const slotPlan = slotPlanOf(conds);
  const planned = plannedTrials(order, conds.runs, conds);
  const next = planned.find((t) => !reserved.has(t.name));
  const name = trialName(condition, caseId, rep);
  // #1874 resume: a listed environment failure is never run again; a substitute is a planned trial.
  if (slotPlan.excluded.has(name)) return `${name} is an environment failure of conditions.json environmentFailures; it is not run again`;
  if (Number(rep) <= conds.runs || slotPlan.substitutes.has(name)) {
    return next && next.name === name ? null : `out of order: the next planned trial is ${next ? next.name : 'none (all planned trials are reserved)'}, not ${name}`;
  }
  // #1888 review 4-1: conditions.json noReplacements true refuses every replacement (a failed trial is not replaced; the
  // decision rule counts the cell as short). Without the field the replacements are planned as before.
  if (conds.noReplacements === true) return `replacement ${name} refused: conditions.json noReplacements (failed trials are not replaced)`;
  if (next) return `replacement ${name} before every planned trial is reserved (next planned: ${next.name})`;
  if (!runsRoot) return `replacement ${name}: the replacement plan needs the runs root`;
  let plan;
  try { plan = replacementPlan({runsRoot, spec, order, conds, reserved, settled}); } catch (e) { return `replacement ${name} refused: ${e.message}`; }
  return plan[0]?.name === name ? null : `${name} is not the next required replacement (next: ${plan[0]?.name ?? 'none'})`;
}

// Failure of one raw trial directory, as score.mjs counts it. A settled trial whose files are missing or changed throws
// (tampered, never replaced); a reservation without a settlement is a failure (#1817 Medium-A, Low-1).
// #1906: the trial is read and scored exactly as collect.mjs and score.mjs do (collectTrial, then scoreEntry with the
// config's conditions), so the failure and its reason are those of runs.json. Before, scoreRun got only the tool level:
// without the condition, a case with referencesByCondition threw ("names no references for condition null") and every
// such trial was counted as failed ("unreadable trace"), which ran the replacements of #1867 for nothing. A trial whose
// work/ copy differs from meta.json workFiles throws, as collect.mjs refuses the runs root; an error of the scoring
// itself (a config the scorer cannot use) throws too, instead of being counted as a failed trial.
export function trialFailure(dir, spec, settlement = null, conds = loadConditions()) {
  if (!settlement) return 'not settled';
  if (abandonedSettlement(dir, settlement)) return ABANDONED;
  const tampered = settledFilesProblem(dir, settlement);
  if (tampered) throw new Error(tampered);
  const changed = workFilesProblem(dir);
  if (changed) throw new Error(changed);
  const name = path.basename(dir);
  const c = collectTrial(path.dirname(dir), name, {conds, settled: new Map([[name, settlement]])});
  const row = c ? scoreEntry(spec, c.entry, conds) : null;
  if (!row) throw new Error(`${name} is not a measured trial of the config`);
  return row.failure ?? null;
}

// The replacement trials still to run, in execution order: per case and condition, one per failed planned trial, reps
// runs+1 .. runs+failures; only ledger reservations count as started (#1817 Low-B). #1874 resume: with
// environmentFailures, the planned trials are those of plannedTrials (substitutes in the listed trials' slots) and the
// replacements are reps replacementFromRep, +1, ...
export function replacementPlan({runsRoot, spec = loadSpec(), order = loadOrder(), conds = loadConditions(), reserved, settled = new Map()}) {
  const plan = slotPlanOf(conds);
  const out = [];
  for (const caseId of order.caseOrder) for (const condition of order.conditionOrder) {
    let failed = 0;
    for (let rep = 1; rep <= conds.runs; rep += 1) {
      const name = plan.slotName(condition, caseId, rep);
      if (!reserved.has(name)) continue;
      if (trialFailure(path.join(runsRoot, name), spec, settled.get(name) ?? null, conds)) failed += 1;
    }
    for (let k = 1; k <= failed; k += 1) {
      const name = trialName(condition, caseId, plan.replacementRep(k));
      if (!reserved.has(name)) out.push({condition, case: caseId, rep: plan.replacementRep(k), name});
    }
  }
  return out;
}

// #1817 review M-1: judged only when complete (every planned trial and required replacement reserved) or stopped at the
// cap (stage-2 ledger total + perTrialUsd > capUsd - safetyMarginUsd) with no probe reserved after the first planned trial.
export function completionStatus({runs: scored, reserved, reservations = null, spentUsd, budget, order = loadOrder(), conds = loadConditions()}) {
  const plan = slotPlanOf(conds);
  const plannedList = plannedTrials(order, conds.runs, conds);
  const missingPlanned = plannedList.map((t) => t.name).filter((n) => !reserved.has(n));
  const failed = new Map();
  for (const r of scored) if (plannedSlotOf(r, conds.runs, plan) !== null && r.failure) failed.set(`${r.condition}|${r.case}`, (failed.get(`${r.condition}|${r.case}`) ?? 0) + 1);
  // #1888 review 4-1: with noReplacements no replacement is required (none may run).
  const required = conds.noReplacements === true ? [] : [...failed].flatMap(([key, k]) => { const [c, id] = key.split('|'); return Array.from({length: k}, (_, j) => trialName(c, id, plan.replacementRep(j + 1))); });
  const missingReplacements = required.filter((n) => !reserved.has(n));
  const complete = missingPlanned.length === 0 && missingReplacements.length === 0;
  const stopLine = Number((budget.capUsd - budget.safetyMarginUsd).toFixed(4));
  const plannedNames = new Set(plannedList.map((t) => t.name));
  const firstPlannedSeq = reservations ? Math.min(...reservations.filter((e) => plannedNames.has(e.trial)).map((e) => e.seq)) : null;
  const lateProbes = reservations ? reservations.filter((e) => /-probe-\d+$/.test(e.trial) && e.seq > firstPlannedSeq).map((e) => e.trial) : null;
  const capReached = spentUsd + budget.perTrialUsd > stopLine && lateProbes !== null && lateProbes.length === 0;
  return {basis: complete ? 'complete' : capReached ? 'cap-reached' : null, complete, capReached, lateProbes,
    missingPlanned: missingPlanned.length, firstMissingPlanned: missingPlanned[0] ?? null, missingReplacements,
    spentUsd: Number(spentUsd.toFixed(4)), stopLineUsd: stopLine, perTrialUsd: budget.perTrialUsd};
}

// Stage 1 review L2 / Low-2: probe-compare.json (probe-check.mjs compare --out) against the ledger. Every probe cell is
// covered; each compared probe is the latest probe reserved for its cell, settled, with the trace/meta sha256 of the
// settlement and of the files still in the runs root, recomputed from them, and passed; the comparison passed.
export function probeCompareProblems(c, {ledgerFile, runsRoot, conds = loadConditions()}) {
  if (!c || typeof c !== 'object') return ['probe-compare.json is not an object'];
  const p = [];
  const all = [...conds.probeCells].sort();
  if ((c.dropped ?? null) !== null) p.push('the probe comparison drops a level; the shared harness has no drop');
  if (c.pass !== true) p.push('the probe comparison did not pass');
  // #1930: the waivers the comparison was made with must be those of the config (conditions.json probeWaivedChecks).
  let waivers;
  try { waivers = probeWaivers(conds); } catch (e) { return [...p, e.message]; }
  if (JSON.stringify(c.waivedChecks ?? []) !== JSON.stringify(waivers)) p.push('the probe comparison was made with other waived checks than conditions.json probeWaivedChecks');
  const probes = Array.isArray(c.probes) ? c.probes : [];
  if (JSON.stringify(probes.map((x) => x.condition).sort()) !== JSON.stringify(all)) p.push(`the probe comparison covers ${probes.map((x) => x.condition).join(',') || 'nothing'}, not ${all.join(',')}`);
  if (!ledgerFile || !fs.existsSync(ledgerFile)) return [...p, 'the ledger is needed to check the probe comparison'];
  const res = ledgerReservations(ledgerFile), settled = ledgerSettlements(ledgerFile);
  const recomputed = [];
  for (const x of probes) {
    const m = new RegExp(`^${x.condition}-probe-(\\d+)$`).exec(String(x.trial ?? ''));
    if (!m) { p.push(`${x.condition}: compared trial ${x.trial} is not a probe of the cell`); continue; }
    const reps = res.filter((e) => new RegExp(`^${x.condition}-probe-\\d+$`).test(e.trial)).map((e) => Number(e.trial.split('-').at(-1)));
    if (!reps.length || Number(m[1]) !== Math.max(...reps)) p.push(`${x.trial} is not the latest probe of ${x.condition} in the ledger`);
    const s = settled.get(x.trial);
    if (!s) p.push(`${x.trial} is not settled in the ledger`);
    else if (s.traceSha256 !== x.traceSha256 || s.metaSha256 !== x.metaSha256) p.push(`${x.trial}: the compared result is not bound to the ledger settlement (trace/meta sha256)`);
    else if (runsRoot) {
      const f = settledFilesProblem(path.join(runsRoot, x.trial), s);
      if (f) p.push(f);
      else p.push(...recheckProblems(x, runsRoot, recomputed, conds));
    }
    if (x.pass !== true) p.push(`${x.condition} probe did not pass`);
  }
  if (!runsRoot) p.push('the runs root is needed to recompute the probe results');
  else if (recomputed.length === probes.length && probes.length) {
    let again;
    try { again = compareProbes(recomputed, {conds}); } catch (e) { return [...p, `the probe comparison cannot be recomputed: ${e.message}`]; }
    if (again.pass !== true) p.push('the probe comparison recomputed from the probe records does not pass');
    if (again.pass !== c.pass || JSON.stringify(again.differ) !== JSON.stringify(c.differ ?? [])) p.push('the recorded probe comparison differs from the one recomputed from the probe records');
    // Review L-1: the recorded waivers of the comparison and of each probe are those recomputed.
    if (JSON.stringify(again.unknownWaivedChecks ?? null) !== JSON.stringify(c.unknownWaivedChecks ?? null)) p.push('the recorded unknown waived checks differ from the recomputed ones');
    for (const y of again.probes) {
      const x = probes.find((q) => q.trial === y.trial);
      if (x && (JSON.stringify(x.waivedChecks ?? null) !== JSON.stringify(y.waivedChecks ?? null) || (x.passWithoutWaivers ?? null) !== (y.passWithoutWaivers ?? null))) p.push(`${y.trial}: the recorded waived checks differ from the recomputed ones`);
    }
  }
  return p;
}

function recheckProblems(x, runsRoot, into, conds) {
  let r;
  try { r = recheckProbe(path.join(runsRoot, x.trial), x.condition, x, {repoRoot, conds}); } catch (e) { return [`${x.trial}: the probe result cannot be recomputed from the runs root (${e.message})`]; }
  const p = [];
  const got = checkValues(r.checks), had = x.checks && typeof x.checks === 'object' ? checkValues(Object.fromEntries(Object.entries(x.checks).map(([k, v]) => [k, {pass: v}]))) : {};
  const keys = [...new Set([...Object.keys(got), ...Object.keys(had)])].filter((k) => got[k] !== had[k]).sort();
  if (keys.length) p.push(`${x.trial}: the recorded checks differ from those recomputed from its trace and meta (${keys.join(', ')})`);
  if (r.pass !== x.pass) p.push(`${x.trial}: the recorded pass ${x.pass} differs from the recomputed ${r.pass}`);
  const facts = FACT_KEYS.filter((k) => JSON.stringify(x[k] ?? null) !== JSON.stringify(r[k] ?? null));
  if (facts.length) p.push(`${x.trial}: the recorded session facts differ from the recomputed ones (${facts.join(', ')})`);
  if (!p.length) into.push(r);
  return p;
}
