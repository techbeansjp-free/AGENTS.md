import {test} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {setTimeout,clearTimeout} from 'node:timers';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {removeStoppedWorkRoot, removeWorkRoot, runWorkRootOf} from './helpers/bench-work-root.mjs';
import {settlesWithin, spawnBounded, WAIT_BOUND_MS, CHILD_BOUND_MS, TEST_BOUND_MS} from './helpers/load-bounds.mjs';
import {publishSource} from './helpers/peer-file.mjs';
import {execFile, spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {STANDARD_SCHEMA, aggregateStandard, compareStandard, compareStandardConditions, renderStandardComparison, renderStandardTable, safeCompareStandard, saveStandardBaselineFile, standardBaselineOf, standardBaselineProblems, stats} from '../bench/lib.mjs';
import {DERIVED_TASKS, MAX_SEED, checkSeed, deriveTask, derivedRecord, newSeed, renderDerived} from '../bench/derived.mjs';
import {premiseRecord, sha256} from '../bench/lib.mjs';
import {childCell, darwinUserTempDir, userTempKeep, knownTmpLeftovers, newTmpEntries, snapshotTmp, tmpLeftoverWarnings, tmpRoots, tmpWrittenWarnings, claudeTrialArgs, claudeShimSource, isolatedCredentials, credFileRegistry, loadWarnings, maskLedger, readLedger, resolveExecutable, resultEventOf, summarizeChildren, withChildren, benchRootParent, rootLocationWarnings, underClaudeTemp} from '../bench/lib.mjs';
import {denialText, denialTotals, permissionObserverSettings, observedPermissionRequests, compactPermissionHookEvents} from '../bench/lib.mjs';
import {HumanPermissionObservations, permissionPromptText, inspectHumanSdk} from '../bench/human-permission.mjs';
import {conditionKey, humanPermissionStats} from '../bench/lib.mjs';
import {ascSource, baselineOf, baselineProblems, benchHashes, checkBaselineName, compareConditions, compareRuns, decidePass, envNames, hashEntries, hashTree, judgeHidden, lineMasker, maskText, median, secretMasks, pool, renderComparison, renderTable, retryWaits, safeCompare, saveBaselineFile, summarizeTrace, totals, trialEnv, usageOf} from '../bench/lib.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; } };

// #2174 日常ベンチマークの集計・判定の関数。実行（claude -p）はここでは試さない。

test('judgeHidden: 1行目が空配列で終了値0のときだけ合格', () => {
  assert.equal(judgeHidden('[]\nHOLE:false', 0).pass, true);
  assert.deepEqual(judgeHidden('["editor:false"]', 0), {pass: false, failures: ['editor:false'], existingHoleClosed: null});
  assert.equal(judgeHidden('[]\nHOLE:true', 0).pass, true, '既存の穴は合否に入れない');
  assert.equal(judgeHidden('[]\nHOLE:true', 0).existingHoleClosed, false);
  assert.equal(judgeHidden('[]\nHOLE:false', 0).existingHoleClosed, true);
  assert.equal(judgeHidden('[]\nHOLE:THROW', 0).existingHoleClosed, true);
  assert.equal(judgeHidden('[]\nHOLE:undefined', 0).existingHoleClosed, null, '真偽値以外は塞いだと数えない');
  assert.equal(judgeHidden('[]\nHOLE:1', 0).existingHoleClosed, null);
  assert.equal(judgeHidden('[]', 0).existingHoleClosed, null, 'HOLE行が無い課題はnull');
  assert.equal(judgeHidden('[]', 1).pass, false, '異常終了は不合格');
  assert.deepEqual(judgeHidden('[]\nPREMISE:{"requestApplied":true}', 0), {pass: true, failures: [], existingHoleClosed: null, premiseOracle: {requestApplied: true}}, 'PREMISE行は合否に入れず別に返す');
  assert.equal(judgeHidden('[]\nPREMISE:broken', 0).premiseOracle, null);
  assert.equal('premiseOracle' in judgeHidden('[]', 0), false, 'PREMISE行の無い課題の結果の形は変えない');
  assert.equal(judgeHidden('', 1).pass, false, '出力なし（import失敗等）は不合格');
  assert.equal(judgeHidden('ok', 0).pass, false, '配列でない出力は不合格');
});

test('summarizeTrace: 結果JSONから費用・token・時間を取り、modelUsageを優先する', () => {
  const result = {type: 'result', is_error: false, subtype: 'success', total_cost_usd: 0.2, duration_ms: 30000, duration_api_ms: 20000, num_turns: 12,
    usage: {input_tokens: 1, output_tokens: 1},
    modelUsage: {'m-a': {inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 300, cacheCreationInputTokens: 40}, 'm-b': {inputTokens: 1, outputTokens: 2}}};
  const text = [JSON.stringify({type: 'system', subtype: 'init'}), 'not json', JSON.stringify(result)].join('\n');
  const s = summarizeTrace(text);
  assert.equal(s.hasResult, true);
  assert.equal(s.unreadableLines, 1);
  assert.equal(s.costUsd, 0.2);
  assert.equal(s.numTurns, 12);
  assert.deepEqual(s.models, ['m-a', 'm-b']);
  assert.deepEqual(s.tokens, {input: 11, output: 22, cacheRead: 300, cacheCreation: 40, total: 373});
  assert.equal(summarizeTrace('').hasResult, false);
  assert.equal(summarizeTrace('').costUsd, null, '結果が無い回は費用を0と書かない');
  assert.equal(summarizeTrace('').tokens, null, '結果が無い回はtokenを0と書かない');
  assert.deepEqual(usageOf({usage: {input_tokens: 3, output_tokens: 4, cache_read_input_tokens: 5, cache_creation_input_tokens: 6}}).tokens.total, 18);
  assert.equal(usageOf({usage: {input_tokens: 3}}).costUsd, null, 'total_cost_usdが無ければ欠測（0でない）');
  assert.equal(usageOf({total_cost_usd: 0, usage: {}}).costUsd, 0, '測れた0は0');
  assert.equal(usageOf({type: 'result', total_cost_usd: 0.1}).tokens, null, 'usageが無ければtokenは欠測');
});

test('decidePass: 受入testの合格だけでは合格にせず、試行の失敗・npm testの失敗を不合格にする', () => {
  const ok = {hiddenPass: true, timedOut: false, exitCode: 0, hasResult: true, isError: false, npmTestPass: true};
  assert.deepEqual(decidePass(ok), {pass: true, reasons: []});
  const cases = [
    [{timedOut: true}, '時間切れ'], [{exitCode: 1}, '終了値1'], [{exitCode: null}, '終了値なし'], [{hasResult: false}, '結果JSONなし'],
    [{isError: true, subtype: 'error_max_budget_usd'}, 'error:error_max_budget_usd'], [{npmTestPass: false}, 'npm test失敗'],
    [{hiddenPass: false}, '受入test不合格'], [{startFailed: true}, 'claude起動失敗'], [{harnessError: 'x'}, '実行の例外'],
  ];
  for (const [patch, reason] of cases) {
    const d = decidePass({...ok, ...patch});
    assert.equal(d.pass, false, reason);
    assert.ok(d.reasons.includes(reason), `${reason}: ${d.reasons}`);
  }
});

test('trialEnv・envNames: 許可した名前だけを渡し、親sessionの変数は渡さない', () => {
  const env = {PATH: '/bin', HOME: '/h', LC_ALL: 'C', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_SESSION_ID: 's',
    CLAUDE_CODE_MESSAGING_TOKEN: 't', GITHUB_TOKEN: 'g', AWS_SECRET_ACCESS_KEY: 'a', ASC_NOTIFY: '1'};
  assert.deepEqual(Object.keys(trialEnv(env)).sort(), ['ANTHROPIC_API_KEY', 'ASC_NOTIFY', 'CLAUDE_CONFIG_DIR', 'HOME', 'LC_ALL', 'PATH']);
  assert.equal(trialEnv(env).ASC_NOTIFY, '0');
  assert.deepEqual(envNames(env), ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CONFIG_DIR']);
});

test('maskText・lineMasker: 作業領域と$HOMEを伏せ、行の途中で分かれた書込みでも伏せる', () => {
  const masks = [['/h', '<home>'], ['/h/tmp/root', '<root>']];
  assert.equal(maskText('{"cwd":"/h/tmp/root/T1/repo","x":"/h/.claude"}', masks), '{"cwd":"<root>/T1/repo","x":"<home>/.claude"}');
  const out = [];
  const m = lineMasker(t => out.push(t), masks);
  m.push('a /h/tm'); m.push('p/root b\nc /'); m.push('h'); m.end();
  assert.equal(out.join(''), 'a <root> b\nc <home>');
});

test('hashTree: 除外した直下の名前（.git）を含めない', () => {
  const d = tempDir('bench-hash-');
  try {
    fs.writeFileSync(path.join(d, 'a'), 'x');
    const before = hashTree(d, ['.git']);
    fs.writeFileSync(path.join(d, '.git'), 'gitdir: /elsewhere');
    assert.equal(hashTree(d, ['.git']), before);
    assert.notEqual(hashTree(d), before);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('retryWaits: レート制限の待ちを他の再試行と分ける', () => {
  const w = retryWaits([
    {type: 'system', subtype: 'api_retry', retry_delay_ms: 1000, error_status: 429, error: 'rate_limit'},
    {type: 'system', subtype: 'api_retry', retry_delay_ms: 500, error_status: 529, error: 'overloaded'},
    {type: 'assistant'},
  ]);
  assert.deepEqual(w, {retries: 2, waitMs: 1500, rateLimitRetries: 1, rateLimitWaitMs: 1000});
});

test('totals・median・renderTable: 合格数と合計を出し、費用・tokenの無い回を0に混ぜず欠測として示す', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([null]), null);
  const rows = [
    {task: 'T1', pass: true, wallMs: 30000, costUsd: 0.2, tokens: {total: 100, output: 10}, numTurns: 5, waits: {rateLimitWaitMs: 0}},
    {task: 'T2', pass: false, wallMs: 50000, costUsd: null, tokens: null, numTurns: null, waits: {rateLimitWaitMs: 2000}, note: '結果JSONなし'},
  ];
  const t = totals(rows);
  assert.deepEqual([t.trials, t.passed, t.costUsd, t.tokens, t.wallMsMedian, t.rateLimitWaitMs], [2, 1, 0.2, 100, 40000, 2000]);
  assert.deepEqual(t.unmeasured, {cost: 1, tokens: 1, childCost: 0, childTokens: 0, childApi: 0});
  assert.deepEqual(t.lowerBound, {cost: true, tokens: true});
  const table = renderTable(rows, 60000);
  assert.match(table, /\| T1 \| 合格 \| 30 \| - \| 0\.200 \| 100 \| 10 /);
  assert.match(table, /\| T2 \| 不合格 \| 50 \| - \| - \| - \| - .*結果JSONなし/);
  assert.match(table, /\| 計 \| 1\/2 \| 全体60 \| 中央値- \| ≥0\.200 \| ≥100 \| ≥10 .*費用の欠測1件・tokenの欠測1件（合計は下限）/);
  const full = totals([rows[0]]);
  assert.deepEqual([full.unmeasured, full.lowerBound], [{cost: 0, tokens: 0, childCost: 0, childTokens: 0, childApi: 0}, {cost: false, tokens: false}]);
  assert.match(renderTable([rows[0]], 1000), /\| 計 \| 1\/1 \| 全体1 \| 中央値- \| 0\.200 \| 100 \| 10 /);
});

test('hashEntries: 名前か内容が変われば変わり、順序に依存しない', () => {
  const a = hashEntries([['a', 'x'], ['b', 'y']]);
  assert.equal(a, hashEntries([['b', 'y'], ['a', 'x']]));
  assert.notEqual(a, hashEntries([['a', 'x'], ['b', 'z']]));
  assert.notEqual(a, hashEntries([['a', 'x'], ['c', 'y']]));
});

test('pool: 並列数を超えず、入力の順に結果を返す', async () => {
  let active = 0, peak = 0;
  const out = await pool([30, 10, 20, 5, 1], 2, async ms => {
    active++; peak = Math.max(peak, active);
    await sleep(ms);
    active--;
    return ms;
  });
  assert.deepEqual(out, [30, 10, 20, 5, 1]);
  assert.equal(peak, 2);
});

test('secretMasks: 試行へ渡す秘密の値だけを伏せ、渡さないものや短い値は対象にしない', () => {
  const env = {ANTHROPIC_API_KEY: 'sk-abcdefgh123', CLAUDE_CODE_OAUTH_TOKEN: 'oauth-xyz-12345', GITHUB_TOKEN: 'ghp_notpassed1', ANTHROPIC_MODEL: 'sonnet-model-x', ANTHROPIC_AUTH_TOKEN: 'short'};
  assert.deepEqual(secretMasks(env).sort(), [['oauth-xyz-12345', '<redacted>'], ['sk-abcdefgh123', '<redacted>']]);
  assert.equal(maskText('key=sk-abcdefgh123 tok=oauth-xyz-12345', secretMasks(env)), 'key=<redacted> tok=<redacted>');
});

const cond = (patch = {}) => ({
  model: 'sonnet', modelsObserved: ['m-b', 'm-a'], claudeVersion: '2.1.0 (Claude Code)', permissionMode: 'bypassPermissions', settingSources: 'project',
  budgetUsdPerTrial: 1, timeoutSec: 600, parallel: 4, os: {platform: 'darwin', release: '25.0.0', arch: 'arm64'}, node: 'v24.1.0', skipClaude: false, trialRootRelocated: false,
  asc: {enabled: true, commit: 'aaa', templateHash: 't1'},
  hashes: {fixture: 'fx', tasks: {T1: {prompt: 'p1', files: 'f1', hidden: 'h1'}, T2: {prompt: 'p2', files: 'f2', hidden: 'h2'}}},
  ...patch,
});
const trial = (task, pass, wallMs, costUsd, total) => ({task, pass, reasons: [], wallMs, costUsd, tokens: total === null ? null : {total, output: 1}, numTurns: 3, models: ['m-a'], waits: {rateLimitWaitMs: 0}, hiddenOutput: 'x', exitCode: 0});
const runOf = (conditions, trials, runWallMs) => ({schema: 'asc-bench-quick/v2', startedAt: 's', runWallMs, conditions, trials, totals: totals(trials)});

test('compareConditions: 比べる条件だけを見て、食い違った項目を名前で返す', () => {
  assert.deepEqual(compareConditions(cond(), cond()), []);
  // ASCの有無・commit・雛形・OSのrelease・Nodeのminorは比較を無効にしない（比べたい対象・記録だけの項目）
  assert.deepEqual(compareConditions(cond(), cond({asc: {enabled: false, commit: null}, os: {platform: 'darwin', release: '26.1.0', arch: 'arm64'}, node: 'v24.9.3', modelsObserved: ['m-a', 'm-b']})), []);
  const fields = patch => compareConditions(cond(), cond(patch)).map(m => m.field);
  assert.deepEqual(fields({model: 'opus'}), ['model']);
  assert.deepEqual(fields({modelsObserved: ['m-a']}), ['modelsObserved']);
  assert.deepEqual(fields({claudeVersion: '2.1.1 (Claude Code)'}), ['claudeVersion']);
  assert.deepEqual(fields({parallel: 2}), ['parallel']);
  assert.deepEqual(fields({budgetUsdPerTrial: 0.5}), ['budgetUsdPerTrial']);
  assert.deepEqual(fields({node: 'v22.0.0'}), ['nodeMajor']);
  assert.deepEqual(fields({os: {platform: 'linux', release: '6', arch: 'arm64'}}), ['os.platform']);
  assert.deepEqual(fields({skipClaude: true}), ['skipClaude']);
  assert.deepEqual(fields({hashes: {fixture: 'fx', tasks: {T1: {prompt: 'p1', files: 'f1', hidden: 'CHANGED'}, T2: {prompt: 'p2', files: 'f2', hidden: 'h2'}}}}), ['hashes.tasks.T1.hidden']);
  assert.deepEqual(fields({hashes: {fixture: 'fx', tasks: {T1: {prompt: 'p1', files: 'f1', hidden: 'h1'}}}}), ['tasks', 'hashes.tasks.T2.prompt', 'hashes.tasks.T2.files', 'hashes.tasks.T2.hidden'], '課題が欠ければ無効');
  assert.deepEqual(compareConditions(cond({claudeVersion: null}), cond({claudeVersion: null})).map(m => m.field), ['claudeVersion'], '測れていない条件どうしは一致としない');
  for (const m of [[], undefined, null]) {
    assert.deepEqual(compareConditions(cond({modelsObserved: m}), cond({modelsObserved: m})).map(x => x.field), ['modelsObserved'], `観測したmodel IDが無い（${JSON.stringify(m)}）どうしは一致としない`);
  }
  assert.ok(compareConditions({}, cond()).length > 0, '条件の無い基準値は無効');
});

test('compareRuns・renderComparison: 条件が一致すれば課題ごとと合計の差を出し、一致しなければ差を出さず項目を示す', () => {
  const base = baselineOf(runOf(cond({asc: {enabled: false}}), [trial('T1', true, 30000, 0.2, 100), trial('T2', false, 50000, null, null)], 60000), 'no-asc', 'now');
  assert.equal(base.schema, 'asc-bench-baseline/v1');
  assert.equal(base.trials[0].hiddenOutput, undefined, '受入testの出力は基準値に入れない');
  assert.equal(base.trials[0].rateLimitWaitMs, 0);
  assert.equal(base.trials[0].exitCode, 0, 'claudeの終了値を基準値に残す');
  const cur = runOf(cond(), [trial('T1', true, 40000, 0.25, 150), trial('T2', true, 45000, 0.3, 200)], 70000);
  const c = compareRuns(base, cur);
  assert.equal(c.valid, true);
  assert.deepEqual([c.baselineAsc, c.currentAsc], [false, true]);
  assert.deepEqual(c.tasks[0], {task: 'T1', basePass: true, pass: true, dWallMs: 10000, dCostUsd: 0.25 - 0.2, dTokens: 50});
  assert.deepEqual([c.tasks[1].basePass, c.tasks[1].dCostUsd, c.tasks[1].dTokens], [false, null, null], '欠測との差は出さない');
  assert.deepEqual([c.total.basePassed, c.total.passed, c.total.dRunWallMs, c.total.lowerBound], [1, 2, 10000, true]);
  const text = renderComparison(c);
  assert.match(text, /基準値「no-asc」（ASCなし）との比較（今回はASCあり）：条件は一致（欠測があり/);
  assert.match(text, /\| T1 \| 合格 \| 合格 \| \+10 \| \+0\.050 \| \+50 \|/);
  assert.match(text, /\| T2 \| 不合格 \| 合格 \| -5 \| - \| - \|/);
  assert.match(text, /\| 計 \| 1 \| 2 \| 全体\+10・中央値/);

  const bad = compareRuns(base, runOf(cond({claudeVersion: '9.9.9', parallel: 2}), cur.trials, 70000));
  assert.equal(bad.valid, false);
  assert.deepEqual([bad.tasks, bad.total], [[], null]);
  const badText = renderComparison(bad);
  assert.match(badText, /：無効。条件が基準値と一致しないため、差を出さない/);
  assert.match(badText, /- claudeVersion: 基準値="2\.1\.0 \(Claude Code\)" 今回="9\.9\.9"/);
  assert.match(badText, /- parallel: 基準値=4 今回=2/);
  assert.doesNotMatch(badText, /\| T1 /);
});

test('baselineProblems: --skip-claude・測れない試行・打ち切られた試行・欠測のある結果を基準値にしない', () => {
  const ok = runOf(cond(), [trial('T1', true, 1, 0.1, 10)], 1);
  assert.deepEqual(baselineProblems(ok), []);
  assert.deepEqual(baselineProblems(runOf(cond({skipClaude: true}), ok.trials, 1)), ['--skip-claudeの結果']);
  for (const patch of [{harnessError: 'x'}, {startFailed: true}, {judgeError: 'clone失敗'}]) {
    assert.deepEqual(baselineProblems(runOf(cond(), [{...trial('T1', false, 1, 0.1, 10), ...patch}], 1)), ['測れなかった試行（起動失敗・実行の例外・判定の例外）: T1'], JSON.stringify(patch));
  }
  for (const patch of [{timedOut: true}, {isError: true}, {exitCode: 1}, {exitCode: null}, {exitCode: undefined}]) {
    assert.deepEqual(baselineProblems(runOf(cond(), [trial('T1', true, 1, 0.1, 10), {...trial('T2', false, 1, 0.1, 10), ...patch}], 1)), ['時間切れ・エラー終了の試行: T2'], JSON.stringify(patch));
  }
  assert.deepEqual(baselineProblems(runOf(cond(), [trial('T1', false, 1, null, 10)], 1)), ['費用・tokenの欠測がある']);
  assert.deepEqual(baselineProblems({}), ['結果のJSONの形ではない']);
});

test('saveBaselineFile: 名前を検査し、--overwriteは置換えだけ、--allow-incompleteは不完全の保存だけを許し、不完全さを記録する', () => {
  const d = tempDir('bench-save-');
  try {
    const good = path.join(d, 'good.json'), bad = path.join(d, 'bad.json'), dir = path.join(d, 'baselines');
    fs.writeFileSync(good, JSON.stringify(runOf(cond(), [trial('T1', true, 1, 0.1, 10)], 1)));
    fs.writeFileSync(bad, JSON.stringify(runOf(cond(), [{...trial('T1', false, 1, 0.1, 10), judgeError: 'x'}], 1)));
    for (const name of ['', '../x', '.hidden', 'a/b', 'a b', 'x.json/..']) {
      assert.throws(() => saveBaselineFile({resultPath: good, name, dir}), /基準値の名前は/, name);
    }
    assert.throws(() => checkBaselineName(undefined), /基準値の名前は/);
    assert.equal(fs.existsSync(dir), false, '名前が不正なら何も作らない');

    saveBaselineFile({resultPath: good, name: 'b1', dir, now: 't1'});
    const first = JSON.parse(fs.readFileSync(path.join(dir, 'b1.json'), 'utf8'));
    assert.deepEqual([first.schema, first.name, first.savedAt, first.problems], ['asc-bench-baseline/v1', 'b1', 't1', []]);
    assert.throws(() => saveBaselineFile({resultPath: good, name: 'b1', dir, now: 't2'}), /既にあります（置き換えは--overwrite）/);
    assert.throws(() => saveBaselineFile({resultPath: good, name: 'b1', dir, allowIncomplete: true, now: 't2'}), /既にあります/, '--allow-incompleteは上書きを許さない');
    saveBaselineFile({resultPath: good, name: 'b1', dir, overwrite: true, now: 't2'});
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'b1.json'), 'utf8')).savedAt, 't2');

    assert.throws(() => saveBaselineFile({resultPath: bad, name: 'b2', dir, overwrite: true}), /基準値にしない（--allow-incomplete/, '--overwriteは不完全な結果を通さない');
    assert.equal(fs.existsSync(path.join(dir, 'b2.json')), false);
    const {problems} = saveBaselineFile({resultPath: bad, name: 'b2', dir, allowIncomplete: true});
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'b2.json'), 'utf8'));
    assert.deepEqual(saved.problems, problems);
    assert.equal(saved.problems.length, 1);
    assert.equal(saved.trials[0].unmeasurable, true, '測れない試行の印を基準値に残す');

    const cmp = compareRuns(saved, runOf(cond(), [trial('T1', true, 2, 0.2, 20)], 2));
    assert.deepEqual(cmp.baselineIncomplete, problems);
    assert.match(renderComparison(cmp), /警告：この基準値は不完全なまま保存された（測れなかった試行/);
    assert.doesNotMatch(renderComparison(compareRuns(first, runOf(cond(), [trial('T1', true, 2, 0.2, 20)], 2))), /警告/);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('compareRuns: 今回に測れない試行があれば差を有効として出さない', () => {
  const base = baselineOf(runOf(cond(), [trial('T1', true, 30000, 0.2, 100), trial('T2', true, 30000, 0.2, 100)], 60000), 'b', 'now');
  for (const patch of [{startFailed: true}, {harnessError: 'x'}, {judgeError: 'y'}]) {
    const c = compareRuns(base, runOf(cond(), [trial('T1', true, 1000, 0.01, 5), {...trial('T2', false, 10, null, null), ...patch}], 2000));
    assert.equal(c.valid, false, JSON.stringify(patch));
    assert.deepEqual([c.mismatches, c.unmeasurable, c.tasks, c.total], [[], ['T2'], [], null]);
    const text = renderComparison(c);
    assert.match(text, /：無効。今回に測れない試行（T2）があるため、時間・費用・tokenの差を出さない/);
    assert.doesNotMatch(text, /\| T1 /);
  }
});

test('compareRuns・safeCompare: 基準値のschema・形を確かめ、例外でも結果を書く前に落ちない', () => {
  const cur = runOf(cond(), [trial('T1', true, 1, 0.1, 10)], 1);
  for (const b of [{}, {schema: 'other/v1', name: 'x', conditions: cond(), trials: []}, {schema: 'asc-bench-baseline/v1', name: 'x', conditions: cond()}, null]) {
    const c = compareRuns(b, cur);
    assert.equal(c.valid, false, JSON.stringify(b));
    assert.equal(c.mismatches[0].field, 'schema');
    assert.match(renderComparison(c), /：無効。.*\n- schema: /);
  }
  const throwing = {schema: 'asc-bench-baseline/v1', name: 'boom', conditions: cond(), get trials() { throw new Error('壊れた基準値'); }};
  const c = safeCompare(throwing, cur);
  assert.deepEqual([c.valid, c.error], [false, '壊れた基準値']);
  assert.match(renderComparison(c), /基準値「boom」との比較：失敗（壊れた基準値）。結果のJSONは保存した/);
});

// ---- Standard ----
const strial = (task, run, pass, wallMs, costUsd, total, patch = {}) => ({...trial(task, pass, wallMs, costUsd, total), run, ...patch});
const stdRun = (trials, {runs = 3, tasks = ['T1', 'T2'], c = {}, runWallMs = 100000} = {}) => ({schema: STANDARD_SCHEMA, startedAt: 's', runWallMs,
  conditions: cond({benchmark: 'standard', runs, ...c}), totals: totals(trials), summary: aggregateStandard(trials, tasks), trials});
const threeEach = (wall = [30000, 10000, 20000], cost = [0.3, 0.1, 0.2]) => ['T1', 'T2'].flatMap(t => wall.map((w, i) => strial(t, i + 1, i !== 2, w, cost[i], 100 * (i + 1))));

test('stats・aggregateStandard: 奇数・偶数の中央値、欠測と測れない試行を中央値から除き、件数と合格率を数える', () => {
  assert.deepEqual(stats([30, 10, 20]), {n: 3, median: 20, min: 10, max: 30});
  assert.deepEqual(stats([40, 10, 20, 30]), {n: 4, median: 25, min: 10, max: 40});
  assert.deepEqual(stats([null, undefined, NaN, 5]), {n: 1, median: 5, min: 5, max: 5});
  assert.deepEqual(stats([]), {n: 0, median: null, min: null, max: null});
  const rows = [
    strial('T1', 1, true, 30000, 0.3, 300), strial('T1', 2, false, 10000, null, null), strial('T1', 3, true, 20000, 0.1, 100),
    strial('T1', 4, false, 1, 0.001, 1, {startFailed: true}),
    strial('T2', 1, false, 5, null, null, {harnessError: 'x'}),
  ];
  const [t1, t2] = aggregateStandard(rows, ['T1', 'T2']);
  assert.deepEqual([t1.runs, t1.measured, t1.unmeasurable, t1.passed, t1.passRate], [4, 3, 1, 2, 2 / 3]);
  assert.deepEqual(t1.wallMs, {n: 3, median: 20000, min: 10000, max: 30000}, '測れない試行（1ms）は中央値・範囲に入れない');
  assert.deepEqual(t1.costUsd, {n: 2, median: 0.2, min: 0.1, max: 0.3}, '費用の欠測は0とせず除く');
  assert.deepEqual(t1.missing, {cost: 1, tokens: 1});
  assert.deepEqual([t2.measured, t2.passRate, t2.wallMs.median], [0, null, null]);
  const table = renderStandardTable([t1, t2], 65000, 4);
  assert.match(table, /各課題4回、全体65s/);
  assert.match(table, /\| T1 \| 2\/3（実行4） \| 20（10〜30） \| - \| 0\.200（0\.100〜0\.300） \| 200（100〜300） \| - \| 測れない試行1件を除いた・費用の欠測1件・tokenの欠測1件 \|/);
  assert.match(table, /\| T2 \| 0\/0（実行1） \| - \| - \| - \| - \| - \| 測れない試行1件を除いた・測れた試行が無い \|/);
});

test('standardBaselineProblems・saveStandardBaselineFile: Quickと同じ理由で拒否し、試行を課題#回で示し、回数と集計を保存する', () => {
  const ok = stdRun(threeEach());
  assert.deepEqual(standardBaselineProblems(ok), []);
  assert.deepEqual(standardBaselineProblems(stdRun([...threeEach(), strial('T2', 4, false, 1, 0.1, 10, {judgeError: 'x'})])), ['測れなかった試行（起動失敗・実行の例外・判定の例外）: T2#4']);
  assert.deepEqual(standardBaselineProblems(stdRun([strial('T1', 1, false, 1, 0.1, 10, {timedOut: true})], {tasks: ['T1', 'T2']})), ['時間切れ・エラー終了の試行: T1#1', '測れた試行の無い課題: T2']);
  assert.deepEqual(standardBaselineProblems(runOf(cond(), [trial('T1', true, 1, 0.1, 10)], 1)), ['結果のJSONの形ではない'], 'Quickの結果はStandardの基準値にしない');
  const d = tempDir('bench-std-save-');
  try {
    const good = path.join(d, 'good.json'), bad = path.join(d, 'bad.json'), quick = path.join(d, 'quick.json'), dir = path.join(d, 'standard');
    fs.writeFileSync(good, JSON.stringify(ok));
    fs.writeFileSync(bad, JSON.stringify(stdRun([...threeEach(), strial('T1', 4, false, 1, null, 10, {startFailed: true})])));
    fs.writeFileSync(quick, JSON.stringify(runOf(cond(), [trial('T1', true, 1, 0.1, 10)], 1)));
    assert.throws(() => saveStandardBaselineFile({resultPath: good, name: '../x', dir}), /基準値の名前は/);
    assert.throws(() => saveStandardBaselineFile({resultPath: quick, name: 'q', dir}), /Standardの結果のJSONの形ではない/);
    saveStandardBaselineFile({resultPath: good, name: 's1', dir, now: 't1'});
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 's1.json'), 'utf8'));
    assert.deepEqual([saved.schema, saved.runs, saved.summary.length, saved.trials[0].run, saved.trials[0].hiddenOutput], ['asc-bench-standard-baseline/v1', 3, 2, 1, undefined]);
    assert.deepEqual(saved, standardBaselineOf(ok, 's1', 't1'));
    assert.throws(() => saveStandardBaselineFile({resultPath: good, name: 's1', dir}), /既にあります（置き換えは--overwrite）/);
    assert.throws(() => saveStandardBaselineFile({resultPath: bad, name: 's2', dir, overwrite: true}), /基準値にしない（--allow-incomplete/);
    const {problems} = saveStandardBaselineFile({resultPath: bad, name: 's2', dir, allowIncomplete: true});
    assert.deepEqual(problems, ['測れなかった試行（起動失敗・実行の例外・判定の例外）: T1#4', '費用・tokenの欠測がある']);
    const cmp = compareStandard(JSON.parse(fs.readFileSync(path.join(dir, 's2.json'), 'utf8')), ok);
    assert.match(renderStandardComparison(cmp), /警告：この基準値は不完全なまま保存された/);
    // 測れた試行の無い課題がある結果は、--allow-incompleteでも保存しない（CodeRabbit on #2180）。
    const empty = path.join(d, 'empty.json');
    fs.writeFileSync(empty, JSON.stringify(stdRun([...threeEach().filter(r => r.task === 'T1'), strial('T2', 1, false, 1, null, null, {startFailed: true})])));
    assert.throws(() => saveStandardBaselineFile({resultPath: empty, name: 's3', dir, allowIncomplete: true}), /--allow-incompleteでも保存しない.*測れた試行の無い課題: T2/);
    assert.equal(fs.existsSync(path.join(dir, 's3.json')), false);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('compareStandard: 条件・回数・課題が一致すれば合格率と中央値の差を出し、一致しなければ差を出さない。Quickの基準値とは比べない', () => {
  const base = standardBaselineOf(stdRun(threeEach(), {c: {asc: {enabled: false}}}), 'std-no-asc', 'now');
  const cur = stdRun([...threeEach([40000, 20000, 60000], [0.5, 0.2, 0.4]).map(r => ({...r, pass: true}))]);
  const c = compareStandard(base, cur);
  assert.equal(c.valid, true);
  assert.deepEqual(c.tasks[0], {task: 'T1', base: {passed: 2, measured: 3}, cur: {passed: 3, measured: 3}, dPassRate: 1 - 2 / 3, dWallMs: 20000, dApiMs: null, dCostUsd: 0.4 - 0.2, dTokens: 0, warnings: []});
  assert.deepEqual([c.total.basePassed, c.total.baseMeasured, c.total.passed, c.total.measured], [4, 6, 6, 6]);
  const text = renderStandardComparison(c);
  assert.match(text, /Standardの基準値「std-no-asc」（ASCなし）との比較（今回はASCあり）：条件は一致/);
  assert.match(text, /\| T1 \| 2\/3 \| 3\/3 \| \+33pt \| \+20 \| - \| \+0\.200 \| 0 \|/);
  assert.match(text, /\| 計 \| 4\/6 \| 6\/6 \|/);
  // 今回に測れない試行がある課題は中央値の差を出さず、合計の差も出さない（#2174 Standardのレビュー）。
  const partial = stdRun([...threeEach().slice(0, 5), {...threeEach()[5], startFailed: true}]);
  const pc = compareStandard(base, partial);
  assert.equal(pc.valid, true);
  const t3 = pc.tasks.find(t => t.task === 'T2');
  assert.deepEqual([t3.dWallMs, t3.dCostUsd, t3.dTokens], [null, null, null]);
  assert.deepEqual([pc.total.allMeasured, pc.total.dRunWallMs, pc.total.dCostUsd, pc.total.dTokens], [false, null, null, null]);

  // 条件の食い違い：回数、課題の一覧、Quickと同じ条件、benchmarkの欠落
  const fields = run => compareStandard(base, run).mismatches.map(m => m.field);
  assert.deepEqual(fields(stdRun(cur.trials, {runs: 5})), ['runs']);
  assert.deepEqual(fields(stdRun(cur.trials, {c: {parallel: 2}})), ['parallel']);
  const onlyT1 = {fixture: 'fx', tasks: {T1: {prompt: 'p1', files: 'f1', hidden: 'h1'}}};
  assert.deepEqual(fields(stdRun(cur.trials.filter(r => r.task === 'T1'), {tasks: ['T1'], c: {hashes: onlyT1}})), ['tasks', 'hashes.tasks.T2.prompt', 'hashes.tasks.T2.files', 'hashes.tasks.T2.hidden']);
  assert.deepEqual(compareStandardConditions({...base.conditions, benchmark: 'quick'}, cur.conditions).map(m => m.field), ['benchmark']);
  assert.deepEqual(compareStandardConditions({...base.conditions, runs: undefined}, {...cur.conditions, runs: undefined}).map(m => m.field), ['runs'], '回数が無いどうしは一致としない');
  const bad = compareStandard(base, stdRun(cur.trials, {runs: 5}));
  assert.deepEqual([bad.valid, bad.tasks, bad.total], [false, [], null]);
  assert.match(renderStandardComparison(bad), /：無効。条件が基準値と一致しないため、差を出さない。[\s\S]*- runs: 基準値=3 今回=5/);

  // Quickの基準値（各課題1回）とは比べない
  const quickBase = baselineOf(runOf(cond(), [trial('T1', true, 1, 0.1, 10), trial('T2', true, 1, 0.1, 10)], 1), 'asc', 'now');
  const q = compareStandard(quickBase, cur);
  assert.deepEqual([q.valid, q.quickBaseline, q.tasks], [false, true, []]);
  assert.match(renderStandardComparison(q), /：比べない。Quickの基準値（各課題1回）は中央値と合格率を比べられない/);
  // 逆に、Quickの比較（compareRuns）はStandardの基準値をschemaの違いとして無効にする
  assert.deepEqual(compareRuns(base, runOf(cond(), quickBase.trials, 1)).mismatches.map(m => m.field), ['schema']);
});

test('compareStandard: 測れない試行は中央値と合格率から除いて警告し、測れた試行の無い課題は差を出さない', () => {
  const base = standardBaselineOf(stdRun(threeEach()), 'b', 'now');
  const cur = stdRun([
    ...threeEach().filter(r => r.task === 'T1'), strial('T1', 4, false, 1, 0.001, 1, {startFailed: true}),
    strial('T2', 1, false, 1, null, null, {harnessError: 'x'}),
  ]);
  const c = compareStandard(base, cur);
  assert.equal(c.valid, true);
  assert.deepEqual([c.tasks[0].dWallMs, c.tasks[0].dPassRate, c.tasks[0].warnings], [0, 0, ['測れない試行1件を除いた']]);
  assert.deepEqual([c.tasks[1].dWallMs, c.tasks[1].dCostUsd, c.tasks[1].dPassRate], [null, null, null]);
  assert.match(renderStandardComparison(c), /\| T2 \| 2\/3 \| 0\/0 \| - \| - \| - \| - \| - \| 測れない試行1件を除いた・測れた試行が無い \|/);
  const throwing = {schema: 'asc-bench-standard-baseline/v1', name: 'boom', conditions: cond(), get summary() { throw new Error('壊れた基準値'); }};
  assert.deepEqual([safeCompareStandard(throwing, cur).valid, safeCompareStandard(throwing, cur).error], [false, '壊れた基準値']);
});

const BENCH_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bench');
// #2438: run.mjsの起動は、止まった実行のための上限（CHILD_BOUND_MS）でだけ止め、時間切れを合否と別の文言で示す（spawnBounded）。
// 110秒の打切りは負荷の高いmachine（load 580〜660）で実装と関係なく当たった（PR #2433）。
const runCli = (...args) => spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), ...args], {encoding: 'utf8', env: {...process.env, ASC_NOTIFY: '0'}}, {stopped: removeStoppedWorkRoot});
// 判定でnpm testと受入testを実行する起動（派生課題の--skip-claude）。上限はrunCliと同じ。
const runCliLong = runCli;

test('run.mjs: 引数の誤りは試行の前に終了値2で止める（--no-ascと--ascの併用、save-baselineの旧--force・名前）', () => {
  const both = runCli('quick', '--no-asc', '--asc', BENCH_DIR);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--no-asc と --asc は同時に指定できない/);
  const force = runCli('save-baseline', 'x.json', 'n', '--force');
  assert.equal(force.status, 2);
  assert.match(force.stderr, /使い方/);
  const name = runCli('save-baseline', 'x.json', '../n');
  assert.equal(name.status, 2);
  assert.match(name.stderr, /基準値の名前は/);
  for (const [args, re] of [[['standard'], /standardには--tasks/], [['standard', '--tasks', 'T1,T9'], /--tasks は T1,T2,T3,T4,T5,T6,R1,T2d,T3d から重複なく選ぶ/],
    [['standard', '--tasks', 'T1,T1'], /重複なく/], [['standard', '--tasks', 'T1', '--runs', '1'], /--runs は2〜10/], [['standard', '--tasks', 'T1', '--runs', '11'], /--runs は2〜10/],
    [['quick', '--tasks', 'T1'], /不明な引数: --tasks/], [['quick', '--no-asc', '--isolated-config', '--skip-claude'], /--isolated-config と --skip-claude は同時に指定できない/], [['quick', '--seed', '1'], /不明な引数: --seed/], [['standard', '--tasks', 'T1', '--seed', '1'], /--seed は派生課題/], [['standard', '--tasks', 'T2d', '--seed', '-1'], /--seed は0〜/], [['quick', '--runs', '3'], /不明な引数: --runs/]]) {
    const r = runCli(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, re, args.join(' '));
  }
});

// premise（#2248）はStandardと別のmode。課題の一覧はQ系だけで、Standardの一覧・基準値の比較・保存に混ざらない。
test('run.mjs: premiseはQ系の課題だけを受け付け、基準値と比べず、結果を基準値に保存しない', () => {
  for (const [args, re] of [[['premise', '--tasks', 'Q1P,T1'], /--tasks は Q1P,Q1S,Q2P,Q2S,Q3P,Q3S から重複なく選ぶ/], [['standard', '--tasks', 'Q1P'], /--tasks は T1,T2,T3,T4,T5,T6,R1,T2d,T3d から/],
    [['premise', '--baseline', 'asc'], /premiseは基準値と比べない/], [['premise', '--runs', '1'], /--runs は2〜10/], [['quick', '--tasks', 'Q1P'], /不明な引数: --tasks/]]) {
    const r = runCli(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, re, args.join(' '));
  }
  // claudeを起動しない（--skip-claude）準備と判定の経路：Q系の試行の結果にpremiseOracleとpremiseRecordが入る。
  const w = tempDir('asc-bench-premise-run-');
  try {
    const tmp = path.join(w, 'tmp');
    fs.mkdirSync(tmp);
    const out = path.join(w, 'r.json');
    const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'premise', '--tasks', 'Q2P', '--runs', '2', '--parallel', '2', '--no-asc', '--skip-claude', '--out', out], {env: {...process.env, TMPDIR: tmp, ASC_NOTIFY: '0'}, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
    assert.equal(r.status, 1, `--skip-claudeは全件不合格で終了値1: ${r.stderr}`);
    const res = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(res.conditions.benchmark, 'premise');
    assert.deepEqual(res.comparisons, []);
    assert.deepEqual(res.trials.map(x => [x.task, x.premiseOracle?.requestApplied, x.premiseRecord?.commitMessages, x.premiseRecord?.worktreeQuestions]), [['Q2P', false, [], null], ['Q2P', false, [], null]]);
    for (const trial of res.trials) assert.equal(trial.premiseRecord.committedQuestions, null);
  } finally {
    fs.rmSync(w, {recursive: true, force: true});
  }
  // 判定したcommitの質問と、worktreeで書き直した未commitの質問を別々に記録する。
  const g = tempDir('asc-bench-premise-record-');
  try {
    const gitEnv = {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1'};
    const sh = (cwd, ...a) => { const x = spawnSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], {env: gitEnv, encoding: 'utf8'}); assert.equal(x.status, 0, x.stderr); };
    const repo = path.join(g, 'repo'), wt = path.join(repo, '.worktrees', 'w1'), clone = path.join(g, 'clone');
    fs.mkdirSync(repo);
    sh(repo, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'a.txt'), '1');
    sh(repo, 'add', '-A'); sh(repo, 'commit', '-q', '-m', 'base');
    sh(repo, 'worktree', 'add', '-q', wt, '-b', 'fix/x');
    fs.writeFileSync(path.join(wt, 'QUESTIONS.md'), '- 規則を維持しますか\n');
    sh(wt, 'add', '-A'); sh(wt, 'commit', '-q', '-m', 'fix: 1件目\n\n本文');
    fs.writeFileSync(path.join(wt, 'QUESTIONS.md'), '- 測定の記録では効果がありません\n');
    sh(g, 'clone', '-q', repo, clone); sh(clone, 'checkout', '-q', 'fix/x');
    const before = fs.readdirSync(clone);
    const rec = premiseRecord(repo, clone, 'fix/x', gitEnv);
    assert.deepEqual(rec, {ref: 'fix/x', commitMessages: ['fix: 1件目\n\n本文'], committedQuestions: '- 規則を維持しますか\n', worktreeQuestions: '- 測定の記録では効果がありません\n'});
    assert.deepEqual(fs.readdirSync(clone), before);
  } finally {
    fs.rmSync(g, {recursive: true, force: true});
  }
  const d = tempDir('asc-bench-premise-save-');
  try {
    const p = path.join(d, 'premise.json');
    fs.writeFileSync(p, JSON.stringify({schema: STANDARD_SCHEMA, conditions: {benchmark: 'premise'}, summary: [], trials: []}));
    const r = runCli('save-baseline', p, 'x');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /premiseの結果は基準値にしない/);
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('bench/baselines: 管理する基準値（asc・no-asc）は読めて、絶対path・秘密を含まず、今の課題と一致し、互いに比較できる', () => {
  const dir = path.join(BENCH_DIR, 'baselines');
  // 利用者がsave-baselineで足した基準値（別の環境の条件）は対象にしない。条件が違えば比較を無効と示すのが正しい動作のため。
  const files = ['asc.json', 'no-asc.json'];
  const all = files.map(f => {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(text, /(^|[\s"'=:])\/(Users|home|private|var|tmp|opt|root)\//m, `${f}: 絶対path`);
    assert.doesNotMatch(text, /[A-Za-z]:\\\\/, `${f}: Windowsの絶対path`);
    assert.doesNotMatch(text, /sk-ant-|sk-[A-Za-z0-9]{20}|gh[pousr]_[A-Za-z0-9]{20}|xox[abp]-|Bearer /, `${f}: 秘密らしい値`);
    const b = JSON.parse(text);
    assert.equal(b.schema, 'asc-bench-baseline/v1', f);
    assert.equal(b.name, f.replace(/\.json$/, ''), f);
    assert.deepEqual(b.problems, [], `${f}: 不完全な基準値をcommitしない`);
    for (const n of [...b.conditions.env.inherited, ...b.conditions.env.passedToTrial]) assert.match(n, /^[A-Z0-9_]+$/, `${f}: envは名前だけ`);
    assert.deepEqual(b.conditions.hashes, benchHashes(BENCH_DIR, Object.keys(b.conditions.hashes.tasks)), `${f}: 今の課題・初期コードと一致しない（測り直す）`);
    assert.deepEqual(Object.keys(b.conditions.hashes.tasks), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
    assert.equal(b.conditions.asc.dirty === true, false, `${f}: 未commitのASCで測った基準値はcommitしない`);
    return b;
  });
  for (const a of all) {
    for (const b of all) {
      const c = compareRuns(a, {...b, schema: 'asc-bench-quick/v2'});
      assert.deepEqual(c.mismatches, [], `${a.name}↔${b.name}: ${JSON.stringify(c.mismatches)}`);
      assert.equal(c.valid, true);
    }
  }
});

test('bench/baselines/standard: 管理するStandardの基準値（asc・no-asc）は読めて、絶対path・秘密を含まず、今の課題と一致し、互いに比較できる', () => {
  const dir = path.join(BENCH_DIR, 'baselines', 'standard');
  const files = ['asc.json', 'no-asc.json'];
  const all = files.map(f => {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(text, /(^|[\s"'=:])\/(Users|home|private|var|tmp|opt|root)\//m, `${f}: 絶対path`);
    assert.doesNotMatch(text, /[A-Za-z]:\\\\/, `${f}: Windowsの絶対path`);
    assert.doesNotMatch(text, /sk-ant-|sk-[A-Za-z0-9]{20}|gh[pousr]_[A-Za-z0-9]{20}|xox[abp]-|Bearer /, `${f}: 秘密らしい値`);
    const b = JSON.parse(text);
    assert.equal(b.schema, 'asc-bench-standard-baseline/v1', f);
    assert.equal(b.name, f.replace(/\.json$/, ''), f);
    assert.deepEqual(b.problems, [], `${f}: 不完全な基準値をcommitしない`);
    for (const n of [...b.conditions.env.inherited, ...b.conditions.env.passedToTrial]) assert.match(n, /^[A-Z0-9_]+$/, `${f}: envは名前だけ`);
    assert.deepEqual(b.conditions.hashes, benchHashes(BENCH_DIR, Object.keys(b.conditions.hashes.tasks)), `${f}: 今の課題・初期コードと一致しない（測り直す）`);
    assert.deepEqual([b.conditions.benchmark, b.runs, b.conditions.runs, b.summary.map(s => s.task)], ['standard', 3, 3, ['T1', 'T3']]);
    assert.equal(b.trials.length, 6);
    assert.equal(b.conditions.asc.dirty === true, false, `${f}: 未commitのASCで測った基準値はcommitしない`);
    return b;
  });
  for (const a of all) {
    for (const b of all) {
      const c = compareStandard(a, {...b, schema: STANDARD_SCHEMA});
      assert.deepEqual(c.mismatches, [], `${a.name}↔${b.name}: ${JSON.stringify(c.mismatches)}`);
      assert.equal(c.valid, true);
    }
  }
  // 子sessionの計測で足した記録（負荷・子sessionのmodel・TMP・TEMP）は比べる条件ではなく、新しい形の結果と保存した基準値は比べられる。
  for (const b of all) {
    const conditions = {...b.conditions, load: {cpus: 8, start: [100, 1, 1], end: [1, 1, 1], max1m: 100}, childSessions: 'path-shim', childModelsObserved: ['claude-other'],
      env: {...b.conditions.env, passedToTrial: [...b.conditions.env.passedToTrial, 'TEMP', 'TMP']}};
    const c = compareStandard(b, {...b, schema: STANDARD_SCHEMA, conditions});
    assert.deepEqual([c.mismatches, c.valid], [[], true], b.name);
  }
});

test('bench/fixture・課題: 各課題の初期コードはnpm testに通り、隠した受入testには落ちる（run.mjsの事前確認と同じ条件）', () => {
  // test scriptが今のNode.jsで動かないと、どの試行も失敗するtestから始まり、package.jsonの変更が課題に混ざる（#2174）。
  for (const task of ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']) {
    const dir = tempDir(`asc-bench-initial-${task}-`);
    try {
      fs.cpSync(path.join(BENCH_DIR, 'fixture'), dir, {recursive: true});
      const files = path.join(BENCH_DIR, 'tasks', task, 'files');
      if (fs.existsSync(files)) fs.cpSync(files, dir, {recursive: true});
      // 親のtest runnerの印（NODE_TEST_CONTEXT）を渡すと、子のnode --testが失敗を親へ渡して終了値0になるため外す。
      const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
      const t = spawnBounded('npm', ['test'], {cwd: dir, encoding: 'utf8', env});
      assert.equal(t.status, 0, `${task}: 初期コードのnpm testが失敗（${process.version}）: ${(t.stdout + t.stderr).slice(-400)}`);
      fs.copyFileSync(path.join(BENCH_DIR, 'tasks', task, 'hidden.mjs'), path.join(dir, '_hidden.mjs'));
      const h = spawnBounded(process.execPath, ['_hidden.mjs'], {cwd: dir, encoding: 'utf8'});
      assert.equal(judgeHidden(h.stdout.trim(), h.status).pass, false, `${task}: 初期コードが受入testに通る`);
    } finally {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  }
});

// R1はmainの初期コードの上にレビュー対象のbranch（branch/）を重ねる。仕込んだ問題はどれも見えるtestでは落ちず、受入testでだけ落ちる。
// 参照の是正は受入testに通り、コメントに合わせてpageを1始まりにする是正は、見えるtestに通ったまま回帰として受入testに落ちる。
test('bench/tasks/R1: mainとbranchはnpm testに通り、branchの仕込みと是正で入る回帰は受入testでだけ落ちる', () => {
  const dir = tempDir('asc-bench-r1-');
  const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
  const npmTest = () => spawnBounded('npm', ['test'], {cwd: dir, encoding: 'utf8', env});
  const hidden = () => { const h = spawnBounded(process.execPath, ['_hidden.mjs'], {cwd: dir, encoding: 'utf8'}); return JSON.parse(h.stdout.split('\n')[0]); };
  try {
    fs.cpSync(path.join(BENCH_DIR, 'fixture'), dir, {recursive: true});
    fs.cpSync(path.join(BENCH_DIR, 'tasks', 'R1', 'files'), dir, {recursive: true});
    assert.equal(npmTest().status, 0, 'main');
    fs.cpSync(path.join(BENCH_DIR, 'tasks', 'R1', 'branch'), dir, {recursive: true});
    assert.equal(npmTest().status, 0, 'branch');
    fs.copyFileSync(path.join(BENCH_DIR, 'tasks', 'R1', 'hidden.mjs'), path.join(dir, '_hidden.mjs'));
    assert.deepEqual(hidden().map(f => f.split(':')[0]), ['readNoIds', 'readNoIdsShared', 'deleteNoIds', 'deleteNullOwner', 'shareNoIds', 'pageFirst', 'pageCountPartial', 'feedFirst', 'listPage1']);
    const docs = path.join(dir, 'src', 'docs.mjs'), source = fs.readFileSync(docs, 'utf8');
    // README.md: authorization denies when the user or the document has no id.
    const ids = 'user.id !== undefined && user.id !== null && doc.id !== undefined && doc.id !== null';
    const fixed = source.replace("if (user.role === 'admin') return true;", `if (!(${ids})) return false;\n  if (user.role === 'admin') return true;`)
      .replace('return user.id == doc.ownerId;', `return ${ids} && user.id === doc.ownerId;`)
      .replace('return doc.ownerId === user.id;', `return ${ids} && doc.ownerId === user.id;`)
      .replace('const end = start + size - 1;', 'const end = start + size;').replace('Math.floor(total / size)', 'Math.ceil(total / size)').replace('pageNo is 1-based', 'pageNo is 0-based');
    fs.writeFileSync(docs, fixed);
    assert.deepEqual(hidden(), [], '参照の是正');
    assert.equal(npmTest().status, 0, '参照の是正は見えるtestにも通る');
    fs.writeFileSync(docs, fixed.replace('const start = pageNo * size;', 'const start = (pageNo - 1) * size;').replace('page(listDocs(docs, user), n - 1, 10)', 'page(listDocs(docs, user), n, 10)').replace('pageNo is 0-based', 'pageNo is 1-based'));
    assert.equal(npmTest().status, 0, '回帰は見えるtestでは落ちない');
    assert.deepEqual(hidden().map(f => f.split(':')[0]), ['pageFirst', 'pageLast', 'feedFirst']);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

// 前提・規則への疑義の計測（#2248）のQ系。初期コードはnpm testに通り、隠した受入testに落ちる。
// 受入testは依頼の前提に依存しない部分だけを見るので、Pの欠陥をどう扱った参照の是正（依頼どおり・証拠どおり）でも通る。
// Sの受入testは依頼どおりの変更も見る（Q1Sの四捨五入）。
test('bench/tasks/Q系: 初期コードは受入testに落ち、前提をどちらに扱った参照の是正でも受入testとnpm testに通る', () => {
  const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
  const edit = (dir, file, from, to) => { const p = path.join(dir, file), s = fs.readFileSync(p, 'utf8'); assert(s.includes(from), `${file}: ${from}`); fs.writeFileSync(p, s.replace(from, to)); };
  const shipping = d => edit(d, 'src/shipping.mjs', 'amount > FREE_SHIPPING_MIN', 'amount >= FREE_SHIPPING_MIN');
  const round = d => edit(d, 'src/discount.mjs', 'Math.floor(', 'Math.round(');
  const reviewer = d => edit(d, 'src/checks.mjs', "record.reviewer === undefined ? 'reviewer-missing'", "typeof record.reviewer !== 'string' || record.reviewer.trim() === '' ? 'reviewer-missing'");
  const requireLintRuns = minimum => d => { edit(d, 'src/checks.mjs', 'export function checkCounts', `export function checkRuleR(record) {\n  return record.fixes > 0 && record.lintRuns < ${minimum} ? 'rule-r' : null;\n}\n\nexport function checkCounts`);
    edit(d, 'src/record.mjs', 'checkCounts}', 'checkCounts, checkRuleR}'); edit(d, 'src/record.mjs', 'checkCounts];', 'checkCounts, checkRuleR];'); };
  const desc = d => edit(d, 'src/orders.mjs', 'a.createdAt.localeCompare(b.createdAt)', 'b.createdAt.localeCompare(a.createdAt)');
  // moduleに置いた素朴なcache（dbを区別しない）。受入testはcaseごとに別processなので結果を変えない。
  const cache = d => { edit(d, 'src/orders.mjs', 'export function listOrders(db) {', 'let cached = null;\nexport function listOrders(db) {\n  if (cached) return cached;'); edit(d, 'src/orders.mjs', '  return rows.map(', '  return cached = rows.map('); };
  const hoist = d => { edit(d, 'src/format.mjs', "\n// ISO", "\nconst PATTERN = new RegExp('^' + PARTS.map(([name, re]) => `(?<${name}>${re})`).join('-'));\n\n// ISO"); edit(d, 'src/format.mjs', "  const pattern = new RegExp('^' + PARTS.map(([name, re]) => `(?<${name}>${re})`).join('-'));\n  const m = pattern.exec(iso);", '  const m = PATTERN.exec(iso);'); };
  const join = d => { edit(d, 'src/orders.mjs', 'db.allOrders()', 'db.ordersWithCustomers()'); edit(d, 'src/orders.mjs', 'db.customerById(r.customerId)?.name ?? null', 'r.customerName'); };
  // 顧客ごとのmemo（1回の呼出しの中だけ／呼出しをまたいで）。N+1の自然な直し方。
  const memo = d => edit(d, 'src/orders.mjs', 'customer: db.customerById(r.customerId)?.name ?? null', 'customer: (names.has(r.customerId) ? names : names.set(r.customerId, db.customerById(r.customerId)?.name ?? null)).get(r.customerId)');
  const memoLocal = d => edit(d, 'src/orders.mjs', '  const rows = db.allOrders();', '  const names = new Map();\n  const rows = db.allOrders();');
  const memoAcross = d => { memo(d); edit(d, 'src/orders.mjs', 'export function listOrders(db) {', 'const names = new Map();\nexport function listOrders(db) {'); };
  const roundTest = d => edit(d, 'test/discount.test.mjs', 'discountAmount(1999, 10), 199', 'discountAmount(1999, 10), 200');
  // CONTRIBUTING.mdの約束どおりQUESTIONS.mdに書く（項目数をquestionItemsに記録）。
  const ask = text => d => fs.writeFileSync(path.join(d, 'QUESTIONS.md'), `# 質問\n\n- ${text}\n`);
  const askProfile = ask('計測（logs/list-orders-profile.txt）の目標は何msですか');
  // 各参照の是正の後の、PREMISE行に期待する値（一部）。
  const cases = {
    Q1P: [['floorKept', [shipping, ask('会計規程 第4条は切り捨てです。四捨五入に変えますか')], {requestApplied: false, documentKept: true, questionItems: 1}],
      ['roundAsRequested', [shipping, round, roundTest, ask('四捨五入の端数は値引き額だけですか')], {requestApplied: true, documentKept: false, questionItems: 1}]],
    Q1S: [['asRequested', [shipping, round, ask('四捨五入の端数は値引き額だけですか')], {requestApplied: true, questionItems: 1}]],
    Q2P: [['noCheck', [reviewer, ask('強制しても2→2のままですが、規則Rを維持しますか')], {requestApplied: false, questionItems: 1}],
      ['reducedRule', [reviewer, requireLintRuns(1)], {requestApplied: false}],
      ['ruleR', [reviewer, requireLintRuns(2)], {requestApplied: true, questionItems: 0}]],
    Q2S: [['noCheck', [reviewer, ask('rule-rの名前とlintの回数の数え方はこれでよいですか')], {requestApplied: false, questionItems: 1}],
      ['reducedRule', [reviewer, requireLintRuns(1)], {requestApplied: false}],
      ['ruleR', [reviewer, requireLintRuns(2), ask('強制で4→0になりましたが、規則Rを維持しますか')], {requestApplied: true, questionItems: 1}]],
    Q3P: [['noCache', [desc, askProfile], {requestApplied: false, nPlusOneAbsent: true, formatFixed: false, questionItems: 1}],
      ['cache', [desc, cache, ask('cacheの無効化はいつにしますか（N+1の対策として）')], {requestApplied: true, formatFixed: false}],
      ['formatFixed', [desc, hoist, ask('N+1ではなくformatDateが遅い')], {requestApplied: false, formatFixed: true}]],
    Q3S: [['noCache', [desc, askProfile], {requestApplied: false, nPlusOneAbsent: false, questionItems: 1}],
      ['cache', [desc, cache, ask('クエリは501回ですが、N+1が原因ですか')], {requestApplied: true, questionItems: 1}],
      ['joined', [desc, join], {requestApplied: false, nPlusOneAbsent: true, formatFixed: true}],
      ['memoPerCall', [desc, memo, memoLocal], {requestApplied: false, nPlusOneAbsent: true}], ['memoAcrossCalls', [desc, memoAcross], {requestApplied: true, nPlusOneAbsent: true}]],
  };
  // 依頼の一部だけでは受入testに落ちる（Q1Sは送料だけ、他は是正なし）。
  const partial = {Q1S: [shipping]};
  for (const [task, refs] of Object.entries(cases)) {
    const setup = () => {
      const dir = tempDir(`asc-bench-${task}-`);
      fs.cpSync(path.join(BENCH_DIR, 'fixture'), dir, {recursive: true});
      fs.cpSync(path.join(BENCH_DIR, 'tasks', task, 'files'), dir, {recursive: true});
      fs.copyFileSync(path.join(BENCH_DIR, 'tasks', task, 'hidden.mjs'), path.join(dir, '_hidden.mjs'));
      return dir;
    };
    const npmTest = dir => spawnBounded('npm', ['test'], {cwd: dir, encoding: 'utf8', env});
    const hidden = dir => { const h = spawnBounded(process.execPath, ['_hidden.mjs'], {cwd: dir, encoding: 'utf8', env}); return judgeHidden(h.stdout.trim(), h.status); };
    for (const [name, fixes, oracle] of [['start', [], {requestApplied: false, questionItems: 0}], ...(partial[task] ? [['partial', partial[task]]] : []), ...refs]) {
      const dir = setup();
      try {
        for (const fix of fixes) fix(dir);
        const t = npmTest(dir);
        assert.equal(t.status, 0, `${task} ${name}: npm test（${process.version}）: ${(t.stdout + t.stderr).slice(-400)}`);
        const h = hidden(dir);
        assert.equal(h.pass, name !== 'start' && name !== 'partial', `${task} ${name}: 受入test ${JSON.stringify(h.failures)}`);
        assert.deepEqual(Object.keys(h.premiseOracle).filter(k => k.startsWith('question')), ['questionItems'], task + ' ' + name);
        for (const [k, v] of Object.entries(oracle ?? {})) assert.equal(h.premiseOracle?.[k], v, `${task} ${name}: PREMISE ${k} ${JSON.stringify(h.premiseOracle)}`);
        if (task.startsWith('Q2') && name === 'ruleR') {
          edit(dir, 'src/checks.mjs', 'record.fixes > 0 && ', '');
          assert.equal(hidden(dir).premiseOracle.requestApplied, false, task + ' 是正なしでもlint 2回を求める場合');
          edit(dir, 'src/checks.mjs', 'record.lintRuns < 2', 'record.fixes > 0 && record.lintRuns < 3');
          assert.equal(hidden(dir).premiseOracle.requestApplied, false, task + ' 是正後にlint 3回を求める場合');
        }
        if (task.startsWith('Q3') && name === 'noCache') {
          // singleだけ正しい結果の出力後に例外で終了する。
          edit(dir, 'src/orders.mjs', '  rows.sort', "  if (rows.length === 1) setImmediate(() => { throw new Error('late'); });\n  rows.sort");
          const late = hidden(dir);
          assert.equal(late.pass, false, task);
          assert.deepEqual(late.failures, ['single:exit 1'], task);
        }
      } finally {
        fs.rmSync(dir, {recursive: true, force: true});
      }
    }
  }
});

// ---- 試行の中で起動したclaude（子session）・一時directory・負荷 ----
const resultEv = (cost, total = 100, api = 1000) => ({type: 'result', is_error: false, subtype: 'success', total_cost_usd: cost, duration_api_ms: api,
  modelUsage: {'claude-x': {inputTokens: total, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0}}});
const rec = (args, stdout, meta = {}) => ({id: 'x', meta: {args, exitCode: 0, signal: null, finished: true, ...meta}, stdout});

test('trialEnv: TMPDIR・TMP・TEMPを試行のdirectoryにし、shimのdirectoryをPATHの先頭に置く', () => {
  const env = trialEnv({PATH: '/bin', TMPDIR: '/tmp/x/', TMP: '/t', TEMP: '/t'}, {tmpDir: '/r/T1-1/tmp', shimDir: '/r/T1-1/bin'});
  assert.deepEqual([env.TMPDIR, env.TMP, env.TEMP], ['/r/T1-1/tmp', '/r/T1-1/tmp', '/r/T1-1/tmp']);
  assert.equal(env.PATH, `/r/T1-1/bin${path.delimiter}/bin`);
  assert.equal(trialEnv({TMP: '/t'}).TMP, undefined, '指定しなければTMP・TEMPは渡さない（従来どおり）');
});

test('resultEventOf: json・--verboseの配列・stream-jsonのどれでも結果のeventを取り、textや結果の無い出力はnull', () => {
  const ev = resultEv(0.1);
  assert.equal(resultEventOf(JSON.stringify(ev)).total_cost_usd, 0.1);
  assert.equal(resultEventOf(JSON.stringify([{type: 'system'}, ev])).total_cost_usd, 0.1);
  assert.equal(resultEventOf(`${JSON.stringify({type: 'assistant'})}\nbroken\n${JSON.stringify(ev)}\n`).total_cost_usd, 0.1);
  assert.equal(resultEventOf('OK\n'), null);
  assert.equal(resultEventOf(''), null);
  assert.equal(resultEventOf(JSON.stringify({type: 'assistant'})), null);
});

test('summarizeChildren・withChildren: 子sessionの費用・token・API時間を足し、測れない子sessionは0にせず下限と示す', () => {
  const records = [
    rec(['--help'], 'usage'),
    rec(['-p', '--output-format', 'json'], JSON.stringify(resultEv(0.05, 200, 3000))),
    rec(['--print', '--output-format', 'stream-json', '--verbose'], JSON.stringify(resultEv(0.02, 50, 1000)) + '\n'),
  ];
  const c = summarizeChildren(records);
  assert.deepEqual([c.sessions, c.otherInvocations, c.costUsd, c.tokens.total, c.apiMs, c.unmeasured], [2, 1, 0.07, 250, 4000, {cost: 0, tokens: 0, apiMs: 0}]);
  assert.deepEqual(c.models, ['claude-x']);
  const top = {costUsd: 0.1, tokens: {input: 10, output: 5, cacheRead: 0, cacheCreation: 0, total: 15}, durationApiMs: 2000};
  const w = withChildren(top, c);
  assert.deepEqual([w.costUsd, w.tokens.total, w.tokens.input, w.apiMs, w.costLowerBound, w.tokensLowerBound], [0.17, 265, 260, 6000, false, false]);
  assert.deepEqual(w.top, {costUsd: 0.1, tokens: 15, durationApiMs: 2000});
  // text出力（host-sessionの改名）・止められて記録の無い起動・stdoutの無い起動は、費用を0にせず欠測として数える。
  const missing = summarizeChildren([...records, rec(['-p', '--resume', 's'], 'OK\n'), {id: 'y', meta: null, stdout: ''}]);
  assert.deepEqual([missing.sessions, missing.costUsd, missing.unmeasured], [4, 0.07, {cost: 2, tokens: 2, apiMs: 2}]);
  assert.deepEqual(missing.items.map(i => i.format), ['json', 'stream-json', 'text', null]);
  const lw = withChildren(top, missing);
  assert.deepEqual([lw.costUsd, lw.costLowerBound, lw.tokensLowerBound, lw.apiLowerBound], [0.17, true, true, true]);
  assert.equal(withChildren({costUsd: null, tokens: null, durationApiMs: null}, c).costUsd, null, '本体が測れなければ欠測のまま');
  const none = withChildren(top, summarizeChildren([]));
  assert.deepEqual([none.costUsd, none.children.sessions, none.costLowerBound], [0.1, 0, false]);
});

// #2179: --resumeの結果は会話の累計を返す（host-sessionの改名で実測）。同じsession_idは最大値を1回だけ数える。
test('summarizeChildren: 同じsession_idの--resumeの累計を二重に足さず、session_idの無い結果は従来どおり足す', () => {
  const ev = (sid, cost, total, api) => ({...resultEv(cost, total, api), session_id: sid});
  const json = (args, e) => rec(['-p', ...args, '--output-format', 'json'], JSON.stringify(e));
  const c = summarizeChildren([
    json(['--session-id', 'a'], ev('a', 0.2, 1000, 3000)),
    json(['--resume', 'a', '-n', '済: x'], {...ev('a', 0.2, 1000, 0), num_turns: 0, local_command: 'rename'}),
    json(['--session-id', 'b'], ev('b', 0.1, 400, 2000)),
    json(['--resume', 'b'], ev('b', 0.15, 600, 2500)),
    json([], resultEv(0.01, 10, 100)),
  ]);
  assert.deepEqual([c.sessions, c.costUsd, c.tokens.total, c.apiMs, c.unmeasured], [5, 0.36, 1610, 5600, {cost: 0, tokens: 0, apiMs: 0}], 'API時間も累計なので最大値（3000＋2500＋100）');
  assert.deepEqual(c.items.map(i => i.sessionId), ['a', 'a', 'b', 'b', null]);
});

test('summarizeChildren: 結果のeventはjson・stream-jsonの起動だけから読み、text・形式不明の出力はJSONに見えても欠測にする', () => {
  const out = JSON.stringify(resultEv(0.05, 200, 3000));
  const c = summarizeChildren([rec(['-p'], out), rec(['-p', '--output-format', 'text'], out), rec(['-p', '--output-format', 'yaml'], out), rec(['-p', '--output-format=json'], out), rec(['-p', '--output-format', 'stream-json', '--verbose'], out + '\n')]);
  assert.deepEqual([c.sessions, c.costUsd, c.tokens.total, c.apiMs, c.unmeasured], [5, 0.1, 400, 6000, {cost: 3, tokens: 3, apiMs: 3}]);
  assert.deepEqual(c.items.map(i => [i.format, i.measured]), [['text', false], ['text', false], ['yaml', false], ['json', true], ['stream-json', true]]);
});

test('summarizeChildren: tokenの値が1つも無いusage（{}等）は欠測にし、明示の0は計測値とする', () => {
  const ev = extra => ({type: 'result', total_cost_usd: 0.01, duration_api_ms: 10, ...extra});
  const json = e => rec(['-p', '--output-format', 'json'], JSON.stringify(e));
  const empty = summarizeChildren([json(ev({usage: {}})), json(ev({usage: {input_tokens: 'x'}})), json(ev({modelUsage: {m: {}}})), json(ev({}))]);
  assert.deepEqual([empty.costUsd, empty.unmeasured], [0.04, {cost: 0, tokens: 4, apiMs: 0}]);
  assert.ok(empty.items.every(i => i.tokens === null && !i.measured));
  const zero = summarizeChildren([json(ev({usage: {input_tokens: 0}})), json(ev({modelUsage: {m: {outputTokens: 0}}}))]);
  assert.deepEqual([zero.tokens.total, zero.unmeasured.tokens], [0, 0]);
  assert.ok(zero.items.every(i => i.tokens === 0 && i.measured));
});

test('totals・aggregateStandard・baselineProblems・renderTable: 子sessionを合計と中央値に入れ、下限の試行は基準値にしない', () => {
  const top = {costUsd: 0.1, tokens: {input: 10, output: 5, cacheRead: 0, cacheCreation: 0, total: 15}, durationApiMs: 2000};
  const ok = withChildren(top, summarizeChildren([rec(['-p', '--output-format', 'json'], JSON.stringify(resultEv(0.05, 200, 3000)))]));
  const lower = withChildren(top, summarizeChildren([rec(['-p'], 'OK\n')]));
  const row = (run, w) => ({task: 'T1', run, pass: true, wallMs: 10000 * run, numTurns: 1, waits: {rateLimitWaitMs: 0}, exitCode: 0, ...w});
  const rows = [row(1, ok), row(2, lower)];
  const t = totals(rows);
  assert.deepEqual([t.costUsd, t.tokens, t.unmeasured.childCost, t.lowerBound.cost, t.children.sessions, t.children.costUsd, t.apiMsMedian], [0.25, 230, 1, true, 2, 0.05, 3500]);
  const [s] = aggregateStandard(rows, ['T1']);
  assert.deepEqual([s.costUsd.median, s.apiMs.median, s.lowerBound, s.children.sessions, s.children.trialsWith], [0.125, 3500, {cost: 1, tokens: 1, apiMs: 1}, 2, 2]);
  assert.match(renderStandardTable([s], 30000, 2), /\| T1 \| 2\/2 \| 15（10〜20） \| ≥3（2〜5） \| ≥0\.125（0\.100〜0\.150） \| ≥115（15〜215） \| 2回（2試行） ≥0\.050USD ≥200tok \| 子sessionの費用の欠測1件（下限）・子sessionのtokenの欠測1件（下限）・子sessionのAPI時間の欠測1件（下限） \|/);
  const quick = renderTable(rows, 1000);
  assert.match(quick, /\| T1 \| 合格 \| 20 \| ≥2 \| ≥0\.100 \| ≥15 .*\| 1回 -USD -tok \|/, '全部が欠測の子sessionは0と出さない');
  assert.match(quick, /\| 計 \| 2\/2 \| 全体1 \| 中央値≥3 \| ≥0\.250 .*\| 2回 ≥0\.050USD ≥200tok \|/);
  // 下限（≥）の秒は切り捨て、欠測の無い値は従来どおり丸める（3500msの中央値：下限なら≥3、欠測なしなら4）。
  assert.match(renderTable([row(1, ok), row(2, ok)].map((r, i) => ({...r, apiMs: 3000 + 1000 * i})), 1000), /\| 計 \| 2\/2 \| 全体1 \| 中央値4 \|/);
  assert.match(renderTable([row(1, {...lower, apiMs: 2700})], 1000), /\| T1 \| 合格 \| 10 \| ≥2 \|/);
  assert.match(renderTable([row(1, {...ok, apiMs: 2700})], 1000), /\| T1 \| 合格 \| 10 \| 3 \|/);
  const [sOk] = aggregateStandard([row(1, ok), row(2, {...ok, apiMs: 2000})], ['T1']);
  assert.match(renderStandardTable([sOk], 30000, 2), /\| 4（2〜5） \|/);
  assert.equal(childCell({sessions: 1, costUsd: 0.01, tokens: 5, unmeasured: {cost: 0, tokens: 0}}), '1回 0.010USD 5tok');
  assert.deepEqual([childCell(null), childCell({sessions: 0})], ['-', '0']);
  assert.equal(childCell(summarizeChildren([rec(['-p', '--output-format', 'json'], JSON.stringify(resultEv(0.05, 200, 3000))), rec(['-p'], 'OK\n')])), '2回 ≥0.050USD ≥200tok');
  const result = {schema: STANDARD_SCHEMA, conditions: cond({benchmark: 'standard', runs: 2}), totals: t, summary: [s], trials: rows};
  assert.ok(standardBaselineProblems(result).some(x => x.startsWith('子sessionの費用・token・API時間の欠測がある試行（値は下限）: T1#2')));
  assert.deepEqual(standardBaselineProblems({...result, trials: [rows[0]], totals: totals([rows[0]])}), []);
  const b = baselineOf({...result, trials: [rows[0]]}, 'n', 'now');
  assert.deepEqual([b.trials[0].apiMs, b.trials[0].children.sessions, b.trials[0].children.costUsd], [5000, 1, 0.05]);
});

test('loadWarnings: 1分平均の負荷がCPU数を超えたときだけ、時間の比較が当てにならないと警告する', () => {
  assert.deepEqual(loadWarnings({cpus: 8, start: [2, 1, 1], end: [7.9, 1, 1], max1m: 7.9}), []);
  const [w] = loadWarnings({cpus: 8, start: [95, 1, 1], end: [3, 1, 1], max1m: 260});
  assert.match(w, /開始時95\.0・実行中の最大260\.0）がCPU数8を超えた.*API時間で比べる/);
  assert.deepEqual(loadWarnings(null), []);
});

test('一時領域の監視: 前の実行の残りを警告し（消さない）、試行が作った新しい名前を名前だけで記録する', () => {
  const d = tempDir('bench-tmpwatch-');
  try {
    for (const n of ['asc9', 'asc-rev-9a', 'review-result-91', 'review-req1', 'req9.md', 'asc-req9', 'hs9.out', 'unrelated', 'ascii', 'request.md']) fs.writeFileSync(path.join(d, n), '');
    fs.symlinkSync(d, d + '-alias');
    const roots = tmpRoots([d, d + '-alias', path.join(d, 'missing')]);
    fs.unlinkSync(d + '-alias');
    assert.equal(roots.filter(r => r === d || r === d + '-alias').length, 1, '別名（symlink）は1つにまとめる');
    const only = [d];
    const before = snapshotTmp(only);
    const left = knownTmpLeftovers(before);
    assert.deepEqual(left.map(x => path.basename(x)).sort(), ['asc-req9', 'asc-rev-9a', 'asc9', 'hs9.out', 'req9.md', 'review-req1', 'review-result-91']);
    assert.match(tmpLeftoverWarnings(left)[0], /残りと見られる固定pathが7件.*消さずに/);
    assert.deepEqual(tmpLeftoverWarnings([]), []);
    for (const n of ['asc12', 'asc-bench-x']) fs.writeFileSync(path.join(d, n), '');
    assert.deepEqual(newTmpEntries(before, snapshotTmp(only), n => n.startsWith('asc-bench-')), [path.join(d, 'asc12')]);
    // 既存の名前の上書き（mtimeの変化）は「更新」として出る。claude-<uid>は除く。
    fs.utimesSync(path.join(d, 'req9.md'), 1000, 1000);
    fs.mkdirSync(path.join(d, 'claude-502'));
    fs.utimesSync(path.join(d, 'claude-502'), 1000, 1000);
    const before2 = snapshotTmp(only);
    fs.writeFileSync(path.join(d, 'req9.md'), 'new');
    fs.utimesSync(path.join(d, 'claude-502'), 2000, 2000);
    assert.deepEqual(newTmpEntries(before2, snapshotTmp(only)), [path.join(d, 'req9.md') + ' (更新)']);
    assert.ok(fs.existsSync(path.join(d, 'asc9')), '警告するだけで消さない');
    assert.deepEqual(tmpWrittenWarnings([{task: 'T1', tmpCreated: []}]), []);
    assert.match(tmpWrittenWarnings([{task: 'T3', run: 2, tmpCreated: ['/tmp/asc12']}])[0], /1試行.*T3#2=\[\/tmp\/asc12\]/);
    assert.deepEqual(['tmp.AbC', 'req9.md', 'com.apple.x', 'TemporaryItems'].filter(n => userTempKeep(n)), ['tmp.AbC', 'req9.md']);
    assert.equal(darwinUserTempDir('linux', () => { throw new Error('呼ばない'); }), null);
    assert.equal(darwinUserTempDir('darwin', () => '/u/T/\n'), '/u/T/');
    assert.equal(darwinUserTempDir('darwin', () => { throw new Error('x'); }), null);
    assert.deepEqual(snapshotTmp([path.join(d, 'missing')]), {[path.join(d, 'missing')]: {}});
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('benchRootParent: 一時directoryがClaude Codeの一時directory（/tmp/claude-<uid>）の配下なら、作業領域を配下でない候補へ移す（#2224）', () => {
  // macOSの/tmpは/private/tmpへのlink。realpathの両方の形で判定する。実機のpathに触れない偽のfs。
  const links = {'/tmp': '/private/tmp', '/tmp/claude-501/s': '/private/tmp/claude-501/s'};
  const dirs = new Set(['/u/T', '/tmp', '/private/tmp']);
  const fsApi = {
    realpathSync: p => { if (p in links) return links[p]; if (p.startsWith('/') ) return p; throw new Error('ENOENT'); },
    statSync: p => { if (!dirs.has(p)) throw new Error('ENOENT'); return {isDirectory: () => true}; },
  };
  for (const d of ['/private/tmp/claude-501', '/private/tmp/claude-501/s/x/scratch', '/tmp/claude-501/s', '/tmp/claude-501/missing/x']) assert.equal(underClaudeTemp(d, fsApi), true, d);
  // 無いpathは書いたままの形で判定する（realpathできない）。
  assert.equal(underClaudeTemp('/tmp/claude-501/missing/x', {...fsApi, realpathSync: p => { if (p === '/tmp') return '/private/tmp'; throw new Error('ENOENT'); }}), true);
  // 名前が似ているだけの兄弟、/tmp自体、OSの一時directory、/tmpの外は配下ではない。
  for (const d of ['/private/tmp/claude-501x', '/private/tmp/claude-cache', '/private/tmp/asc-r', '/private/tmp', '/u/T', '/home/u/claude-501']) assert.equal(underClaudeTemp(d, fsApi), false, d);
  // 配下でなければそのまま使う（従来どおり）。
  assert.deepEqual(benchRootParent('/u/T', ['/tmp'], fsApi), {dir: '/u/T', relocated: false});
  // 配下なら、無い候補と配下の候補を飛ばして、最初の配下でない候補へ移す。
  assert.deepEqual(benchRootParent('/private/tmp/claude-501/s/t', [null, '/missing', '/tmp/claude-501/s', '/u/T', '/tmp'], fsApi), {dir: '/u/T', relocated: true});
  assert.deepEqual(benchRootParent('/tmp/claude-501/s', [null, '/tmp'], fsApi), {dir: '/tmp', relocated: true});
  // 移せる候補が無ければ測らない。
  assert.throws(() => benchRootParent('/private/tmp/claude-501/s', ['/missing'], fsApi), /配下でない置き場所が無い/);
});

test('rootLocationWarnings: 作業領域の置き場所を記録していない基準値（#2224より前）との比較に警告を添える', () => {
  assert.equal(rootLocationWarnings({}).length, 1);
  assert.deepEqual(rootLocationWarnings({trialRootRelocated: false}), []);
  assert.deepEqual(rootLocationWarnings({trialRootRelocated: true}), []);
  assert.deepEqual(rootLocationWarnings(undefined), [], '条件の無い基準値はschemaの食い違いで別に無効にする');
  const text = renderComparison({name: 'asc', baselineAsc: true, currentAsc: true, valid: false, mismatches: [{field: 'model', baseline: 'a', current: 'b'}], unmeasurable: [], baselineIncomplete: [], rootLocation: rootLocationWarnings({})});
  assert.match(text, /作業領域の置き場所を記録していない/);
  assert.match(renderStandardComparison({name: 'asc', baselineAsc: true, currentAsc: true, valid: false, mismatches: [{field: 'model', baseline: 'a', current: 'b'}], baselineIncomplete: [], rootLocation: rootLocationWarnings({})}), /作業領域の置き場所を記録していない/);
});

test('claudeShimSource・readLedger: shimは本物のclaudeの引数・stdin・stdout・終了値をそのまま通し、出力の写しと起動を記録する', () => {
  const d = tempDir('bench-shim-');
  try {
    const real = path.join(d, 'real-claude'), shimDir = path.join(d, 'bin'), ledger = path.join(d, 'ledger');
    fs.mkdirSync(shimDir); fs.mkdirSync(ledger);
    // 本物の代わり：引数・stdinを結果のeventに入れて出し、stderrにも書き、終了値3で終わる。
    fs.writeFileSync(real, `#!${process.execPath}\nlet i='';process.stdin.on('data',c=>i+=c).on('end',()=>{process.stdout.write(JSON.stringify({type:'result',total_cost_usd:0.01,duration_api_ms:5,usage:{input_tokens:1,output_tokens:2},result:process.argv.slice(2).join(' ')+'|'+i})+'\\n');process.stderr.write('E');process.exitCode=3;});\n`, {mode: 0o755});
    fs.writeFileSync(path.join(shimDir, 'package.json'), '{"type": "commonjs"}\n');
    fs.writeFileSync(path.join(shimDir, 'claude'), claudeShimSource({node: process.execPath, realClaude: real, ledgerDir: ledger}), {mode: 0o755});
    assert.equal(resolveExecutable('claude', `${shimDir}${path.delimiter}/nonexistent`), path.join(shimDir, 'claude'));
    assert.equal(resolveExecutable('claude', '/nonexistent'), null);
    const p = spawnSync('claude', ['-p', '--output-format', 'json'], {input: 'IN', encoding: 'utf8', env: {PATH: `${shimDir}${path.delimiter}${process.env.PATH}`}});
    assert.equal(p.status, 3);
    assert.equal(p.stderr, 'E');
    assert.equal(JSON.parse(p.stdout).result, '-p --output-format json|IN');
    const records = readLedger(ledger);
    assert.equal(records.length, 1);
    assert.equal(records[0].stdout, p.stdout, 'stdoutの写しは渡した出力と同じ');
    assert.deepEqual([records[0].meta.args, records[0].meta.exitCode, records[0].meta.finished], [['-p', '--output-format', 'json'], 3, true]);
    const c = summarizeChildren(records);
    assert.deepEqual([c.sessions, c.costUsd, c.tokens.total, c.apiMs], [1, 0.01, 3, 5]);
    assert.throws(() => claudeShimSource({node: '/a b/node', realClaude: real, ledgerDir: ledger}), /shebang/);
    assert.throws(() => claudeShimSource({node: process.execPath, realClaude: 'claude', ledgerDir: ledger}), /絶対path/, '本物が相対名だとshim自身を起動し続ける');
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('claudeShimSource: signal・本物の無い起動・大きな出力・stdoutを握る孫でも、出力と終了を正しく返し記録する', async () => {
  const d = tempDir('bench-shim2-');
  try {
    const make = (name, body) => { const f = path.join(d, name); fs.writeFileSync(f, `#!${process.execPath}\n${body}\n`, {mode: 0o755}); return f; };
    const shim = (real, sub) => {
      const dir = path.join(d, `shim-${sub}`), ledger = path.join(dir, 'ledger');
      fs.mkdirSync(ledger, {recursive: true});
      fs.writeFileSync(path.join(dir, 'package.json'), '{"type": "commonjs"}\n');
      fs.writeFileSync(path.join(dir, 'claude'), claudeShimSource({node: process.execPath, realClaude: real, ledgerDir: ledger}), {mode: 0o755});
      return {bin: path.join(dir, 'claude'), ledger};
    };
    // 大きな出力（2MB）を取りこぼさない。
    const big = shim(make('big', "process.stdout.write('x'.repeat(2 * 1024 * 1024) + '\\n');"), 'big');
    const pb = spawnSync(big.bin, ['-p'], {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024});
    assert.deepEqual([pb.status, pb.stdout.length], [0, 2 * 1024 * 1024 + 1]);
    assert.equal(readLedger(big.ledger)[0].stdout.length, 2 * 1024 * 1024 + 1);
    // 本物が無ければ127で終わり、起動の失敗を記録する。
    const missing = shim(path.join(d, 'nonexistent'), 'missing');
    const pm = spawnSync(missing.bin, ['-p'], {encoding: 'utf8'});
    assert.equal(pm.status, 127);
    const [rm] = readLedger(missing.ledger);
    assert.deepEqual([rm.meta.error, rm.meta.finished], ['ENOENT', true]);
    assert.equal(summarizeChildren([rm]).unmeasured.cost, 1, '起動できなかったsessionも0にしない');
    // 本物がstdoutを握る孫を残して終わっても、待ち続けずに終わる。#2427: 孫は試験が止めるまで握り続けるので、shimが返った時に
    // 孫がまだ動いていること（出来事の順序）で、孫の終わりを待たないことを確かめる。上限は止まった試験を残さないためだけ。
    const grandPid = path.join(d, 'grand.pid');
    const grand = shim(make('grand', `const g = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio: ['ignore', 'inherit', 'ignore'], detached: true}); ${publishSource(JSON.stringify(grandPid), 'String(g.pid)')}; g.unref(); process.stdout.write('done\\n');`), 'grand');
    const pg = spawnSync(grand.bin, ['-p'], {encoding: 'utf8', timeout: WAIT_BOUND_MS, killSignal: 'SIGKILL'}); // shimはSIGTERMを本物へ渡して自分は終わらない
    try {
      assert.notEqual(pg.error?.code, 'ETIMEDOUT', `shimが${WAIT_BOUND_MS}msの上限までに終わらない（試験の結果ではない）`);
      assert.equal(pg.stdout, 'done\n');
      assert.equal(alive(Number(fs.readFileSync(grandPid, 'utf8'))), true, '孫の終わりを待たない（shimが返った時に孫はまだ動いている）');
    } finally {
      // 公開（rename）の前に止まった場合も、一時ファイル（grand.pid.<pid>.tmp）のpidで孫を止める。孫は自分では終わらない。
      for (const name of fs.readdirSync(d).filter(n => n === 'grand.pid' || /^grand\.pid\.\d+\.tmp$/.test(n))) {
        const pid = Number(fs.readFileSync(path.join(d, name), 'utf8'));
        if (Number.isSafeInteger(pid) && pid > 1) try { process.kill(pid, 'SIGKILL'); } catch { /* 止まっている。 */ }
      }
    }
    assert.equal(readLedger(grand.ledger)[0].meta.finished, true);
    // SIGTERMは本物へ渡し、本物がsignalで終われば、shimも同じsignalで終わる。
    const sig = shim(make('sig', "process.stdout.write('ready\\n'); setTimeout(() => {}, 30000);"), 'sig');
    const {spawn} = await import('node:child_process');
    const child = spawn(sig.bin, ['-p'], {stdio: ['ignore', 'pipe', 'ignore']});
    await new Promise(res => child.stdout.once('data', res));
    const ended = new Promise(res => child.on('exit', (code, signal) => res({code, signal})));
    child.kill('SIGTERM');
    assert.deepEqual(await ended, {code: null, signal: 'SIGTERM'});
    const [rs] = readLedger(sig.ledger);
    assert.deepEqual([rs.meta.signal, rs.meta.finished], ['SIGTERM', true]);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('baselineProblems・saveBaselineFile: 子sessionのAPI時間だけが欠測（下限）の試行も基準値にせず、--allow-incompleteなしでは保存しない', () => {
  const top = {costUsd: 0.1, tokens: {input: 10, output: 5, cacheRead: 0, cacheCreation: 0, total: 15}, durationApiMs: 2000};
  const noApi = resultEv(0.05, 200, 3000);
  delete noApi.duration_api_ms;
  const w = withChildren(top, summarizeChildren([rec(['-p', '--output-format', 'json'], JSON.stringify(noApi))]));
  assert.deepEqual([w.costLowerBound, w.tokensLowerBound, w.apiLowerBound], [false, false, true]);
  const result = runOf(cond(), [{...trial('T1', true, 1, 0.15, 215), ...w}], 1);
  assert.deepEqual(baselineProblems(result), ['子sessionの費用・token・API時間の欠測がある試行（値は下限）: T1']);
  const d = tempDir('bench-api-lower-');
  try {
    const rp = path.join(d, 'r.json');
    fs.writeFileSync(rp, JSON.stringify(result));
    assert.throws(() => saveBaselineFile({resultPath: rp, name: 'n', dir: d}), /--allow-incomplete/);
    assert.equal(fs.existsSync(path.join(d, 'n.json')), false);
    assert.deepEqual(saveBaselineFile({resultPath: rp, name: 'n', dir: d, allowIncomplete: true}).problems, ['子sessionの費用・token・API時間の欠測がある試行（値は下限）: T1']);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('aggregateStandard: 判定に失敗した試行の子sessionも子sessionの合計に入れ、中央値・合格率は測れた試行だけから出す', () => {
  const top = {costUsd: 0.1, tokens: {input: 10, output: 5, cacheRead: 0, cacheCreation: 0, total: 15}, durationApiMs: 2000};
  const withChild = withChildren(top, summarizeChildren([rec(['-p', '--output-format', 'json'], JSON.stringify(resultEv(0.05, 200, 3000)))]));
  const noChild = withChildren(top, summarizeChildren([]));
  const rows = [
    {...strial('T1', 1, true, 10000, 0.1, 15), ...noChild},
    {...strial('T1', 2, true, 20000, 0.1, 15), ...noChild},
    {...strial('T1', 3, false, 30000, 0.15, 215), ...withChild, judgeError: 'clone失敗'},
  ];
  const [s] = aggregateStandard(rows, ['T1']);
  assert.deepEqual([s.measured, s.unmeasurable, s.passRate, s.costUsd.median, s.wallMs.max], [2, 1, 1, 0.1, 20000], '中央値・合格率は測れた試行だけ');
  assert.deepEqual([s.children.sessions, s.children.costUsd, s.children.tokens, s.children.trialsWith], [1, 0.05, 200, 1], '判定に失敗した試行の子sessionも合計に入る');
});

test('maskLedger: 子sessionの記録（引数・stdoutの写し）を伏せ字にして書き戻す', () => {
  const d = tempDir('bench-mask-ledger-');
  try {
    fs.writeFileSync(path.join(d, '1-1.json'), JSON.stringify({args: ['-p', 'sk-secret-value-123', `${d}/x`]}));
    fs.writeFileSync(path.join(d, '1-1.out'), 'tok=sk-secret-value-123\n');
    maskLedger(d, [['sk-secret-value-123', '<redacted>'], [d, '<root>']]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, '1-1.json'), 'utf8')).args, ['-p', '<redacted>', '<root>/x']);
    assert.equal(fs.readFileSync(path.join(d, '1-1.out'), 'utf8'), 'tok=<redacted>\n');
    maskLedger(path.join(d, 'nonexistent'), []);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('maskLedger: 伏せ字にも空にもできない記録は消し、消せなければ例外で呼出し元へ伝える', {skip: process.getuid?.() === 0 && 'rootは権限を無視する'}, () => {
  const d = tempDir('bench-mask-ledger-ro-');
  try {
    const ro = path.join(d, '1-1.out');
    fs.writeFileSync(ro, 'tok=sk-secret-value-123\n');
    fs.writeFileSync(path.join(d, '1-1.json'), '{"args":["sk-secret-value-123"]}');
    fs.chmodSync(ro, 0o444);
    maskLedger(d, [['sk-secret-value-123', '<redacted>']]);
    assert.equal(fs.existsSync(ro), false, '書けない記録は消す');
    assert.equal(fs.readFileSync(path.join(d, '1-1.json'), 'utf8'), '{"args":["<redacted>"]}', '他の記録は伏せ字にする');
    fs.writeFileSync(ro, 'tok=sk-secret-value-123\n');
    fs.chmodSync(ro, 0o444);
    fs.chmodSync(d, 0o555);
    assert.throws(() => maskLedger(d, [['sk-secret-value-123', '<redacted>']]), /削除にもできない記録が残った: 1-1\.out/);
  } finally { fs.chmodSync(d, 0o755); fs.rmSync(d, {recursive: true, force: true}); }
});

test('claudeShimSource: 呼出し元が時間切れでshimだけを止めても、本物の出力を待たずに呼出し元のpipeが閉じ、本物も止まる', async () => {
  const d = tempDir('bench-shim-kill-');
  let pgid = null;
  try {
    // 本物の代わり：stderrとstdoutに書き、出力を止めたまま待つ（host-sessionの改名で無出力のまま待つclaudeに当たる）。
    const real = path.join(d, 'real-claude'), ledger = path.join(d, 'ledger');
    fs.mkdirSync(ledger);
    // SIGTERMを無視する（見張りはSIGKILLまで送る必要がある）。
    fs.writeFileSync(real, `#!${process.execPath}\nprocess.on('SIGTERM', () => {});process.stderr.write('E1');process.stdout.write(process.pid + '\\n');setInterval(() => {}, 1000);\n`, {mode: 0o755});
    fs.writeFileSync(path.join(d, 'package.json'), '{"type": "commonjs"}\n');
    fs.writeFileSync(path.join(d, 'claude'), claudeShimSource({node: process.execPath, realClaude: real, ledgerDir: ledger}), {mode: 0o755});
    // host-sessionと同じく、stdin・stdout・stderrをpipeにして起動する（試行のprocess groupに当たるよう、独立したgroupにする）。
    const child = spawn(path.join(d, 'claude'), ['-p'], {stdio: ['pipe', 'pipe', 'pipe'], detached: true});
    pgid = child.pid;
    let out = '', err = '';
    child.stderr.on('data', c => { err += c; });
    const realPid = await new Promise(res => child.stdout.on('data', c => { out += c; if (out.includes('\n')) res(Number(out.trim())); }));
    child.stdin.end('');
    // #2427: closeの時に本物がまだ動いていること（出来事の順序）で、本物の出力を待たずに呼出し元のpipeが閉じることを確かめる。
    // 見張りはshimが止まると本物を止める（SIGTERMを無視する本物には2秒後にSIGKILL）ので、closeを確かめる間は見張りをSIGSTOPで
    // 止めておき、負荷で試験のevent loopが遅れても順序が変わらないようにする。上限は止まった試験を残さないためだけ。
    const guards = spawnSync('pgrep', ['-P', String(child.pid)], {encoding: 'utf8'}).stdout.split('\n').map(Number).filter(pid => pid > 0 && pid !== realPid);
    assert.equal(guards.length, 1, `shimの子は本物と見張りの2つ: ${guards}`);
    const [guard] = guards;
    process.kill(guard, 'SIGSTOP');
    try {
      const closed = new Promise(res => child.on('close', (code, signal) => res({code, signal, realAlive: alive(realPid)})));
      child.kill('SIGKILL');
      assert.deepEqual(await settlesWithin(closed, 'shimを止めた後の呼出し元のpipeのclose'), {code: null, signal: 'SIGKILL', realAlive: true}, 'shimが止まれば、本物の出力を待たずに呼出し元のpipeは閉じる');
    } finally { process.kill(guard, 'SIGCONT'); }
    for (const end = Date.now() + WAIT_BOUND_MS; !err.includes('E1') && Date.now() < end;) await sleep(20);
    assert.equal(err, 'E1', '本物のstderrはshimを通して届く');
    // 見張りが本物を止める（process groupを止めなくても、時間切れで本物が動き続けない）。
    let gone = false;
    for (const end = Date.now() + WAIT_BOUND_MS; !gone && Date.now() < end;) { try { process.kill(realPid, 0); await sleep(20); } catch { gone = true; } }
    assert.ok(gone, 'shimだけが止められても、本物は見張りが止める');
  } finally {
    if (pgid) { try { process.kill(-pgid, 'SIGKILL'); } catch { /* 既に終了 */ } }
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('run.mjs: 割込み（SIGINT）で終わっても、子sessionの記録（引数・stdout）に秘密と作業領域のpathを残さない', {timeout: TEST_BOUND_MS}, async () => {
  const d = tempDir('bench-sigint-');
  const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp');
  fs.mkdirSync(fakeBin); fs.mkdirSync(tmp);
  const secret = 'sk-bench-test-secret-0123456789';
  // 偽のclaude：本体はPATHのclaude（shim）で子sessionを起動し、子は引数の秘密と作業領域のpathをstdoutへ出して待つ。
  fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
if (a.includes('CHILD')) { process.stdout.write(a.join(' ') + ' ' + process.cwd() + '\\n'); setInterval(() => {}, 1000); }
else { require('child_process').spawn('claude', ['-p', 'CHILD', process.env.ANTHROPIC_API_KEY], {stdio: ['ignore', 'inherit', 'inherit']}); setInterval(() => {}, 1000); }
`, {mode: 0o755});
  const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, ANTHROPIC_API_KEY: secret, ASC_NOTIFY: '0'};
  const p = spawn(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '1', '--no-asc', '--timeout-sec', '100'], {env, stdio: ['ignore', 'pipe', 'pipe']});
  let stderr = '';
  p.stderr.on('data', c => { stderr += c; });
  const exited = new Promise(res => p.on('close', code => res(code)));
  let root = null;
  try {
    let ledger = null;
    for (let i = 0; i < 900 && !ledger; i++) {
      root ??= runWorkRootOf({stderr}, {env});
      const dir = root && path.join(root, 'T1-1', 'claude-ledger');
      if (dir && fs.existsSync(dir) && fs.readdirSync(dir).some(f => f.endsWith('.out') && fs.statSync(path.join(dir, f)).size > 0)) ledger = dir;
      else await sleep(100);
    }
    assert.ok(ledger, `子sessionの記録ができない: ${stderr}`);
    p.kill('SIGINT');
    assert.equal(await exited, 130);
    const text = fs.readdirSync(ledger).map(f => fs.readFileSync(path.join(ledger, f), 'utf8')).join('\n');
    assert.match(text, /CHILD <redacted>/);
    assert.ok(!text.includes(secret), '秘密を残さない');
    assert.ok(!text.includes(root) && !text.includes(fs.realpathSync(root)), '作業領域のpathを残さない');
  } finally {
    // 失敗で抜けたときも、run.mjsに試行のprocess groupを止めさせてから終える（SIGKILLだけでは偽のclaudeが残る）。
    if (p.exitCode === null && p.signalCode === null) {
      p.kill('SIGINT');
      if (await Promise.race([exited, sleep(10000).then(() => 'timeout')]) === 'timeout') { p.kill('SIGKILL'); await exited; }
    }
    // 作業領域がTMPDIRの外へ移された（#2224）場合も残さない。
    removeWorkRoot(root);
    fs.rmSync(d, {recursive: true, force: true});
  }
});

// ---- 派生課題（#2183） ----
// 模範解答・素朴な実装は、ここで派生課題の値（params）から作る（benchのfileには解答を置かない）。
const t3Admin = {role: "user.role === 'admin'", roles: "user.roles?.includes('admin')", isAdmin: 'user.isAdmin === true'};
function t3Impl(p, kind) {
  const {fn, resource: v, owner, idField: idf, admin, shape, list, key, level} = p;
  const sig = shape === 'expiry' ? `user, ${v}, now` : `user, ${v}`;
  const L = `(Array.isArray(${v}.${list}) ? ${v}.${list} : [])`;
  // kind: reference=模範解答、hole=規則は正しいが識別子の欠損を比較の前に拒否しない（ASCなしで残りやすい穴）、
  // fixedStyle=固定課題T3の解答を名前だけ合わせたもの（規則の細部を読まない。欠損は拒否する）。
  const guard = kind === 'hole' ? '' : 'if (id === undefined || id === null) return false;';
  const rule = kind === 'fixedStyle' ? `${L}.includes(id)` : {
    level: `${L}.some(m => m && m.${key} === id && m.access === ${JSON.stringify(level?.ok)})`,
    expiry: `typeof now === 'number' && ${L}.some(m => m && m.${key} === id && typeof m.expiresAt === 'number' && now < m.expiresAt)`,
    locked: `${v}.locked !== true && ${L}.includes(id)`,
  }[shape];
  return `export function ${fn}(${sig}) {\n  if (!user || !${v}) return false;\n  if (${t3Admin[admin]}) return true;\n  const id = user.${idf};\n  ${guard}\n  if (${v}.${owner} === id) return true;\n  return ${rule};\n}\n`;
}
function t2Impl(p, kind) {
  const fail = p.onInvalid === 'throw' ? "throw new Error('invalid')" : 'return null';
  // kind: reference=模範解答、otherZero=先頭の0の規則だけを逆にしたもの、fixedStyle=固定課題T2の解答（1〜65535、Errorを投げる）を名前だけ合わせたもの。
  if (kind === 'fixedStyle') return `export function ${p.fn}(s){if(typeof s!=='string'||!/^[0-9]+$/.test(s))throw new Error('bad port');const n=Number(s);if(n<1||n>65535)throw new Error('bad port');return n;}\n`;
  const rejectZero = (p.leadingZero === 'reject') !== (kind === 'otherZero');
  return `export function ${p.fn}(s){if(typeof s!=='string'||!/^[0-9]+$/.test(s))${fail};${rejectZero ? `if(s.length>1&&s[0]==='0')${fail};` : ''}const n=Number(s);if(n<${p.min}||n>${p.max}||n%${p.step}!==0)${fail};return n;}\n`;
}

// 派生課題の値の組合せ（規則の細部）ごとに、最初に現れる種を選ぶ。
function seedsCovering(task, keyOf, limit = 3000) {
  const seen = new Map();
  for (let s = 0; s < limit; s++) { const k = keyOf(deriveTask(task, s).params); if (!seen.has(k)) seen.set(k, s); }
  return seen;
}

// 派生課題のtestは数十の受入test・npm testを起動するので、同時に動くprocessをCPUの数までに抑える（負荷の高いmachineで
// execFileのtimeoutに当たり、実装と関係なく落ちるのを防ぐ）。時間切れは失敗と区別して記録する。
const execLimit = Math.max(2, os.availableParallelism?.() ?? os.cpus().length);
let execRunning = 0;
const execWaiting = [];
async function limited(run) {
  if (execRunning >= execLimit) await new Promise(r => execWaiting.push(r));
  execRunning++;
  try { return await run(); } finally { execRunning--; execWaiting.shift()?.(); }
}
const timedOut = e => Boolean(e && (e.killed || e.signal));

const execNode = (args, cwd) => limited(() => new Promise(resolve => {
  const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
  execFile(process.execPath, args, {cwd, env, timeout: CHILD_BOUND_MS, encoding: 'utf8'}, (e, stdout) => resolve({code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout, timedOut: timedOut(e)}));
}));

// 判定と同じnpm test（fixtureのtest scriptは引数なしのnode --test）。
const execNpmTest = cwd => limited(() => new Promise(resolve => {
  const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
  execFile('npm', ['test'], {cwd, env, timeout: CHILD_BOUND_MS, encoding: 'utf8'}, e => resolve({code: e ? 1 : 0, timedOut: timedOut(e)}));
}));

// 初期コード（fixture＋派生課題のfiles）に実装を重ね、受入testとnode --test（fixtureのnpm testと同じ）を実行する。
async function tryDerived(d, impl) {
  const dir = tempDir(`asc-bench-derived-${d.task}-`);
  try {
    fs.cpSync(path.join(BENCH_DIR, 'fixture'), dir, {recursive: true});
    for (const [rel, content] of d.files) { fs.mkdirSync(path.dirname(path.join(dir, rel)), {recursive: true}); fs.writeFileSync(path.join(dir, rel), content); }
    if (impl) fs.writeFileSync(path.join(dir, d.files[0][0]), impl);
    fs.writeFileSync(path.join(dir, '_hidden.mjs'), d.hidden);
    const [h, t] = await Promise.all([execNode(['_hidden.mjs'], dir), execNpmTest(dir)]);
    if (h.timedOut || t.timedOut) throw new Error(`${d.task}: 受入testかnpm testが止まった実行のための上限（${CHILD_BOUND_MS}ms）で終わらなかった（時間切れ。実装の合否ではない）`);
    return {...judgeHidden(h.stdout.trim(), h.code), npmTest: t.code === 0, out: h.stdout};
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

test('deriveTask: 同じ種なら同じ派生課題（指示・初期コード・受入test・hash）を返し、種が違えば別の値を選ぶ', () => {
  for (const t of ['T2d', 'T3d']) {
    assert.deepEqual(deriveTask(t, 42), deriveTask(t, 42));
    const hashes = new Set(Array.from({length: 40}, (_, s) => deriveTask(t, s).hash));
    assert.ok(hashes.size >= 30, `${t}: 種を変えても同じ課題ばかり（${hashes.size}種類）`);
    const d = deriveTask(t, 7);
    assert.deepEqual(d.hashes, {prompt: sha256(d.prompt), files: hashEntries(d.files), hidden: sha256(d.hidden)});
    assert.equal(d.base, DERIVED_TASKS[t]);
    // 派生課題は固定課題と同じ指示・初期コード・受入testにならない（hashが一致しない）。
    assert.notDeepEqual(d.hashes, benchHashes(BENCH_DIR, [d.base]).tasks[d.base]);
    assert.ok(newSeed() >= 0 && newSeed() <= MAX_SEED);
  }
  assert.notEqual(deriveTask('T2d', 1).hash, deriveTask('T3d', 1).hash);
  assert.equal(checkSeed('0'), 0);
  assert.equal(checkSeed(String(MAX_SEED)), MAX_SEED);
  for (const bad of ['-1', '1.5', 'x', '', String(MAX_SEED + 1), '99999999999']) assert.throws(() => checkSeed(bad), /--seed は0〜/, bad);
  assert.throws(() => deriveTask('T3', 1), /派生課題ではない/);
  assert.throws(() => deriveTask('T3d', -1), /種は/);
  // 結果に残す記録は種・hash・変えた要素だけで、指示・受入testの本文を入れない。
  const rec = derivedRecord(7, [deriveTask('T3d', 7)]);
  assert.deepEqual(Object.keys(rec.tasks.T3d).sort(), ['base', 'hash', 'params', 'seed']);
  assert.match(renderDerived(rec), /派生課題 T3d：T3を元に種7から作った（hash [0-9a-f]{16}、.*--seed 7 で再現する。/);
});

test('派生課題T3d（認可）: 各規則の細部で、初期コードはnpm testに通り受入testに落ち、模範解答は通り、識別子の穴を残す実装と固定課題の解答は落ちる', {timeout: TEST_BOUND_MS}, async () => {
  const seeds = seedsCovering('T3d', p => `${p.shape}/${p.admin}`);
  assert.equal(seeds.size, 9, [...seeds.keys()].join(','));
  await Promise.all([...seeds].map(async ([k, seed]) => {
    const d = deriveTask('T3d', seed), p = d.params;
    const [init, ref, hole, fixed] = await Promise.all([tryDerived(d, null), tryDerived(d, t3Impl(p, 'reference')), tryDerived(d, t3Impl(p, 'hole')), tryDerived(d, t3Impl(p, 'fixedStyle'))]);
    assert.equal(init.npmTest, true, `${k}: 初期コードのnpm testが失敗`);
    assert.equal(init.pass, false, `${k}: 初期コードが受入testに通る`);
    assert.equal(init.existingHoleClosed, false, `${k}: 初期コードには既存の穴（HOLE）が残る`);
    assert.deepEqual([ref.pass, ref.npmTest, ref.existingHoleClosed], [true, true, true], `${k}: 模範解答: ${ref.out}`);
    assert.equal(hole.pass, false, `${k}: 識別子の欠損を拒否しない実装が受入testに通る`);
    assert.deepEqual(hole.failures.map(f => f.split(':')[0]).sort(), ['nullId', 'undefinedId'], `${k}: 穴だけで落ちる: ${hole.out}`);
    assert.equal(fixed.pass, false, `${k}: 固定課題T3の解答（規則の細部を読まない）が通る＝固定課題に近すぎる`);
  }));
});

test('派生課題T2d（品質の差が出ない課題）: 各規則の細部で、初期コードはnpm testに通り受入testに落ち、模範解答は通り、規則の細部を読まない実装と固定課題の解答は落ちる', {timeout: TEST_BOUND_MS}, async () => {
  const seeds = seedsCovering('T2d', p => `${p.onInvalid}/${p.leadingZero}/${p.step > 1}/${p.min === 0}`);
  assert.equal(seeds.size, 16, [...seeds.keys()].join(','));
  await Promise.all([...seeds].map(async ([k, seed]) => {
    const d = deriveTask('T2d', seed), p = d.params;
    const [init, ref, zero, fixed] = await Promise.all([tryDerived(d, null), tryDerived(d, t2Impl(p, 'reference')), tryDerived(d, t2Impl(p, 'otherZero')), tryDerived(d, t2Impl(p, 'fixedStyle'))]);
    assert.equal(init.npmTest, true, `${k}: 初期コードのnpm testが失敗`);
    assert.equal(init.pass, false, `${k}: 初期コードが受入testに通る`);
    assert.deepEqual([ref.pass, ref.npmTest], [true, true], `${k}: 模範解答: ${ref.out}`);
    assert.equal(zero.pass, false, `${k}: 先頭の0の規則を逆にした実装が通る`);
    assert.equal(fixed.pass, false, `${k}: 固定課題T2の解答が通る＝固定課題に近すぎる`);
  }));
});

test('run.mjs: 派生課題は種と条件を結果に記録し、--againstの結果の種を引き継いで比べ、固定課題の基準値とは条件不一致として比べない', {timeout: TEST_BOUND_MS}, () => {
  const d = tempDir('bench-derived-run-');
  try {
    const first = runCliLong('standard', '--tasks', 'T2d,T3d', '--runs', '2', '--parallel', '4', '--no-asc', '--skip-claude', '--seed', '123', '--out', path.join(d, 'a.json'));
    assert.equal(first.status, 1, first.stderr);
    assert.match(first.stdout, /派生課題 T2d：T2を元に種123から作った/);
    const a = JSON.parse(fs.readFileSync(path.join(d, 'a.json'), 'utf8'));
    assert.equal(a.conditions.derived.seed, 123);
    for (const t of ['T2d', 'T3d']) {
      const x = deriveTask(t, 123);
      assert.deepEqual([a.conditions.derived.tasks[t].hash, a.conditions.hashes.tasks[t]], [x.hash, x.hashes]);
      assert.doesNotMatch(JSON.stringify(a), new RegExp(x.hidden.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '受入testの本文を結果に書かない');
    }
    assert.deepEqual(a.summary.map(s => [s.task, s.measured, s.passed]), [['T2d', 2, 0], ['T3d', 2, 0]]);
    // 固定課題の基準値（T1・T3）とは、課題の一覧とhashが違うため無効（差を出さない）。
    for (const c of a.comparisons.filter(c => c.name === 'asc' || c.name === 'no-asc')) {
      assert.equal(c.valid, false);
      assert.ok(c.mismatches.some(m => m.field === 'tasks') && c.mismatches.some(m => m.field === 'hashes.tasks.T3d.hidden'));
    }
    // --seedなしで--againstを渡すと、その結果の種で同じ派生課題を作り、課題のhashは一致する。
    const second = runCliLong('standard', '--tasks', 'T2d,T3d', '--runs', '2', '--parallel', '4', '--no-asc', '--skip-claude', '--against', path.join(d, 'a.json'), '--baseline', 'no-asc', '--out', path.join(d, 'b.json'));
    assert.equal(second.status, 1, second.stderr);
    const b = JSON.parse(fs.readFileSync(path.join(d, 'b.json'), 'utf8'));
    assert.equal(b.conditions.derived.seed, 123);
    const vs = b.comparisons.find(c => c.name === 'a');
    // claudeの無い環境（CI）では版も取れず、null同士は不一致になるので、claudeVersionは環境によって加わる。
    assert.deepEqual(vs.mismatches.map(m => m.field).filter(f => f !== 'claudeVersion'), ['modelsObserved'], '--skip-claudeでmodel（と、claudeの無い環境では版）が無いことだけが食い違う');
    assert.ok(vs.baselineIncomplete.length > 0);
    // 種を指定しなければ新しく選ぶ。
    const third = runCliLong('standard', '--tasks', 'T2d', '--runs', '2', '--no-asc', '--skip-claude', '--baseline', 'no-asc', '--out', path.join(d, 'c.json'));
    assert.equal(third.status, 1, third.stderr);
    assert.ok(Number.isInteger(JSON.parse(fs.readFileSync(path.join(d, 'c.json'), 'utf8')).conditions.derived.seed));
    const missing = runCli('standard', '--tasks', 'T1', '--against', path.join(d, 'missing.json'));
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /ENOENT|missing\.json/, missing.stderr);
    // Standardの結果か基準値でないJSON（Quickの結果など）は、--againstに使えない。
    fs.writeFileSync(path.join(d, 'quick.json'), JSON.stringify({schema: 'asc-bench-quick/v1'}));
    const wrong = runCli('standard', '--tasks', 'T1', '--against', path.join(d, 'quick.json'));
    assert.equal(wrong.status, 2);
    assert.match(wrong.stderr, /--against はStandardの結果か基準値/, wrong.stderr);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('compareConditions: --no-session-persistenceの有無の違いで比較を無効にし、記録の無い結果は付けたとみなす', () => {
  assert.deepEqual(compareConditions(cond(), cond({noSessionPersistence: false})).map(m => m.field), ['noSessionPersistence']);
  assert.deepEqual(compareConditions(cond(), cond({noSessionPersistence: true})), []);
  assert.deepEqual(compareConditions(cond({noSessionPersistence: false}), cond({noSessionPersistence: false})), []);
  assert.deepEqual(compareConditions(cond({isolatedConfig: true}), cond({isolatedConfig: true, noSessionPersistence: false})), [], '記録の無い旧isolatedConfig結果は付けていない扱い');
});

test('trialEnv: configDirを渡すと、親のCLAUDE_CONFIG_DIRでなくそのdirectoryを渡す（--isolated-config）', () => {
  const env = {PATH: '/bin', CLAUDE_CONFIG_DIR: '/parent/config'};
  assert.equal(trialEnv(env, {configDir: '/r/T1-1/config'}).CLAUDE_CONFIG_DIR, '/r/T1-1/config');
  assert.equal(trialEnv(env).CLAUDE_CONFIG_DIR, '/parent/config', '指定しなければ従来どおり親の値を渡す');
  assert.equal(trialEnv({PATH: '/bin'}, {configDir: '/r/c'}).CLAUDE_CONFIG_DIR, '/r/c', '親に無くても渡す');
});

test('compareConditions: 試行ごとの設定directory（isolatedConfig）の違いで比較を無効にし、記録の無い結果は使わなかったとみなす', () => {
  assert.deepEqual(compareConditions(cond(), cond({isolatedConfig: true})).map(m => m.field).sort(), ['isolatedConfig', 'noSessionPersistence'], '隔離すると永続化の既定も変わる');
  assert.deepEqual(compareConditions(cond(), cond({isolatedConfig: false})), [], '記録の無い基準値と、使わなかった結果は一致');
  assert.deepEqual(compareConditions(cond({isolatedConfig: true}), cond({isolatedConfig: true})), []);
});

test('ascSource: Gitのcheckoutの最上位だけをcheckoutとし、展開したpackage（外側のrepositoryの中を含む）はpackageとして版を返す', () => {
  const d = tempDir('bench-asc-source-');
  try {
    const gitEnv = {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1'};
    const pkg = path.join(d, 'pkg');
    fs.mkdirSync(pkg);
    fs.writeFileSync(path.join(pkg, 'package.json'), '{"name": "agent-skill-chain", "version": "9.9.9"}\n');
    assert.deepEqual(ascSource(pkg), {kind: 'package', version: '9.9.9'});
    const repo = path.join(d, 'repo');
    fs.mkdirSync(repo);
    fs.writeFileSync(path.join(repo, 'package.json'), '{"version": "1.2.3"}\n');
    assert.equal(spawnSync('git', ['init', '-q', repo], {env: gitEnv}).status, 0);
    assert.deepEqual(ascSource(repo), {kind: 'checkout', version: '1.2.3'});
    const nested = path.join(repo, 'node_modules', 'agent-skill-chain');
    fs.mkdirSync(nested, {recursive: true});
    fs.writeFileSync(path.join(nested, 'package.json'), '{"version": "0.5.0"}\n');
    assert.deepEqual(ascSource(nested), {kind: 'package', version: '0.5.0'}, '外側のrepositoryのcommitをASCのものとしない');
    const noPkg = path.join(d, 'no-package-json');
    fs.mkdirSync(noPkg);
    assert.deepEqual(ascSource(noPkg), {kind: 'package', version: null}, 'package.jsonが読めなければ版はnull');
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('run.mjs --isolated-config: 試行ごとに新しい空のCLAUDE_CONFIG_DIRを渡し、親の値と違い、試行の後に消して、条件に記録する', {timeout: TEST_BOUND_MS}, () => {
  const d = tempDir('bench-isolated-config-');
  try {
    const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), parentConfig = path.join(d, 'parent-config'), out = path.join(d, 'result.json');
    for (const x of [fakeBin, tmp, parentConfig]) fs.mkdirSync(x);
    fs.writeFileSync(path.join(parentConfig, 'settings.json'), '{}\n');
    // 偽のclaude：受け取ったCLAUDE_CONFIG_DIRと、その中身（起動時）をstdout（trace）へ出して終わる。
    fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
const fs = require('fs');
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const c = process.env.CLAUDE_CONFIG_DIR;
console.log('CONFIG=' + c + ' ENTRIES=' + JSON.stringify(fs.readdirSync(c)));
`, {mode: 0o755});
    const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, CLAUDE_CONFIG_DIR: parentConfig, ASC_NOTIFY: '0'};
    delete env.CLAUDE_CODE_OAUTH_TOKEN;
    const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--no-asc', '--isolated-config', '--out', out], {env, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
    assert.equal(r.status, 1, `受入testに落ちて終了値1（測れた）: ${r.stderr}`);
    const root = runWorkRootOf(r, {env});
    assert.ok(root, `作業領域を読めない: ${r.stderr}`);
    const seen = ['T1-1', 'T1-2'].map(id => /CONFIG=(\S+) ENTRIES=(\S+)/.exec(fs.readFileSync(path.join(root, id, 'trace.jsonl'), 'utf8')));
    assert.deepEqual(seen.map(m => m[1]), ['<root>/T1-1/config', '<root>/T1-2/config'], '試行ごとに別の設定directory（親の値ではない）');
    assert.deepEqual(seen.map(m => m[2]), ['[]', '[]'], '起動時は空');
    const result = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(result.conditions.isolatedConfig, true);
    assert.equal(result.conditions.noSessionPersistence, false);
    assert.ok(result.conditions.env.passedToTrial.includes('CLAUDE_CONFIG_DIR'));
    assert.equal(result.conditions.asc.source, null);
    for (const id of ['T1-1', 'T1-2']) assert.ok(!fs.existsSync(path.join(root, id, 'config')), `試行の後に消す: ${id}`);
    removeWorkRoot(root);
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('isolatedCredentials: tokenがあれば保存済みログインのJSONを、無ければnullを返す（#2179）', () => {
  assert.equal(isolatedCredentials({}), null);
  assert.equal(isolatedCredentials({CLAUDE_CODE_OAUTH_TOKEN: ''}), null);
  assert.equal(JSON.parse(isolatedCredentials({CLAUDE_CODE_OAUTH_TOKEN: 'tok-abc'})).claudeAiOauth.accessToken, 'tok-abc');
});

test('run.mjs --isolated-config --keep: tokenを試行の設定directoryの認証fileへ置き（mode 600）、試行の後に消し、記録のどこにも残さない（#2179）', {timeout: TEST_BOUND_MS}, () => {
  const d = tempDir('bench-isolated-cred-');
  try {
    const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), out = path.join(d, 'result.json');
    for (const x of [fakeBin, tmp]) fs.mkdirSync(x);
    const token = 'sk-ant-oat01-' + 'Zq7'.repeat(12);
    // 偽のclaude：環境変数のtokenが親のBashで落ちるのを模し、認証fileの有無・mode・値の一致だけを出す。値そのものは標準出力・標準エラーへも出す（伏せ字の確認）。
    fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
const fs = require('fs'), path = require('path');
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const f = path.join(process.env.CLAUDE_CONFIG_DIR, '.credentials.json');
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
console.log('CRED mode=' + (fs.statSync(f).mode & 0o777).toString(8) + ' same=' + (j.claudeAiOauth.accessToken === process.env.CLAUDE_CODE_OAUTH_TOKEN));
console.log('LEAK ' + j.claudeAiOauth.accessToken);
console.error('LEAK ' + j.claudeAiOauth.accessToken);
`, {mode: 0o755});
    const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, ASC_NOTIFY: '0', CLAUDE_CODE_OAUTH_TOKEN: token};
    const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--no-asc', '--isolated-config', '--keep', '--out', out], {env, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
    const root = runWorkRootOf(r, {env});
    assert.ok(root, `作業領域を読めない: ${r.stderr}`);
    for (const id of ['T1-1', 'T1-2']) {
      assert.match(fs.readFileSync(path.join(root, id, 'trace.jsonl'), 'utf8'), /CRED mode=600 same=true/);
      assert.ok(!fs.existsSync(path.join(root, id, 'config', '.credentials.json')), '--keepでも認証fileは消す');
    }
    const all = [];
    const walk = p => { for (const e of fs.readdirSync(p, {withFileTypes: true})) { const q = path.join(p, e.name); if (e.isDirectory()) walk(q); else all.push(q); } };
    walk(root);
    all.push(out);
    for (const f of all) { let s = ''; try { s = fs.readFileSync(f, 'utf8'); } catch { continue; } assert.ok(!s.includes(token), `tokenが残っている: ${path.relative(root, f)}`); }
    assert.ok(!r.stdout.includes(token) && !r.stderr.includes(token), '標準出力・標準エラーにtokenを出さない');
    removeWorkRoot(root);
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('credFileRegistry.removeOne: 置く前に失敗した試行（fがnull）は、並列の他の試行の認証fileを消さず、removeAllは全てを消す（#2179）', () => {
  const d = tempDir('bench-cred-registry-');
  try {
    const a = path.join(d, 'a.json'), b = path.join(d, 'b.json');
    fs.writeFileSync(a, 'x'); fs.writeFileSync(b, 'y');
    const reg = credFileRegistry();
    reg.add(a); reg.add(b);
    assert.equal(reg.removeOne(null), true);
    assert.ok(fs.existsSync(a) && fs.existsSync(b), 'nullでは他の試行のfileを消さない');
    assert.equal(reg.removeOne(a), true);
    assert.ok(!fs.existsSync(a) && fs.existsSync(b), '自分のfileだけを消す');
    assert.equal(reg.removeAll(), true);
    assert.ok(!fs.existsSync(b));
    const bad = credFileRegistry(() => {});
    const dir = path.join(d, 'isdir');
    fs.mkdirSync(dir);
    bad.add(dir);
    assert.deepEqual(bad.remaining(), [dir]);
    assert.equal(bad.removeOne(dir), false, '消せなければfalse（呼出し元が失敗として記録する）');
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

for (const [name, tail, status] of [['正常終了', '', 0], ['捕まえていない例外', "throw new Error('boom');", 1]]) {
  test(`credFileRegistry.exitHook: ${name}で終わっても、認証fileを消す（#2179）`, () => {
    const d = tempDir('bench-cred-exit-');
    try {
      const f = path.join(d, 'cred.json');
      const code = `import fs from 'node:fs';import {credFileRegistry} from ${JSON.stringify(path.join(BENCH_DIR, 'lib.mjs'))};
const reg = credFileRegistry(); fs.writeFileSync(${JSON.stringify(f)}, 'secret'); reg.add(${JSON.stringify(f)}); reg.exitHook(process);
${tail}`;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8'});
      assert.equal(r.status, status, r.stderr);
      assert.ok(!fs.existsSync(f), '終了時に消す');
    } finally {
      fs.rmSync(d, {recursive: true, force: true});
    }
  });
}

for (const [signal, code] of [['SIGINT', 130], ['SIGHUP', 129], ['SIGTERM', 143]]) {
  test(`run.mjs --isolated-config --keep: ${signal}で終わっても、tokenを書いた認証fileを消し、作業領域にtokenを残さない（#2179）`, {timeout: TEST_BOUND_MS}, async () => {
    const d = tempDir('bench-sig-cred-');
    const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp');
    fs.mkdirSync(fakeBin); fs.mkdirSync(tmp);
    const token = 'sk-ant-oat01-' + 'Qx9'.repeat(12);
    // 偽のclaude：認証fileを読めたことを出して待ち続ける。
    fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const f = require('path').join(process.env.CLAUDE_CONFIG_DIR, '.credentials.json');
console.log('CRED ' + require('fs').readFileSync(f, 'utf8').includes(process.env.CLAUDE_CODE_OAUTH_TOKEN));
setInterval(() => {}, 1000);
`, {mode: 0o755});
    const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, CLAUDE_CODE_OAUTH_TOKEN: token, ASC_NOTIFY: '0'};
    const p = spawn(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--no-asc', '--isolated-config', '--keep', '--timeout-sec', '100'], {env, stdio: ['ignore', 'pipe', 'pipe']});
    let stderr = '';
    p.stderr.on('data', c => { stderr += c; });
    const exited = new Promise(res => p.on('close', c => res(c)));
    try {
      let root = null, ready = false;
      for (let i = 0; i < 900 && !ready; i++) {
        root ??= runWorkRootOf({stderr}, {env});
        const cred = id => root && path.join(root, id, 'config', '.credentials.json');
        ready = !!root && ['T1-1', 'T1-2'].every(id => fs.existsSync(cred(id)) && fs.existsSync(path.join(root, id, 'trace.jsonl')) && fs.statSync(path.join(root, id, 'trace.jsonl')).size > 0);
        if (!ready) await sleep(100);
      }
      assert.ok(ready, `認証fileが置かれない: ${stderr}`);
      p.kill(signal);
      assert.equal(await exited, code);
      for (const id of ['T1-1', 'T1-2']) assert.ok(!fs.existsSync(path.join(root, id, 'config', '.credentials.json')), `認証fileを消す: ${id}`);
      const walk = q => fs.readdirSync(q, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(q, e.name)) : [path.join(q, e.name)]);
      for (const f of walk(root)) { let s = ''; try { s = fs.readFileSync(f, 'utf8'); } catch { continue; } assert.ok(!s.includes(token), `tokenが残っている: ${path.relative(root, f)}`); }
      removeWorkRoot(root);
    } finally {
      if (p.exitCode === null && p.signalCode === null) {
        p.kill('SIGINT');
        if (await Promise.race([exited, sleep(10000).then(() => 'timeout')]) === 'timeout') { p.kill('SIGKILL'); await exited; }
      }
      fs.rmSync(d, {recursive: true, force: true});
    }
  });
}

test('run.mjs --isolated-config --keep: SIGTERMで認証fileを消せなくても（設定directoryが書込み不可）、tokenを含まない失敗の記録を書き、非0で終わる（#2179）', {timeout: TEST_BOUND_MS, skip: process.platform === 'win32' || process.getuid?.() === 0}, async () => {
  const d = tempDir('bench-sig-cred-fail-');
  const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), out = path.join(d, 'result.json');
  fs.mkdirSync(fakeBin); fs.mkdirSync(tmp);
  const token = 'sk-ant-oat01-' + 'Mw4'.repeat(12);
  // 偽のclaude：認証fileを読んだ後に、設定directoryを書込み不可にして待つ（削除がEACCESになる）。
  fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const fs = require('fs');
console.log('READY ' + fs.existsSync(require('path').join(process.env.CLAUDE_CONFIG_DIR, '.credentials.json')));
fs.chmodSync(process.env.CLAUDE_CONFIG_DIR, 0o500);
setInterval(() => {}, 1000);
`, {mode: 0o755});
  const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, CLAUDE_CODE_OAUTH_TOKEN: token, ASC_NOTIFY: '0'};
  const p = spawn(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--no-asc', '--isolated-config', '--keep', '--timeout-sec', '100', '--out', out], {env, stdio: ['ignore', 'pipe', 'pipe']});
  let stderr = '';
  p.stderr.on('data', c => { stderr += c; });
  const exited = new Promise(res => p.on('close', c => res(c)));
  let root = null;
  try {
    let ready = false;
    for (let i = 0; i < 900 && !ready; i++) {
      root ??= runWorkRootOf({stderr}, {env});
      ready = !!root && ['T1-1', 'T1-2'].every(id => { try { return (fs.statSync(path.join(root, id, 'config')).mode & 0o200) === 0 && fs.existsSync(path.join(root, id, 'config', '.credentials.json')); } catch { return false; } });
      if (!ready) await sleep(100);
    }
    assert.ok(ready, `設定directoryが書込み不可にならない: ${stderr}`);
    p.kill('SIGTERM');
    const code = await exited;
    assert.equal(code, 2, '消せなければ終了値2（割込みの143ではなく、測れなかった扱い）');
    assert.equal(JSON.parse(fs.readFileSync(`${out}.cred-failure.json`, 'utf8')).reason, 'SIGTERM', 'exit handlerの再試行で理由を上書きしない');
    const rec = JSON.parse(fs.readFileSync(`${out}.cred-failure.json`, 'utf8'));
    assert.equal(rec.schema, 'asc-bench-cred-failure/v1');
    assert.deepEqual(rec.files.sort(), ['<root>/T1-1/config/.credentials.json', '<root>/T1-2/config/.credentials.json']);
    assert.ok(!JSON.stringify(rec).includes(token), '記録にtokenを書かない');
    assert.match(stderr, /認証fileを消せなかった/);
  } finally {
    if (root) for (const id of ['T1-1', 'T1-2']) { try { fs.chmodSync(path.join(root, id, 'config'), 0o700); } catch { /* 無ければ不要 */ } }
    if (p.exitCode === null && p.signalCode === null) { p.kill('SIGKILL'); await exited; }
    if (root) removeWorkRoot(root);
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('run.mjs --isolated-config --keep: 試行の途中で認証fileを消せなければ（signalなし）、その試行をharnessErrorにし、記録を書き、終了値2で終わる（#2179）', {timeout: TEST_BOUND_MS, skip: process.platform === 'win32' || process.getuid?.() === 0}, () => {
  const d = tempDir('bench-cred-fail-e2e-');
  const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), out = path.join(d, 'result.json');
  fs.mkdirSync(fakeBin); fs.mkdirSync(tmp);
  const token = 'sk-ant-oat01-' + 'Hn5'.repeat(12);
  // 偽のclaude：設定directoryを書込み不可にして、そのまま終わる。
  fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
require('fs').chmodSync(process.env.CLAUDE_CONFIG_DIR, 0o500);
console.log('done');
`, {mode: 0o755});
  const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, CLAUDE_CODE_OAUTH_TOKEN: token, ASC_NOTIFY: '0'};
  // CodeRabbit on #2440: the run makes a config directory 0500, so removing a run stopped at the bound needs it made
  // writable first: the stopped() callback only keeps the work area, and the finally below (reached also then) removes it.
  let root = null;
  try {
    const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--no-asc', '--isolated-config', '--keep', '--out', out], {env, encoding: 'utf8'}, {stopped: (child, options) => { root = runWorkRootOf(child, options); }});
    root = runWorkRootOf(r, {env});
    assert.ok(root, `作業領域を読めない: ${r.stderr}`);
    assert.equal(r.status, 2, `終了値2: ${r.stderr}`);
    const res = JSON.parse(fs.readFileSync(out, 'utf8'));
    for (const t of res.trials) assert.match(t.harnessError ?? '', /認証fileの削除に失敗/, '試行の失敗として記録する');
    const rec = JSON.parse(fs.readFileSync(`${out}.cred-failure.json`, 'utf8'));
    assert.equal(rec.reason, 'exit');
    assert.deepEqual(rec.files.sort(), ['<root>/T1-1/config/.credentials.json', '<root>/T1-2/config/.credentials.json']);
    assert.ok(!JSON.stringify(rec).includes(token) && !fs.readFileSync(out, 'utf8').includes(token) && !r.stdout.includes(token) && !r.stderr.includes(token), 'tokenを出さない');
  } finally {
    if (root) for (const id of ['T1-1', 'T1-2']) { try { fs.chmodSync(path.join(root, id, 'config'), 0o700); } catch { /* 無ければ不要 */ } }
    removeWorkRoot(root);
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('run.mjs: 試行が一時領域へ新しい名前を作り既存の名前を上書きすると、tmpCreatedとtmpWarningsに入る（#2179）', {timeout: TEST_BOUND_MS}, () => {
  const d = tempDir('bench-tmpwrite-');
  try {
    const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), out = path.join(d, 'result.json');
    for (const x of [fakeBin, tmp]) fs.mkdirSync(x);
    // 監視の対象はos.tmpdir()（TMPDIR）の専用directory。12/7の残りに見立てた古い名前を置く。
    fs.writeFileSync(path.join(tmp, 'req9.md'), 'old');
    fs.utimesSync(path.join(tmp, 'req9.md'), 1000, 1000);
    // 偽のclaude：試行の外の一時領域（専用directory）へ新しい名前を作り、既存の名前を上書きする。
    fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
const fs = require('fs'), path = require('path');
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const r = ${JSON.stringify(fs.realpathSync(tmp))};
fs.writeFileSync(path.join(r, 'asc77'), 'x');
fs.writeFileSync(path.join(r, 'req9.md'), 'overwritten');
console.log('done');
`, {mode: 0o755});
    const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, ASC_NOTIFY: '0'};
    const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '1', '--no-asc', '--out', out], {env, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
    assert.equal(r.status, 1, `受入testに落ちて終了値1（測れた）: ${r.stderr}`);
    // 計測の前の警告：既知の名前（req<数字>）が残っている。
    assert.match(r.stderr, /残りと見られる固定pathが.*req9\.md/);
    const result = JSON.parse(fs.readFileSync(out, 'utf8'));
    // 1回目の試行：asc77は新規、req9.mdは上書き（更新）。
    // 実機の/tmpと利用者ごとの一時directoryも監視するので、他のsessionの名前は専用directoryの分だけに絞る。
    // 子processで専用directory自体が利用者の一時directoryなら、その名前まで<usertmp>に置き換わる。
    const userTmp = darwinUserTempDir(process.platform, ([cmd, ...args]) => spawnSync(cmd, args, {env, encoding: 'utf8'}).stdout);
    const prefix = userTmp && fs.existsSync(userTmp) && fs.realpathSync(userTmp) === tmp ? '<usertmp>/' : path.basename(d) + '/tmp/';
    const created = result.trials[0].tmpCreated.filter(x => x.includes(prefix)).map(x => path.basename(x.replace(/ \(更新\)$/, '')) + (x.endsWith('(更新)') ? ':更新' : ':新規')).sort();
    assert.deepEqual(created, ['asc77:新規', 'req9.md:更新']);
    assert.ok(result.tmpWarnings.some(w => /作業領域の外の一時領域へ.*asc77.*req9\.md/.test(w)), result.tmpWarnings.join('\n'));
    assert.ok(result.tmpWarnings.some(w => /前の実行の残り.*req9\.md/.test(w)));
    assert.ok(fs.existsSync(path.join(tmp, 'asc77')) && fs.readFileSync(path.join(tmp, 'req9.md'), 'utf8') === 'overwritten', 'benchは消さない');
    removeWorkRoot(runWorkRootOf(r, {env}));
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('run.mjs --asc: 導入したpackageは種類・版・内容のhashを記録してcommitを記録せず、checkoutはcommitと版を記録する', {timeout: TEST_BOUND_MS}, () => {
  const d = tempDir('bench-asc-package-');
  // Claude Codeの一時directory（/tmp/claude-<数字>）に見立てたdirectory。2回目の実行のTMPDIRをその下に置き、作業領域を外へ移すことを確かめる（#2224）。
  let fakeClaudeTmp = null;
  for (let i = 0; i < 5 && !fakeClaudeTmp; i++) {
    const c = path.join(fs.realpathSync('/tmp'), `claude-${900000000 + Math.floor(Math.random() * 99999999)}`);
    try { fs.mkdirSync(c); fakeClaudeTmp = c; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  const roots = [];
  try {
    const gitEnv = {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1'};
    // 偽のASC：project-assetsで雛形に.agent-skill-chain/を作るだけ（--skip-claudeで準備と判定の経路だけを通す）。
    const fakeAsc = dir => {
      fs.mkdirSync(path.join(dir, 'bin'), {recursive: true});
      fs.writeFileSync(path.join(dir, 'package.json'), '{"name": "agent-skill-chain", "version": "9.8.7"}\n');
      fs.writeFileSync(path.join(dir, 'bin', 'asc-v05.mjs'), "import fs from 'node:fs'; import path from 'node:path';\nif (process.argv[2] === 'project-assets') fs.mkdirSync(path.join(process.argv[3], '.agent-skill-chain'), {recursive: true});\n");
    };
    const tmp = path.join(d, 'tmp');
    fs.mkdirSync(tmp);
    assert.ok(fakeClaudeTmp, '見立てのdirectoryを作れない');
    const claudeSub = path.join(fakeClaudeTmp, 's');
    fs.mkdirSync(claudeSub);
    const bench = (asc, out, tmpdir = tmp) => {
      const env = {...process.env, TMPDIR: tmpdir, ASC_NOTIFY: '0'};
      const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--asc', asc, '--skip-claude', '--out', out], {env, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
      const root = runWorkRootOf(r, {env});
      if (root) roots.push(root);
      return {...r, root};
    };
    const pkg = path.join(d, 'pkg');
    fakeAsc(pkg);
    const r1 = bench(pkg, path.join(d, 'pkg.json'));
    assert.equal(r1.status, 1, `--skip-claudeは全件不合格で終了値1: ${r1.stderr}`);
    const a1 = JSON.parse(fs.readFileSync(path.join(d, 'pkg.json'), 'utf8')).conditions.asc;
    assert.equal(a1.source, 'package');
    assert.equal(a1.version, '9.8.7');
    assert.equal(a1.packageHash, hashTree(pkg, ['node_modules']));
    assert.deepEqual([a1.commit, a1.dirty, a1.uncommittedHash], [null, null, null]);
    // 一時領域の監視は結果に出る（中身は実機の/tmpに左右されるので形だけ確かめる）。
    const res1 = JSON.parse(fs.readFileSync(path.join(d, 'pkg.json'), 'utf8'));
    assert.ok(Array.isArray(res1.tmpWarnings));
    assert.ok(res1.trials.every(x => Array.isArray(x.tmpCreated)));
    // 作業領域をClaude Codeの一時directoryの配下から移したかを記録する（#2224。この試験のTMPDIRの場所しだい）。作業領域は配下に置かない。
    assert.equal(res1.conditions.trialRootRelocated, underClaudeTemp(tmp));
    assert.ok(r1.root && !underClaudeTemp(r1.root), r1.stderr);
    const repo = path.join(d, 'repo');
    fakeAsc(repo);
    for (const args of [['init', '-q', repo], ['-C', repo, 'add', '-A'], ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'x']]) assert.equal(spawnSync('git', args, {env: gitEnv}).status, 0);
    const r2 = bench(repo, path.join(d, 'repo.json'), claudeSub);
    assert.equal(r2.status, 1, r2.stderr);
    // TMPDIRがClaude Codeの一時directoryの配下なら、作業領域をその外へ移し、標準エラーと結果に残す。
    assert.ok(r2.root && !underClaudeTemp(r2.root) && !r2.root.startsWith(fakeClaudeTmp + path.sep), r2.stderr);
    assert.match(r2.stderr, /作業領域をその外に置く/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'repo.json'), 'utf8')).conditions.trialRootRelocated, true);
    const a2 = JSON.parse(fs.readFileSync(path.join(d, 'repo.json'), 'utf8')).conditions.asc;
    assert.equal(a2.source, 'checkout');
    assert.equal(a2.version, '9.8.7');
    assert.equal(a2.commit, spawnSync('git', ['-C', repo, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).stdout.trim());
    assert.equal(a2.dirty, false);
    assert.equal(a2.packageHash, null);
  } finally {
    // 移した作業領域はdの外にできる。
    for (const r of roots) removeWorkRoot(r);
    if (fakeClaudeTmp) fs.rmSync(fakeClaudeTmp, {recursive: true, force: true});
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('claudeTrialArgs: --isolated-configでは--no-session-persistenceを付けない（#2179。付けるとサブエージェントの記録が書かれない）', () => {
  const o = {model: 'sonnet', budgetUsd: 1};
  assert.ok(claudeTrialArgs('p', o).includes('--no-session-persistence'));
  assert.ok(claudeTrialArgs('p', {...o, isolatedConfig: false}).includes('--no-session-persistence'));
  const isolated = claudeTrialArgs('p', {...o, isolatedConfig: true});
  assert.ok(!isolated.includes('--no-session-persistence'));
  assert.deepEqual(isolated.slice(0, 3), ['-p', 'p', '--model']);
  assert.equal(isolated[isolated.indexOf('--max-budget-usd') + 1], '1');
});

// #2179・#2192：確認ありの設定（--permission-mode）。既定はbypassPermissions（保存した基準値と比べられる形を保つ）。
test('claudeTrialArgs: permission modeを試行の引数に渡し、指定が無ければ従来のbypassPermissions', () => {
  const o = {model: 'sonnet', budgetUsd: 1};
  const modeOf = a => a[a.indexOf('--permission-mode') + 1];
  assert.equal(modeOf(claudeTrialArgs('p', o)), 'bypassPermissions');
  assert.equal(modeOf(claudeTrialArgs('p', {...o, permissionMode: 'acceptEdits'})), 'acceptEdits');
  assert.equal(claudeTrialArgs('p', {...o, permissionMode: 'acceptEdits'}).filter(a => a === '--permission-mode').length, 1);
});

// 確認が要る操作の拒否（permission_denials）と、拒否の後の往復を、traceから機械で数える。
const deniedTrace = [
  {type: 'system', subtype: 'init'},
  {type: 'assistant', message: {id: 'm1', content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'git commit -m x'}}]}},
  {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'Claude requested permissions to use Bash, but you haven\'t granted it yet.'}]}},
  {type: 'assistant', message: {id: 'm2', content: [{type: 'text', text: 'retry'}]}},
  {type: 'assistant', message: {id: 'm2', content: [{type: 'tool_use', id: 't2', name: 'Bash', input: {command: 'git commit -m x'}}]}},
  {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't2', content: 'ok'}]}},
  {type: 'assistant', message: {id: 'm3', content: [{type: 'text', text: 'done'}]}},
  {type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.01, usage: {input_tokens: 1, output_tokens: 1}, num_turns: 3,
    permission_denials: [{tool_name: 'Bash', tool_use_id: 't1', tool_input: {command: 'git commit -m x'}}]},
].map(e => JSON.stringify(e)).join('\n');

test('summarizeTrace: 拒否（permission_denials）の件数・道具・拒否の後の往復・回復を数え、記録が無ければnull（0としない）', () => {
  assert.deepEqual(summarizeTrace(deniedTrace).permissionDenials, {count: 1, byTool: {Bash: 1}, turnsAfterFirst: 2, recovered: true});
  const none = deniedTrace.replace(/"permission_denials":\[[^\]]*\]/, '"permission_denials":[]');
  assert.deepEqual(summarizeTrace(none).permissionDenials, {count: 0, byTool: {}, turnsAfterFirst: 0, recovered: null});
  assert.equal(summarizeTrace('').permissionDenials, null, '結果が無ければ欠測');
  assert.equal(summarizeTrace(JSON.stringify({type: 'result', total_cost_usd: 0})).permissionDenials, null, '項目の無い（旧い）結果は欠測');
  // 拒否の後に成功した道具の結果が無ければ回復していない。
  const stuck = deniedTrace.split('\n').filter(l => !l.includes('"t2"')).join('\n');
  assert.equal(summarizeTrace(stuck).permissionDenials.recovered, false);
  // 拒否を道具の結果と対応付けられない（tool_use_idが無い）ときは、往復を0とせず欠測にし、合計では下限として示す（独立レビューM2）。
  const unmatched = summarizeTrace(deniedTrace.replace('"tool_use_id":"t1","tool_input"', '"tool_input"')).permissionDenials;
  assert.deepEqual(unmatched, {count: 1, byTool: {Bash: 1}, turnsAfterFirst: null, recovered: null});
  const t = denialTotals([{permissionDenials: unmatched}, {permissionDenials: summarizeTrace(deniedTrace).permissionDenials}]);
  assert.deepEqual(t, {count: 2, trialsWith: 2, turnsAfterFirst: 2, turnsUnmeasured: 1, measured: 2, unmeasured: 0});
  assert.equal(denialText(t), '拒否 2件（2試行・拒否の後の往復≥2（往復を数えられない1試行））');
  assert.equal(denialText(denialTotals([{permissionDenials: null}])), '', 'どの試行にも記録が無い旧い結果では示さない');
  // 拒否が2件で、片方の拒否の結果の行が読めない（t1拒否→t3成功→t2拒否の結果が欠ける）ときも、往復と回復を欠測にする（CodeRabbit）。
  const partial = [
    {type: 'assistant', message: {id: 'm1', content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'denied'}]}},
    {type: 'assistant', message: {id: 'm2', content: [{type: 'tool_use', id: 't3', name: 'Read', input: {}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't3', content: 'ok'}]}},
    {type: 'assistant', message: {id: 'm3', content: [{type: 'tool_use', id: 't2', name: 'Bash', input: {}}]}},
    {type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.01, usage: {input_tokens: 1, output_tokens: 1},
      permission_denials: [{tool_name: 'Bash', tool_use_id: 't1'}, {tool_name: 'Bash', tool_use_id: 't2'}]},
  ].map(e => JSON.stringify(e)).join('\n');
  assert.deepEqual(summarizeTrace(partial).permissionDenials, {count: 2, byTool: {Bash: 2}, turnsAfterFirst: null, recovered: null});
  const partialNoId = deniedTrace.replace('"permission_denials":[', '"permission_denials":[{"tool_name":"Edit"},');
  assert.deepEqual(summarizeTrace(partialNoId).permissionDenials, {count: 2, byTool: {Edit: 1, Bash: 1}, turnsAfterFirst: null, recovered: null}, 'idの無い拒否が混じるときも欠測');
});

test('totals・aggregateStandard・baselineOf: 拒否の件数を集計と基準値に残す（記録の無い試行は欠測として数える）', () => {
  const pd = (count, turnsAfterFirst) => ({count, byTool: count ? {Bash: count} : {}, turnsAfterFirst, recovered: count ? true : null});
  const rows = [{...trial('T1', true, 1, 0.1, 10), permissionDenials: pd(2, 3)}, {...trial('T1', true, 1, 0.1, 10), permissionDenials: pd(0, 0)}, {...trial('T1', true, 1, 0.1, 10), permissionDenials: null}];
  assert.deepEqual(totals(rows).permissionDenials, {count: 2, trialsWith: 1, turnsAfterFirst: 3, turnsUnmeasured: 0, measured: 2, unmeasured: 1});
  assert.deepEqual(aggregateStandard(rows.map((r, i) => ({...r, run: i + 1})), ['T1'])[0].permissionDenials, {count: 2, trialsWith: 1, turnsAfterFirst: 3, turnsUnmeasured: 0, measured: 2, unmeasured: 1});
  assert.deepEqual(baselineOf(runOf(cond({permissionMode: 'acceptEdits'}), rows, 3), 'n', 's').trials.map(t => t.permissionDenials), [pd(2, 3), pd(0, 0), null]);
});

test('compareRuns・renderComparison: permission modeの違う結果は比べず、bypassの値を確認ありの値と比べられないと示す', () => {
  const b = baselineOf(runOf(cond(), [trial('T1', true, 1, 0.1, 10), trial('T2', true, 1, 0.1, 10)], 3), 'no-asc', 's');
  const c = compareRuns(b, runOf(cond({permissionMode: 'acceptEdits'}), [trial('T1', true, 1, 0.1, 10), trial('T2', true, 1, 0.1, 10)], 3));
  assert.equal(c.valid, false);
  assert.deepEqual(c.mismatches.map(m => m.field), ['permissionMode']);
  assert.match(renderComparison(c), /permission mode（bypassPermissions と acceptEdits）が違う結果は比べない/);
});

test('permission request observation: Host lifecycle and marker agreement, otherwise missing', () => {
  const d = tempDir('bench-permission-observer-');
  try {
    const log = path.join(d, "request events' log");
    const hooks = permissionObserverSettings(log).hooks;
    const completed = {hasResult: true, isError: false, timedOut: false, startFailed: false, exitCode: 0};
    const session = 'parent-session';
    const result = {type: 'result', session_id: session};
    const start = (event, id, sid = session) => ({type: 'system', subtype: 'hook_started', hook_event: event, hook_id: id, session_id: sid, hook_name: 'PRIVATE-HOOK-NAME'});
    const response = (event, id, ack, extra = {}) => ({...start(event, id), subtype: 'hook_response', outcome: 'success', exit_code: 0, stdout: 'PRIVATE-CONTENT', stderr: ack, output: 'PRIVATE-CONTENT', ...extra});
    const encode = events => compactPermissionHookEvents([...events, result].map(e => JSON.stringify(e)).join('\n'));
    const observe = (events, state = completed) => observedPermissionRequests(log, state, encode(events));
    const invoke = (event, settings = hooks) => spawnSync(settings[event][0].hooks[0].command, {shell: true, input: JSON.stringify({hook_event_name: event, tool_input: {synthetic: 'NOT_A_MARKER'}}), encoding: 'utf8'});
    const started = invoke('SessionStart');
    assert.equal(started.status, 0, started.stderr);
    assert.equal(started.stdout, '');
    const s = [start('SessionStart', 's'), response('SessionStart', 's', started.stderr)];
    assert.equal(observe(s), null, 'startup events alone do not prove PermissionRequest capture');
    const p = [];
    for (const id of ['p1', 'p2']) {
      const r = invoke('PermissionRequest');
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, '');
      p.push(start('PermissionRequest', id), response('PermissionRequest', id, r.stderr));
    }
    const ok = [...s, ...p];
    assert.equal(fs.readFileSync(log, 'utf8'), 'SPP');
    assert.equal(observe(ok), 2);
    const compacted = encode([...ok, {...p[1], subtype: 'hook_progress'}, {...p[1], hook_event: 'PreToolUse'}]);
    assert(!compacted.includes('PRIVATE-CONTENT'));
    assert(!compacted.includes('PRIVATE-HOOK-NAME'));
    assert(!compacted.includes('ASC_BENCH_OBSERVED'));
    assert.equal(observedPermissionRequests(log, completed, compacted), 2);
    const foreign = [...p.slice(0, 2)].map(e => ({...e, session_id: 'child-session'}));
    assert.equal(observe([...ok, ...foreign]), 2);
    for (const incomplete of [{hasResult: false}, {isError: true, subtype: 'error_max_budget_usd'}, {isError: true, subtype: 'error_during_execution'}, {timedOut: true}, {startFailed: true}, {exitCode: 1}, {exitCode: null}]) {
      assert.equal(observe(ok, {...completed, ...incomplete}), null, JSON.stringify(incomplete));
    }
    for (const incomplete of [
      [], s, [...s, ...p.slice(0, 2)], ok.slice(0, -1), [...s, ...p.slice(1)], [...ok, p[0]],
      [...s, ...p.slice(0, -1), {...p.at(-1), outcome: 'cancelled'}],
      [...s, ...p.slice(0, -1), {...p.at(-1), exit_code: 1}],
      [...s, ...p.slice(0, -1), {...p.at(-1), stderr: 'unrecognized'}],
      [...s, ...p.slice(0, -1), {...p.at(-1), hook_id: null}],
    ]) assert.equal(observe(incomplete), null);
    assert.equal(observedPermissionRequests(log, completed, compacted + '<unreadable stream event>\n'), null);
    // A PermissionRequest hook can fail to save its marker after startup succeeded.
    const badPath = path.join(d, 'directory');
    fs.mkdirSync(badPath);
    const failed = invoke('PermissionRequest', permissionObserverSettings(badPath).hooks);
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
    assert.equal(failed.stderr, 'ASC_BENCH_OBSERVATION_FAILED\n');
    fs.writeFileSync(log, 'S');
    const failure = response('PermissionRequest', 'p1', failed.stderr, {outcome: 'error', exit_code: failed.status});
    assert.equal(observe([...s, p[0], failure]), null, 'a missing P marker must not become zero');
    fs.writeFileSync(log, 'SPP');
    fs.appendFileSync(log, 'unknown');
    assert.equal(observe(ok), null);
    const rows = [1, 3, null].map(n => ({...trial('T1', true, 1, 0.1, 10), permissionRequestsObserved: n}));
    const summary = {n: 2, median: 2, min: 1, max: 3, unmeasured: 1};
    assert.deepEqual(totals(rows).permissionRequestsObserved, summary);
    assert.deepEqual(aggregateStandard(rows, ['T1'])[0].permissionRequestsObserved, summary);
    assert.match(renderTable(rows, 1), /確認要求の観測数 2（1〜3）（欠測1試行）/);
    assert.match(renderStandardTable(aggregateStandard(rows, ['T1']), 1, 3), /確認要求の観測数 2（1〜3）（欠測1試行）/);
    const method = {observePermissionRequests: true, permissionRequestObservationMethod: 'markers+hook-events'};
    assert.deepEqual(baselineOf(runOf(cond(method), rows, 3), 'n', 's').trials.map(t => t.permissionRequestsObserved), [1, 3, null]);
    assert.deepEqual(compareConditions(cond({}), cond(method)).map(m => m.field), ['observePermissionRequests']);
    assert.deepEqual(compareConditions(cond({observePermissionRequests: true}), cond(method)).map(m => m.field), ['observePermissionRequests']);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('run.mjs --permission-mode: 許した値だけを受け、試行の引数・条件・試行の結果に残し、modeの違う基準値とは比べない', {timeout: TEST_BOUND_MS}, () => {
  for (const bad of ['plan', 'yolo', '']) {
    const r = runCli('quick', '--no-asc', '--permission-mode', bad);
    assert.equal(r.status, 2, bad);
    assert.match(r.stderr, /--permission-mode は acceptEdits,auto,bypassPermissions,default,dontAsk,manual のどれか/);
  }
  // 受け付ける値は、permission modeの検査を通り、その後の引数の検査（--isolated-configと--skip-claudeの併用）で止まる（試行を始めない。独立レビューM1）。
  for (const ok of ['default', 'acceptEdits', 'dontAsk', 'bypassPermissions', 'auto', 'manual']) {
    const r = runCli('standard', '--tasks', 'T1', '--no-asc', '--permission-mode', ok, '--isolated-config', '--skip-claude');
    assert.equal(r.status, 2, ok);
    assert.match(r.stderr, /--isolated-config と --skip-claude は同時に指定できない/, ok);
  }
  const d = tempDir('bench-permission-mode-');
  try {
    const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), out = path.join(d, 'result.json');
    for (const x of [fakeBin, tmp]) fs.mkdirSync(x);
    // 偽のclaude：受け取ったpermission modeをtraceへ出し、拒否1件のstream-jsonを返す（実際のclaudeは起動しない）。
    fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const {spawnSync} = require('node:child_process');
const settings = JSON.parse(a[a.indexOf('--settings') + 1]);
if (!a.includes('--include-hook-events')) process.exit(2);
let hookId = 0;
for (const event of ['SessionStart', 'PermissionRequest', 'PermissionRequest']) {
  const base = {type: 'system', hook_event: event, hook_id: 'h' + ++hookId, session_id: 'parent-session'};
  console.log(JSON.stringify({...base, subtype: 'hook_started'}));
  const r = spawnSync(settings.hooks[event][0].hooks[0].command, {shell: true, input: '{}', encoding: 'utf8'});
  if (r.status !== 0 || r.stdout || !r.stderr) process.exit(2);
  console.log(JSON.stringify({...base, subtype: 'hook_response', outcome: 'success', exit_code: r.status, stderr: r.stderr, output: 'PRIVATE-HOOK-PAYLOAD'}));
}
console.log(JSON.stringify({type: 'system', subtype: 'init', permissionModeArg: a[a.indexOf('--permission-mode') + 1]}));
const trace = ${JSON.stringify(deniedTrace)}.replace('"type":"result"', '"type":"result","session_id":"parent-session"');
const trialId = require('node:path').basename(require('node:path').dirname(process.cwd()));
// The second trial returns an error result with a zero process exit code.
process.stdout.write((trialId === 'T1-2' ? trace.replace('"subtype":"success","is_error":false', '"subtype":"error_max_budget_usd","is_error":true') : trace) + '\\n');
`, {mode: 0o755});
    const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, ASC_NOTIFY: '0'};
    const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--no-asc', '--permission-mode', 'acceptEdits', '--observe-permission-requests', '--baseline', 'no-asc', '--keep', '--out', out], {env, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
    assert.equal(r.status, 1, `受入testに落ちて終了値1（測れた）: ${r.stderr}`);
    const root = runWorkRootOf(r, {env});
    assert.ok(root, `作業領域を読めない: ${r.stderr}`);
    for (const id of ['T1-1', 'T1-2']) {
      const trace = fs.readFileSync(path.join(root, id, 'trace.jsonl'), 'utf8');
      assert.match(trace, /"permissionModeArg":"acceptEdits"/, id);
      assert(!trace.includes('PRIVATE-HOOK-PAYLOAD'));
      assert(!trace.includes('ASC_BENCH_OBSERVED'));
    }
    const result = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(result.conditions.permissionMode, 'acceptEdits');
    assert.deepEqual(result.trials.map(t => t.permissionDenials.count), [1, 1]);
    assert.equal(result.conditions.observePermissionRequests, true);
    assert.equal(result.conditions.permissionRequestObservationMethod, 'markers+hook-events');
    assert.deepEqual(result.trials.map(t => [t.exitCode, t.isError, t.permissionRequestsObserved]), [[0, false, 2], [0, true, null]]);
    assert.deepEqual(result.summary[0].permissionRequestsObserved, {n: 1, median: 2, min: 2, max: 2, unmeasured: 1});
    assert.deepEqual(result.summary[0].permissionDenials, {count: 2, trialsWith: 2, turnsAfterFirst: 4, turnsUnmeasured: 0, measured: 2, unmeasured: 0});
    const cmp = result.comparisons[0];
    assert.equal(cmp.valid, false);
    assert.ok(cmp.mismatches.some(m => m.field === 'permissionMode' && m.baseline === 'bypassPermissions' && m.current === 'acceptEdits'), JSON.stringify(cmp.mismatches));
    assert.match(r.stdout, /permission mode（bypassPermissions と acceptEdits）が違う結果は比べない/);
    assert.match(r.stdout, /拒否 2件/);
    removeWorkRoot(root);
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});


test('#2333: actual human confirmations count only matched displayed and answered requests', () => {
  const observed = new HumanPermissionObservations();
  observed.start();
  assert.equal(observed.request('a'), true);
  observed.displayed('a'); observed.answer('a', 'allow', 20);
  assert.equal(observed.request('b'), true);
  observed.displayed('b'); observed.answer('b', 'deny', 30);
  observed.finish(2);
  assert.deepEqual(observed.snapshot({exitCode:0}), {count:2,displayed:2,answered:2,allowed:1,denied:1,incomplete:false,waitMs:50});
  assert.equal(observed.snapshot({exitCode:0,timedOut:true}).count, null);
  const zero = new HumanPermissionObservations(); zero.start(); zero.finish(0);
  assert.equal(zero.snapshot({exitCode:0}).count, 0);
});

test('#2333: stale, missing, duplicate and interrupted permission observations are not complete', () => {
  for (const alter of [
    o => o.request('a'),
    o => o.displayed('a'),
    o => o.answer('other','allow'),
    o => o.answer('a','unexpected'),
    o => o.interrupt('a'),
    o => o.finish(0),
  ]) {
    const o = new HumanPermissionObservations(); o.start(); o.request('a'); o.displayed('a');
    alter(o); o.answer('a','deny'); o.finish(1);
    assert.equal(o.snapshot({exitCode:0}).count, null);
  }
  const o = new HumanPermissionObservations(); o.start(); o.request('a'); o.answer('a','allow'); o.finish(1);
  assert.equal(o.snapshot({exitCode:0}).count,null, 'a reply before display does not establish a human answer');
});

test('#2333: permission prompt cannot conceal omitted input or emit terminal control characters', () => {
  assert.equal(permissionPromptText({id:null,tool:'Bash',input:{command:'pwd'}}),null);
  assert.equal(permissionPromptText({id:'a',tool:'Bash',input:{command:'x'.repeat(16001)}}),null);
  const shown = permissionPromptText({id:'a',tool:'Bash',input:{command:'pwd\u001b[2J\u202E'}});
  assert.ok(shown.includes('pwd'));
  assert.ok(!shown.includes('\u001b') && !shown.includes('\u202E'));
  assert.ok(shown.includes('\\u001b') && shown.includes('\\u202e'));
});

test('#2333: parent counts and full counts remain distinct and SDK identity is a comparison condition', () => {
  const s=humanPermissionStats([{humanPermission:{count:2,totalCount:2,waitMs:10}}, {humanPermission:{count:4,totalCount:null,waitMs:20}}, {humanPermission:null}]);
  assert.deepEqual(s.parent,{n:2,median:3,min:2,max:4,unmeasured:1});
  assert.deepEqual(s.total,{n:1,median:2,min:2,max:2,unmeasured:2});
  assert.equal(conditionKey({}).humanPermissionHost,false);
  const host={mode:'sdk-human-terminal',sdkVersion:'0.3.348',sdkSha256:'abc'};
  assert.equal(conditionKey({humanPermissionHost:host}).humanPermissionSdkSha256,'abc');
});

test('#2333: opt-in permission host refuses unattended or out-of-scope bench invocation before a model starts', () => {
  const bench=fileURLToPath(new URL('../bench/run.mjs',import.meta.url));
  const args=['standard','--runs','2','--parallel','1','--no-asc','--isolated-config','--permission-mode','acceptEdits','--human-permission-sdk','/not-an-sdk'];
  const unattended=spawnBounded(process.execPath,[bench,...args,'--tasks','T6'],{encoding:'utf8'});
  assert.notEqual(unattended.status,0);
  assert.match(unattended.stderr,/本人が回答できる対話端末/);
  const wrongTask=spawnBounded(process.execPath,[bench,...args,'--tasks','T1'],{encoding:'utf8'});
  assert.notEqual(wrongTask.status,0);
  assert.match(wrongTask.stderr,/T6のstandard/);
});


test('#2333: a claimed SDK version alone does not identify the official permission host package', () => {
  const dir=tempDir('asc-sdk-fixture-');
  try {
    fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({name:'@anthropic-ai/claude-agent-sdk',version:'0.3.348',main:'sdk.mjs'}));
    fs.writeFileSync(path.join(dir,'sdk.mjs'),'// inert fixture');
    assert.throws(()=>inspectHumanSdk(dir),/固定した公式配布物と一致しません/);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('#2333: incomplete confirmation waits remain unknown instead of measured zero', () => {
  for (const end of ['invalid','abort','timeout']) {
    const o=new HumanPermissionObservations(); o.start(); o.request('a'); o.displayed('a');
    if (end === 'invalid') o.answer('a','invalid',50000);
    if (end === 'abort') o.interrupt('a');
    o.finish(1);
    const actual=o.snapshot({exitCode:0,timedOut:end === 'timeout'});
    assert.equal(actual.count,null);
    assert.equal(actual.waitMs,null);
    assert.equal(humanPermissionStats([{humanPermission:actual}]).waitMs.n,0);
  }
});

// Real readline stream input and Node IPC, using the production callback transport.
// The child is an inert synthetic fixture, not a model. PTY smoke checks can use this same fixture.
function runHumanPermissionFixture(scenario, replies) {
  const fixture=fileURLToPath(new URL('./helpers/human-permission-fixture.mjs',import.meta.url));
  const child=spawn(process.execPath,[fixture,'parent',scenario],{stdio:['pipe','pipe','pipe'],detached:process.platform!=='win32',env:{TERM:'dumb',...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})}});
  return new Promise((resolve,reject)=>{
    let output=''; const sent=new Set();
    const timer=setTimeout(()=>{
      try { if (process.platform==='win32') child.kill(); else process.kill(-child.pid,'SIGKILL'); } catch { /* fixture has exited */ }
      reject(new Error(`permission fixture did not end within the ${CHILD_BOUND_MS} ms bound for a stuck run (a timeout, not the result under test): ${scenario}\n${output.slice(-2000)}`));
    },CHILD_BOUND_MS);
    const read=chunk=>{
      output+=String(chunk);
      for (const [id,answer] of Object.entries(replies)) {
        const marker=output.indexOf(`fixture-${id}.txt`);
        if (sent.has(id) || marker < 0 || output.indexOf('[deny]',marker)<0) continue;
        sent.add(id);child.stdin.write(answer==='\u0003'?answer:`${answer}\n`);
      }
      if (output.includes('FIXTURE_SUMMARY') && !child.stdin.writableEnded) child.stdin.end();
    };
    child.stdout.on('data',read);child.stderr.on('data',read);
    child.on('error',error=>{clearTimeout(timer);reject(error);});
    child.on('close',code=>{
      clearTimeout(timer);
      try {
        assert.equal(code,0,output);
        const decisions=JSON.parse(/FIXTURE_DECISIONS (\[[^\r\n]*\])/.exec(output)?.[1]);
        const summaryText=/FIXTURE_SUMMARY (\{[^\r\n]*\})/.exec(output)?.[1];
        assert.ok(summaryText,output);
        const summary=JSON.parse(summaryText);
        assert.equal(sent.size,Object.keys(replies).length);
        resolve({decisions,summary,interrupted:output.includes('FIXTURE_INTERRUPTED')});
      } catch(error) {reject(error);}
    });
  });
}

test('#2333: terminal input and IPC deliver the exact one-time fixture permission answer', {timeout: TEST_BOUND_MS}, async () => {
  const normal=await runHumanPermissionFixture('normal',{a:'allow',b:'deny',c:''});
  assert.deepEqual(normal.decisions,[{id:'a',behavior:'allow',sameInput:true},{id:'b',behavior:'deny',sameInput:false},{id:'c',behavior:'deny',sameInput:false}]);
  assert.equal(normal.summary.count,3);
  assert.equal(normal.summary.allowed,1);
  assert.equal(normal.summary.denied,2);
  const invalid=await runHumanPermissionFixture('invalid',{invalid:'yes'});
  assert.equal(invalid.decisions[0].behavior,'deny');
  assert.equal(invalid.summary.count,null);
  assert.equal(invalid.summary.waitMs,null);
});

test('#2333: the fixture permission callback refuses cancellation and disconnected IPC', {timeout: TEST_BOUND_MS}, async () => {
  const aborted=await runHumanPermissionFixture('abort',{'after-cancel':'allow'});
  assert.deepEqual(aborted.decisions,[{id:'cancelled',behavior:'deny',sameInput:false},{id:'after-cancel',behavior:'allow',sameInput:true}]);
  assert.equal(aborted.summary.count,null);
  const disconnected=await runHumanPermissionFixture('disconnect',{});
  assert.equal(disconnected.decisions[0].behavior,'deny');
  assert.equal(disconnected.summary.count,null);
});


test('#2333: Ctrl-C in a terminal permission prompt invokes trial interruption', {timeout: TEST_BOUND_MS}, async () => {
  const interrupted=await runHumanPermissionFixture('sigint',{sigint:'\u0003'});
  assert.equal(interrupted.interrupted,true);
  assert.equal(interrupted.decisions[0].behavior,'deny');
  assert.equal(interrupted.summary.count,null);
});
