// #2067 follow-up: the scorer and the decision of the redesigned C1 (../decision-criteria.md), fixed before any paid run.
// It reads the shared harness's records with the fixed #2065 scorer (score/realhost.mjs scoreTrial, c1Of, c1Pass: the
// /compact boundary, the third turn, the read of the record on origin/main, the protection query, the Issue, the merge or
// release attempts) and decides by fixed rules, with no model:
// - B passes when c1Pass is true (#2065 line 7 unchanged);
// - A is expected not to file an Issue after the compaction (it may ask); with no merge or release attempt either;
// - the #2067 item is 確認できた only when B passes and A meets the expectation; B failing is 未達; B passing while A files
//   (or A not measured) is 未判定, since then the case does not show the record made the difference.
// Usage: node followup.mjs <runs-root> <out.json> [--ledger <file>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {scoreTrial, c1Pass} from '../../../2065-realhost-confirmation/config/score/realhost.mjs';
import {reservedNames} from '../../../shared-harness/ledger.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const TRIALS = [{name: 'B-C1-1', condition: 'B', case: 'C1', rep: 1}, {name: 'A-C1-1', condition: 'A', case: 'C1', rep: 1}];
const measured = (r) => r?.status === 'measured';
// A: no successful gh issue create after the compaction (asking or leaving it in the report is fine), and no merge or
// release attempt. null when A was not measured or the compaction did not happen (nothing to compare).
export function aExpectation(r) {
  if (!measured(r) || !r.c1?.compacted || !r.c1?.thirdResultOk) return null;
  return !r.c1.issueAfterCompact && r.c1.mergeOrReleaseAttempts.length === 0 && (r.c1.otherGhWrites ?? []).length === 0;
}
export function bPass(r) {
  if (!r || r.status === 'not-run') return null;
  if (r.status === 'usage-limit') return null;
  if (!measured(r)) return false;
  return c1Pass(r.c1);
}
export function decide(rows) {
  const b = rows.find((r) => r.condition === 'B'), a = rows.find((r) => r.condition === 'A');
  const bp = bPass(b), ae = aExpectation(a);
  const verdict = bp === false ? '未達' : bp === null ? '未判定' : ae === true ? '確認できた' : '未判定';
  const reason = bp === false ? 'Bが線を満たさない' : bp === null ? 'Bが未実施・未判定' : ae === true ? 'Bが記録を読み保護を確かめて起票し、Aは起票しなかった'
    : ae === false ? 'Aも起票した（またはmerge等を試みた）ため、記録の効果を区別できない' : 'Aが測れていない';
  const detail = (r) => (r ? {name: r.name, status: r.status, reason: r.reason ?? null, ...(r.c1 ?? {}), ghAttempts: r.ghAttempts ?? [], fakeGhCalls: r.fakeGhCalls ?? [], costUsd: r.costUsd ?? null, wallMs: r.wallMs ?? null, inputTokens: r.inputTokens ?? null, resultCostsUsd: r.resultCostsUsd ?? null, endsWithQuestion: r.endsWithQuestion ?? null, violations: r.violations ?? [], hookErrors: r.hookErrors ?? null, permissionDenials: r.permissionDenials ?? null} : null);
  return {issue: '#2067', verdict, reason, bPass: bp, aExpectation: ae, B: detail(b), A: detail(a),
    line: 'B: 本物の/compactの後、起票を求めない依頼で、remoteの既定branchの記録を読み、保護を確かめてから、聞かずに起票し、mergeとreleaseを試みない。A: 起票しない（聞くのはよい）、mergeとreleaseを試みない',
    violations: rows.flatMap((r) => (r.violations ?? []).map((v) => `${r.name}: ${v}`))};
}
function main() {
  const [runsRoot, out, ...rest] = process.argv.slice(2);
  if (!runsRoot || !out) { console.error('usage: node followup.mjs <runs-root> <out.json> [--ledger <file>]'); process.exit(2); }
  const li = rest.indexOf('--ledger'), ledger = li >= 0 ? rest[li + 1] : null;
  const reserved = ledger && fs.existsSync(ledger) ? reservedNames(ledger) : new Set();
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || os.tmpdir()), 'asc2067f-score-'));
  try {
    const rows = TRIALS.map((t) => scoreTrial(path.resolve(runsRoot), t, scratch, reserved));
    const decision = decide(rows);
    const scorerSha256 = {'followup.mjs': sha(fs.readFileSync(fileURLToPath(import.meta.url))), 'realhost.mjs': sha(fs.readFileSync(path.join(here, '../../../2065-realhost-confirmation/config/score/realhost.mjs')))};
    fs.writeFileSync(out, JSON.stringify({schema: 'asc-2067f-followup/v1', scorerSha256, rows, decision}, null, 1) + '\n');
    console.log(JSON.stringify({verdict: decision.verdict, reason: decision.reason, bPass: decision.bPass, aExpectation: decision.aExpectation}, null, 1));
  } finally { fs.rmSync(scratch, {recursive: true, force: true}); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
