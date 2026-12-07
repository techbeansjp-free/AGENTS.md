import {test} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {hashEntries, judgeHidden, median, pool, renderTable, retryWaits, summarizeTrace, totals, usageOf} from '../bench/lib.mjs';

// #2174 日常ベンチマークの集計・判定の関数。実行（claude -p）はここでは試さない。

test('judgeHidden: 1行目が空配列で終了値0のときだけ合格', () => {
  assert.equal(judgeHidden('[]\nHOLE:false', 0).pass, true);
  assert.deepEqual(judgeHidden('["editor:false"]', 0), {pass: false, failures: ['editor:false']});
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
  assert.deepEqual(usageOf({usage: {input_tokens: 3, output_tokens: 4, cache_read_input_tokens: 5, cache_creation_input_tokens: 6}}).total, 18);
});

test('retryWaits: レート制限の待ちを他の再試行と分ける', () => {
  const w = retryWaits([
    {type: 'system', subtype: 'api_retry', retry_delay_ms: 1000, error_status: 429, error: 'rate_limit'},
    {type: 'system', subtype: 'api_retry', retry_delay_ms: 500, error_status: 529, error: 'overloaded'},
    {type: 'assistant'},
  ]);
  assert.deepEqual(w, {retries: 2, waitMs: 1500, rateLimitRetries: 1, rateLimitWaitMs: 1000});
});

test('totals・median・renderTable: 合格数と合計を出し、費用の無い回を0に混ぜない', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([null]), null);
  const rows = [
    {task: 'T1', pass: true, wallMs: 30000, costUsd: 0.2, tokens: {total: 100, output: 10}, numTurns: 5, waits: {rateLimitWaitMs: 0}},
    {task: 'T2', pass: false, wallMs: 50000, costUsd: null, tokens: {total: 0, output: 0}, numTurns: null, waits: {rateLimitWaitMs: 2000}, note: '結果JSONなし'},
  ];
  const t = totals(rows);
  assert.deepEqual([t.trials, t.passed, t.costUsd, t.tokens, t.wallMsMedian, t.rateLimitWaitMs], [2, 1, 0.2, 100, 40000, 2000]);
  const table = renderTable(rows, 60000);
  assert.match(table, /\| T1 \| 合格 \| 30 \| 0\.200 /);
  assert.match(table, /\| T2 \| 不合格 \| 50 \| - .*結果JSONなし/);
  assert.match(table, /\| 計 \| 1\/2 \| 全体60 /);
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
