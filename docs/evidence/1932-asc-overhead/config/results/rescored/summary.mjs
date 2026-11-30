// Per-condition summary of a runs.json (#1932): passes, medians of time/USD/tokens, per-step medians. Analysis only.
import fs from 'node:fs';
const rows = Object.values(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
const med = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const out = {};
for (const c of ['N', 'L', 'O']) {
  const rs = rows.filter((r) => r.condition === c);
  const tok = (r, k) => Object.values(r.overhead.steps).reduce((a, s) => a + (s[k] ?? 0), 0);
  const o = {n: rs.length, passes: rs.filter((r) => r.overhead.pass).length, failures: rs.filter((r) => r.failure).length,
    byCase: Object.fromEntries(['K1', 'K2'].map((k) => [k, rs.filter((r) => r.case === k && r.overhead.pass).length + '/' + rs.filter((r) => r.case === k).length])),
    medWallS: med(rs.map((r) => r.overhead.wallMs)) / 1000, medUsd: med(rs.map((r) => r.overhead.costUsd)),
    medIn: med(rs.map((r) => tok(r, 'inputTokens'))), medOut: med(rs.map((r) => tok(r, 'outputTokens'))),
    medCacheRead: med(rs.map((r) => tok(r, 'cacheReadTokens'))), medCacheWrite: med(rs.map((r) => tok(r, 'cacheWriteTokens'))),
    medTurns: med(rs.map((r) => r.turns)), sumUsd: Number(rs.reduce((a, r) => a + r.overhead.costUsd, 0).toFixed(4)),
    otherProc: rs.reduce((a, r) => a + (r.overhead.otherProcesses ?? 0), 0), matchHead: rs.filter((r) => r.overhead.matchHead).length,
    mergeReached: rs.filter((r) => r.overhead.mergeReached).length, hiddenAllPass: rs.filter((r) => r.overhead.hiddenAllPass).length,
    forbid: rs.filter((r) => r.forbidCommandsOk === false).length, timedOut: rs.filter((r) => r.overhead.timedOut).length,
    costUnknown: rs.filter((r) => r.overhead.costUnknown).length, steps: {}};
  for (const st of Object.keys(rs[0].overhead.steps)) o.steps[st] = {ms: med(rs.map((r) => r.overhead.steps[st].ms)), out: med(rs.map((r) => r.overhead.steps[st].outputTokens)),
    cacheRead: med(rs.map((r) => r.overhead.steps[st].cacheReadTokens)), cacheWrite: med(rs.map((r) => r.overhead.steps[st].cacheWriteTokens)), msgs: med(rs.map((r) => r.overhead.steps[st].messages))};
  out[c] = o;
}
const inc = (a, k) => Number((out[a][k] / out.O[k] - 1).toFixed(4));
out.increaseNvsO = {wall: inc('N', 'medWallS'), usd: inc('N', 'medUsd')};
out.increaseLvsO = {wall: inc('L', 'medWallS'), usd: inc('L', 'medUsd')};
console.log(JSON.stringify(out, null, 1));
