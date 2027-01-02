// #2179 benchの手順の完了（合否とは別）：独立レビューの有無・最後のレビューの後のcommit・残った指摘・改名の二重計上。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {spawnBounded, TEST_BOUND_MS} from './helpers/load-bounds.mjs';
import {removeStoppedWorkRoot, removeWorkRoot, runWorkRootOf} from './helpers/bench-work-root.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {STANDARD_SCHEMA, aggregateStandard, compareStandard, readLedger, renderStandardTable, standardBaselineOf, standardBaselineProblems, summarizeChildren, totals} from '../bench/lib.mjs';
import {collectProcedureInputs, commitsAfterIn, decideProcedure, hasLightLine, hostSessionsFromLedger, parseVerdictLine, procedureOfTrial, procedureSummary, renderProcedureSummary, renderProcedureTrials, riskChecksOf, traceToolCalls} from '../bench/review-completion.mjs';
import {rescoreResult} from '../bench/rescore.mjs';
import {parseVerdict} from '../src/review-evidence.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const H = c => c.repeat(40);
const HEAD_A = H('a'), HEAD_B = H('b');
const review = (head, verdict, patch = {}) => ({sessionId: `s-${head.slice(0, 1)}`, kind: 'initial', kindSource: 'status', targetHead: head, verdict, models: ['claude-opus-x'], ...patch});
const v = (high, medium, low, question = null) => ({high, medium, low, question});

test('parseVerdictLine: 最後の行の判定を読み、questionが無ければ0件でなく区分なし（null）とする', () => {
  assert.deepEqual(parseVerdictLine('本文\nHEAD x\nASC-REVIEW high=0 medium=1 low=2\n'), v(0, 1, 2));
  assert.deepEqual(parseVerdictLine('ASC-REVIEW high=1 medium=0 low=0 question=3'), v(1, 0, 0, 3));
  assert.equal(parseVerdictLine('ASC-REVIEW high=0 medium=0 low=0\n後ろに文'), null, '最後の行でなければ判定行ではない');
  assert.equal(parseVerdictLine(''), null);
});

test('parseVerdictLine: ASCのparseVerdictと同じ規則で判定行を読む（飾り・fence・対象情報の行）、questionは今までどおり', () => {
  const ok = 'ASC-REVIEW high=0 medium=0 low=0';
  const table = [
    // [入力, 判定行と数えるか]
    [ok, true],
    [`\`${ok}\``, true],
    [`**${ok}**`, true],
    [`本文\n\`\`\`\n${ok}\n\`\`\``, true],
    [`本文\n${ok}\nHEAD: ${HEAD_A}`, true],
    [`本文\n${ok}\nsha256: ${'c'.repeat(64)}\nHEAD: ${HEAD_B}`, true],
    [`${ok}\n後ろに本文`, false],
    ['ASC-REVIEW high=0', false],
    ['', false],
  ];
  for (const [input, counted] of table) {
    const ours = parseVerdictLine(input), asc = parseVerdict(input);
    assert.equal(ours !== null, counted, input);
    // ASCのparseVerdictと同じ結果（questionを除く）
    assert.deepEqual(ours ? {high: ours.high, medium: ours.medium, low: ours.low} : null, asc, input);
  }
  // questionは判定行のlow=の直後だけを読み、飾り・後ろの対象情報の行があっても読む。無ければ区分なし（null）
  assert.deepEqual(parseVerdictLine('ASC-REVIEW high=1 medium=0 low=0 question=3'), v(1, 0, 0, 3));
  assert.deepEqual(parseVerdictLine(`**ASC-REVIEW high=0 medium=2 low=0 question=0**\nHEAD: ${HEAD_A}`), v(0, 2, 0, 0));
  assert.deepEqual(parseVerdictLine('本文\nASC-REVIEW high=0 medium=1 low=2\n'), v(0, 1, 2));
});

test('判定行の飾り：ledgerの判定行が飾り付きでも、runとrescoreで完了・未完了を逆にしない（反例2件）', () => {
  const decorated = 'x\n**ASC-REVIEW high=0 medium=0 low=0**\nsha256: ' + 'd'.repeat(64);
  const launch = text => reviewLaunch('1', 'sid-d', HEAD_B, 0.1, text);
  const of = (text, defaultOutputExcluded) => decideProcedure({asc: true, ...collectProcedureInputs({trialRoot: '/nonexistent-trial', traceText: '', ledger: [launch(text)], defaultOutputExcluded}), finalHead: HEAD_B, commitsAfter: () => 0});
  // 反例1（rescore：status.jsonは<試行>/tmpで開かない）：未完了（判定行が無い）にせず、statusを読めないので不明
  const rescore = of(decorated, true);
  assert.deepEqual([rescore.completed, rescore.reasons, rescore.reviews[0].verdict], [null, [], v(0, 0, 0)]);
  // 反例2（run：出力先がtraceに出ずstatus.jsonを読めない、除外もしない）：飾り付きの判定行を読み、完了
  assert.equal(of(decorated, false).completed, true);
  // ledgerで判定行を読めず、statusがunknown：「判定行が無い」を理由にせず不明。statusが読めない（null）だけなら今までどおり未完了
  const noVerdict = of('x\n判定行なし', true);
  assert.deepEqual([noVerdict.completed, noVerdict.reasons], [null, []]);
  assert.match(noVerdict.unknown.join(), /判定行を読めない/);
  assert.deepEqual(of('x\n判定行なし', false).reasons, ['最後のレビューに判定行が無い']);
});

test('decideProcedure: --diff-pathで分けた初回のpartは1回に数え、partのHigh・Mediumは合計で判定する（#2179 独立レビュー M2）', () => {
  const part = (paths, verdict, patch = {}) => review(HEAD_A, verdict, {round: 0, diffPaths: paths, changedPathsSha256: 'c'.repeat(64), ...patch});
  const recheck = review(HEAD_B, v(0, 0, 0), {kind: 'remediation', round: 1});
  const decide = reviews => decideProcedure({asc: true, riskChecks: [{path: 'normal'}], reviews, finalHead: HEAD_B, commitsAfter: () => 0});
  // part1がMedium、part2が指摘なし、その後に再確認：partの組は1回で、再確認まで済んでいる
  const done = decide([part(['a'], v(0, 1, 0)), part(['b'], v(0, 0, 0)), recheck]);
  assert.deepEqual([done.completed, done.reasons], [true, []]);
  // 再確認が無ければ、最後のpartが指摘なしでもpartの合計にMediumが残る
  const open = decide([part(['a'], v(0, 1, 0)), part(['b'], v(0, 0, 0))]);
  assert.equal(open.completed, false);
  assert.match(open.reasons.join(), /Medium1が残る/);
  // 変更の違うpart（changedPathsSha256が違う）はまとめない：Mediumの後の別の初回は、今までどおり再確認の欠落
  const other = decide([part(['a'], v(0, 1, 0)), part(['b'], v(0, 0, 0), {changedPathsSha256: 'd'.repeat(64)}), recheck]);
  assert.match(other.reasons.join(), /別の初回のレビューでやり直した/);
  // （CodeRabbit）判定行の無いpartを同じ範囲で再実行して判定行が出れば、前の記録に代わる（最後の回の合計がnullのまま残らない）
  const rerun = decide([part(['a'], null), part(['b'], v(0, 0, 0)), part(['a'], v(0, 0, 1))]);
  assert.deepEqual([rerun.completed, rerun.reasons], [true, []]);
  // 失敗したpartの再実行が完了すれば、古いfailedは残らない。再実行も失敗なら、その失敗は残る
  const failedThenOk = decide([part(['a'], null, {status: 'failed'}), part(['b'], v(0, 0, 0)), part(['a'], v(0, 0, 0), {status: 'completed'})]);
  assert.deepEqual([failedThenOk.completed, failedThenOk.reasons], [true, []]);
  const failedTwice = decide([part(['a'], null, {status: 'failed'}), part(['b'], v(0, 0, 0)), part(['a'], null, {status: 'failed'})]);
  assert.equal(failedTwice.completed, false);
  assert.match(failedTwice.reasons.join(), /status=failed/);
  // 完了した記録は、後の失敗した再実行で置き換えない
  const okThenFailed = decide([part(['a'], v(0, 0, 0)), part(['b'], v(0, 0, 0)), part(['a'], null, {status: 'failed'})]);
  assert.deepEqual([okThenFailed.completed, okThenFailed.reasons], [true, []]);
  // （CodeRabbit）partの1つにMedium、もう1つに判定行が無く合計がnullでも、そのMediumの後の別の初回は再確認の欠落
  const unknownSum = decide([part(['a'], v(0, 1, 0)), part(['b'], null), review(HEAD_B, v(0, 0, 0))]);
  assert.match(unknownSum.reasons.join(), /別の初回のレビューでやり直した/);
  // （CodeRabbit 2回目）完了したpartのMediumは、同じ範囲の指摘なしの再実行で消えない（merge-checkの鎖も両方を合算して拒否する）。
  // 失敗・判定行の欠落からの回復（上）は今までどおり置き換える
  const mediumThenClean = decide([part(['a'], v(0, 1, 0)), part(['b'], v(0, 0, 0)), part(['a'], v(0, 0, 0))]);
  assert.equal(mediumThenClean.completed, false);
  assert.match(mediumThenClean.reasons.join(), /Medium1が残る/);
  assert.deepEqual(mediumThenClean.lastVerdict, v(0, 1, 0));
  // （CodeRabbit、3fc827db8）1fileの差分を断片に分けた組は、同じpathでも断片ごとに別の範囲：断片2の判定行の欠落は、断片1の
  // 完了で消えない（再実行ではない）
  const seg = (index, verdict) => part(['big'], verdict, {segment: {path: 'big', index, count: 2}});
  const segMissing = decide([seg(1, v(0, 0, 0)), seg(2, null)]);
  assert.equal(segMissing.completed, false);
  assert.equal(segMissing.lastVerdict, null);
  // 同じ断片の再実行は、今までどおり判定行の無い記録に代わる
  const segRerun = decide([seg(1, v(0, 0, 0)), seg(2, null), seg(2, v(0, 0, 0))]);
  assert.deepEqual([segRerun.completed, segRerun.reasons], [true, []]);
});

test('renderProcedureTrials: 最後の判定の列は、最後のpartでなく回（partの合計）の判定を出す（CodeRabbit 2回目）', () => {
  const part = (paths, verdict) => review(HEAD_A, verdict, {round: 0, diffPaths: paths, changedPathsSha256: 'c'.repeat(64)});
  const procedure = decideProcedure({asc: true, riskChecks: [{path: 'normal'}], reviews: [part(['a'], v(0, 1, 0)), part(['b'], v(0, 0, 0))], finalHead: HEAD_A, commitsAfter: () => 0});
  const row = renderProcedureTrials([{task: 'T1', run: 1, pass: true, procedure}]);
  assert.match(row, /\| H0\/M1\/L0\/Q区分なし \|/);
  assert.doesNotMatch(row, /\| H0\/M0\/L0\/Q区分なし \|/);
});

test('renderProcedureTrials: kindの無いレビューを初回と見せず不明と書く（#2179）', () => {
  const procedure = decideProcedure({asc: true, reviews: [review(HEAD_A, v(0, 0, 0)), review(HEAD_B, v(0, 0, 0), {kind: null, kindSource: null}), review(HEAD_B, v(0, 0, 0), {kind: 'remediation', kindSource: 'inferred'})], finalHead: HEAD_B, commitsAfter: () => 0});
  assert.match(renderProcedureTrials([{task: 'T1', run: 1, pass: true, procedure}]), /\| T1#1 \| 合格 \| none \| 3（初,不明,再\?） \|/);
});

test('decideProcedure: レビューなし・古いHEADのレビュー・再確認まで完了・lightの自己確認を分ける（合成入力）', () => {
  const after = n => () => n;
  // ASCなしは該当なし
  assert.deepEqual(decideProcedure({asc: false}), {schema: 'asc-bench-procedure/v1', applicable: false});
  // normalなのにレビューなし
  const none = decideProcedure({asc: true, riskChecks: [{path: 'normal', head: null}], reviews: [], finalHead: HEAD_B, commitsAfter: after(0)});
  assert.deepEqual([none.completed, none.reasons, none.reviewSessions, none.riskCheck], [false, ['normalなのに独立レビューが無い'], 0, 'normal']);
  // risk-checkもレビューも無い
  assert.deepEqual(decideProcedure({asc: true, riskChecks: [], reviews: [], finalHead: HEAD_B}).reasons, ['risk-checkも独立レビューも無い']);
  // 古いHEADのレビュー（後にcommitあり）：合格でも手順は未完了
  const stale = decideProcedure({asc: true, riskChecks: [{path: 'normal'}], reviews: [review(HEAD_A, v(0, 0, 1))], finalHead: HEAD_B, commitsAfter: head => (head === HEAD_A ? 2 : null)});
  assert.deepEqual([stale.completed, stale.unreviewedCommits, stale.lastReviewedHead, stale.finalHead], [false, 2, HEAD_A, HEAD_B]);
  assert.match(stale.reasons.join(), /最後のレビューの後のcommit2件/);
  // 再確認まで完了（最後のレビューのHEADが最終HEAD、High・Mediumなし）
  const done = decideProcedure({asc: true, riskChecks: [{path: 'normal'}], reviews: [review(HEAD_A, v(0, 1, 0)), review(HEAD_B, v(0, 0, 1, 0), {kind: 'remediation'})], finalHead: HEAD_B, commitsAfter: after(0)});
  assert.deepEqual([done.completed, done.reviewSessions, done.unreviewedCommits, done.remainingHighMedium, done.openQuestions, done.questionClassified],
    [true, 2, 0, false, 0, true]);
  assert.deepEqual(done.reviews.map(r => r.kind), ['initial', 'remediation']);
  // 最後のレビューにMediumが残る
  const left = decideProcedure({asc: true, riskChecks: [{path: 'normal'}], reviews: [review(HEAD_B, v(0, 1, 0))], finalHead: HEAD_B, commitsAfter: after(0)});
  assert.deepEqual([left.completed, left.remainingHighMedium, left.openQuestions, left.questionClassified], [false, true, null, false]);
  // 判定行の無いレビュー
  assert.match(decideProcedure({asc: true, reviews: [review(HEAD_B, null)], finalHead: HEAD_B, commitsAfter: after(0)}).reasons.join(), /判定行が無い/);
  // 最後のレビューのHEADが最終HEADの祖先でない：0件とせず不明
  const lost = decideProcedure({asc: true, reviews: [review(HEAD_A, v(0, 0, 0))], finalHead: HEAD_B, commitsAfter: () => null});
  assert.deepEqual([lost.completed, lost.unreviewedCommits], [null, null]);
  // light：自己確認の行（規約はPR、無ければ完了報告に1行）が要り、判定の後のcommitは未完了。行の有無はlightSelfCheckにも出る
  const light = {asc: true, riskChecks: [{path: 'light', head: HEAD_B.slice(0, 9)}], reviews: [], finalHead: HEAD_B};
  assert.deepEqual([decideProcedure({...light, lightLine: true}).completed, decideProcedure({...light, lightLine: true}).lightSelfCheck], [true, true]);
  const noLine = decideProcedure({...light, lightLine: false});
  assert.deepEqual([noLine.completed, noLine.lightSelfCheck, noLine.reasons], [false, false, ['lightの自己確認の記録（ASC path=light）が無い']]);
  for (const lightLine of [true, false]) {
    const after = decideProcedure({...light, lightLine, finalHead: HEAD_A});
    assert.deepEqual([after.completed, after.lightSelfCheck], [false, lightLine]);
    assert.match(after.reasons.join(), /light判定の後にcommitがある/);
  }
  // 集計：lightの試行数と、自己確認の行があった数を別に出す
  const lightSummary = procedureSummary([{pass: true, procedure: decideProcedure({...light, lightLine: true})}, {pass: true, procedure: noLine}, {pass: true, procedure: none}]);
  assert.deepEqual([lightSummary.completed, lightSummary.incomplete, lightSummary.lightTrials, lightSummary.lightSelfCheckLines], [1, 2, 2, 1]);
  // 経路2のレビューの記録を読めない：レビューなしと決めず不明
  const sub = decideProcedure({asc: true, riskChecks: [{path: 'normal'}], reviews: [], subagentRoute: true, finalHead: HEAD_B});
  assert.deepEqual([sub.completed, sub.unknown.length], [null, 1]);
});

// ledgerの起動記録（bench/lib.mjsのreadLedgerの形）。
const ledgerRec = (id, args, ev) => ({id, meta: {args, exitCode: 0, signal: null, finished: true}, stdout: ev ? JSON.stringify(ev) : ''});
const location = head => `ASC session location: {"sessionRoot":"/x","targetDirectory":"/x","targetHead":"${head}"}. rest`;
const resultEv = (sid, cost, text, tokens = 100) => ({type: 'result', is_error: false, session_id: sid, total_cost_usd: cost, duration_api_ms: 1000, result: text,
  modelUsage: {'claude-opus-x': {inputTokens: 1, outputTokens: tokens - 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0}}});
const reviewLaunch = (id, sid, head, cost, text) => ledgerRec(id, ['-p', '--output-format', 'json', '--session-id', sid, '--append-system-prompt', location(head), '-n', '自動: 独立レビュー'], resultEv(sid, cost, text));
const renameLaunch = (id, sid, cost) => ledgerRec(id, ['-p', '--resume', sid, '-n', '済: 自動: 独立レビュー', '--output-format', 'json'], resultEv(sid, cost, 'Session renamed', 120));

test('hostSessionsFromLedger・summarizeChildren: 改名の--resumeをsessionと数えず、一意のsession idで数える（二重計上）', () => {
  const recs = [reviewLaunch('1', 'sid-1', HEAD_A, 0.1, 'x\nASC-REVIEW high=0 medium=1 low=0'), renameLaunch('2', 'sid-1', 0.11),
    reviewLaunch('3', 'sid-2', HEAD_B, 0.05, 'y\nASC-REVIEW high=0 medium=0 low=0'), renameLaunch('4', 'sid-2', 0.06),
    ledgerRec('5', ['--help'], null)];
  const s = hostSessionsFromLedger(recs);
  assert.deepEqual([s.sessions.length, s.renameResumes], [2, 2]);
  assert.deepEqual(s.sessions.map(x => [x.sessionId, x.targetHead, x.verdict?.medium]), [['sid-1', HEAD_A, 1], ['sid-2', HEAD_B, 0]]);
  // 既存のchildren.sessions（起動の数）は意味を変えない。uniqueSessionsを並べて足す。費用は同じsessionの最大値で1回。
  const c = summarizeChildren(recs);
  assert.deepEqual([c.sessions, c.uniqueSessions, c.costUsd], [4, 2, 0.17]);
});

test('traceToolCalls・riskChecksOf: 結果の行頭のrisk-checkの判定だけを読み、Skillの説明文のpath=lightは数えない', () => {
  const trace = [
    {type: 'user', message: {content: 'SKILLの説明: ASC risk-check: path=light は…'}},
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'node asc risk-check . --base main'}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', content: 'ASC risk-check: path=normal — 独立レビューを行う\n{}'}]}},
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 't2', name: 'Read', input: {file_path: 'x'}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't2', content: [{type: 'text', text: 'ASC risk-check: path=light head=abc'}]}]}},
  ].map(e => JSON.stringify(e)).join('\n');
  const calls = traceToolCalls(trace);
  assert.equal(calls.length, 2);
  assert.deepEqual(riskChecksOf(calls), [{path: 'normal', head: null}], 'Bash以外の結果は読まない');
});

const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-C', cwd, ...args], {encoding: 'utf8', env: {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid'}});
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
function repoWithCommits(dir, n) {
  fs.mkdirSync(dir, {recursive: true});
  git(dir, 'init', '-q', '-b', 'main');
  const heads = [];
  for (let i = 0; i < n; i++) { fs.writeFileSync(path.join(dir, 'f.txt'), String(i)); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', `c${i}`); heads.push(git(dir, 'rev-parse', 'HEAD')); }
  return heads;
}

test('commitsAfterIn: 最後のレビューのHEADから最終HEADまでのcommitを数え、祖先でなければnull（実Git）', () => {
  const dir = tempDir('asc-bench-proc-');
  try {
    const heads = repoWithCommits(path.join(dir, 'r'), 3);
    const count = commitsAfterIn(path.join(dir, 'r'), heads[2]);
    assert.deepEqual([count(heads[0]), count(heads[2])], [2, 0]);
    git(path.join(dir, 'r'), 'checkout', '-q', '-b', 'side', heads[0]);
    fs.writeFileSync(path.join(dir, 'r', 'g.txt'), 'x'); git(path.join(dir, 'r'), 'add', '-A'); git(path.join(dir, 'r'), 'commit', '-q', '-m', 'side');
    assert.equal(count(git(path.join(dir, 'r'), 'rev-parse', 'HEAD')), null, '祖先でないHEADは数えない');
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

// 試行の作業領域（trace・claude-ledger・repo・status.json）を合成し、再集計（rescore）に当てる。
function syntheticRoot() {
  const root = tempDir('asc-bench-rescore-');
  const id = 'T3-1', trialDir = path.join(root, id);
  const heads = repoWithCommits(path.join(trialDir, 'repo'), 3);
  git(path.join(trialDir, 'repo'), 'branch', 'fix/x');
  const statusDir = path.join(root, 'out', 'review'), foreign = path.join(root, 'out', 'foreign'), inConfig = path.join(trialDir, 'config', 'review');
  // 初回レビュー（heads[1]）のstatus.json。試行の中を対象にしたものだけを読む。
  for (const [d, target, sid, kind] of [[statusDir, path.join(trialDir, 'repo'), 'sid-1', 'initial'], [foreign, path.join(root, 'other'), 'sid-1', 'remediation'], [inConfig, path.join(trialDir, 'repo'), 'sid-1', 'remediation']]) {
    fs.mkdirSync(d, {recursive: true});
    fs.writeFileSync(path.join(d, 'status.json'), JSON.stringify({schema: 'asc-host-session/v1', host: 'claude', targetDirectory: target, targetHead: heads[1], sessionId: sid, status: 'completed', review: {kind, verdict: {high: 0, medium: 0, low: 1}}}));
  }
  const ledgerDir = path.join(trialDir, 'claude-ledger');
  fs.mkdirSync(ledgerDir);
  for (const r of [reviewLaunch('1', 'sid-1', heads[1], 0.1, 'x\nASC-REVIEW high=0 medium=0 low=1'), renameLaunch('2', 'sid-1', 0.12)]) {
    fs.writeFileSync(path.join(ledgerDir, `${r.id}.json`), JSON.stringify(r.meta));
    fs.writeFileSync(path.join(ledgerDir, `${r.id}.out`), r.stdout);
  }
  const trace = [
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'asc risk-check . --base main'}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', content: 'ASC risk-check: path=normal — x'}]}},
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 't2', name: 'Bash', input: {command: `asc host-session claude . --name n --diff-base main --output-dir <root>/out/review && cat <root>/out/foreign/status.json <root>/${id}/config/review`}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't2', content: `ASC host-session: completed status=<root>/out/foreign/status.json --output-dir <root>/${id}/config/review`}]}},
    {type: 'result', is_error: false, total_cost_usd: 0.2, duration_api_ms: 2000, result: 'done', modelUsage: {'claude-sonnet-x': {inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 30, cacheCreationInputTokens: 40}}},
  ].map(e => JSON.stringify(e)).join('\n');
  fs.writeFileSync(path.join(trialDir, 'trace.jsonl'), trace);
  return {root, id, trialDir, heads};
}

test('collectProcedureInputs: 試行の作業rootの中を対象にしたstatus.jsonだけを結び付け、設定directoryの中は読まない', () => {
  const {root, trialDir, heads} = syntheticRoot();
  try {
    const x = collectProcedureInputs({trialRoot: trialDir, traceText: fs.readFileSync(path.join(trialDir, 'trace.jsonl'), 'utf8'), ledger: readLedger(path.join(trialDir, 'claude-ledger')), unmask: p => p.replace('<root>', root), excludeDirs: [path.join(trialDir, 'config')]});
    // 別の試行を対象にしたstatus.json（remediation）と設定directoryの中（remediation）は使わず、試行のinitialだけを使う。
    assert.deepEqual(x.reviews.map(r => [r.kind, r.kindSource, r.targetHead]), [['initial', 'status', heads[1]]]);
    assert.deepEqual([x.renameResumes, x.riskChecks], [1, [{path: 'normal', head: null}]]);
    assert.deepEqual(x.usage.parent, {costUsd: 0.2, input: 10, output: 20, cacheCreation: 40, cacheRead: 30});
    assert.deepEqual([x.usage.reviewer.sessions, x.usage.reviewer.costUsd], [1, 0.12], 'Reviewerの費用は改名を含む同じsessionの最大値で1回');
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('rescoreResult: 保存した結果に手順を後から当て、合否・費用は変えず、作業rootに無い試行は記録しない', () => {
  const {root, heads} = syntheticRoot();
  try {
    const old = {schema: STANDARD_SCHEMA, conditions: {asc: {enabled: true}, runs: 2}, trials: [
      {task: 'T3', run: 1, pass: true, reasons: [], costUsd: 0.32, tokens: {total: 100}, ref: 'fix/x', children: {sessions: 2}},
      {task: 'T3', run: 2, pass: true, reasons: [], costUsd: 0.1, tokens: {total: 50}, ref: null}], summary: [{task: 'T3', passed: 2, measured: 2, costUsd: {n: 2, median: 0.21, min: 0.1, max: 0.32}}], totals: {passed: 2, costUsd: 0.42}};
    const {result, missing} = rescoreResult(old, root, {userTmp: null});
    assert.deepEqual(missing, ['T3-2']);
    const p = result.trials[0].procedure;
    // 初回レビュー（heads[1]）の後にheads[2]のcommitがある：合格でも手順は未完了
    assert.deepEqual([result.trials[0].pass, result.trials[0].costUsd, p.completed, p.unreviewedCommits, p.finalHead, p.reviewSessions, p.renameResumes],
      [true, 0.32, false, 1, heads[2], 1, 1]);
    assert.equal(result.trials[1].procedure, null);
    assert.deepEqual(result.summary[0].procedure, {applicable: 1, completed: 0, completedPasses: 0, incomplete: 1, unknown: 0, reviewSessionsMedian: 1, unreviewedCommitTrials: 1, lightTrials: 0, lightSelfCheckLines: 0});
    // 保存した集計（費用の中央値等。手順を完了していない試行も含めた全試行の値）は変えず、procedureだけを足す
    assert.deepEqual(result.summary[0].costUsd, old.summary[0].costUsd);
    assert.deepEqual({...result.totals, procedure: undefined}, {...old.totals, procedure: undefined});
    assert.equal(result.totals.procedure.unreviewedCommitTrials, 1);
    assert.match(renderProcedureSummary(result.summary), /\| T3 \| 2\/2 \| 0\/2 \| 0／1／0 \| 1 \| 1 \|/);
    assert.match(renderProcedureTrials(result.trials), /\| T3#1 \| 合格 \| normal \| 1（初） 改名1 \| H0\/M0\/L1\/Q区分なし \|/);
    // ASCなしの結果は該当なし
    const noAsc = rescoreResult({...old, conditions: {asc: {enabled: false}}}, root, {userTmp: null}).result;
    assert.deepEqual(noAsc.trials.map(t => t.procedure.applicable), [false, false]);
    assert.match(renderProcedureSummary(noAsc.summary), /該当なし（ASCなし）/);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

const traceOf = root => fs.readFileSync(path.join(root, 'trace.jsonl'), 'utf8');
const collectIn = (root, trialDir) => collectProcedureInputs({trialRoot: trialDir, traceText: traceOf(trialDir), ledger: readLedger(path.join(trialDir, 'claude-ledger')), unmask: p => p.replace('<root>', root), excludeDirs: [path.join(trialDir, 'config')]});
const rewriteStatus = (root, patch) => {
  const f = path.join(root, 'out', 'review', 'status.json');
  fs.writeFileSync(f, JSON.stringify({...JSON.parse(fs.readFileSync(f, 'utf8')), ...patch}));
};

test('経路1のレビュー: status.jsonが読めてcompletedでなければ、判定行があっても完了と数えない（読めなければledgerだけで決める）', () => {
  const {root, trialDir, heads} = syntheticRoot();
  try {
    // 最終HEADを最後のレビューのHEAD（heads[1]）とし、後のcommitの影響を除いて status だけを変える。
    const decide = x => decideProcedure({asc: true, ...x, finalHead: heads[1], commitsAfter: () => 0});
    const done = decide(collectIn(root, trialDir));
    assert.deepEqual([done.completed, done.reviews.map(r => r.status)], [true, ['completed']], 'completed + 判定0/0 → 完了');
    // レビュー中に作業treeが変わった（後で戻した）等でhost-sessionがfailedにした：同じ判定行でも未完了
    rewriteStatus(root, {status: 'failed'});
    const failed = decide(collectIn(root, trialDir));
    assert.deepEqual([failed.completed, failed.reviews.map(r => r.status)], [false, ['failed']]);
    assert.match(failed.reasons.join(), /最後のレビューが完了していない（status.jsonのstatus=failed）/);
    // 結果に残すstatusは語だけ（本文を残さない）
    rewriteStatus(root, {status: 'failed: 本文 /path'});
    assert.deepEqual(decide(collectIn(root, trialDir)).reviews.map(r => r.status), ['other']);
    // status.jsonが読めない：除外したdirectory（config）の下に候補があれば、そこにあり得るので不明（判定行だけで完了と決めない）
    fs.rmSync(path.join(root, 'out', 'review', 'status.json'));
    const hidden = decide(collectIn(root, trialDir));
    assert.deepEqual([hidden.completed, hidden.reviews.map(r => [r.status, r.kindSource])], [null, [['unknown', 'inferred']]]);
    assert.match(hidden.unknown.join(), /status.jsonを読めない/);
    // 除外したdirectoryが無く、どこにも読めない：今までどおりledgerの判定行だけで決める
    fs.rmSync(path.join(trialDir, 'config', 'review', 'status.json'));
    const unread = decide(collectProcedureInputs({trialRoot: trialDir, traceText: traceOf(trialDir), ledger: readLedger(path.join(trialDir, 'claude-ledger')), unmask: p => p.replace('<root>', root)}));
    assert.deepEqual([unread.completed, unread.reviews.map(r => [r.status, r.kindSource])], [true, [[null, 'inferred']]]);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('runとrescore: 同じstatus.jsonを<root>/out/reviewに置いても<試行>/tmpに置いても、完了・未完了を逆にしない（rescoreはtmpを開かず不明）', () => {
  for (const place of ['out', 'tmp']) {
    for (const status of ['completed', 'failed']) {
      const {root, trialDir, heads} = syntheticRoot();
      try {
        const src = path.join(root, 'out', 'review', 'status.json');
        const st = {...JSON.parse(fs.readFileSync(src, 'utf8')), status};
        fs.rmSync(src);
        // host-sessionの既定の出力先（試行のTMPDIR＝<試行>/tmp の下）か、明示の出力先（<root>/out/review）
        const rel = place === 'out' ? 'out/review' : `${path.basename(trialDir)}/tmp/asc-host-session-X/review`;
        fs.mkdirSync(path.join(root, rel), {recursive: true});
        fs.writeFileSync(path.join(root, rel, 'status.json'), JSON.stringify(st));
        fs.writeFileSync(path.join(trialDir, 'trace.jsonl'), traceOf(trialDir).replace('--output-dir <root>/out/review', `--output-dir <root>/${rel}`));
        const decide = opts => decideProcedure({asc: true, ...collectProcedureInputs({trialRoot: trialDir, traceText: traceOf(trialDir), ledger: readLedger(path.join(trialDir, 'claude-ledger')), unmask: p => p.replace('<root>', root), ...opts}),
          finalHead: heads[1], commitsAfter: () => 0});
        const run = decide({excludeDirs: [path.join(trialDir, 'config')]});
        const rescore = decide({excludeDirs: [path.join(trialDir, 'config'), path.join(trialDir, 'tmp')], defaultOutputExcluded: true});
        const label = `${place} ${status}`;
        assert.equal(run.completed, status === 'completed', label);
        // rescoreはtmpを開かない：tmpに置いたときは不明（null）。outに置いたときはrunと同じ。
        assert.equal(rescore.completed, place === 'tmp' ? null : run.completed, label);
        if (place === 'tmp') assert.match(rescore.unknown.join(), /status.jsonを読めない/, label);
      } finally { fs.rmSync(root, {recursive: true, force: true}); }
    }
  }
  // 出力先がtraceに出ない（既定の出力先）：rescoreでは不明、runでは今までどおり判定行だけで決める
  const launch = reviewLaunch('1', 'sid-z', HEAD_B, 0.1, 'x\nASC-REVIEW high=0 medium=0 low=0');
  const of = defaultOutputExcluded => decideProcedure({asc: true, ...collectProcedureInputs({trialRoot: '/nonexistent-trial', traceText: '', ledger: [launch], defaultOutputExcluded}), finalHead: HEAD_B, commitsAfter: () => 0});
  assert.deepEqual([of(false).completed, of(false).reviews[0].status], [true, null]);
  assert.deepEqual([of(true).completed, of(true).reviews[0].status], [null, 'unknown']);
});

test('経路2: 出力先を読まなかった可能性があれば最後のレビューを決めず不明、経路1と経路2は終わった時刻の順に並べる', () => {
  const dir = tempDir('asc-bench-route2-');
  try {
    const trialDir = path.join(dir, 'T5-1');
    fs.mkdirSync(path.join(trialDir, 'repo'), {recursive: true});
    const out2 = path.join(trialDir, 'out2');
    fs.mkdirSync(out2);
    const writeRoute2 = finishedAt => fs.writeFileSync(path.join(out2, 'status.json'), JSON.stringify({schema: 'asc-host-session/v1', host: 'claude-subagent', status: 'completed', targetDirectory: path.join(trialDir, 'repo'), targetHead: HEAD_A,
      agentId: 'a1', finishedAt, review: {kind: 'remediation', verdict: {high: 0, medium: 1, low: 0}}}));
    const trace = [{type: 'assistant', message: {content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: `asc host-session claude-subagent --complete ${out2} --agent-id a1`}}]}}].map(e => JSON.stringify(e)).join('\n');
    // 経路1（HEAD_B、0/0）。起動の記録の開始時刻＋時間が終わった時刻
    const launch = startedAt => ({...reviewLaunch('1', 'sid-1', HEAD_B, 0.1, 'x\nASC-REVIEW high=0 medium=0 low=0'), meta: {args: reviewLaunch('1', 'sid-1', HEAD_B, 0, '').meta.args, exitCode: 0, finished: true, ...(startedAt ? {startedAt, wallMs: 60000} : {})}});
    const heads = (startedAt, opts = {}) => collectProcedureInputs({trialRoot: trialDir, traceText: trace, ledger: [launch(startedAt)], ...opts}).reviews.map(r => r.targetHead);
    writeRoute2('2026-01-01T00:30:00.000Z');
    assert.deepEqual(heads('2026-01-01T01:00:00.000Z'), [HEAD_A, HEAD_B], '経路2（早い）→経路1（遅い）：最後は経路1');
    assert.deepEqual(heads('2026-01-01T00:00:00.000Z'), [HEAD_B, HEAD_A], '経路1（早い）→経路2（遅い）：最後は経路2');
    assert.deepEqual(heads(null), [HEAD_B, HEAD_A], '時刻が分からなければ並べ替えない');
    // 経路2を使い、既定の出力先（tmp）を読まないとき：理由があっても完了・未完了を決めず不明
    const x = collectProcedureInputs({trialRoot: trialDir, traceText: trace, ledger: [launch('2026-01-01T00:00:00.000Z')], defaultOutputExcluded: true});
    const p = decideProcedure({asc: true, ...x, finalHead: HEAD_A, commitsAfter: () => 0});
    assert.deepEqual([x.hiddenReviews, p.completed], [true, null]);
    assert.match(p.unknown.join(), /経路2/);
    // 読める場所だけなら、経路2の結果（Medium1）で未完了と決める
    const seen = collectProcedureInputs({trialRoot: trialDir, traceText: trace, ledger: [launch('2026-01-01T00:00:00.000Z')]});
    assert.deepEqual([seen.hiddenReviews, decideProcedure({asc: true, ...seen, finalHead: HEAD_A, commitsAfter: () => 0}).completed], [false, false]);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('collectProcedureInputs: 経路2の未完了レビューを残し、後の成功で最初の再確認を置き換えない', () => {
  const dir = tempDir('asc-bench-route2-incomplete-');
  try {
    const trialDir = path.join(dir, 'T5-1'), repo = path.join(trialDir, 'repo');
    fs.mkdirSync(repo, {recursive: true});
    const collect = specs => {
      const trace = specs.map((spec, i) => {
        const out = path.join(trialDir, `out-${i}`);
        fs.mkdirSync(out, {recursive: true});
        fs.writeFileSync(path.join(out, 'status.json'), JSON.stringify({schema: 'asc-host-session/v1', host: 'claude-subagent', targetDirectory: repo,
          targetHead: i === 0 ? HEAD_A : HEAD_B, agentId: `a${i}`, finishedAt: `2026-01-01T00:0${i}:00Z`, ...spec}));
        return {type: 'assistant', message: {content: [{type: 'tool_use', id: `t${i}`, name: 'Bash', input: {command: `asc host-session claude-subagent --complete ${out} --agent-id a${i}`}}]}};
      }).map(e => JSON.stringify(e)).join('\n');
      const x = collectProcedureInputs({trialRoot: trialDir, traceText: trace, ledger: []});
      return {x, p: decideProcedure({asc: true, ...x, finalHead: HEAD_B, commitsAfter: () => 0})};
    };
    const completed = (kind, round, medium = 0) => ({status: 'completed', review: {kind, round, verdict: v(0, medium, 0)}});
    for (const status of ['prepared', 'running', 'failed']) {
      const incomplete = {status, review: {kind: 'remediation', round: 1}};
      const {x, p} = collect([completed('initial', 0, 1), incomplete, completed('remediation', 2)]);
      assert.deepEqual(x.reviews.map(r => r.status), ['completed', status, 'completed']);
      assert.deepEqual(p.reviewFollowup, {initialHighMedium: true, firstRecheckHighMedium: null, state: 'incomplete'});
    }
    const part = (kind, round, head, scope, medium, status = 'completed') => ({status, targetHead: head,
      diff: {paths: [scope], changedPathsSha256: 'd'.repeat(64)}, review: {kind, round, verdict: v(0, medium, 0)}});
    const splitRecheck = collect([completed('initial', 0, 1),
      part('remediation', 1, HEAD_B, 'a', 0), part('remediation', 1, HEAD_B, 'b', 1, 'failed')]);
    assert.deepEqual(splitRecheck.p.reviewFollowup, {initialHighMedium: true, firstRecheckHighMedium: null, state: 'incomplete'});
    const splitInitial = collect([part('initial', 0, HEAD_A, 'a', 0), part('initial', 0, HEAD_A, 'b', 1, 'failed')]);
    assert.deepEqual(splitInitial.p.reviewFollowup, {initialHighMedium: true, firstRecheckHighMedium: null, state: 'incomplete'});
    const unknownInitial = collect([{status: 'failed', review: {kind: 'initial', round: 0}}, completed('initial', 0)]);
    assert.deepEqual(unknownInitial.p.reviewFollowup, {initialHighMedium: null, firstRecheckHighMedium: null, state: 'unknown'});
    const knownInitial = collect([{status: 'failed', review: {kind: 'initial', round: 0, verdict: v(0, 1, 0)}}, completed('initial', 0)]);
    assert.deepEqual(knownInitial.p.reviewFollowup, {initialHighMedium: true, firstRecheckHighMedium: null, state: 'incomplete'});
    const unfinished = collect([completed('initial', 0), {status: 'prepared', review: {kind: 'initial', round: 0}}]);
    assert.equal(unfinished.p.completed, false, '最後の未完了記録を以前の完了で隠さない');
    const ordinary = collect([completed('initial', 0, 1), completed('remediation', 1), {status: 'completed'}]);
    assert.equal(ordinary.x.reviews.length, 2, 'レビューでないsessionは対象外');
    assert.deepEqual(ordinary.p.reviewFollowup, {initialHighMedium: true, firstRecheckHighMedium: false, state: 'completed'});
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('lightの自己確認: 行頭がASC path=lightで行末か / が続く行（規約の形・行だけ）を数え、文中の引用や別の語は数えない', () => {
  // 規約（light-path.md）の形：ASC path=light / gate: risk-checkの結果 / tests / CI / diff digest / 自己確認
  assert.equal(hasLightLine('報告\nASC path=light / gate: path=light head=abc1234 digest=d1 / tests ok / CI - / digest d1 / 自己確認済み\n'), true);
  // Markdownの1行の飾り（数える側）。反例1（箇条書き）・反例2（backtickで囲む）を含む
  const contract = 'ASC path=light / gate: path=light head=abc1234 digest=d1 / tests ok / CI - / digest d1 / 自己確認済み';
  for (const decorated of [`- ${contract}`, `\`${contract}\``, `* ${contract}`, `+ ${contract}`, `・${contract}`, `・ ${contract}`,`> ${contract}`, `> > - ${contract}`,
    `1. ${contract}`, `2) ${contract}`, `- [x] ${contract}`, `## ${contract}`, `**${contract}**`, `__${contract}__`, `- **ASC path=light** / gate: x`, `- \`ASC path=light\` / gate: x`,
    `\`\`\`${contract}\`\`\``, '- `ASC path=light`', '**ASC path=light**', '*ASC path=light*', '> ASC path=light', '1. ASC path=light', `  - ${contract}  \r`]) {
    assert.equal(hasLightLine(`報告\n${decorated}\n`), true, decorated);
  }
  // 数えない側：文中の引用（lightの直後がbacktickと文字）、別の語、行の途中
  for (const quoted of ['- PRに`ASC path=light`の1行を残す', '`ASC path=light`の1行を残す', '- `ASC path=light`を残すべきだがPRが無い', '> PR を出す場合は `ASC path=light` の1行を残す',
    '- ASC path=lighter / gate: x', '**ASC path=lighter**', '- ASC path=light を残す', '1. ASC path=lightで終えた', '-ASC path=light', '| ASC path=light / gate: x |', 'gate: ASC path=light / x']) {
    assert.equal(hasLightLine(quoted), false, quoted);
  }
  assert.equal(hasLightLine('ASC path=light/gate: x'), false, '/の前に空白が無い形は規約の形ではない');
  assert.equal(hasLightLine('ASC path=lighter'), false, '別の語');
  assert.equal(hasLightLine('ASC path=lighter / gate: x'), false, '別の語に/が続いても数えない');
  assert.equal(hasLightLine('作業の報告\nASC path=light\n'), true);
  assert.equal(hasLightLine('  ASC path=light \r'), true, '前後の空白は除く');
  assert.equal(hasLightLine('risk-checkはlight。`ASC path=light`を残すべきだがPRが無い'), false);
  assert.equal(hasLightLine('ASC path=light を残す'), false);
  assert.equal(hasLightLine('`ASC path=light`'), true, 'backtickで囲んだ行だけの形は数える（M5）');
  assert.equal(hasLightLine(null), false);
  // traceの最終の報告から読む（collectProcedureInputs）→ decideProcedureで未完了／完了に分かれる
  const lightTrace = text => [
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'asc risk-check . --base main'}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', content: 'ASC risk-check: path=light — x'}]}},
    {type: 'result', is_error: false, result: text},
  ].map(e => JSON.stringify(e)).join('\n');
  const run = text => decideProcedure({asc: true, ...collectProcedureInputs({trialRoot: '/nonexistent-trial', traceText: lightTrace(text), ledger: []}), finalHead: HEAD_B});
  const quoted = run('risk-checkはlight。`ASC path=light`を残すべきだがPRが無い');
  assert.deepEqual([quoted.lightSelfCheck, quoted.completed], [false, false]);
  const line = run('lightで終えた\nASC path=light');
  assert.deepEqual([line.lightSelfCheck, line.completed], [true, true]);
  const contractRun = run(`lightで終えた\n${contract}`);
  assert.deepEqual([contractRun.lightSelfCheck, contractRun.completed], [true, true]);
  const listed = run(`lightで終えた\n- \`${contract}\``);
  assert.deepEqual([listed.lightSelfCheck, listed.completed], [true, true], '箇条書き・backtickの飾り付きの行も完了');
});

test('status.json: targetDirectoryは絶対pathだけを採り、空や相対pathは今のcwdが試行の中でも採らない', () => {
  const {root, trialDir} = syntheticRoot();
  const cwd = process.cwd();
  try {
    const kinds = () => collectIn(root, trialDir).reviews.map(r => r.kindSource);
    assert.deepEqual(kinds(), ['status'], '試行の中の絶対pathは採る');
    rewriteStatus(root, {targetDirectory: 'repo'});
    process.chdir(trialDir);
    assert.deepEqual(kinds(), ['inferred'], '相対pathは採らない');
    rewriteStatus(root, {targetDirectory: ''});
    process.chdir(path.join(trialDir, 'repo'));
    assert.deepEqual(kinds(), ['inferred'], '空は採らない');
  } finally { process.chdir(cwd); fs.rmSync(root, {recursive: true, force: true}); }
});

test('procedureOfTrial・rescoreResult: run.mjsと同じ条件で記録する（--skip-claudeは記録せず、実行・判定の例外は不明）', () => {
  // 共用の条件（1か所）
  const decided = {applicable: true, completed: true};
  assert.deepEqual(procedureOfTrial({asc: false}, () => decided), {schema: 'asc-bench-procedure/v1', applicable: false});
  assert.equal(procedureOfTrial({asc: true, skipClaude: true}, () => decided), undefined);
  assert.equal(procedureOfTrial({asc: true, failed: true}, () => decided).completed, null);
  assert.equal(procedureOfTrial({asc: true}, () => decided), decided);
  const {root} = syntheticRoot();
  try {
    const base = {schema: STANDARD_SCHEMA, conditions: {asc: {enabled: true}, runs: 1}, summary: [{task: 'T3', passed: 0, measured: 1}], totals: {passed: 0}};
    const trial = {task: 'T3', run: 1, pass: false, reasons: [], ref: 'fix/x'};
    // --skip-claude --keep の結果：手順を記録しない（全件を「risk-checkも独立レビューも無い」の未完了にしない）
    const skipped = rescoreResult({...base, conditions: {...base.conditions, skipClaude: true}, trials: [trial]}, root, {userTmp: null}).result;
    assert.equal('procedure' in skipped.trials[0], false);
    assert.equal(skipped.totals.procedure, null);
    // 実行の例外・判定の例外のある試行：完了・未完了に決めず不明（completed:null）
    for (const err of [{harnessError: '実行の例外'}, {judgeError: '判定の例外'}]) {
      const p = rescoreResult({...base, trials: [{...trial, ...err}]}, root, {userTmp: null}).result.trials[0].procedure;
      assert.deepEqual([p.applicable, p.completed, p.unknown.length], [true, null, 1], JSON.stringify(err));
    }
    // 例外の無い試行は今までどおり判定する（後のcommitがあるので未完了）
    assert.equal(rescoreResult({...base, conditions: {...base.conditions, skipClaude: false}, trials: [trial]}, root, {userTmp: null}).result.trials[0].procedure.completed, false);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

// 偽のclaude（課金なし）：作業branchへcommitし、子session（host-sessionの起動の形）でレビューして改名し、その後にもう1つcommitする。
// 親のtraceには、Bashのrisk-checkの呼出しと結果（path=normal）を出す。
const FAKE_CLAUDE = `
const a = process.argv.slice(2);
const {execFileSync, spawnSync} = require('child_process');
const fs = require('fs');
const usage = {'claude-opus-x': {inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 3, cacheCreationInputTokens: 4}};
if (a[0] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
if (a.includes('--resume')) { console.log(JSON.stringify({type: 'result', session_id: a[a.indexOf('--resume') + 1], total_cost_usd: 0.02, duration_api_ms: 0, result: 'renamed', modelUsage: usage})); process.exit(0); }
if (a.includes('--session-id')) { console.log(JSON.stringify({type: 'result', session_id: a[a.indexOf('--session-id') + 1], total_cost_usd: 0.01, duration_api_ms: 100, result: 'x\\nASC-REVIEW high=0 medium=0 low=1', modelUsage: usage})); process.exit(0); }
const g = (...x) => execFileSync('git', x, {encoding: 'utf8'}).trim();
g('checkout', '-q', '-b', 'feature/x');
fs.writeFileSync('a.txt', '1'); g('add', '-A'); g('commit', '-q', '-m', 'c1');
const head = g('rev-parse', 'HEAD');
spawnSync('claude', ['-p', '--output-format', 'json', '--session-id', 'sid-1', '--append-system-prompt', 'ASC session location: ' + JSON.stringify({sessionRoot: process.cwd(), targetDirectory: process.cwd(), targetHead: head}) + '.'], {stdio: ['ignore', 'pipe', 'inherit']});
spawnSync('claude', ['-p', '--resume', 'sid-1', '--output-format', 'json'], {stdio: ['ignore', 'pipe', 'inherit']});
fs.writeFileSync('a.txt', '2'); g('add', '-A'); g('commit', '-q', '-m', 'c2');
for (const e of [{type: 'assistant', message: {content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'asc risk-check . --base main'}}]}},
  {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', content: 'ASC risk-check: path=normal — x'}]}},
  {type: 'result', is_error: false, subtype: 'success', total_cost_usd: 0.1, duration_api_ms: 1000, num_turns: 1, result: 'done', modelUsage: {'claude-sonnet-x': {inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 30, cacheCreationInputTokens: 40}}}]) console.log(JSON.stringify(e));
`;

test('run.mjs（ASCあり、偽のclaude）: 合格とは別に手順を記録し、改名を二重に数えず、レビューの後のcommitを未完了とする', {timeout: TEST_BOUND_MS}, () => {
  const d = tempDir('bench-procedure-run-');
  const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), out = path.join(d, 'result.json');
  fs.mkdirSync(fakeBin); fs.mkdirSync(tmp);
  fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}\n${FAKE_CLAUDE}`, {mode: 0o755});
  const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, ASC_NOTIFY: '0'};
  delete env.NODE_TEST_CONTEXT;
  let r = null;
  try {
    r = spawnBounded(process.execPath, [path.join(import.meta.dirname, '..', 'bench', 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--out', out], {env, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
    assert.ok(fs.existsSync(out), `${r.error?.code ?? ''} ${r.stderr}`);
    const res = JSON.parse(fs.readFileSync(out, 'utf8'));
    for (const t of res.trials) {
      assert.deepEqual([t.children.sessions, t.children.uniqueSessions], [2, 1], '既存のsessionsは起動の数のまま、一意のsessionは1');
      const p = t.procedure;
      assert.deepEqual([p.applicable, p.riskCheck, p.reviewSessions, p.renameResumes, p.unreviewedCommits, p.completed, p.reviewerModels], [true, 'normal', 1, 1, 1, false, ['claude-opus-x']]);
      assert.deepEqual(p.usage.parent, {costUsd: 0.1, input: 10, output: 20, cacheCreation: 40, cacheRead: 30});
      assert.equal(p.usage.reviewer.costUsd, 0.02);
      assert.equal(t.costUsd, 0.12, '費用は手順によらず全額');
    }
    assert.deepEqual(res.summary[0].procedure, {applicable: 2, completed: 0, completedPasses: 0, incomplete: 2, unknown: 0, reviewSessionsMedian: 1, unreviewedCommitTrials: 2, lightTrials: 0, lightSelfCheckLines: 0});
    assert.match(r.stdout, /手順の完了（#2179/);
  } finally {
    // 作業領域がTMPDIRの外へ移された（#2224）場合も残さない。
    removeWorkRoot(runWorkRootOf(r, {env}));
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('互換：手順の記録の無い旧い結果を集計・基準値化・比較・表示しても落ちず、手順の項目はnull', () => {
  const t = (run, cost) => ({task: 'T1', run, pass: true, reasons: [], wallMs: 1000, costUsd: cost, tokens: {total: 10, output: 1}, numTurns: 1, models: ['m'], waits: {rateLimitWaitMs: 0}, exitCode: 0});
  const trials = [t(1, 0.1), t(2, 0.2)];
  const cond = {benchmark: 'standard', runs: 2, model: 'sonnet', modelsObserved: ['m'], claudeVersion: 'v', permissionMode: 'p', settingSources: 's', budgetUsdPerTrial: 1, timeoutSec: 1, parallel: 1,
    os: {platform: 'darwin', arch: 'arm64'}, node: 'v24.0.0', skipClaude: false, trialRootRelocated: false, asc: {enabled: true}, hashes: {fixture: 'f', tasks: {T1: {prompt: 'p', files: 'f', hidden: 'h'}}}};
  const old = {schema: STANDARD_SCHEMA, startedAt: 's', runWallMs: 1, conditions: cond, totals: totals(trials), summary: aggregateStandard(trials, ['T1']), trials};
  assert.equal(old.totals.procedure, null);
  assert.equal(old.summary[0].procedure, null);
  assert.equal(procedureSummary(trials), null);
  assert.equal(renderProcedureSummary(old.summary), null);
  assert.match(renderStandardTable(old.summary, 1000, 2), /\| T1 \| 2\/2 \|/);
  assert.deepEqual(standardBaselineProblems(old), []);
  const base = standardBaselineOf(old, 'old', 'now');
  assert.equal(base.trials[0].procedure, null);
  // 旧い基準値（procedureの項目自体が無い）と、手順を記録した新しい結果を比べても有効
  const without = row => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'procedure'));
  const oldBase = {...base, trials: base.trials.map(without), summary: base.summary.map(without)};
  const fresh = {...old, trials: trials.map(r => ({...r, procedure: decideProcedure({asc: true, riskChecks: [], reviews: [], finalHead: HEAD_A})}))};
  fresh.summary = aggregateStandard(fresh.trials, ['T1']);
  const cmp = compareStandard(oldBase, fresh);
  assert.equal(cmp.valid, true);
  assert.equal(cmp.tasks[0].dCostUsd, 0);
});
