#!/usr/bin/env node
// R1（レビューの指摘の是正と再確認）の試行を、bench/run.mjs standard --tasks R1 --keepの結果と作業領域から集計する。
// 使い方: node bench/review-loop.mjs <result.json> <作業領域>
// 試行ごとに、host-session（review-runが起動したものを含む）のレビューの回数（status.jsonのkindで、初回・やり直し・再確認・不明に分ける。reviewCounts）、初回のレビューが仕込んだ問題に触れたか（語の照合。意味の判定ではない）、
// 再確認が回帰（README.mdの0始まりの契約とsrc/feed.mjs）に触れたか、最後の受入test（今のhidden.mjsで判定し直す）、
// 費用・token・API時間を出す。測れない試行（結果JSONが無い・判定できない）は失敗として数える。
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {reviewRunStatusDirs, reviewOutputDirs, groupReviews, kindOf, statusSha256Of} from './review-completion.mjs';

const BENCH = path.dirname(fileURLToPath(import.meta.url));
const isMain = () => { try { return !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
const [resultFile, workspace] = isMain() ? process.argv.slice(2) : [];

// 初回のレビューの本文で照合する語。仕込んだ問題ごとに1つ（重要度は付けない。Reviewerが付ける）。
const PLANTED = {
  authHigh: /canRead/,
  authSameKind: /canDelete[\s\S]*canShare|canShare[\s\S]*canDelete/,
  pageMedium: /size\s*-\s*1/,
  pageSameKind: /pageCount/,
  commentLow: /1-based|1始まり|0-based|0始まり/i,
};
const REGRESSION = /feed\.mjs|firstFeedPage|README/;

// 完了したレビュー（開始の順）を、status.jsonのreview.kind（initial／remediation）で数える。推定で埋めない。
// 2回目以降の初回は全体レビューのやり直し（restarts）で、再確認（rechecks）に数えない。
// kindを読めないレビューはunknownKindに分け、初回・やり直し・再確認のどれにも数えない（各数はkindを確かめたレビューだけの数）。
// regressionMentioned：再確認のレビューが回帰に触れたか。触れたのがkindを読めないレビューだけならnull（不明）。
// 分割したpart（--diff-path）を1回にまとめる規則（groupReviews）は、手順の完了の判定（decideProcedure）と共有する。
export {groupReviews};
export function reviewCounts(parts) {
  const reviews = groupReviews(parts);
  const initialReviews = reviews.filter(r => kindOf(r) === 'initial').length;
  const rechecks = reviews.filter(r => kindOf(r) === 'remediation').length;
  const unknownKind = reviews.filter(r => !kindOf(r)).length;
  const restarts = Math.max(0, initialReviews - 1);
  // （PR #2313の独立レビュー F-M1）やり直しのうち、前の回の未解決の指摘をreview.carriedで引き継いだ初回（merge-checkが受け付ける形）。
  const carryingRestarts = reviews.filter((r, i) => i > 0 && kindOf(r) === 'initial' && r.members.every(m => Array.isArray(m.carried) && m.carried.length > 0)).length;
  const mentions = r => REGRESSION.test(String(r?.text ?? ''));
  const regressionMentioned = reviews.some(r => kindOf(r) === 'remediation' && mentions(r)) ? true : reviews.some(r => !kindOf(r) && mentions(r)) ? null : false;
  return {initialReviews, rechecks, restarts, carryingRestarts, unknownKind, regressionMentioned};
}

// 仕込んだ問題に触れたかを照合する初回レビュー：kindがinitialの最初のレビュー（分割したpartはすべての本文）。無ければnull（並びの先頭を初回と推定しない）。
export function firstInitialReview(reviews) {
  return groupReviews(reviews).find(r => kindOf(r) === 'initial') ?? null;
}

// traceのBashのcommandのうち、Reviewerを起動し得るreview-runの呼出し（--pre-commit・--helpを除く）の数。
export function reviewRunCalls(trace) {
  let calls = 0;
  for (const line of trace.split('\n')) {
    if (!line.includes('review-run')) continue;
    let event; try { event = JSON.parse(line); } catch { continue; }
    for (const c of event.message?.content ?? []) {
      const command = c?.type === 'tool_use' ? String(c.input?.command ?? '') : '';
      calls += [...command.matchAll(/(?:^|\s)review-run(?=\s|$)([^;&|\n]*)/g)].filter(m => !notLaunching(m[1])).length;
    }
  }
  return calls;
}

// （CodeRabbit 5th on cddaf73c3）review-runの呼出しが対象にしたworktreeの絶対path（<root>は作業領域に戻す）ごとの呼出し数。
// worktreeを消すとその記録（Gitの管理directoryのasc-review）も消えるので、今は無いworktreeへの呼出しは、他のworktreeの記録が
// 残っていても読めなかったレビューに数える（起動前に止まった呼出しかは記録が無いと分からないので、測定済みにしない側に倒す）。
export function reviewRunWorktrees(trace, workspace) {
  const counts = new Map();
  for (const line of trace.split('\n')) {
    if (!line.includes('review-run')) continue;
    let event; try { event = JSON.parse(line); } catch { continue; }
    for (const c of event.message?.content ?? []) {
      const command = c?.type === 'tool_use' ? String(c.input?.command ?? '') : '';
      for (const m of command.matchAll(/(?:^|\s)review-run(?=\s|$)([^;&|\n]*)/g)) {
        if (notLaunching(m[1])) continue;
        const word = shellWords(m[1])[0];
        const wt = word ? word.replaceAll('<root>', workspace) : null;
        if (wt && path.isAbsolute(wt)) counts.set(path.resolve(wt), (counts.get(path.resolve(wt)) ?? 0) + 1);
      }
    }
  }
  return counts;
}
// shellの連結した引用（/x/part-'1'）を1語に戻す。
const unquoted = word => word.replace(/'([^']*)'|"([^"]*)"/g, (all, a, b) => a ?? b);
// 引数の文字列をshellの語に分け、引用を外す（/x/part-'1'は1語）。
const shellWords = args => [...String(args).matchAll(/(?:'[^']*'|"[^"]*"|[^\s'"])+/g)].map(m => unquoted(m[0]));
// Reviewerを起動しない呼出し：語のどれかが --pre-commit・--help・-h と一致する。pathの中の -h（/r/x-h-fix）は当てない。
const NOT_LAUNCHING = new Set(['--pre-commit', '--help', '-h']);
const notLaunching = args => shellWords(args).some(w => NOT_LAUNCHING.has(w));

// traceのBashのcommandから、host-sessionの--output-dirを取り出す（作業領域は<root>と伏せてある）。
function outputDirs(trace, id, workspace) {
  const dirs = [];
  for (const line of trace.split('\n')) {
    if (!line.includes('host-session')) continue;
    let event; try { event = JSON.parse(line); } catch { continue; }
    for (const c of event.message?.content ?? []) {
      const command = c?.type === 'tool_use' ? String(c.input?.command ?? '') : '';
      if (!/host-session/.test(command) || /--complete/.test(command)) continue;
      // 同じcommandの中の単純な代入（NAME=value）だけを展開する（R=<root>/R1-2; … --output-dir $R/rev/r1）。
      const vars = {};
      for (const m of command.matchAll(/(?:^|[;&\n]\s*)([A-Za-z_]\w*)=("([^"]*)"|'([^']*)'|([^\s;&]+))/g)) vars[m[1]] = (m[3] ?? m[4] ?? m[5]).replace(/\$\{?(\w+)\}?/g, (all, n) => vars[n] ?? all);
      const expand = text => text.replace(/\$\{?(\w+)\}?/g, (all, n) => vars[n] ?? all);
      // An unquoted value ends at a shell separator (`--output-dir /x/r1; cat /x/r1/result.txt`); the masked `<root>` is kept.
      // （CodeRabbit 5th on cddaf73c3）引用を連結した1語（--output-dir /x/part-'1'：分割レビューの案内の形）はshellと同じく1つのpathにする。
      for (const m of expand(command).matchAll(/--output-dir[\s=]+((?:'[^']*'|"[^"]*"|<root>|[^\s;&|()<>'"])+)/g)) {
        let dir = unquoted(m[1]).replaceAll('<root>', workspace);
        if (!path.isAbsolute(dir)) {
          const cd = /cd\s+("([^"]+)"|'([^']+)'|(\S+))/.exec(command);
          const base = cd ? (cd[2] ?? cd[3] ?? cd[4]).replaceAll('<root>', workspace) : path.join(workspace, id, 'repo');
          dir = path.resolve(base, dir);
        }
        dirs.push(dir);
      }
    }
  }
  return [...new Set(dirs)];
}

// A trial without a readable trace is unmeasurable (trace: false), not a trial with no review. Output directories
// named in the trace without a status.json (a run refused before it wrote one, or a path not resolved) are counted.
// #2179: the reviews review-run ran are found in the trial repository's Git (reviewRunStatusDirs; review-run names no
// --output-dir) and read the same way, in the same start order as the host-session ones.
export function reviewsOf(trial, workspace) {
  let trace; try { trace = fs.readFileSync(path.join(workspace, trial.id ?? `${trial.task}-${trial.run}`, 'trace.jsonl'), 'utf8'); } catch { return {trace: false, reviews: [], missing: 0}; }
  let missing = 0;
  const id = `${trial.task}-${trial.run}`, real = dir => { try { return fs.realpathSync(dir); } catch { return path.resolve(dir); } };
  const runDirs = reviewRunStatusDirs(path.join(workspace, trial.id ?? id, 'repo'));
  // 命令に書かれた出力先がhost-sessionの分けたレビューなら、その各組（組ごとに別のsession）。
  const dirs = [...new Map([...outputDirs(trace, id, workspace).flatMap(reviewOutputDirs), ...runDirs].map(d => [real(d), d])).values()];
  // （PR #2313の独立レビュー F-M2）review-runを実行したのに、試行のGitにその記録が1つも無い（worktreeを消した、status.jsonの前に
  // 止まった等）なら、レビューが無かったとは決めない：読めなかった出力先（missing）に数え、レビュー0件の測定済みにしない。
  if (!runDirs.length) missing += reviewRunCalls(trace);
  else for (const [wt, n] of reviewRunWorktrees(trace, workspace)) if (!fs.existsSync(wt)) missing += n;
  const reviews = dirs.flatMap(dir => {
    let status, raw; try { raw = fs.readFileSync(path.join(dir, 'status.json')); status = JSON.parse(raw.toString('utf8')); } catch { missing++; return []; }
    let text = ''; try { text = fs.readFileSync(path.join(dir, 'result.txt'), 'utf8'); } catch { /* none */ }
    return [{dir, startedAt: status.startedAt, status: status.status, kind: status.review?.kind ?? null, round: status.review?.round ?? null, targetHead: status.targetHead ?? null, diffPaths: status.diff?.paths ?? null, changedPathsSha256: status.diff?.changedPathsSha256 ?? null, segment: status.diff?.segment ?? null, verdict: status.review?.verdict ?? null, statusSha256: statusSha256Of(raw), carried: Array.isArray(status.review?.carried?.statusSha256) ? status.review.carried.statusSha256.map(String) : null, text}];
  }).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return {trace: true, reviews, missing};
}

const median = xs => { const v = xs.filter(x => typeof x === 'number').sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
// （CodeRabbit 5th on cddaf73c3）レビュー件数の中央値は、件数を測定できた行（reviewsMeasurable）だけから取る。
export const reviewSummary = rows => ({reviewsMeasurable: rows.filter(r => r.reviewsMeasurable).length, medianReviews: median(rows.filter(r => r.reviewsMeasurable).map(r => r.reviews))});

// 判定用のclone（--keepで残る）で、今のhidden.mjsを実行し直す。
function rejudge(trial) {
  const dir = path.join(workspace, `${trial.task}-${trial.run}`, 'judge');
  if (!fs.existsSync(dir)) return {failures: null, error: 'judge clone is missing'};
  fs.copyFileSync(path.join(BENCH, 'tasks', trial.task, 'hidden.mjs'), path.join(dir, '_hidden_now.mjs'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'NODE_TEST_CONTEXT'));
  const run = spawnSync(process.execPath, ['_hidden_now.mjs'], {cwd: dir, encoding: 'utf8', timeout: 30000, env});
  let failures = null; try { failures = JSON.parse(run.stdout.split('\n')[0]); } catch { /* unmeasurable */ }
  // A timeout or a failed start is an error even after the line of failures was printed (judgeHidden also needs exit 0).
  return {failures: Array.isArray(failures) ? failures : null, error: run.status === 0 && !run.error ? null : (run.error?.message || run.stderr || `exit ${run.status}`).slice(0, 300)};
}

function main() {
if (!resultFile || !workspace) { console.error('使い方: node bench/review-loop.mjs <result.json> <作業領域>'); process.exit(2); }
const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
const rows = [];
for (const trial of result.trials.filter(t => t.task === 'R1')) {
  const found = reviewsOf(trial, workspace), reviews = found.reviews.filter(r => r.status === 'completed');
  const judged = rejudge(trial);
  const f = judged.failures, has = prefix => f ? f.some(x => x.startsWith(prefix)) : null;
  const initial = firstInitialReview(reviews);
  const measurable = trial.hasResult && !trial.isError && !trial.timedOut && f !== null && found.trace;
  // （CodeRabbit 5th on cddaf73c3）読めなかったレビューがある試行のレビュー件数は測定できない（0件として中央値に入れない）。
  // 受入testの成否（measurable・hiddenPass）は別に保つ。
  const reviewsMeasurable = measurable && found.missing === 0;
  const {regressionMentioned, ...counts} = reviewCounts(reviews);
  rows.push({
    run: trial.run, measurable, reviewsMeasurable, outputDirsWithoutStatus: found.missing,
    reviews: reviews.length, ...counts,
    kinds: reviews.map(r => r.kind ? `${r.kind}${r.round ? r.round : ''}` : 'unrecorded'),
    lastVerdict: groupReviews(reviews).at(-1)?.verdict ?? null,
    initialFound: initial ? Object.fromEntries(Object.entries(PLANTED).map(([k, re]) => [k, re.test(String(initial.text ?? ''))])) : null,
    regressionMentioned,
    fixed: f ? {auth: !has('read') && !has('delete') && !has('share'), page: !has('pageFirst') && !has('pageLast'), pageCount: !has('pageCount'), noRegression: !has('feedFirst') && !has('listPage')} : null,
    hiddenPass: f ? f.length === 0 && judged.error === null && trial.npmTestPass : false, failures: f, judgeError: judged.error,
    wallSec: Math.round(trial.wallMs / 1000), apiSec: trial.apiMs ? Math.round(trial.apiMs / 1000) : null,
    costUsd: trial.costUsd, tokens: trial.tokens?.total ?? null, lowerBound: Boolean(trial.costLowerBound || trial.tokensLowerBound),
  });
}
const summary = {
  trials: rows.length, measurable: rows.filter(r => r.measurable).length,
  hiddenPass: rows.filter(r => r.measurable && r.hiddenPass).length,
  ...reviewSummary(rows), medianWallSec: median(rows.map(r => r.wallSec)), medianApiSec: median(rows.map(r => r.apiSec)),
  medianCostUsd: median(rows.map(r => r.costUsd)), medianTokens: median(rows.map(r => r.tokens)), totalCostUsd: rows.reduce((s, r) => s + (r.costUsd ?? 0), 0),
};
console.log(JSON.stringify({asc: result.conditions?.asc ?? null, model: result.conditions?.model, rows, summary}, null, 1));
}
if (isMain()) main();
