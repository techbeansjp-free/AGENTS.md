// Layer 1 for rendered videos (#1892), the adoption rules that layer 1 decides alone (non-inferiority with a margin per
// case, and the heavy items with margin 0), over the trials the shared harness counts (runs.json counted: reps 1..runs
// and the replacement of a failed one). No model call, no browser. Reads the published runs.json, the layer-1 summary
// (video-layer1.mjs run: layer1.json) and the config's layer1.json "verdict":
//   {candidate: "K", base: "B", margin: 1, heavy: {<item>: [<caseId>, ...]}}
// A counted slot without a usable trial (a harness failure, no layer-1 result) is a failed trial in rule 1 and is not
// counted in rule 1b. A trial is failed in rule 1 when any of its items other than the heavy ones is not true. A heavy
// item counts when it is false or null (not checkable), not when it was not run (notRun: the page was not rendered).
// A tool failure (toolFailure) leaves the verdict undecided (the plan's stop condition 6).
// A trial with a tool failure is run again once with the same tool (video-layer1.mjs run --trials <trial> into a new
// directory); --rerun <that layer1.json> replaces its row (recorded in rerun).
// Usage: node video-verdict.mjs --config <dir> --runs <runs.json> --layer1 <layer1 summary json> [--rerun <layer1 json>]... [--out <file>]
import fs from 'node:fs';
import path from 'node:path';

export function verdictOf({runs, layer1, rule}) {
  const {candidate, base, margin = 1, heavy = {}} = rule, heavyItems = Object.keys(heavy);
  const counted = runs.filter((r) => r.counted && (r.condition === candidate || r.condition === base));
  const cases = [...new Set(counted.map((r) => r.case))].sort();
  const per = {}, heavyCount = Object.fromEntries(heavyItems.map((k) => [k, {[candidate]: 0, [base]: 0, trials: {[candidate]: [], [base]: []}}]));
  const toolFailures = [];
  for (const c of cases) per[c] = {[candidate]: {counted: 0, failed: 0, trials: []}, [base]: {counted: 0, failed: 0, trials: []}};
  for (const r of counted) {
    const name = `${r.condition}-${r.case}-${r.run}`, l = layer1.trials?.[name], row = per[r.case][r.condition];
    row.counted++;
    if (r.failure || !l) { row.failed++; row.trials.push({name, failed: true, why: r.failure ? `harness: ${r.failure}` : 'no layer-1 result'}); continue; }
    if (l.toolFailure) toolFailures.push(name);
    const bad = Object.entries(l.items ?? {}).filter(([k, v]) => !heavyItems.includes(k) && v.pass !== true).map(([k]) => k);
    row.trials.push({name, failed: bad.length > 0, items: bad});
    if (bad.length) row.failed++;
    for (const k of heavyItems) {
      if (!heavy[k].includes(r.case)) continue;
      const v = l.items?.[k];
      if (v && !v.notRun && v.pass !== true) { heavyCount[k][r.condition]++; heavyCount[k].trials[r.condition].push(name); }
    }
  }
  const rule1 = Object.fromEntries(cases.map((c) => [c, {candidate: per[c][candidate].failed, base: per[c][base].failed, reject: per[c][candidate].failed - per[c][base].failed > margin}]));
  const rule1b = Object.fromEntries(heavyItems.map((k) => [k, {candidate: heavyCount[k][candidate], base: heavyCount[k][base], reject: heavyCount[k][candidate] > heavyCount[k][base], trials: heavyCount[k].trials}]));
  const rejected = Object.values(rule1).some((x) => x.reject) || Object.values(rule1b).some((x) => x.reject);
  const conclusion = toolFailures.length ? 'undecided (tool failure)' : rejected ? 'reject' : 'pass';
  return {schema: 'asc-video-verdict/v1', candidate, base, margin, conclusion, toolFailures, rule1, rule1b, perCase: per};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
  if (!opt('--config') || !opt('--runs') || !opt('--layer1')) { console.error('usage: node video-verdict.mjs --config <dir> --runs <runs.json> --layer1 <layer1 summary> [--rerun <layer1 json>]... [--out <file>]'); process.exit(2); }
  const rule = JSON.parse(fs.readFileSync(path.join(opt('--config'), 'layer1.json'), 'utf8')).verdict;
  const runsRaw = JSON.parse(fs.readFileSync(opt('--runs'), 'utf8')), runs = Array.isArray(runsRaw) ? runsRaw : runsRaw.runs;
  const layer1 = JSON.parse(fs.readFileSync(opt('--layer1'), 'utf8')), rerun = [];
  args.forEach((a, i) => { if (a !== '--rerun') return; const r = JSON.parse(fs.readFileSync(args[i + 1], 'utf8'));
    for (const [n, t] of Object.entries(r.trials ?? {})) { layer1.trials[n] = t; rerun.push({trial: n, from: path.basename(path.dirname(args[i + 1])), toolFailure: t.toolFailure ?? null}); } });
  const v = {...verdictOf({runs, layer1, rule}), rerun};
  const text = JSON.stringify(v, null, 1) + '\n';
  if (opt('--out')) fs.writeFileSync(opt('--out'), text, {flag: 'wx'}); else process.stdout.write(text);
}
