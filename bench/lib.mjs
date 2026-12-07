// 日常ベンチマーク（#2174）の副作用の無い関数。集計・判定・表の作成だけを行い、実行はrun.mjsが行う。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

// directoryの全fileを相対pathの順に並べ、path と内容のsha256から1つのhashを作る。
export function listFiles(root) {
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out.sort();
}

export function hashEntries(entries) {
  return sha256(entries.map(([name, data]) => `${name}\0${sha256(data)}\n`).sort().join(''));
}

export function hashTree(root) {
  return hashEntries(listFiles(root).map(f => [f, fs.readFileSync(path.join(root, f))]));
}

// claude -p --output-format stream-json の出力（1行1JSON）を読む。読めない行は数えて捨てる。
export function parseStream(text) {
  const events = [];
  let unreadable = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { unreadable++; }
  }
  return {events, unreadable};
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// 結果のevent（type: result）から費用・token・時間を取る。modelUsageがあれば下位のAgentを含む合計として使う。
export function usageOf(result) {
  const t = {input: 0, output: 0, cacheRead: 0, cacheCreation: 0};
  const mu = result && typeof result.modelUsage === 'object' && result.modelUsage ? result.modelUsage : null;
  if (mu && Object.keys(mu).length) {
    for (const v of Object.values(mu)) {
      t.input += num(v.inputTokens); t.output += num(v.outputTokens);
      t.cacheRead += num(v.cacheReadInputTokens); t.cacheCreation += num(v.cacheCreationInputTokens);
    }
  } else if (result && result.usage) {
    const u = result.usage;
    t.input = num(u.input_tokens); t.output = num(u.output_tokens);
    t.cacheRead = num(u.cache_read_input_tokens); t.cacheCreation = num(u.cache_creation_input_tokens);
  }
  return {...t, total: t.input + t.output + t.cacheRead + t.cacheCreation};
}

// API呼出しの再試行（system/api_retry）の待ちを数える。429・rate limitの待ちは別に数える。
export function retryWaits(events) {
  const w = {retries: 0, waitMs: 0, rateLimitRetries: 0, rateLimitWaitMs: 0};
  for (const e of events) {
    if (e?.type !== 'system' || e.subtype !== 'api_retry') continue;
    const ms = num(e.retry_delay_ms);
    w.retries++; w.waitMs += ms;
    if (e.error_status === 429 || /rate.?limit/i.test(String(e.error ?? ''))) { w.rateLimitRetries++; w.rateLimitWaitMs += ms; }
  }
  return w;
}

export function summarizeTrace(text) {
  const {events, unreadable} = parseStream(text);
  const result = [...events].reverse().find(e => e?.type === 'result') ?? null;
  return {
    hasResult: !!result,
    unreadableLines: unreadable,
    isError: result ? !!result.is_error : null,
    subtype: result?.subtype ?? null,
    costUsd: result ? num(result.total_cost_usd) : null,
    durationMs: result ? num(result.duration_ms) : null,
    durationApiMs: result ? num(result.duration_api_ms) : null,
    numTurns: result ? num(result.num_turns) : null,
    models: result?.modelUsage ? Object.keys(result.modelUsage).sort() : [],
    tokens: usageOf(result),
    waits: retryWaits(events),
  };
}

// 隠した受入testの出力：1行目が失敗した件のJSON配列。空配列かつ終了値0なら合格。
export function judgeHidden(stdout, exitCode) {
  const first = String(stdout ?? '').split('\n')[0].trim();
  let failures = null;
  try { const v = JSON.parse(first); if (Array.isArray(v)) failures = v; } catch { failures = null; }
  return {pass: exitCode === 0 && Array.isArray(failures) && failures.length === 0, failures};
}

export function median(values) {
  const a = values.filter(v => typeof v === 'number' && Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function totals(rows) {
  const sum = k => rows.reduce((s, r) => s + num(k(r)), 0);
  return {
    trials: rows.length,
    passed: rows.filter(r => r.pass).length,
    costUsd: +sum(r => r.costUsd).toFixed(4),
    tokens: sum(r => r.tokens?.total),
    outputTokens: sum(r => r.tokens?.output),
    wallMsMedian: median(rows.map(r => r.wallMs)),
    rateLimitWaitMs: sum(r => r.waits?.rateLimitWaitMs),
  };
}

const sec = ms => (typeof ms === 'number' ? (ms / 1000).toFixed(0) : '-');

export function renderTable(rows, runWallMs) {
  const head = '| 課題 | 合否 | 時間(s) | 費用(USD) | token | 出力token | turn | 待ち(s) | 備考 |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |';
  const line = r => `| ${r.task} | ${r.pass ? '合格' : '不合格'} | ${sec(r.wallMs)} | ${r.costUsd == null ? '-' : r.costUsd.toFixed(3)} | ${r.tokens?.total ?? '-'} | ${r.tokens?.output ?? '-'} | ${r.numTurns ?? '-'} | ${sec(r.waits?.rateLimitWaitMs ?? 0)} | ${r.note || ''} |`;
  const t = totals(rows);
  const foot = `| 計 | ${t.passed}/${t.trials} | 全体${sec(runWallMs)} | ${t.costUsd.toFixed(3)} | ${t.tokens} | ${t.outputTokens} | | ${sec(t.rateLimitWaitMs)} | 時間の中央値${sec(t.wallMsMedian)}s |`;
  return [head, ...rows.map(line), foot].join('\n');
}

// 並列数を上限に、順にjobを実行する。結果は入力の順に返す。
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({length: Math.max(1, Math.min(limit, items.length))}, worker));
  return out;
}
