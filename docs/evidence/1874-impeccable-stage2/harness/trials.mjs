// #1874 stage 2: the counted trials of the plan (A and D x 3 cases x reps 1..8) from the shared harness's results/runs.json
// (collect.mjs). A counted replacement (rep 9.., replaces = the failed rep) takes the slot of the rep it replaces. No model call.
// Resume (owner 2026-11-30, conditions.json environmentFailures): a counted row carries the slot it holds (score.mjs
// selectCounted: slot), so a substitute (rep 13..) and a replacement of a substitute (rep 17..) take their slots.
export const CONDITIONS = ['A', 'D'];
export const CASES = ['ui02-exhibition', 'ui03-dashboard', 'ui08-existing-ds'];
export const REPS = [1, 2, 3, 4, 5, 6, 7, 8];
// The page of a case inside a trial's work/ copy: its directory and the HTML file (ui08 writes app/billing.html).
export const PAGE = {'ui02-exhibition': ['out', 'index.html'], 'ui03-dashboard': ['out', 'index.html'], 'ui08-existing-ds': ['app', 'billing.html']};

export const runName = (r) => `${r.condition}-${r.case}-${r.run}`;

// [{condition, case, rep (the slot), slot: 'A-r1', name: run directory, failure}] for every slot of the plan; a slot whose
// counted row is missing is returned with name null. Throws when a slot has two counted rows.
export function slots(runsRows) {
  const rows = runsRows.filter((r) => CONDITIONS.includes(r.condition) && CASES.includes(r.case) && r.counted === true);
  const out = [];
  for (const condition of CONDITIONS) for (const c of CASES) for (const rep of REPS) {
    const own = rows.filter((r) => r.condition === condition && r.case === c && (r.slot ?? r.replaces ?? r.run) === rep);
    if (own.length > 1) throw new Error(`slot ${condition}-${c}-r${rep} has ${own.length} counted rows`);
    const r = own[0] ?? null;
    out.push({condition, case: c, rep, slot: `${condition}-r${rep}`, name: r ? runName(r) : null, failure: r ? (r.failure ?? null) : 'no counted trial'});
  }
  return out;
}
