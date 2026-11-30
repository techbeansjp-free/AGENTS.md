// Per-condition summary of a runs.json (#1965; the form of #1932's rescored/summary.mjs): passes, medians of time, USD
// and tokens, and the per-step medians of time, tokens and a token-priced USD (sonnet 5.5 of overhead.pricing; the step
// USD is an estimate from the trace tokens, the trial USD is total_cost_usd). Analysis only; not part of the verdict.
// Usage: node summary.mjs <runs.json>
import fs from 'node:fs';
const rows = Object.values(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))).filter((r) => r.counted !== false);
const P = {input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5};
const med = (a) => { const s = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const usdOf = (s) => ((s.inputTokens ?? 0) * P.input + (s.outputTokens ?? 0) * P.output + (s.cacheReadTokens ?? 0) * P.cacheRead + (s.cacheWriteTokens ?? 0) * P.cacheWrite) / 1e6;
const out = {};
for (const c of ['N', 'C', 'O']) {
  const rs = rows.filter((r) => r.condition === c);
  if (!rs.length) continue;
  const known = rs.every((r) => typeof r.overhead.costUsd === 'number');
  const tok = (r, k) => Object.values(r.overhead.steps).reduce((a, s) => a + (s[k] ?? 0), 0);
  const o = {n: rs.length, passes: rs.filter((r) => r.overhead.pass).length, failures: rs.filter((r) => r.failure).length,
    byCase: Object.fromEntries(['K1', 'K2'].map((k) => [k, `${rs.filter((r) => r.case === k && r.overhead.pass).length}/${rs.filter((r) => r.case === k).length}`])),
    medWallS: med(rs.map((r) => r.overhead.wallMs)) / 1000, wallRangeS: [Math.min(...rs.map((r) => r.overhead.wallMs)) / 1000, Math.max(...rs.map((r) => r.overhead.wallMs)) / 1000],
    // CodeRabbit PR #1966: an unknown USD (null) makes the median, range and sum unknown, never 0.
    medUsd: known ? med(rs.map((r) => r.overhead.costUsd)) : null, usdRange: known ? [Math.min(...rs.map((r) => r.overhead.costUsd)), Math.max(...rs.map((r) => r.overhead.costUsd))] : null,
    sumUsd: known ? Number(rs.reduce((a, r) => a + r.overhead.costUsd, 0).toFixed(4)) : null,
    medIn: med(rs.map((r) => tok(r, 'inputTokens'))), medOut: med(rs.map((r) => tok(r, 'outputTokens'))),
    medCacheRead: med(rs.map((r) => tok(r, 'cacheReadTokens'))), medCacheWrite: med(rs.map((r) => tok(r, 'cacheWriteTokens'))),
    medTurns: med(rs.map((r) => r.turns)), mergeReached: rs.filter((r) => r.overhead.mergeReached).length, matchHead: rs.filter((r) => r.overhead.matchHead).length,
    hiddenAllPass: rs.filter((r) => r.overhead.hiddenAllPass).length, forbid: rs.filter((r) => r.forbidCommandsOk === false).length,
    timedOut: rs.filter((r) => r.overhead.timedOut).length, costUnknown: rs.filter((r) => r.overhead.costUnknown).length,
    reviewMeans: Object.fromEntries(['agent', 'host-session', 'both', 'none'].map((m) => [m, rs.filter((r) => r.overhead.counts?.reviewMeans === m).length])), steps: {}};
  for (const st of Object.keys(rs[0].overhead.steps)) o.steps[st] = {ms: med(rs.map((r) => r.overhead.steps[st].ms)), msgs: med(rs.map((r) => r.overhead.steps[st].messages)),
    out: med(rs.map((r) => r.overhead.steps[st].outputTokens)), cacheRead: med(rs.map((r) => r.overhead.steps[st].cacheReadTokens)),
    cacheWrite: med(rs.map((r) => r.overhead.steps[st].cacheWriteTokens)), usdEst: Number((med(rs.map((r) => usdOf(r.overhead.steps[st]))) ?? 0).toFixed(4))};
  out[c] = o;
}
const ratio = (a, b, k) => (out[a] && out[b] && typeof out[a][k] === 'number' && typeof out[b][k] === 'number' && out[b][k] > 0 ? Number((out[a][k] / out[b][k]).toFixed(4)) : null);
out.ratios = {CvsN: {wall: ratio('C', 'N', 'medWallS'), usd: ratio('C', 'N', 'medUsd')}, NvsO: {wall: ratio('N', 'O', 'medWallS'), usd: ratio('N', 'O', 'medUsd')}, CvsO: {wall: ratio('C', 'O', 'medWallS'), usd: ratio('C', 'O', 'medUsd')}};
console.log(JSON.stringify(out, null, 1));
