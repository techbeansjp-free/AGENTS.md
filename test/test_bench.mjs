import {test} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {baselineOf, baselineProblems, compareConditions, compareRuns, decidePass, envNames, hashEntries, hashTree, judgeHidden, lineMasker, maskText, median, secretMasks, pool, renderComparison, renderTable, retryWaits, summarizeTrace, totals, trialEnv, usageOf} from '../bench/lib.mjs';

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
  assert.deepEqual(t.unmeasured, {cost: 1, tokens: 1});
  assert.deepEqual(t.lowerBound, {cost: true, tokens: true});
  const table = renderTable(rows, 60000);
  assert.match(table, /\| T1 \| 合格 \| 30 \| 0\.200 \| 100 \| 10 /);
  assert.match(table, /\| T2 \| 不合格 \| 50 \| - \| - \| - .*結果JSONなし/);
  assert.match(table, /\| 計 \| 1\/2 \| 全体60 \| ≥0\.200 \| ≥100 \| ≥10 .*費用の欠測1件・tokenの欠測1件（合計は下限）/);
  const full = totals([rows[0]]);
  assert.deepEqual([full.unmeasured, full.lowerBound], [{cost: 0, tokens: 0}, {cost: false, tokens: false}]);
  assert.match(renderTable([rows[0]], 1000), /\| 計 \| 1\/1 \| 全体1 \| 0\.200 \| 100 \| 10 /);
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
  budgetUsdPerTrial: 1, timeoutSec: 600, parallel: 4, os: {platform: 'darwin', release: '25.0.0', arch: 'arm64'}, node: 'v24.1.0', skipClaude: false,
  asc: {enabled: true, commit: 'aaa', templateHash: 't1'},
  hashes: {fixture: 'fx', tasks: {T1: {prompt: 'p1', files: 'f1', hidden: 'h1'}, T2: {prompt: 'p2', files: 'f2', hidden: 'h2'}}},
  ...patch,
});
const trial = (task, pass, wallMs, costUsd, total) => ({task, pass, reasons: [], wallMs, costUsd, tokens: total === null ? null : {total, output: 1}, numTurns: 3, models: ['m-a'], waits: {rateLimitWaitMs: 0}, hiddenOutput: 'x'});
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
  assert.ok(compareConditions({}, cond()).length > 0, '条件の無い基準値は無効');
});

test('compareRuns・renderComparison: 条件が一致すれば課題ごとと合計の差を出し、一致しなければ差を出さず項目を示す', () => {
  const base = baselineOf(runOf(cond({asc: {enabled: false}}), [trial('T1', true, 30000, 0.2, 100), trial('T2', false, 50000, null, null)], 60000), 'no-asc', 'now');
  assert.equal(base.schema, 'asc-bench-baseline/v1');
  assert.equal(base.trials[0].hiddenOutput, undefined, '受入testの出力は基準値に入れない');
  assert.equal(base.trials[0].rateLimitWaitMs, 0);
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

test('baselineProblems: --skip-claude・測れない試行・欠測のある結果を基準値にしない', () => {
  const ok = runOf(cond(), [trial('T1', true, 1, 0.1, 10)], 1);
  assert.deepEqual(baselineProblems(ok), []);
  assert.deepEqual(baselineProblems(runOf(cond({skipClaude: true}), ok.trials, 1)), ['--skip-claudeの結果']);
  assert.deepEqual(baselineProblems(runOf(cond(), [{...trial('T1', false, 1, 0.1, 10), harnessError: 'x'}], 1)), ['測れなかった試行: T1']);
  assert.deepEqual(baselineProblems(runOf(cond(), [trial('T1', false, 1, null, 10)], 1)), ['費用・tokenの欠測がある']);
  assert.deepEqual(baselineProblems({}), ['結果のJSONの形ではない']);
});
