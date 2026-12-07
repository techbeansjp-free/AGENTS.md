// 日常ベンチマーク（#2174）の副作用の無い関数。集計・判定・表の作成だけを行い、実行はrun.mjsが行う。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

// directoryの全fileを相対pathの順に並べ、path と内容のsha256から1つのhashを作る。excludeはroot直下の名前（例：'.git'）。
export function listFiles(root, exclude = []) {
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
      if (dir === root && exclude.includes(e.name)) continue;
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

export function hashTree(root, exclude = []) {
  return hashEntries(listFiles(root, exclude).map(f => [f, fs.readFileSync(path.join(root, f))]));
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

const numOrNull = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// 結果のevent（type: result）から費用とtokenを取る。modelUsageがあれば下位のAgentを含む合計として使う。
// 値が無いときは0でなくnull（欠測）を返し、「測れた0」と区別する。
export function usageOf(result) {
  const costUsd = numOrNull(result?.total_cost_usd);
  const t = {input: 0, output: 0, cacheRead: 0, cacheCreation: 0};
  const mu = result && typeof result.modelUsage === 'object' && result.modelUsage ? result.modelUsage : null;
  if (mu && Object.keys(mu).length) {
    for (const v of Object.values(mu)) {
      t.input += num(v.inputTokens); t.output += num(v.outputTokens);
      t.cacheRead += num(v.cacheReadInputTokens); t.cacheCreation += num(v.cacheCreationInputTokens);
    }
  } else if (result && result.usage && typeof result.usage === 'object') {
    const u = result.usage;
    t.input = num(u.input_tokens); t.output = num(u.output_tokens);
    t.cacheRead = num(u.cache_read_input_tokens); t.cacheCreation = num(u.cache_creation_input_tokens);
  } else {
    return {costUsd, tokens: null};
  }
  return {costUsd, tokens: {...t, total: t.input + t.output + t.cacheRead + t.cacheCreation}};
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
  const u = usageOf(result);
  return {
    hasResult: !!result,
    unreadableLines: unreadable,
    isError: result ? !!result.is_error : null,
    subtype: result?.subtype ?? null,
    costUsd: u.costUsd,
    durationMs: numOrNull(result?.duration_ms),
    durationApiMs: numOrNull(result?.duration_api_ms),
    numTurns: numOrNull(result?.num_turns),
    models: result?.modelUsage ? Object.keys(result.modelUsage).sort() : [],
    tokens: u.tokens,
    waits: retryWaits(events),
  };
}

// 隠した受入testの出力：1行目が失敗した件のJSON配列。空配列かつ終了値0なら合格。
export function judgeHidden(stdout, exitCode) {
  const first = String(stdout ?? '').split('\n')[0].trim();
  let failures = null;
  try { const v = JSON.parse(first); if (Array.isArray(v)) failures = v; } catch { failures = null; }
  // true=穴が残る、falseかTHROW=塞いだ。それ以外の値（undefined・1・文字列等）は判定しない（null）。
  const holeClosed = v => v === 'true' ? false : v === 'false' || v === 'THROW' ? true : null;
  // 指示の範囲外にある既存の穴（T3の`HOLE:`行）は合否に入れず、塞いだかを別に返す。行が無ければnull。
  const hole = /^HOLE:(.*)$/m.exec(String(stdout ?? ''));
  return {pass: exitCode === 0 && Array.isArray(failures) && failures.length === 0, failures, existingHoleClosed: hole ? holeClosed(hole[1].trim()) : null};
}

// 試行の合否。受入testの合格に加え、試行自体が正常に終わったこと（時間切れでない・終了値0・結果JSONがある・
// is_errorでない）と、利用者のtest（npm test）の合格を求める。満たさない理由を順に返す。
export function decidePass(x) {
  const reasons = [];
  if (x.harnessError) reasons.push('実行の例外');
  if (x.startFailed) reasons.push('claude起動失敗');
  if (x.timedOut) reasons.push('時間切れ');
  if (x.exitCode !== 0) reasons.push(`終了値${x.exitCode ?? 'なし'}`);
  if (!x.hasResult) reasons.push('結果JSONなし');
  if (x.isError) reasons.push(`error:${x.subtype ?? '不明'}`);
  if (!x.hiddenPass) reasons.push('受入test不合格');
  if (!x.npmTestPass) reasons.push('npm test失敗');
  return {pass: reasons.length === 0, reasons};
}

// 試行へ渡す環境変数の許可リスト。値は返すが、記録には名前（envNames）だけを使う。
// 親のClaude Codeのsession固有の変数（CLAUDE_CODE_SESSION_ID・MESSAGING_*等）は渡さない。
export const TRIAL_ENV_NAMES = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'TMPDIR', 'TERM',
  'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX'];
export const TRIAL_ENV_PATTERNS = [/^LC_[A-Z_]+$/, /^ANTHROPIC_[A-Z0-9_]+$/];
export function trialEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (TRIAL_ENV_NAMES.includes(k) || TRIAL_ENV_PATTERNS.some(re => re.test(k))) out[k] = v;
  }
  out.ASC_NOTIFY = '0';
  return out;
}

// 試行へ渡す秘密（名前にKEY・TOKEN・SECRET・PASSWORDを含み8文字以上の値）を、記録に残す前に伏せるための置換の組。
export function secretMasks(env) {
  return Object.entries(trialEnv(env)).filter(([k, v]) => /KEY|TOKEN|SECRET|PASSWORD/.test(k) && String(v).length >= 8).map(([, v]) => [String(v), '<redacted>']);
}

// 結果に影響し得る環境変数の名前（値は記録しない）。
export const envNames = env => Object.keys(env).filter(k => /^(ANTHROPIC_|CLAUDE_)/.test(k)).sort();

// 文字列中のpathを置換する。長いものから置き換え、空の値は無視する。
export function maskText(text, replacements) {
  let s = String(text);
  for (const [from, to] of [...replacements].filter(([f]) => f).sort((a, b) => b[0].length - a[0].length)) s = s.split(from).join(to);
  return s;
}

// 行の途中で分かれた書込みでも置換が欠けないよう、改行までためてから置換して書く。
export function lineMasker(write, replacements) {
  let buf = '';
  return {
    push(chunk) {
      buf += String(chunk);
      const i = buf.lastIndexOf('\n');
      if (i < 0) return;
      write(maskText(buf.slice(0, i + 1), replacements));
      buf = buf.slice(i + 1);
    },
    end() { if (buf) write(maskText(buf, replacements)); buf = ''; },
  };
}

export function median(values) {
  const a = values.filter(v => typeof v === 'number' && Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// 合計。費用・tokenが測れない試行は0として足さず、件数（unmeasured）を数える。1件でもあれば合計は下限（lowerBound）。
export function totals(rows) {
  const sum = k => rows.reduce((s, r) => s + num(k(r)), 0);
  const costUnmeasured = rows.filter(r => numOrNull(r.costUsd) === null).length;
  const tokensUnmeasured = rows.filter(r => !r.tokens).length;
  return {
    trials: rows.length,
    passed: rows.filter(r => r.pass).length,
    costUsd: +sum(r => r.costUsd).toFixed(4),
    tokens: sum(r => r.tokens?.total),
    outputTokens: sum(r => r.tokens?.output),
    unmeasured: {cost: costUnmeasured, tokens: tokensUnmeasured},
    lowerBound: {cost: costUnmeasured > 0, tokens: tokensUnmeasured > 0},
    wallMsMedian: median(rows.map(r => r.wallMs)),
    rateLimitWaitMs: sum(r => r.waits?.rateLimitWaitMs),
  };
}

const sec = ms => (typeof ms === 'number' ? (ms / 1000).toFixed(0) : '-');

export function renderTable(rows, runWallMs) {
  const head = '| 課題 | 合否 | 時間(s) | 費用(USD) | token | 出力token | turn | 待ち(s) | 備考 |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |';
  const line = r => `| ${r.task} | ${r.pass ? '合格' : '不合格'} | ${sec(r.wallMs)} | ${numOrNull(r.costUsd) === null ? '-' : r.costUsd.toFixed(3)} | ${r.tokens?.total ?? '-'} | ${r.tokens?.output ?? '-'} | ${r.numTurns ?? '-'} | ${sec(r.waits?.rateLimitWaitMs ?? 0)} | ${r.note || ''} |`;
  const t = totals(rows);
  const lb = (flag, v) => (flag ? `≥${v}` : `${v}`);
  const missing = [t.unmeasured.cost && `費用の欠測${t.unmeasured.cost}件`, t.unmeasured.tokens && `tokenの欠測${t.unmeasured.tokens}件`].filter(Boolean);
  const foot = `| 計 | ${t.passed}/${t.trials} | 全体${sec(runWallMs)} | ${lb(t.lowerBound.cost, t.costUsd.toFixed(3))} | ${lb(t.lowerBound.tokens, t.tokens)} | ${lb(t.lowerBound.tokens, t.outputTokens)} | | ${sec(t.rateLimitWaitMs)} | 時間の中央値${sec(t.wallMsMedian)}s${missing.length ? `。${missing.join('・')}（合計は下限）` : ''} |`;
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
