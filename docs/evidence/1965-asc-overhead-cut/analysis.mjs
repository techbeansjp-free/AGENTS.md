// #1965 report-only analysis (the coordinator's request after the verdict, 2026-12-01; not part of the fixed rule):
// (1) a "compliant N": N's trials plus the per-step cost of the checks N skipped, priced by C's merge-check and
//     post-merge steps; (2) the cost as messages x context (cache read per message) and the C-N difference by step;
// (3) is printed from the traces by hand (README). Means are used where parts are added (medians do not add).
// Usage: node analysis.mjs <runs.json> <runs-root>
import fs from 'node:fs';
import path from 'node:path';
const [runsFile, root] = process.argv.slice(2);
const rows = Object.values(JSON.parse(fs.readFileSync(runsFile, 'utf8'))).filter((r) => r.counted !== false);
const P = {input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5};
const usdOf = (s) => ((s.inputTokens ?? 0) * P.input + (s.outputTokens ?? 0) * P.output + (s.cacheReadTokens ?? 0) * P.cacheRead + (s.cacheWriteTokens ?? 0) * P.cacheWrite) / 1e6;
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const med = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const r4 = (x) => (x === null ? null : Number(x.toFixed(4)));
const of = (c, merged = false) => rows.filter((r) => r.condition === c && (!merged || r.overhead.mergeReached));
const meta = (r) => JSON.parse(fs.readFileSync(path.join(root, `${r.condition}-${r.case}-${r.run}`, 'meta.json'), 'utf8')).overhead.sessions.main;
const out = {note: 'report only; not the verdict', conditions: {}};
for (const c of ['N', 'C', 'O']) {
  const all = of(c), merged = of(c, true);
  const steps = Object.keys(all[0].overhead.steps);
  const stepMean = (rs) => Object.fromEntries(steps.map((s) => [s, {msgs: r4(mean(rs.map((r) => r.overhead.steps[s].messages))), usdEst: r4(mean(rs.map((r) => usdOf(r.overhead.steps[s]))))}]));
  const sess = (rs) => rs.map(meta);
  // CodeRabbit PR #1966: the condition's cache read over its messages (sum / sum), so that mean messages x this value
  // is the mean cache read and the split below adds up to the difference of the means.
  const perMsg = (rs) => { const ms = sess(rs); const n = ms.reduce((a, m) => a + m.messages, 0); return n ? ms.reduce((a, m) => a + m.usage.cacheRead, 0) / n : null; };
  const rnd = (x) => (x === null ? null : Math.round(x));
  out.conditions[c] = {
    all: {n: all.length, meanUsd: r4(mean(all.map((r) => r.overhead.costUsd))), medUsd: r4(med(all.map((r) => r.overhead.costUsd))),
      meanMessages: r4(mean(sess(all).map((m) => m.messages))), meanCacheReadPerMessage: rnd(perMsg(all)), meanTurns: r4(mean(all.map((r) => r.turns))),
      meanCacheReadPerTurn: Math.round(mean(all.map((r, i) => sess(all)[i].usage.cacheRead / r.turns)))},
    merged: {n: merged.length, meanUsd: r4(mean(merged.map((r) => r.overhead.costUsd))), medUsd: r4(med(merged.map((r) => r.overhead.costUsd))),
      meanMessages: r4(mean(sess(merged).map((m) => m.messages))), meanCacheReadPerMessage: rnd(perMsg(merged)), meanCacheRead: rnd(mean(sess(merged).map((m) => m.usage.cacheRead))), cacheReadPerMessageExact: perMsg(merged), steps: stepMean(merged)},
  };
}
// (1) Compliant N: each merged N trial plus C's mean cost of the merge-check step above N's own, and C's post-merge step.
const cM = out.conditions.C.merged.steps, nM = out.conditions.N.merged.steps;
const add = Math.max(0, cM['merge-check'].usdEst - nM['merge-check'].usdEst) + cM['post-merge'].usdEst;
const nMerged = of('N', true).map((r) => r.overhead.costUsd + add);
out.compliantN = {addedPerTrialUsd: r4(add), from: 'C merged mean step cost (trace tokens priced): merge-check above N + post-merge',
  medUsd: r4(med(nMerged)), meanUsd: r4(mean(nMerged)), CmergedMedUsd: out.conditions.C.merged.medUsd, CmergedMeanUsd: out.conditions.C.merged.meanUsd,
  ratioMed: r4(out.conditions.C.merged.medUsd / med(nMerged)), ratioMean: r4(out.conditions.C.merged.meanUsd / mean(nMerged))};
// (2) The C-N difference by step (merged trials, means; trace-token estimate).
out.stepDiffCminusN = Object.fromEntries(Object.keys(cM).map((s) => [s, {msgs: r4(cM[s].msgs - nM[s].msgs), usdEst: r4(cM[s].usdEst - nM[s].usdEst)}]).filter(([, v]) => v.msgs || v.usdEst));
const nm = out.conditions.N.merged, cm = out.conditions.C.merged;
// cache read = messages x cache read per message: the part from more messages at N's context, and from a larger context.
const nRate = nm.cacheReadPerMessageExact, cRate = cm.cacheReadPerMessageExact;
out.cacheReadSplit = {extraMessages: r4(cm.meanMessages - nm.meanMessages), meanCacheReadDifference: cm.meanCacheRead - nm.meanCacheRead,
  fromMoreMessagesTokens: Math.round((cm.meanMessages - nm.meanMessages) * nRate), fromLargerContextTokens: Math.round(cm.meanMessages * (cRate - nRate))};
for (const c of Object.values(out.conditions)) delete c.merged.cacheReadPerMessageExact;
console.log(JSON.stringify(out, null, 1));
