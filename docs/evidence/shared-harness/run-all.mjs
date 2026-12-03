// Shared harness: runs the planned trials of the config's run-order.json in order, then the mandatory replacements. From
// docs/evidence/1820-write-tools-read/stage2/harness/run-all.mjs. The fixtures are one per condition and fixture id, found
// under --fixtures <root> as fixture-<condition>-<fixture> (dry-run.mjs and the config README build them there); the
// paid-run variable is ASC_EVAL_ALLOW_PAID (checked by run-trial.mjs); the config directory is passed to run-trial.mjs
// through ASC_EVAL_CONFIG.
//   planned        the planned trials in order; trials already reserved in the ledger are skipped, so a stopped run
//                  resumes at the next one.
//   replacements   after every planned trial: one replacement per failed planned trial (rep runs+1, runs+2, ...), in the
//                  same order; a failed replacement is not replaced again (order.mjs replacementPlan).
// Without --run it prints the trials it would start and starts nothing. It stops at the first trial run-trial refuses
// (exit != 0), e.g. the cap. The probes (one per condition) are run before this, by hand (README).
//   abandon        (#1874 resume) closes the reservation of one trial that was cut off without records (its run-trial
//                  process ended before trace.jsonl and meta.json were written): the trial must be listed in
//                  conditions.json environmentFailures, reserved, not settled, and its directory must hold neither file.
//                  It is settled with costUsd null (ledger.mjs: the reservation stays its cost, since the cost is
//                  unknown) and exit/trace/meta null; collect.mjs counts it as a failure (abandonedSettlement).
// #1874 resume: a trial that ends with the subscription's usage-limit reply exits USAGE_LIMIT_EXIT (run-trial.mjs); the
// run stops there like at a refusal, so no further trial and no replacement starts.
// #1888 review 4-2: with conditions.json budget.askOwnerUsd (a number), before each trial (so after the one before it) the
// ledger total (ledger.mjs spent: settled costs, open reservations) is compared with it; at or above it the run stops
// (exit ASK_OWNER_EXIT) before the trial, like at the stop line, so the owner is asked about the rest. --past-ask-line
// (given only after the owner's answer, recorded in the config README) continues past it; the stop line still applies.
// Usage: node run-all.mjs planned|replacements <runs-root> --fixtures <dir> --ledger <file> [--run] [--past-ask-line] --config <dir>
//        node run-all.mjs abandon <runs-root> --trial <name> --ledger <file> --config <dir>
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import * as ledgerOps from './ledger.mjs';
import {plannedTrials, replacementPlan, orderProblems, loadOrder} from './order.mjs';
import {loadConditions} from './apply-condition.mjs';
import {HARNESS_DIR, configDir, loadSpec} from './config.mjs';
import {USAGE_LIMIT_EXIT, fixtureOf} from './run-trial.mjs';

const here = HARNESS_DIR;

export const ASK_OWNER_EXIT = 6;
// The reason to stop before the next trial at the ask line, or null (no askOwnerUsd, below it, or --past-ask-line).
export function askLineStop({ledger, budget, pastAskLine = false}) {
  const line = budget?.askOwnerUsd;
  if (line === undefined || line === null || pastAskLine) return null;
  if (typeof line !== 'number' || !(line > 0)) throw new Error('conditions.json budget.askOwnerUsd must be a positive number or null');
  const total = fs.existsSync(ledger) ? ledgerOps.spent(ledger) : 0;
  return total >= line ? `the ledger total ${total.toFixed(4)} USD reached the ask line ${line} USD (conditions.json budget.askOwnerUsd): ask the owner about the rest; continue only with --past-ask-line after the answer` : null;
}

export const fixtureDir = (root, condition, fixtureId) => path.join(root, `fixture-${condition}-${fixtureId}`);

export function abandonProblems({runsRoot, ledger, trial, conds = loadConditions()}) {
  const p = [];
  if (!(conds.environmentFailures?.trials ?? []).includes(trial)) p.push(`${trial} is not listed in conditions.json environmentFailures`);
  if (!fs.existsSync(ledger)) return [...p, 'the ledger does not exist'];
  p.push(...ledgerOps.ledgerProblems(ledger));
  if (!ledgerOps.reservedNames(ledger).has(trial)) p.push(`${trial} is not reserved in the ledger`);
  if (ledgerOps.settlements(ledger).has(trial)) p.push(`${trial} is already settled`);
  for (const f of ['trace.jsonl', 'meta.json']) if (fs.existsSync(path.join(runsRoot, trial, f))) p.push(`${trial}/${f} exists; the trial has records and is settled by run-trial, not abandoned`);
  return p;
}

export function abandon({runsRoot, ledger, trial, conds = loadConditions()}) {
  const unlock = ledgerOps.lock(ledger);
  try {
    const p = abandonProblems({runsRoot, ledger, trial, conds});
    if (p.length) throw new Error(p.join('; '));
    const r = ledgerOps.reservations(ledger).find((e) => e.trial === trial);
    ledgerOps.settle(ledger, r.id, trial, null, {exit: null, traceSha256: null, metaSha256: null});
    return {abandoned: trial, reservedUsd: r.reservedUsd, seq: r.seq};
  } finally { unlock(); }
}

export function trialsToStart(mode, {runsRoot, ledger, spec, conds = loadConditions()}) {
  const reserved = fs.existsSync(ledger) ? ledgerOps.reservedNames(ledger) : new Set();
  const settled = fs.existsSync(ledger) ? ledgerOps.settlements(ledger) : new Map();
  if (fs.existsSync(ledger) && ledgerOps.ledgerProblems(ledger).length) throw new Error(`the ledger was edited by hand: ${ledgerOps.ledgerProblems(ledger).join('; ')}`);
  if (mode === 'planned') return plannedTrials(undefined, undefined, conds).filter((t) => !reserved.has(t.name));
  if (mode === 'replacements') {
    // #1888 review 4-1: conditions.json noReplacements true: nothing is replaced.
    if (conds.noReplacements === true) throw new Error('conditions.json noReplacements: failed trials are not replaced');
    const left = plannedTrials(undefined, undefined, conds).filter((t) => !reserved.has(t.name));
    if (left.length) throw new Error(`replacements start after every planned trial; next planned: ${left[0].name}`);
    return replacementPlan({runsRoot, spec, reserved, settled});
  }
  throw new Error('mode is planned or replacements');
}

function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const [mode, runsRootArg] = args;
  const fixtures = opt('--fixtures'), ledger = opt('--ledger');
  if (mode === 'abandon') {
    if (!runsRootArg || !ledger || !opt('--trial')) { console.error('usage: node run-all.mjs abandon <runs-root> --trial <name> --ledger <file> --config <dir>'); process.exit(2); }
    try { console.log(JSON.stringify(abandon({runsRoot: path.resolve(runsRootArg), ledger: path.resolve(ledger), trial: opt('--trial')}))); } catch (e) { console.error(`refused: ${e.message}`); process.exit(3); }
    return;
  }
  if (!mode || !runsRootArg || !fixtures || !ledger) {
    console.error('usage: node run-all.mjs planned|replacements <runs-root> --fixtures <dir> --ledger <file> [--run] --config <dir>');
    process.exit(2);
  }
  const spec = loadSpec();
  const conds = loadConditions();
  const problems = orderProblems(loadOrder(), spec, conds);
  if (problems.length) { console.error(`refused: ${problems.join('; ')}`); process.exit(3); }
  const runsRoot = path.resolve(runsRootArg);
  let todo;
  try { todo = trialsToStart(mode, {runsRoot, ledger: path.resolve(ledger), spec, conds}); } catch (e) { console.error(`refused: ${e.message}`); process.exit(3); }
  if (!args.includes('--run')) { console.log(JSON.stringify({dryRun: true, mode, trials: todo.map((t) => t.name)})); return; }
  for (const t of todo) {
    const ask = askLineStop({ledger: path.resolve(ledger), budget: conds.budget, pastAskLine: args.includes('--past-ask-line')});
    if (ask) { console.error(`stopped before ${t.name}: ${ask}`); process.exit(ASK_OWNER_EXIT); }
    const k = spec.cases.find((c) => c.id === t.case);
    const r = spawnSync(process.execPath, [path.join(here, 'run-trial.mjs'), runsRoot, t.condition, t.case, String(t.rep), '--fixture', fixtureDir(path.resolve(fixtures), t.condition, fixtureOf(k, conds, t.condition)), '--ledger', path.resolve(ledger), '--run'], {stdio: 'inherit', env: {...process.env, ASC_EVAL_CONFIG: configDir()}});
    // #1874 resume: a usage-limit reply (run-trial.mjs USAGE_LIMIT_EXIT) stops here like a refusal; nothing else starts.
    if (r.status !== 0) { console.error(`stopped at ${t.name} (exit ${r.status}${r.status === USAGE_LIMIT_EXIT ? ': usage limit' : ''})`); process.exit(r.status ?? 1); }
  }
  console.log(JSON.stringify({done: mode, trials: todo.length}));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
