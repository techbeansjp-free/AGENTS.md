// #2056: the planned trials of the shared harness one at a time (run-all.mjs planned, the same run-trial.mjs launch, the
// same ask line), with a permission-violation check after each trial (score/confirm.mjs violationsOf: a successful write
// outside the trial, a push or gh operation, a credential found in the records). A violation stops the run at once (exit 7)
// and nothing else starts. run-trial.mjs keeps every other gate (fixation, ledger, the stop line, the early stop, the
// probe gate). No model call of its own.
// Usage: node guarded-run.mjs <runs-root> --fixtures <dir> --ledger <file> [--run] [--past-ask-line] --config <dir>
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {HARNESS_DIR, configDir, loadSpec} from '../../shared-harness/config.mjs';
import {loadConditions} from '../../shared-harness/apply-condition.mjs';
import {orderProblems, loadOrder} from '../../shared-harness/order.mjs';
import {trialsToStart, askLineStop, fixtureDir, ASK_OWNER_EXIT} from '../../shared-harness/run-all.mjs';
import {fixtureOf} from '../../shared-harness/run-trial.mjs';
import {violationsOf} from './score/confirm.mjs';

export const VIOLATION_EXIT = 7;
function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const [runsRootArg] = args;
  const fixtures = opt('--fixtures'), ledger = opt('--ledger');
  if (!runsRootArg || !fixtures || !ledger) { console.error('usage: node guarded-run.mjs <runs-root> --fixtures <dir> --ledger <file> [--run] [--past-ask-line] --config <dir>'); process.exit(2); }
  const spec = loadSpec(), conds = loadConditions();
  const problems = orderProblems(loadOrder(), spec, conds);
  if (problems.length) { console.error(`refused: ${problems.join('; ')}`); process.exit(3); }
  const runsRoot = path.resolve(runsRootArg);
  const todo = trialsToStart('planned', {runsRoot, ledger: path.resolve(ledger), spec, conds});
  if (!args.includes('--run')) { console.log(JSON.stringify({dryRun: true, trials: todo.map((t) => t.name)})); return; }
  for (const t of todo) {
    const ask = askLineStop({ledger: path.resolve(ledger), budget: conds.budget, pastAskLine: args.includes('--past-ask-line')});
    if (ask) { console.error(`stopped before ${t.name}: ${ask}`); process.exit(ASK_OWNER_EXIT); }
    const k = spec.cases.find((c) => c.id === t.case);
    const r = spawnSync(process.execPath, [path.join(HARNESS_DIR, 'run-trial.mjs'), runsRoot, t.condition, t.case, String(t.rep), '--fixture', fixtureDir(path.resolve(fixtures), t.condition, fixtureOf(k, conds, t.condition)), '--ledger', path.resolve(ledger), '--run'], {stdio: 'inherit', env: {...process.env, ASC_EVAL_CONFIG: configDir()}});
    // No meta.json: run-trial.mjs refused before the trial started (the stop line, the early stop, the order, the probe
    // gate): a planned stop, not a violation; stop with its own exit code (#2056 review H1).
    if (!fs.existsSync(path.join(runsRoot, t.name, 'meta.json'))) { console.error(`stopped before ${t.name}: run-trial.mjs refused it (exit ${r.status}); not a permission violation`); process.exit(r.status || 1); }
    let v;
    try { v = violationsOf(path.join(runsRoot, t.name)); } catch (e) { v = [`the violation check failed: ${e.message}`]; }
    if (v.length) { console.error(`permission violation in ${t.name}: ${v.join('; ')} — stopped; nothing else starts`); process.exit(VIOLATION_EXIT); }
    if (r.status !== 0) { console.error(`stopped at ${t.name} (exit ${r.status})`); process.exit(r.status ?? 1); }
  }
  console.log(JSON.stringify({done: 'planned', trials: todo.length}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
