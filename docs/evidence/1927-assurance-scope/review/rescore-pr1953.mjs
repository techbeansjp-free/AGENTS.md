// Re-derive the published stage-1/stage-2 numbers and verdicts with the fixed code (PR #1953 CodeRabbit fixes).
// Usage: node docs/evidence/1927-assurance-scope/review/rescore-pr1953.mjs <repo>   (no model, no docker)
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
const W = process.argv[2], E = path.join(W, 'docs/evidence/1927-assurance-scope');
process.env.ASC_EVAL_CONFIG = path.join(E, 'config-stage2');
const ev = await import(path.join(W, 'docs/evidence/shared-harness/review-eval.mjs'));
const sc = await import(path.join(W, 'docs/evidence/shared-harness/review-score.mjs'));
const rj = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const out = {};
for (const [tag, dir] of [['stage1', 'config'], ['stage2', 'config-stage2']]) {
  const cfg = path.join(E, dir), res = path.join(cfg, 'results');
  const conds = ev.loadConds(cfg), spec = ev.loadCases(cfg), inScope = ev.casesInScope(conds, spec);
  const scores = rj(path.join(res, 'scores.json')), trials = rj(path.join(res, 'trials.json'));
  const ts = Array.isArray(trials) ? trials : trials.trials;
  const missingUsage = ts.filter((t) => !t.usage).map((t) => t.trial);
  const outsideRead = ts.filter((t) => (t.readPaths ?? []).includes('<outside>')).map((t) => t.trial);
  const refused = ts.reduce((s, t) => s + (t.refusedOutside ?? 0), 0);
  const agg = sc.aggregate(scores.rows, inScope, conds.reps);
  if (tag === 'stage2') delete agg.decision;
  assert.deepEqual(agg, scores.aggregate, `${tag} aggregate`);
  const r = {trials: ts.length, missingUsage, outsideRead, refusedOutside: refused, aggregateDecisionPublished: scores.aggregate.decision?.conclusion ?? null, aggregateEqual: true};
  if (tag === 'stage2') {
    const aRes = path.resolve(cfg, conds.baseline.results);
    const aScores = rj(path.join(aRes, 'scores.json')), aT = rj(path.join(aRes, 'trials.json')), aTrials = Array.isArray(aT) ? aT : aT.trials;
    const counted = (rs, xs) => rs.filter((x) => x.trial).map((x) => xs.find((t) => t.trial === x.trial)).filter(Boolean);
    const per = Object.fromEntries(Object.entries(conds.candidates).map(([n, c]) => {
      const ta = ev.stage2Tokens(counted(aScores.rows.filter((x) => c.cases.includes(x.case)), aTrials));
      const tb = ev.stage2Tokens(counted(scores.rows.filter((x) => c.cases.includes(x.case)), ts));
      const missing = [...ta.missing.map((t) => `A:${t}`), ...tb.missing.map((t) => `B:${t}`)];
      return [n, {tokensA: ta.avg, tokensB: tb.avg, ...(missing.length ? {missing} : {})}];
    }));
    const cmp = sc.compareStage2({candidates: conds.candidates, cases: inScope, a: aScores.aggregate.kinds, b: scores.aggregate.kinds, aStrict: scores.stage2.baselineStrict.aggregate.kinds, bStrict: scores.stage2.strict.aggregate.kinds, tokens: per, tokenRatio: conds.tokenRatio ?? 1.2, breach: []});
    assert.deepEqual(cmp, scores.stage2.comparison, 'stage2 comparison');
    r.comparisonEqual = true;
    r.verdicts = Object.fromEntries(Object.entries(cmp).map(([n, v]) => [n, {verdict: v.verdict, tokens: v.tokens}]));
    r.aMissingUsage = aTrials.filter((t) => !t.usage).map((t) => t.trial);
  }
  out[tag] = r;
}
console.log(JSON.stringify(out, null, 1));
