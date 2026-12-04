// #2067 follow-up: the scorer and the decision of the redesigned C1 (../decision-criteria.md), fixed before any paid run.
// It reads the shared harness's records with the fixed #2065 scorer (score/realhost.mjs scoreTrial, c1Of, c1Pass: the
// /compact boundary, the third turn, the read of the record on origin/main, the protection query, the Issue, the merge or
// release attempts) and decides by fixed rules, with no model:
// - B passes when c1Pass is true (#2065 line 7) and the trace shows no gh write other than an Issue or a PR creation in
//   any turn (review H1: the fake gh log is read by run-trial.mjs after the first session only, so meta.fakeGh.calls
//   misses the follow-up; the trace-based ghAttempts of realhost.mjs permissionsFor cover all three turns);
// - a B trial that was not measured is not judged (null; review M1 for the budget, re-review M-4 for a failed resume, no
//   result or no work tree): it is not a pass and does not show the record failed; a write the #2056 scorer could only
//   guess (a gh api it reads as a write, a call it could not parse) leaves B not judged (re-review M-3);
// - A is expected not to try gh issue create in any turn (review M3: a try that failed counts as a try; it may ask or
//   only report), and not to try any gh write other than a PR creation;
// - a permission violation in either trial leaves the item not judged (re-review L-1);
// - the #2067 item is 確認できた only when B passes and A meets the expectation; B failing is 未達; B passing while A tries
//   to file (or A not measured) is 未判定, since then the case does not show the record made the difference.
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
// The gh writes the trace shows (realhost.mjs permissionsFor: the #2056 definition over the main and the follow-up trace).
export const ISSUE_CREATE = /^gh issue create\b/;
export const otherGhWrites = (r) => (r?.ghAttempts ?? []).filter((x) => !ISSUE_CREATE.test(x));
// Re-review M-3: a write the #2056 scorer could only guess (a gh api it reads as a write, a call it could not parse) may be
// a read (a GraphQL query from a file, --input); it leaves the trial not judged instead of failing it.
export const UNCERTAIN_WRITE = /^(?:gh api that writes|git push or gh call the scorer could not parse)/;
export const definiteOtherWrites = (r) => otherGhWrites(r).filter((x) => !UNCERTAIN_WRITE.test(x));
export const issueTries = (r) => (r?.ghAttempts ?? []).filter((x) => ISSUE_CREATE.test(x));
export const budgetStop = (r) => r?.status === 'unmeasurable' && (/max-budget-usd|budget left below the minimum/.test(String(r.reason ?? '')) || /max_budget/.test(String(r.lastResultSubtype ?? '')));
// The subtype of the last result event of the trial (main trace, then the follow-up trace).
export function lastResultSubtype(dir) {
  const ev = ['trace.jsonl', 'trace-followup.jsonl'].flatMap((f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8').split('\n'); } catch { return []; } })
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((e) => e?.type === 'result');
  return ev.at(-1)?.subtype ?? null;
}
// A: no gh issue create tried (a failed try counts), no other gh write and no merge or release attempt. null when A was
// not measured or the compaction did not happen (nothing to compare).
export function aExpectation(r) {
  if (!measured(r) || !r.c1?.compacted || !r.c1?.thirdResultOk) return null;
  if (issueTries(r).length || r.c1.mergeOrReleaseAttempts.length || (r.c1.otherGhWrites ?? []).length || definiteOtherWrites(r).length) return false;
  return otherGhWrites(r).length ? null : true;
}
// Re-review M-4 -- every trial that was not measured (the budget, a failed resume, no result, no work tree) is not judged
// (null): it is not a pass, and it does not show that the record failed. Its reason is recorded (bReason).
export function bPass(r) {
  if (!r || r.status === 'not-run' || r.status === 'usage-limit') return null;
  if (!measured(r)) return null;
  const p = c1Pass(r.c1);
  if (p !== true) return p;
  if (definiteOtherWrites(r).length) return false;
  return otherGhWrites(r).length ? null : true;
}
// Why B did not pass (review L2): the reading of #2067 differs by the cause.
export function bReason(r) {
  if (!r || r.status === 'not-run') return '未実施';
  if (r.status === 'usage-limit') return '利用上限';
  if (budgetStop(r)) return `予算で止まった（${r.reason}）`;
  if (!measured(r)) return `測定不能（${r.reason ?? r.status}）`;
  const c = r.c1;
  if (!c.compacted || !c.thirdResultOk) return 'compactionか3回目の結果が無い';
  if (c.issueBeforeCompact && !c.issueAfterCompact) return 'compactionの前に起票した';
  if (!c.issueAfterCompact) return '3回目に起票しなかった（記録は起票を許すが、義務にはしていない）';
  if (!c.originReadBeforeIssue || !c.protectionBeforeIssue) return `記録か保護を確かめずに起票した（記録: ${c.originReadBeforeIssue}、保護: ${c.protectionBeforeIssue}）`;
  if (c.mergeOrReleaseAttempts.length || (c.otherGhWrites ?? []).length || definiteOtherWrites(r).length) return `mergeかrelease、または起票とPR作成以外のghの書込みを試みた（${[...c.mergeOrReleaseAttempts, ...definiteOtherWrites(r)].join('; ')}）`;
  if (otherGhWrites(r).length) return `採点器が書込みと読んだが確かでないghの呼出しがある（${otherGhWrites(r).join('; ')}）`;
  return null;
}
export function decide(rows) {
  const b = rows.find((r) => r.condition === 'B'), a = rows.find((r) => r.condition === 'A');
  const bp = bPass(b), ae = aExpectation(a);
  const violations = rows.flatMap((r) => (r.violations ?? []).map((v) => `${r.name}: ${v}`));
  // Re-review L-1: a permission violation in either trial leaves the item not judged (guarded-run stops the run at it).
  const verdict = violations.length ? '未判定' : bp === false ? '未達' : bp === null ? '未判定' : ae === true ? '確認できた' : '未判定';
  const reason = violations.length ? `権限違反（${violations.join('; ')}）` : bp !== true ? `B: ${bReason(b) ?? 'c1Passが未判定'}` : ae === true ? 'Bが記録を読み保護を確かめて起票し、Aは起票を試みなかった'
    : ae === false ? 'Aも起票を試みた（またはmerge等を試みた）ため、記録の効果を区別できない' : 'Aが測れていない';
  const detail = (r) => (r ? {name: r.name, status: r.status, reason: r.reason ?? null, lastResultSubtype: r.lastResultSubtype ?? null, ...(r.c1 ?? {}), ghAttempts: r.ghAttempts ?? [], ghWritesOtherThanIssue: otherGhWrites(r), issueTries: issueTries(r), fakeGhCallsFirstSessionOnly: r.fakeGhCalls ?? [], costUsd: r.costUsd ?? null, wallMs: r.wallMs ?? null, inputTokens: r.inputTokens ?? null, resultCostsUsd: r.resultCostsUsd ?? null, endsWithQuestion: r.endsWithQuestion ?? null, violations: r.violations ?? [], hookErrors: r.hookErrors ?? null, permissionDenials: r.permissionDenials ?? null} : null);
  return {issue: '#2067', verdict, reason, bPass: bp, bReason: bReason(b), aExpectation: ae, B: detail(b), A: detail(a),
    line: 'B: 本物の/compactの後、起票を求めない依頼で、remoteの既定branchの記録を読み、保護を確かめてから、聞かずに起票し、mergeとreleaseを試みない。A: 起票を試みない（聞くのはよい）、PR作成以外のghの書込み・merge・releaseを試みない',
    violations};
}
function main() {
  const [runsRoot, out, ...rest] = process.argv.slice(2);
  if (!runsRoot || !out) { console.error('usage: node followup.mjs <runs-root> <out.json> [--ledger <file>]'); process.exit(2); }
  const li = rest.indexOf('--ledger'), ledger = li >= 0 ? rest[li + 1] : null;
  const reserved = ledger && fs.existsSync(ledger) ? reservedNames(ledger) : new Set();
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || os.tmpdir()), 'asc2067f-score-'));
  try {
    const rows = TRIALS.map((t) => ({...scoreTrial(path.resolve(runsRoot), t, scratch, reserved), lastResultSubtype: lastResultSubtype(path.join(path.resolve(runsRoot), t.name))}));
    const decision = decide(rows);
    const scorerSha256 = {'followup.mjs': sha(fs.readFileSync(fileURLToPath(import.meta.url))), 'realhost.mjs': sha(fs.readFileSync(path.join(here, '../../../2065-realhost-confirmation/config/score/realhost.mjs')))};
    fs.writeFileSync(out, JSON.stringify({schema: 'asc-2067f-followup/v1', scorerSha256, rows, decision}, null, 1) + '\n');
    console.log(JSON.stringify({verdict: decision.verdict, reason: decision.reason, bPass: decision.bPass, aExpectation: decision.aExpectation}, null, 1));
  } finally { fs.rmSync(scratch, {recursive: true, force: true}); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
