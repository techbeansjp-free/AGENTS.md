import {test} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {baselineOf, baselineProblems, benchHashes, checkBaselineName, compareConditions, compareRuns, decidePass, envNames, hashEntries, hashTree, judgeHidden, lineMasker, maskText, median, secretMasks, pool, renderComparison, renderTable, retryWaits, safeCompare, saveBaselineFile, summarizeTrace, totals, trialEnv, usageOf} from '../bench/lib.mjs';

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

const BENCH_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bench');
const runCli = (...args) => spawnSync(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), ...args], {encoding: 'utf8', env: {...process.env, ASC_NOTIFY: '0'}, timeout: 30000});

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
      const t = spawnSync('npm', ['test'], {cwd: dir, encoding: 'utf8', timeout: 60000, env});
      assert.equal(t.status, 0, `${task}: 初期コードのnpm testが失敗（${process.version}）: ${(t.stdout + t.stderr).slice(-400)}`);
      fs.copyFileSync(path.join(BENCH_DIR, 'tasks', task, 'hidden.mjs'), path.join(dir, '_hidden.mjs'));
      const h = spawnSync(process.execPath, ['_hidden.mjs'], {cwd: dir, encoding: 'utf8', timeout: 30000});
      assert.equal(judgeHidden(h.stdout.trim(), h.status).pass, false, `${task}: 初期コードが受入testに通る`);
    } finally {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  }
});
