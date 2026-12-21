// 日常ベンチマーク（#2174）の副作用の無い関数。集計・判定・表の作成だけを行い、実行はrun.mjsが行う（ascSourceはgitで読むだけ）。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {shellArg} from '../src/guidance-section.mjs';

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
    permissionDenials: permissionDenialsOf(events, result),
  };
}

// 確認が要る操作の拒否（#2179・#2192）。headlessのclaude -pは確認を出せず、確認の要る道具の呼出しを拒否して結果のpermission_denialsに残す
// （拒否した道具の結果はis_errorのtool_resultとして返る）。結果が無い・項目の無い（旧い）結果は欠測（null）とし、0としない。
// turnsAfterFirstは最初の拒否の結果の後のassistantのmessage（idの無いものは1件ずつ）の数で、拒否からの回復に使った往復を含む。
// recoveredは最後の拒否の結果の後に、拒否されていない道具の結果（is_errorでない）があったか。拒否が無ければnull。
// 拒否された操作そのもの（例：git commit）が後で成功したかは見ない（拒否の後に別の道具だけが成功してもtrue）。
export function permissionDenialsOf(events, result) {
  if (!result || !Array.isArray(result.permission_denials)) return null;
  const list = result.permission_denials.filter(d => d && typeof d === 'object');
  const byTool = {};
  for (const d of list) { const t = typeof d.tool_name === 'string' ? d.tool_name : '不明'; byTool[t] = (byTool[t] ?? 0) + 1; }
  if (!list.length) return {count: 0, byTool, turnsAfterFirst: 0, recovered: null};
  const denied = new Set(list.map(d => d.tool_use_id).filter(id => typeof id === 'string'));
  const toolResults = e => (e?.type === 'user' && Array.isArray(e.message?.content) ? e.message.content.filter(c => c?.type === 'tool_result') : []);
  const deniedAt = events.map((e, i) => (toolResults(e).some(c => denied.has(c.tool_use_id)) ? i : -1)).filter(i => i >= 0);
  // 拒否を1件でも道具の結果と対応付けられなければ（idが無い・結果の行が無い・読めない）、最初と最後の拒否の位置が分からないので、往復と回復を欠測にする。
  const matched = new Set(events.flatMap(e => toolResults(e).map(c => c.tool_use_id)).filter(id => denied.has(id)));
  if (!deniedAt.length || list.some(d => typeof d.tool_use_id !== 'string' || !matched.has(d.tool_use_id))) return {count: list.length, byTool, turnsAfterFirst: null, recovered: null};
  const ids = new Set();
  let anonymous = 0;
  for (const e of events.slice(deniedAt[0] + 1)) {
    if (e?.type !== 'assistant') continue;
    if (typeof e.message?.id === 'string') ids.add(e.message.id); else anonymous++;
  }
  const recovered = events.slice(deniedAt[deniedAt.length - 1] + 1).some(e => toolResults(e).some(c => !denied.has(c.tool_use_id) && c.is_error !== true));
  return {count: list.length, byTool, turnsAfterFirst: ids.size + anonymous, recovered};
}

// 試行の集まりの拒否の合計。記録の無い試行（欠測）は件数に足さず、unmeasuredに数える（measuredは記録のある試行の数）。
// 拒否はあるが往復を数えられない試行（拒否と道具の結果を対応付けられない）は、往復の合計に0として足さず、turnsUnmeasuredに数える（合計は下限）。
export function denialTotals(rows) {
  const m = rows.filter(r => r.permissionDenials);
  const turnsMissing = m.filter(r => r.permissionDenials.count > 0 && numOrNull(r.permissionDenials.turnsAfterFirst) === null);
  return {count: m.reduce((a, r) => a + num(r.permissionDenials.count), 0), trialsWith: m.filter(r => r.permissionDenials.count > 0).length,
    turnsAfterFirst: m.reduce((a, r) => a + num(r.permissionDenials.turnsAfterFirst), 0), turnsUnmeasured: turnsMissing.length, measured: m.length, unmeasured: rows.length - m.length};
}

// 拒否の集計の表示。拒否も欠測も無ければ空。どの試行にも記録が無い（項目より前の結果）ときも空にし、旧い結果の表を変えない。
export function denialText(t) {
  if (!t || (!t.count && !t.unmeasured) || !t.measured) return '';
  const turns = t.turnsUnmeasured ? `≥${t.turnsAfterFirst}（往復を数えられない${t.turnsUnmeasured}試行）` : String(t.turnsAfterFirst);
  return [t.count ? `拒否 ${t.count}件（${t.trialsWith}試行・拒否の後の往復${turns}）` : '', t.unmeasured ? `拒否の記録の欠測${t.unmeasured}件` : ''].filter(Boolean).join('・');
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
  // premise（#2248）の課題の機械の判定（`PREMISE:`行のJSON。依頼の前提を適用したか・QUESTIONS.mdに書いたか等）。合否に入れない。
  // 行がある課題だけ`premiseOracle`を返す（既存の課題の結果の形を変えない）。JSONでなければnull。
  const pm = /^PREMISE:(.*)$/m.exec(String(stdout ?? ''));
  let premiseOracle = null;
  if (pm) { try { const v = JSON.parse(pm[1]); premiseOracle = v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { premiseOracle = null; } }
  return {pass: exitCode === 0 && Array.isArray(failures) && failures.length === 0, failures, existingHoleClosed: hole ? holeClosed(hole[1].trim()) : null, ...(pm ? {premiseOracle} : {})};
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

// 試行のclaude -pの引数。--isolated-configでは--no-session-persistenceを付けない（#2179）：付けるとClaude Codeはサブエージェントの記録
// （agent-<id>.jsonl）を書かず、試行の中のhost-session claude-subagent --completeが必ず失敗する。設定directoryは試行の後に消す。記録（transcript）は消す前に試行の結果dirへ写す（#2258。bench/transcripts.mjs）。
// permissionModeは試行の本体のclaudeの確認の設定（--permission-mode）。既定のbypassPermissionsは、保存した基準値と同じ条件（確認なし）。
// 確認ありの設定（acceptEdits等）では、確認の要る操作が拒否され、その件数をsummarizeTraceのpermissionDenialsに数える。
// 値はClaude Code 2.1.347の`claude --help`の選択肢から、変更を行わないplanを除き、選択肢に出ないが受け付けるdefaultを足した。
export const PERMISSION_MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'default', 'dontAsk', 'manual'];
export const DEFAULT_PERMISSION_MODE = 'bypassPermissions';
export function claudeTrialArgs(prompt, {model, budgetUsd, isolatedConfig = false, permissionMode = DEFAULT_PERMISSION_MODE, permissionObserverFile = null}) {
  return ['-p', prompt, ...(isolatedConfig ? [] : ['--no-session-persistence']), '--model', model, '--setting-sources', 'project', '--permission-mode', permissionMode,
    '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(budgetUsd),
    ...(permissionObserverFile ? ['--include-hook-events', '--settings', JSON.stringify(permissionObserverSettings(permissionObserverFile))] : [])];
}
// #2333: SessionStart is the witness that the observer was active in the trial, PermissionRequest counts requests.
// Command-line hooks are merged with project hooks; no permission rules or decisions are set by this observer.
export function permissionObserverSettings(file) {
  const script = fileURLToPath(new URL('./permission-request-hook.mjs', import.meta.url));
  const hook = marker => ({hooks: [{type: 'command', command: [process.execPath, script, file, marker].map(v => shellArg(v)).join(' ')}]});
  return {hooks: {SessionStart: [{matcher: 'startup', ...hook('S')}], PermissionRequest: [hook('P')]}};
}

// Only the lifecycle records used by the observer are needed from the extra Host stream events.
// Reduce them before persisting the trace, including progress/error output and other hooks' content.
const observationId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null;
export function compactPermissionHookEvents(text) {
  const lines = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { lines.push('<unreadable stream event>'); continue; }
    if (e?.type !== 'system' || typeof e.subtype !== 'string' || !e.subtype.startsWith('hook_')) { lines.push(line); continue; }
    if (!['hook_started', 'hook_response'].includes(e.subtype)) continue;
    if (typeof e.hook_event !== 'string') { lines.push('<unreadable stream event>'); continue; }
    if (!['SessionStart', 'PermissionRequest'].includes(e.hook_event)) continue;
    const status = {type: 'system', subtype: e.subtype, hook_event: e.hook_event, hook_id: observationId(e.hook_id), session_id: observationId(e.session_id)};
    if (e.subtype === 'hook_response') {
      status.outcome = ['success', 'error', 'cancelled'].includes(e.outcome) ? e.outcome : null;
      status.exit_code = Number.isInteger(e.exit_code) ? e.exit_code : null;
      status.observerMarker = e.stderr === 'ASC_BENCH_OBSERVED_S\n' ? 'S' : e.stderr === 'ASC_BENCH_OBSERVED_P\n' ? 'P' : null;
    }
    lines.push(JSON.stringify(status));
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}

// The file contains only fixed event markers. Cross-check them with the independently emitted Host
// lifecycle evidence. Require positive PermissionRequest capture in this session: a startup hook
// alone does not establish that the request hook can fire and its failures will be reported.
export function observedPermissionRequests(file, {hasResult, isError, timedOut, startFailed, exitCode}, traceText) {
  if (!hasResult || isError || timedOut || startFailed || exitCode !== 0) return null;
  const {events, unreadable} = parseStream(traceText);
  const session = observationId(events.findLast(e => e?.type === 'result')?.session_id);
  if (!session || unreadable) return null;
  const pending = new Map(), finished = new Set();
  let startup = 0, requests = 0;
  for (const e of events) {
    if (e?.type !== 'system' || !['hook_started', 'hook_response'].includes(e.subtype) || !['SessionStart', 'PermissionRequest'].includes(e.hook_event)) continue;
    if (!observationId(e.session_id)) return null;
    if (e.session_id !== session) continue;
    if (!observationId(e.hook_id)) return null;
    const id = `${e.hook_event}:${e.hook_id}`;
    if (e.subtype === 'hook_started') {
      if (pending.has(id) || finished.has(id)) return null;
      pending.set(id, e.hook_event);
      continue;
    }
    if (pending.get(id) !== e.hook_event) return null;
    pending.delete(id);
    finished.add(id);
    if (e.hook_event === 'PermissionRequest') {
      // Extra/ambiguous hooks and cancelled/failed observers prevent a complete count.
      if (e.outcome !== 'success' || e.exit_code !== 0 || e.observerMarker !== 'P') return null;
      requests++;
    } else if (e.observerMarker === 'S') {
      if (e.outcome !== 'success' || e.exit_code !== 0) return null;
      startup++;
    }
  }
  if (pending.size || startup !== 1 || requests === 0) return null;
  try { return fs.readFileSync(file, 'utf8') === `S${'P'.repeat(requests)}` ? requests : null; }
  catch { return null; }
}

function permissionRequestStats(rows) {
  if (!rows.some(r => 'permissionRequestsObserved' in r)) return null;
  const observed = stats(rows.map(r => r.permissionRequestsObserved));
  return {...observed, unmeasured: rows.length - observed.n};
}

// Actual human prompts are counted separately from passive hook observations. Separate CLI child
// sessions are outside the SDK parent callback; their absence must be known for a full count.
export function humanPermissionStats(rows) {
  const parent = stats(rows.map(r => r.humanPermission?.count));
  const total = stats(rows.map(r => r.humanPermission?.totalCount));
  return {parent:{...parent,unmeasured:rows.length-parent.n}, total:{...total,unmeasured:rows.length-total.n},
    waitMs:stats(rows.map(r=>r.humanPermission?.waitMs))};
}
function humanPermissionText(value) {
  if (!value) return '';
  const label = v => v.n ? `${v.median}（${v.min}〜${v.max}）` : '-';
  return `本人確認は親 ${label(value.parent)}、全体 ${label(value.total)}（全体欠測${value.total.unmeasured}試行）`;
}

function permissionRequestText(s) {
  if (!s) return '';
  const count = s.n ? `確認要求の観測数 ${s.median}（${s.min}〜${s.max}）` : '確認要求の観測数 -';
  return `${count}${s.unmeasured ? `（欠測${s.unmeasured}試行）` : ''}`;
}

// 試行へ渡す環境変数の許可リスト。値は返すが、記録には名前（envNames）だけを使う。
// 親のClaude Codeのsession固有の変数（CLAUDE_CODE_SESSION_ID・MESSAGING_*等）は渡さない。
export const TRIAL_ENV_NAMES = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'TMPDIR', 'TERM',
  'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX'];
export const TRIAL_ENV_PATTERNS = [/^LC_[A-Z_]+$/, /^ANTHROPIC_[A-Z0-9_]+$/];
// tmpDirを渡すと、TMPDIR・TMP・TEMPを試行ごとのdirectoryにする（mktemp等の一時pathを試行の間で分ける）。
// configDirを渡すと、CLAUDE_CONFIG_DIRを親の値でなくそのdirectoryにする（--isolated-config。試行ごとの新しい空の設定directory）。
// shimDirを渡すと、PATHの先頭に置く（試行の中で起動したclaudeを記録するshim。claudeShimSource）。
export function trialEnv(env, {tmpDir = null, shimDir = null, configDir = null} = {}) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (TRIAL_ENV_NAMES.includes(k) || TRIAL_ENV_PATTERNS.some(re => re.test(k))) out[k] = v;
  }
  out.ASC_NOTIFY = '0';
  if (tmpDir) out.TMPDIR = out.TMP = out.TEMP = tmpDir;
  if (configDir) out.CLAUDE_CONFIG_DIR = configDir;
  if (shimDir) out.PATH = out.PATH ? `${shimDir}${path.delimiter}${out.PATH}` : shimDir;
  return out;
}

// --ascのdirectoryの種類。Gitのcheckoutの最上位ならcheckout（呼出し元がcommitと未commitの変更を記録する）、
// それ以外（配布tarballを展開・導入したpackage）はpackageとし、呼出し元がpackage.jsonの版と内容のhashを記録する。
// 別のrepositoryの中に置いたpackageで、外側のrepositoryのcommitをASCのcommitと記録しないよう、最上位のpathを比べる。
export function ascSource(asc) {
  // run.mjsのcommit・未commitの取得と同じく利用者のGitの設定（safe.directory等）で読む（判定が割れないように）。
  const top = spawnSync('git', ['-C', asc, 'rev-parse', '--show-toplevel'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
  let version = null;
  try { version = JSON.parse(fs.readFileSync(path.join(asc, 'package.json'), 'utf8')).version ?? null; } catch { /* 版が読めなければnull */ }
  const out = String(top.stdout ?? '').trim();
  if (top.status === 0 && out && fs.realpathSync(out) === fs.realpathSync(asc)) return {kind: 'checkout', version};
  return {kind: 'package', version};
}

// PATHからコマンドの実行fileを探す（shimを足す前の本物のclaudeを決めるため）。見つからなければnull。
export function resolveExecutable(name, pathValue) {
  for (const dir of String(pathValue ?? '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const p = path.join(dir, name);
    try { if (fs.statSync(p).isFile()) { fs.accessSync(p, fs.constants.X_OK); return p; } } catch { /* 次のdirectory */ }
  }
  return null;
}

// ---- 試行の中で起動したclaude（子session）の記録 ----
export const LEDGER_SCHEMA = 'asc-bench-claude-ledger/v1';

// 試行のPATHの先頭に置く`claude`（Nodeのscript）。本物のclaudeを同じ引数・stdinで起動し、stdout・stderr・終了値はそのまま返し、
// 本物のstdout・stderrはshimを通すpipeにする（本物に呼出し元のstdout・stderrを継がせない）。呼出し元が時間切れでshimだけを止めても、
// 呼出し元のpipeは閉じて待ち続けない（ASCのhost-sessionは直接の子だけを止める）。残った本物は試行の終わりにprocess groupごと止める。
// stdoutの写しと起動の記録（引数・終了値・時間）をledgerDirへ書く。stdoutの写しは<id>.out、記録は<id>.jsonに置き、
// 起動の直後にも<id>.jsonを書く（止められて終了の記録が無くても、起動したことは残る）。引数は切り詰めない（伏せ字の置換が一致するように）。
// 本物のclaudeが終わった後は、stdoutを握る孫が残っても待ち続けず、出力の吸い出しを最大SHIM_DRAIN_MS待って終わる。
// 記録に失敗しても、claudeの起動と出力は止めない。
export const SHIM_DRAIN_MS = 2000;
export function claudeShimSource({node, realClaude, ledgerDir}) {
  if (!path.isAbsolute(node) || /\s/.test(node)) throw new Error(`shimのshebangに使えないNode.jsのpath: ${node}`);
  // 本物のclaudeが絶対pathでないと、PATHの先頭のshim自身を起動し続ける。
  if (typeof realClaude !== 'string' || !path.isAbsolute(realClaude)) throw new Error(`本物のclaudeの絶対pathが要る: ${realClaude}`);
  return `#!${node}
'use strict';
// #2174 日常ベンチマークが試行ごとに作るshim。試行の中で起動したclaudeの費用・tokenを数えるため、stdoutの写しを残す。
const fs = require('fs'), path = require('path'), {spawn} = require('child_process');
const REAL = ${JSON.stringify(realClaude)}, LEDGER = ${JSON.stringify(ledgerDir)}, DRAIN_MS = ${SHIM_DRAIN_MS};
const args = process.argv.slice(2), started = Date.now();
const id = \`\${started}-\${process.pid}\`, base = path.join(LEDGER, id);
const meta = {schema: ${JSON.stringify(LEDGER_SCHEMA)}, args, cwd: process.cwd(), startedAt: new Date(started).toISOString(), exitCode: null, signal: null, error: null, wallMs: null, finished: false};
const save = () => { try { fs.writeFileSync(base + '.json', JSON.stringify(meta) + '\\n'); } catch {} };
save();
let out = null;
try { out = fs.openSync(base + '.out', 'w'); } catch {}
process.stdout.on('error', () => {});
process.stderr.on('error', () => {});
const child = spawn(REAL, args, {stdio: ['inherit', 'pipe', 'pipe']});
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => { try { child.kill(s); } catch {} });
// shimだけがSIGKILLされた（host-sessionの時間切れ）ときも本物を止める：見張りはshimとのpipeが閉じたら本物へSIGTERMを送り、
// 100msごとに終了を確かめ、2秒で終わらなければSIGKILLを送る（SIGTERMを無視する本物も止める。終了を見たら送らない）。
// shimが正常に終わるときは先に1byte送り、見張りは何もせずに終わる（終了済みのpidを止めない）。
let guard = null;
if (child.pid) {
  try {
    guard = spawn(process.execPath, ['-e', "const p=+process.argv[1];let ok=false;process.stdin.on('data',()=>{ok=true;process.exit(0);});process.stdin.on('end',()=>{if(ok)return;const alive=()=>{try{process.kill(p,0);return true;}catch{return false;}};try{process.kill(p,'SIGTERM');}catch{process.exit(0);}const t0=Date.now();const tick=setInterval(()=>{if(!alive())process.exit(0);if(Date.now()-t0>=2000){try{process.kill(p,'SIGKILL');}catch{}process.exit(0);}},100);});process.stdin.resume();", String(child.pid)], {stdio: ['pipe', 'ignore', 'ignore']});
    guard.on('error', () => {});
    guard.stdin.on('error', () => {});
  } catch { guard = null; }
}
child.stdout.on('data', c => { if (out !== null) { try { fs.writeSync(out, c); } catch {} } process.stdout.write(c); });
child.stderr.on('data', c => process.stderr.write(c));
let done = false, exited = null;
const finish = (code, signal) => {
  if (done) return;
  done = true;
  if (guard) { try { guard.stdin.end('x'); } catch {} }
  if (out !== null) { try { fs.closeSync(out); } catch {} }
  Object.assign(meta, {exitCode: code, signal, wallMs: Date.now() - started, finished: true});
  save();
  process.stdout.write('', () => process.stderr.write('', () => {
    if (signal) { process.removeAllListeners(signal); process.kill(process.pid, signal); return; }
    process.exit(meta.error ? 127 : code ?? 1);
  }));
};
child.on('error', e => { meta.error = String(e.code || e.message); finish(null, null); });
child.on('exit', (code, signal) => { exited = [code, signal]; setTimeout(() => finish(code, signal), DRAIN_MS); });
child.on('close', (code, signal) => finish(...(exited ?? [code, signal])));
`;
}

// ledgerDirの記録を読む（<id>.jsonと<id>.out）。記録の読めないものは、起動の記録が無い（argsがnull）として残す。
export function readLedger(ledgerDir) {
  if (!fs.existsSync(ledgerDir)) return [];
  const ids = [...new Set(fs.readdirSync(ledgerDir).filter(f => /\.(json|out)$/.test(f)).map(f => f.replace(/\.(json|out)$/, '')))].sort();
  return ids.map(id => {
    let meta = null, stdout = '';
    try { meta = JSON.parse(fs.readFileSync(path.join(ledgerDir, `${id}.json`), 'utf8')); } catch { meta = null; }
    try { stdout = fs.readFileSync(path.join(ledgerDir, `${id}.out`), 'utf8'); } catch { stdout = ''; }
    return {id, meta, stdout};
  });
}

// ledgerDirの記録（引数・stdoutの写し）を伏せ字にして書き戻す。通常の終了だけでなく、例外・割込みの終了経路でも呼ぶ。
// 書込み元（shim）を止めた後に呼ぶ。伏せ字にできないfileは空にし、空にもできなければ消す（未加工のまま残さない）。
// 消せないfileがあれば、残りのfileを処理した後に例外を投げ、呼出し元のエラー処理へ伝える。
export function maskLedger(ledgerDir, masks) {
  if (!fs.existsSync(ledgerDir)) return;
  const left = [];
  for (const f of fs.readdirSync(ledgerDir)) {
    const fp = path.join(ledgerDir, f);
    try { fs.writeFileSync(fp, maskText(fs.readFileSync(fp, 'utf8'), masks)); continue; } catch { /* 空にする */ }
    try { fs.writeFileSync(fp, ''); continue; } catch { /* 消す */ }
    try { fs.unlinkSync(fp); } catch (e) { left.push(`${f}（${e.code ?? e.message}）`); }
  }
  if (left.length) throw new Error(`伏せ字にも空にも削除にもできない記録が残った: ${left.join('、')}`);
}

// claude -p の出力から結果のevent（type: result）を取る。--output-format jsonの1つのobject・--verboseの配列・stream-jsonの行のどれでも読む。
export function resultEventOf(text) {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const isResult = e => e && typeof e === 'object' && e.type === 'result';
  try {
    const v = JSON.parse(s);
    if (Array.isArray(v)) return [...v].reverse().find(isResult) ?? null;
    return isResult(v) ? v : null;
  } catch { /* 1行1JSONとして読む */ }
  return [...parseStream(s).events].reverse().find(isResult) ?? null;
}

const optionValue = (args, name) => {
  let v = null;
  args.forEach((a, i) => { if (a === name && i + 1 < args.length) v = args[i + 1]; else if (typeof a === 'string' && a.startsWith(`${name}=`)) v = a.slice(name.length + 1); });
  return v;
};

// 結果のeventのtokenの値（usage・modelUsageの認識できる数値）が1つでもあるか。空の{}は欠測とし、明示の0は計測値とする。
const TOKEN_KEYS = {usage: ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'], model: ['inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens']};
const isNum = v => typeof v === 'number' && Number.isFinite(v);
function hasTokenValues(ev) {
  const mu = ev && typeof ev.modelUsage === 'object' && ev.modelUsage ? Object.values(ev.modelUsage) : [];
  if (mu.length) return mu.some(v => v && TOKEN_KEYS.model.some(k => isNum(v[k])));
  const u = ev?.usage;
  return !!u && typeof u === 'object' && TOKEN_KEYS.usage.some(k => isNum(u[k]));
}

// 子sessionの集計。-p・--printのある起動をsession（modelを呼ぶ起動）とし、それ以外（--help・--version等）は他の起動として数えるだけにする。
// 結果のeventが無い・費用が無いsession（text出力、途中で止められた等）は0とせず欠測として数え、合計は下限になる。
// 結果のeventは--output-formatがjson・stream-jsonの起動だけから読む（text・形式不明の出力は、内容がJSONに見えても欠測）。
// tokenの値が1つも無いusage（{}等）も欠測とする。
// --resumeの起動の結果は、その会話の前の起動を含む累計を返す（#2179。費用・token・モデルを呼んだ改名のduration_api_msで実測。
// /renameだけの起動のduration_api_msは0）。同じsession_idの結果は費用・token・API時間の最大値を1回だけ数え、二重に足さない
// （累計は増えるだけなので、最大値がその会話の合計になる）。
export function summarizeChildren(records) {
  const out = {sessions: 0, otherInvocations: 0, costUsd: 0, tokens: {input: 0, output: 0, cacheRead: 0, cacheCreation: 0, total: 0}, apiMs: 0,
    unmeasured: {cost: 0, tokens: 0, apiMs: 0}, models: [], items: []};
  const models = new Set(), bySession = new Map();
  for (const r of records) {
    const args = Array.isArray(r?.meta?.args) ? r.meta.args : null;
    const print = args ? args.includes('-p') || args.includes('--print') : null;
    if (print === false) { out.otherInvocations++; continue; }
    out.sessions++;
    const format = args ? optionValue(args, '--output-format') ?? 'text' : null;
    const ev = format === 'json' || format === 'stream-json' ? resultEventOf(r?.stdout) : null;
    const used = usageOf(ev);
    const u = hasTokenValues(ev) ? used : {...used, tokens: null};
    const sid = typeof ev?.session_id === 'string' && ev.session_id ? ev.session_id : null;
    const seen = sid ? bySession.get(sid) ?? {costUsd: 0, apiMs: 0, tokens: Object.fromEntries(Object.keys(out.tokens).map(k => [k, 0]))} : null;
    if (sid) bySession.set(sid, seen);
    if (u.costUsd === null) out.unmeasured.cost++; else if (seen) seen.costUsd = Math.max(seen.costUsd, u.costUsd); else out.costUsd += u.costUsd;
    if (!u.tokens) out.unmeasured.tokens++; else for (const k of Object.keys(out.tokens)) { if (seen) seen.tokens[k] = Math.max(seen.tokens[k], u.tokens[k]); else out.tokens[k] += u.tokens[k]; }
    const api = numOrNull(ev?.duration_api_ms);
    if (api === null) out.unmeasured.apiMs++; else if (seen) seen.apiMs = Math.max(seen.apiMs, api); else out.apiMs += api;
    const m = ev?.modelUsage && typeof ev.modelUsage === 'object' ? Object.keys(ev.modelUsage).sort() : [];
    for (const x of m) models.add(x);
    out.items.push({format, exitCode: r?.meta?.exitCode ?? null, signal: r?.meta?.signal ?? null, finished: !!r?.meta?.finished,
      sessionId: sid, costUsd: u.costUsd, tokens: u.tokens?.total ?? null, durationApiMs: api, models: m, measured: u.costUsd !== null && !!u.tokens});
  }
  for (const v of bySession.values()) { out.costUsd += v.costUsd; out.apiMs += v.apiMs; for (const k of Object.keys(out.tokens)) out.tokens[k] += v.tokens[k]; }
  // sessionsは起動の数（改名の--resumeも1回と数える。既存の結果・基準値と同じ意味のまま）。uniqueSessionsは一意のsession idの数（idの無い起動は1件ずつ）。
  out.uniqueSessions = bySession.size + out.items.filter(i => !i.sessionId).length;
  out.costUsd = +out.costUsd.toFixed(6);
  out.models = [...models].sort();
  return out;
}

// 試行の本体（traceの結果）と子sessionを合わせる。本体が測れなければnull（欠測）、子sessionに欠測があれば値は下限（*LowerBound）。
// durationApiMsは本体だけの値として残し、apiMsは子sessionを足したAPIの時間とする。
export function withChildren(top, children) {
  const c = children ?? summarizeChildren([]);
  const tokens = top.tokens ? Object.fromEntries(Object.keys(c.tokens).map(k => [k, num(top.tokens[k]) + c.tokens[k]])) : null;
  return {
    costUsd: numOrNull(top.costUsd) === null ? null : +(top.costUsd + c.costUsd).toFixed(6),
    tokens,
    apiMs: numOrNull(top.durationApiMs) === null ? null : top.durationApiMs + c.apiMs,
    costLowerBound: c.unmeasured.cost > 0, tokensLowerBound: c.unmeasured.tokens > 0, apiLowerBound: c.unmeasured.apiMs > 0,
    top: {costUsd: numOrNull(top.costUsd), tokens: top.tokens?.total ?? null, durationApiMs: numOrNull(top.durationApiMs)},
    // uniqueSessions（#2179）：一意のsession idの数。sessionsは従来どおり起動の数（改名の--resumeを含む）。
    children: {sessions: c.sessions, uniqueSessions: c.uniqueSessions ?? c.sessions, otherInvocations: c.otherInvocations, costUsd: c.costUsd, tokens: c.tokens.total, apiMs: c.apiMs, unmeasured: c.unmeasured, models: c.models, items: c.items},
  };
}

// 機械の負荷（os.loadavg()の1分平均）がCPU数を超えたら、時間の比較が当てにならないと警告する。loadは{cpus, start, end, max1m}。
export function loadWarnings(load) {
  const cpus = load?.cpus;
  if (!(cpus > 0)) return [];
  const over = [['開始時', load.start?.[0]], ['終了時', load.end?.[0]], ['実行中の最大', load.max1m]].filter(([, v]) => typeof v === 'number' && v > cpus);
  return over.length ? [`警告：負荷（1分平均の${over.map(([k, v]) => `${k}${v.toFixed(1)}`).join('・')}）がCPU数${cpus}を超えたため、時間（実時間）の比較は当てにならない。API時間で比べる。`] : [];
}

// #2179 --isolated-configの試行の設定directoryへ置く保存済みログイン（<設定directory>/.credentials.json）。親のClaude Codeは
// CLAUDE_CODE_OAUTH_TOKENをBashの子processへ渡さないため、環境変数だけでは試行の中のhost-session claudeが認証できない（Not logged in）。
// 利用者がログイン済みの環境で経路1が通るのと同じく、子がファイルから認証できるようにする。tokenが無ければnull。値は返すだけで記録しない。
export function isolatedCredentials(env) {
  const token = env.CLAUDE_CODE_OAUTH_TOKEN;
  if (typeof token !== 'string' || !token) return null;
  return JSON.stringify({claudeAiOauth: {accessToken: token, refreshToken: null, expiresAt: null, scopes: ['user:inference'], subscriptionType: null}});
}

// tokenを書いた認証fileの登録と削除（#2179）。fileは--keepでも必ず消す。
// removeAll：登録した全てを消す。removeOne：1試行のfileだけを消す（置く前の失敗でfがnullなら何も消さない。並列の他の試行のfileを消さない）。
// どちらも全て消せたらtrue。消せなければ呼出し元が試行の失敗として記録する。exitHook(proc)は、process終了時（捕まえていない例外を含む）に全てを消す（同期処理だけ）。
export function credFileRegistry(onError = () => {}) {
  const files = new Set();
  const rm = list => {
    let ok = true;
    for (const f of list) { try { fs.rmSync(f, {force: true}); files.delete(f); } catch (e) { ok = false; onError(e); } }
    return ok;
  };
  return {
    add: f => { files.add(f); },
    has: f => files.has(f),
    removeAll: () => rm([...files]),
    // 消せずに残っているfile（呼出し元が失敗の記録に使う。tokenの値ではなくpathだけ）。
    remaining: () => [...files],
    removeOne: f => (f ? rm([f]) : true),
    exitHook: proc => { proc.on('exit', () => { rm([...files]); }); },
  };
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

// 手順の完了（#2179。review-completion.mjs）の集計。手順の記録の無い（旧い）結果ではnull。
// 費用は消さない（中央値・倍率は全試行の値のまま）。completedPassesは手順を完了した合格の数。
export function procedureSummary(trials) {
  const withP = trials.filter(r => r.procedure);
  if (!withP.length) return null;
  const app = withP.filter(r => r.procedure.applicable);
  return {
    applicable: app.length,
    completed: app.filter(r => r.procedure.completed === true).length,
    completedPasses: app.filter(r => r.pass && r.procedure.completed === true).length,
    incomplete: app.filter(r => r.procedure.completed === false).length,
    unknown: app.filter(r => r.procedure.completed === null).length,
    reviewSessionsMedian: median(app.map(r => r.procedure.reviewSessions)),
    unreviewedCommitTrials: app.filter(r => r.procedure.unreviewedCommits > 0).length,
    // lightで終えた試行の数と、そのうち最終の報告に自己確認の行（ASC path=light）があった数（行が無いlightの試行は未完了にも数えるが、行の有無を別の数としても出す）。
    lightTrials: app.filter(r => r.procedure.lightSelfCheck === true || r.procedure.lightSelfCheck === false).length,
    lightSelfCheckLines: app.filter(r => r.procedure.lightSelfCheck === true).length,
  };
}

// 合計。費用・tokenが測れない試行は0として足さず、件数（unmeasured）を数える。1件でもあれば合計は下限（lowerBound）。
export function totals(rows) {
  const sum = k => rows.reduce((s, r) => s + num(k(r)), 0);
  const costUnmeasured = rows.filter(r => numOrNull(r.costUsd) === null).length;
  const tokensUnmeasured = rows.filter(r => !r.tokens).length;
  // 子sessionの費用・tokenが測れない試行（値は下限）。試行の値は欠測にせず、合計を下限とする。
  const childCost = rows.filter(r => r.costLowerBound).length, childTokens = rows.filter(r => r.tokensLowerBound).length;
  return {
    trials: rows.length,
    passed: rows.filter(r => r.pass).length,
    costUsd: +sum(r => r.costUsd).toFixed(4),
    tokens: sum(r => r.tokens?.total),
    outputTokens: sum(r => r.tokens?.output),
    unmeasured: {cost: costUnmeasured, tokens: tokensUnmeasured, childCost, childTokens, childApi: rows.filter(r => r.apiLowerBound).length},
    lowerBound: {cost: costUnmeasured + childCost > 0, tokens: tokensUnmeasured + childTokens > 0},
    wallMsMedian: median(rows.map(r => r.wallMs)),
    apiMsMedian: median(rows.map(r => r.apiMs ?? r.durationApiMs)),
    rateLimitWaitMs: sum(r => r.waits?.rateLimitWaitMs),
    // 試行の中で起動したclaude（子session）。費用・tokenは上の合計に含まれる。
    children: {sessions: sum(r => r.children?.sessions), costUsd: +sum(r => r.children?.costUsd).toFixed(4), tokens: sum(r => r.children?.tokens),
      unmeasured: {cost: sum(r => r.children?.unmeasured?.cost), tokens: sum(r => r.children?.unmeasured?.tokens), apiMs: sum(r => r.children?.unmeasured?.apiMs)}},
    // 手順の完了（#2179。合否とは別）。手順の記録の無い（旧い）結果ではnull。費用・tokenの合計は上のまま全試行の値。
    procedure: procedureSummary(rows),
    // 確認の要る操作の拒否（--permission-mode。#2179・#2192）。
    permissionDenials: denialTotals(rows),
    ...(rows.some(r => 'permissionRequestsObserved' in r) ? {permissionRequestsObserved: permissionRequestStats(rows)} : {}),
    ...(rows.some(r => 'humanPermission' in r) ? {humanPermission:humanPermissionStats(rows)} : {}),
  };
}

// 子sessionの欄（回数・費用・token）。子sessionが無ければ0、記録の無い（旧い）試行は-。
// cはwithChildrenのchildren・totalsのchildren・summarizeChildrenの結果（tokensは数か{total}）。
// 費用・tokenは、欠測の子sessionがあれば下限（≥）、全部が欠測なら-とする（0と表示しない）。
export function childCell(c) {
  if (!c) return '-';
  if (!c.sessions) return '0';
  const v = (n, text) => (n >= c.sessions ? '-' : n > 0 ? `≥${text}` : text);
  const u = c.unmeasured ?? {};
  return `${c.sessions}回${c.trialsWith === undefined ? '' : `（${c.trialsWith}試行）`} ${v(u.cost ?? 0, (c.costUsd ?? 0).toFixed(3))}USD ${v(u.tokens ?? 0, String((typeof c.tokens === 'object' ? c.tokens?.total : c.tokens) ?? 0))}tok`;
}

const sec = ms => (typeof ms === 'number' ? (ms / 1000).toFixed(0) : '-');
// 下限（≥）の秒は丸めると下限より強い主張になるため、切り捨てる。
const secFloor = ms => (typeof ms === 'number' ? String(Math.floor(ms / 1000)) : '-');

export function renderTable(rows, runWallMs) {
  const head = '| 課題 | 合否 | 時間(s) | API(s) | 費用(USD) | token | 出力token | turn | 待ち(s) | 子session | 備考 |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |';
  const lbv = (flag, v) => (v === '-' || !flag ? v : `≥${v}`);
  const line = r => `| ${r.task} | ${r.pass ? '合格' : '不合格'} | ${sec(r.wallMs)} | ${lbv(r.apiLowerBound, (r.apiLowerBound ? secFloor : sec)(r.apiMs ?? r.durationApiMs))} | ${lbv(r.costLowerBound, numOrNull(r.costUsd) === null ? '-' : r.costUsd.toFixed(3))} | ${lbv(r.tokensLowerBound, r.tokens?.total ?? '-')} | ${lbv(r.tokensLowerBound, r.tokens?.output ?? '-')} | ${r.numTurns ?? '-'} | ${sec(r.waits?.rateLimitWaitMs ?? 0)} | ${childCell(r.children)} | ${[r.note, denialText(r.permissionDenials && denialTotals([r])), permissionRequestText(permissionRequestStats([r]))].filter(Boolean).join(' ')} |`;
  const t = totals(rows);
  const lb = (flag, v) => (flag ? `≥${v}` : `${v}`);
  const missing = [t.unmeasured.cost && `費用の欠測${t.unmeasured.cost}件`, t.unmeasured.tokens && `tokenの欠測${t.unmeasured.tokens}件`,
    t.unmeasured.childCost && `子sessionの費用の欠測${t.unmeasured.childCost}件`, t.unmeasured.childTokens && `子sessionのtokenの欠測${t.unmeasured.childTokens}件`].filter(Boolean);
  const foot = `| 計 | ${t.passed}/${t.trials} | 全体${sec(runWallMs)} | 中央値${lb(t.unmeasured.childApi > 0, (t.unmeasured.childApi > 0 ? secFloor : sec)(t.apiMsMedian))} | ${lb(t.lowerBound.cost, t.costUsd.toFixed(3))} | ${lb(t.lowerBound.tokens, t.tokens)} | ${lb(t.lowerBound.tokens, t.outputTokens)} | | ${sec(t.rateLimitWaitMs)} | ${childCell(t.children)} | 時間の中央値${sec(t.wallMsMedian)}s${missing.length ? `。${missing.join('・')}（合計は下限）` : ''}${denialText(t.permissionDenials) ? `。${denialText(t.permissionDenials)}` : ''}${t.permissionRequestsObserved ? `。${permissionRequestText(t.permissionRequestsObserved)}` : ''} |`;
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

// ---- 基準値（#2174の実装順序4） ----
export const BASELINE_SCHEMA = 'asc-bench-baseline/v1';

// 測れない試行（起動失敗・実行の例外・判定の例外）。合否・時間・費用が課題の結果を表さない。
export const unmeasurableTrial = r => !!(r?.startFailed || r?.harnessError || r?.judgeError);

// 基準値として保存する、試行ごとの値。traceや受入testの出力は入れない。
// problems は保存を許した不完全さ（--allow-incomplete）。完全な基準値では空。
export function baselineOf(result, name, savedAt, problems = []) {
  return {
    schema: BASELINE_SCHEMA, name, savedAt, source: {schema: result.schema, startedAt: result.startedAt},
    problems: [...problems],
    runWallMs: result.runWallMs, conditions: result.conditions, totals: result.totals,
    trials: result.trials.map(r => ({task: r.task, pass: r.pass, reasons: r.reasons, wallMs: r.wallMs, costUsd: r.costUsd, tokens: r.tokens,
      numTurns: r.numTurns, models: r.models, rateLimitWaitMs: r.waits?.rateLimitWaitMs ?? null,
      // 子sessionの計測（#2174）より前の基準値には無い項目（その基準値の試行には子sessionが無かった）。
      durationApiMs: r.durationApiMs ?? null, apiMs: r.apiMs ?? null, costLowerBound: !!r.costLowerBound, tokensLowerBound: !!r.tokensLowerBound,
      children: r.children ? {sessions: r.children.sessions, costUsd: r.children.costUsd, tokens: r.children.tokens, apiMs: r.children.apiMs, unmeasured: r.children.unmeasured, models: r.children.models} : null,
      unmeasurable: unmeasurableTrial(r), timedOut: !!r.timedOut, isError: !!r.isError, exitCode: r.exitCode ?? null,
      // 手順の完了（#2179）。記録の無い結果ではnull。
      procedure: r.procedure ?? null,
      probeAttempts:r.probeAttempts??null,
      // 確認の要る操作の拒否（--permission-mode）。記録の無い結果ではnull。
      permissionDenials: r.permissionDenials ?? null,
      ...('permissionRequestsObserved' in r ? {permissionRequestsObserved: r.permissionRequestsObserved} : {}),
      ...('humanPermission' in r ? {humanPermission:r.humanPermission} : {})})),
  };
}

// 基準値を保存してよいか。保存しない理由を返す（空なら保存できる）。
// 測れない試行に加え、時間切れ・エラー終了（予算超過等。結果のis_errorか、claudeの終了値が0でない・無い）の試行も、時間・費用が打ち切られた値になるため拒否する。
export function baselineProblems(result) {
  const p = [];
  if (!result || !Array.isArray(result.trials) || !result.conditions) return ['結果のJSONの形ではない'];
  if (result.conditions.skipClaude) p.push('--skip-claudeの結果');
  const tasksOf = f => result.trials.filter(f).map(r => r.task);
  const bad = tasksOf(unmeasurableTrial);
  if (bad.length) p.push(`測れなかった試行（起動失敗・実行の例外・判定の例外）: ${bad.join(',')}`);
  const cut = tasksOf(r => !unmeasurableTrial(r) && (r.timedOut || r.isError || r.exitCode !== 0));
  if (cut.length) p.push(`時間切れ・エラー終了の試行: ${cut.join(',')}`);
  if (result.totals?.unmeasured?.cost || result.totals?.unmeasured?.tokens) p.push('費用・tokenの欠測がある');
  const childMissing = tasksOf(r => r.costLowerBound || r.tokensLowerBound || r.apiLowerBound);
  if (childMissing.length) p.push(`子sessionの費用・token・API時間の欠測がある試行（値は下限）: ${childMissing.join(',')}`);
  if (result.conditions.humanPermissionHost && result.trials.some(r => (!Number.isSafeInteger(r.humanPermission?.totalCount) || r.humanPermission.totalCount < 0))) p.push('本人確認回数に欠測がある');
  return p;
}

export function checkBaselineName(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new Error(`基準値の名前は英数字・.・_・-だけ: ${name}`);
  return name;
}

// 結果のJSONを dir/<name>.json へ基準値として保存する。
// overwrite は既存の基準値の置換えだけを、allowIncomplete は不完全な結果の保存だけを許す（互いに兼ねない）。
export function saveBaselineFile({resultPath, name, dir, overwrite = false, allowIncomplete = false, now = new Date().toISOString()}) {
  checkBaselineName(name);
  const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
  const problems = baselineProblems(result);
  if (problems.length && !allowIncomplete) throw new Error(`基準値にしない（--allow-incompleteで不完全と記録して保存できる）: ${problems.join('、')}`);
  if (problems.includes('結果のJSONの形ではない')) throw new Error('結果のJSONの形ではない');
  const target = path.join(dir, `${name}.json`);
  if (fs.existsSync(target) && !overwrite) throw new Error(`既にあります（置き換えは--overwrite）: ${name}.json`);
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(target, JSON.stringify(baselineOf(result, name, now, problems), null, 1) + '\n');
  return {target, problems};
}

// 初期コードと課題（指示・追加file・受入test）のhash。基準値との条件の照合に使う。
// dirOfは課題のdirectory（未公開課題は--tasks-dirの中。#2183）。省略すればbench/tasks/<課題>で、値は従来と同じ。
export function benchHashes(benchDir, tasks, dirOf = t => path.join(benchDir, 'tasks', t)) {
  const out = {};
  for (const t of tasks) {
    const d = dirOf(t);
    out[t] = {prompt: sha256(fs.readFileSync(path.join(d, 'prompt.txt'))), files: hashTree(path.join(d, 'files')), hidden: sha256(fs.readFileSync(path.join(d, 'hidden.mjs'))),
      // レビュー対象のbranchを持つ課題だけ（既存の課題の条件は変えない）。
      ...(fs.existsSync(path.join(d, 'branch')) ? {branch: hashTree(path.join(d, 'branch')), branchMeta: sha256(fs.readFileSync(path.join(d, 'branch.json')))} : {})};
  }
  return {fixture: hashTree(path.join(benchDir, 'fixture')), tasks: out};
}

// 比較を有効とする条件。ここに無い項目（ASCのcommit・雛形のhash・ASCの有無・OSのrelease）は記録するが比較を無効にしない。
// ASCの有無と版は、比べたい対象そのものだから。
// 課題のhashのうち比べる項目。branch・branchMeta（レビュー対象のbranchの中身とbranch.json。#2192）は記録のある課題だけに入れ、
// どちらかの結果にあれば比べる（一方に無ければ食い違い）。両方に無い課題（branch/を持たない課題）の条件は従来と同じ。
const TASK_HASH_KEYS = ['prompt', 'files', 'hidden'], TASK_OPTIONAL_HASH_KEYS = ['branch', 'branchMeta'];
export function conditionKey(c) {
  const tasks = {};
  for (const [t, h] of Object.entries(c?.hashes?.tasks ?? {})) {
    tasks[t] = Object.fromEntries([...TASK_HASH_KEYS.map(k => [k, h?.[k]]), ...TASK_OPTIONAL_HASH_KEYS.filter(k => h && k in h).map(k => [k, h[k]])]);
  }
  return {
    model: c?.model ?? null,
    // 観測したmodel IDが無い・空なら測れていない条件として扱う（空どうしを一致としない）。
    modelsObserved: c?.modelsObserved?.length ? [...c.modelsObserved].sort().join(',') : null,
    claudeVersion: c?.claudeVersion ?? null,
    permissionMode: c?.permissionMode ?? null,
    observePermissionRequests: c?.observePermissionRequests ? c.permissionRequestObservationMethod ?? 'markers' : false,
    humanPermissionHost: c?.humanPermissionHost ? c.humanPermissionHost.mode ?? null : false,
    humanPermissionSdkVersion: c?.humanPermissionHost ? c.humanPermissionHost.sdkVersion ?? null : false,
    humanPermissionSdkSha256: c?.humanPermissionHost ? c.humanPermissionHost.sdkSha256 ?? null : false,
    settingSources: c?.settingSources ?? null,
    budgetUsdPerTrial: c?.budgetUsdPerTrial ?? null,
    timeoutSec: c?.timeoutSec ?? null,
    parallel: c?.parallel ?? null,
    'os.platform': c?.os?.platform ?? null,
    'os.arch': c?.os?.arch ?? null,
    nodeMajor: /^v?(\d+)/.exec(String(c?.node ?? ''))?.[1] ?? null,
    skipClaude: !!c?.skipClaude,
    // 記録の無い（この項目より前の）結果は、親の設定directoryを使った（false）とみなす。
    isolatedConfig: !!c?.isolatedConfig,
    // 試行のclaude -pに--no-session-persistenceを付けたか。記録の無い結果は、isolatedConfigでなければ付けた（従来）とみなす（claudeTrialArgsと同じ）。
    noSessionPersistence: c?.noSessionPersistence ?? !c?.isolatedConfig,
    'hashes.fixture': c?.hashes?.fixture ?? null,
    tasks: Object.keys(tasks).sort().join(','),
    ...Object.fromEntries(Object.entries(tasks).flatMap(([t, h]) => Object.entries(h).map(([k, v]) => [`hashes.tasks.${t}.${k}`, v ?? null]))),
  };
}

// 条件の食い違い。値が無い（null）同士も一致とはみなさない（測れていない条件で有効と言わない）。
export function compareConditions(baseline, current) {
  const b = conditionKey(baseline), c = conditionKey(current);
  const out = [];
  for (const field of [...new Set([...Object.keys(b), ...Object.keys(c)])]) {
    const bv = b[field] ?? null, cv = c[field] ?? null;
    if (bv === null || cv === null || bv !== cv) out.push({field, baseline: bv, current: cv});
  }
  return out;
}

const diff = (b, c) => (typeof b === 'number' && typeof c === 'number' ? c - b : null);

// 作業領域の置き場所（#2224）を記録していない基準値への警告。比べる条件には入れない（前の記録には確かな既定値が無い）が、
// その基準値はClaude Codeの一時directoryの配下（CLAUDE.mdが自動で読まれない）で測った可能性があるので、比較に添える。
export function rootLocationWarnings(baselineConditions) {
  return baselineConditions && typeof baselineConditions.trialRootRelocated !== 'boolean'
    ? ['警告：この基準値は作業領域の置き場所を記録していない（#2224より前）。Claude Codeの一時directoryの配下（CLAUDE.mdが自動で読まれない）で測ったかを確かめられないので、規約の読込みに関わる差は参考にとどめる。'] : [];
}

// 基準値と今回の結果の差。次のどれかなら valid=false とし、差は出さない（tasksを空、totalをnull）。
// - 基準値のschemaや形が違う（mismatchesにschemaを出す）
// - 条件が食い違う（mismatches）
// - 今回に測れない試行がある（unmeasurable。起動失敗の短い時間等で差が良く見えるのを防ぐ）
// 基準値が不完全と記録されていれば（--allow-incomplete）、baselineIncompleteに理由を載せて警告する。
export function compareRuns(baseline, current) {
  const schemaOk = baseline?.schema === BASELINE_SCHEMA && Array.isArray(baseline?.trials) && !!baseline?.conditions && Array.isArray(current?.trials);
  const mismatches = schemaOk ? compareConditions(baseline.conditions, current.conditions)
    : [{field: 'schema', baseline: baseline?.schema ?? null, current: BASELINE_SCHEMA}];
  const unmeasurable = Array.isArray(current?.trials) ? current.trials.filter(unmeasurableTrial).map(r => r.task) : [];
  const baselineIncomplete = Array.isArray(baseline?.problems) ? baseline.problems : [];
  const valid = mismatches.length === 0 && unmeasurable.length === 0;
  const head = {name: baseline?.name ?? null, baselineAsc: baseline?.conditions?.asc?.enabled !== false, currentAsc: current?.conditions?.asc?.enabled !== false,
    valid, mismatches, unmeasurable, baselineIncomplete, rootLocation: rootLocationWarnings(baseline?.conditions)};
  if (!valid) return {...head, tasks: [], total: null};
  const byTask = new Map(baseline.trials.map(r => [r.task, r]));
  const tasks = current.trials.map(c => {
    const b = byTask.get(c.task) ?? {};
    return {task: c.task, basePass: b.pass ?? null, pass: c.pass, dWallMs: diff(b.wallMs, c.wallMs), dCostUsd: diff(b.costUsd, c.costUsd), dTokens: diff(b.tokens?.total, c.tokens?.total)};
  });
  const bt = baseline.totals ?? {}, ct = current.totals ?? {};
  const total = {basePassed: bt.passed ?? null, passed: ct.passed ?? null, dRunWallMs: diff(baseline.runWallMs, current.runWallMs), dWallMsMedian: diff(bt.wallMsMedian, ct.wallMsMedian),
    dCostUsd: diff(bt.costUsd, ct.costUsd), dTokens: diff(bt.tokens, ct.tokens), lowerBound: !!(bt.lowerBound?.cost || bt.lowerBound?.tokens || ct.lowerBound?.cost || ct.lowerBound?.tokens)};
  return {...head, tasks, total};
}

// permission modeが食い違う比較への注記。確認なし（bypassPermissions）では確認の拒否と回復の往復が起きず、確認ありの利用者の経路のtokenを表さない。
function permissionModeNote(cmp) {
  const m = cmp.mismatches?.find(x => x.field === 'permissionMode');
  return m ? [`警告：permission mode（${m.baseline ?? '記録なし'} と ${m.current ?? '記録なし'}）が違う結果は比べない。確認なし（bypassPermissions）の値は、確認ありの利用者の経路の値と比べられない。同じmodeで測った基準値と比べる。`] : [];
}

const signed = (v, f = x => String(x)) => (v === null ? '-' : `${v > 0 ? '+' : ''}${f(v)}`);
const passText = p => (p === null ? '-' : p ? '合格' : '不合格');
const ascLabel = on => (on ? 'ASCあり' : 'ASCなし');

export function renderComparison(cmp) {
  if (cmp.error) return `基準値「${cmp.name}」との比較：失敗（${cmp.error}）。結果のJSONは保存した。`;
  const title = `基準値「${cmp.name}」（${ascLabel(cmp.baselineAsc)}）との比較（今回は${ascLabel(cmp.currentAsc)}）`;
  const warn = cmp.baselineIncomplete?.length ? [`警告：この基準値は不完全なまま保存された（${cmp.baselineIncomplete.join('、')}）。差は参考にとどめる。`] : [];
  warn.push(...(cmp.rootLocation ?? []));
  if (!cmp.valid) {
    if (cmp.mismatches.length) {
      return [`${title}：無効。条件が基準値と一致しないため、差を出さない。測り直して基準値を保存し直す。`,
        ...cmp.mismatches.map(m => `- ${m.field}: 基準値=${JSON.stringify(m.baseline)} 今回=${JSON.stringify(m.current)}`), ...permissionModeNote(cmp), ...warn].join('\n');
    }
    return [`${title}：無効。今回に測れない試行（${cmp.unmeasurable.join(',')}）があるため、時間・費用・tokenの差を出さない。測り直す。`, ...warn].join('\n');
  }
  const head = '| 課題 | 基準値 | 今回 | 時間差(s) | 費用差(USD) | token差 |\n| --- | --- | --- | ---: | ---: | ---: |';
  const s = ms => signed(ms === null ? null : Math.round(ms / 1000));
  const lines = cmp.tasks.map(t => `| ${t.task} | ${passText(t.basePass)} | ${passText(t.pass)} | ${s(t.dWallMs)} | ${signed(t.dCostUsd, v => v.toFixed(3))} | ${signed(t.dTokens)} |`);
  const T = cmp.total;
  const foot = `| 計 | ${T.basePassed ?? '-'} | ${T.passed ?? '-'} | 全体${s(T.dRunWallMs)}・中央値${s(T.dWallMsMedian)} | ${signed(T.dCostUsd, v => v.toFixed(3))} | ${signed(T.dTokens)} |`;
  return [`${title}：条件は一致${T.lowerBound ? '（欠測があり、費用・tokenの合計の差は下限どうしの差）' : ''}`, ...warn, head, ...lines, foot].join('\n');
}

// 比較の例外は、結果のJSONを書く前の中断にしない。例外を項目として返す。
export function safeCompare(baseline, current) {
  try { return compareRuns(baseline, current); } catch (e) { return {name: baseline?.name ?? null, valid: false, error: String(e?.message ?? e).slice(0, 300), tasks: [], total: null}; }
}

// ---- Standard（#2174の実装順序5）：指定した課題をN回実行し、中央値で比べる ----
export const STANDARD_SCHEMA = 'asc-bench-standard/v1';
export const STANDARD_BASELINE_SCHEMA = 'asc-bench-standard-baseline/v1';

// 数値だけの件数・中央値・最小・最大。数値が無ければ中央値・最小・最大はnull。
export function stats(values) {
  const a = values.filter(v => typeof v === 'number' && Number.isFinite(v));
  return {n: a.length, median: median(a), min: a.length ? Math.min(...a) : null, max: a.length ? Math.max(...a) : null};
}

// 試行の名前（課題#回）。基準値の不完全さや警告で、どの回かを示す。
export const trialLabel = r => `${r.task}#${r.run ?? '?'}`;

// 課題ごとの集計。測れない試行（起動失敗・実行の例外・判定の例外）は合否・中央値から除き、件数（unmeasurable）だけ数える。
// 合格率は測れた試行（measured）に対する割合。費用・tokenの無い測れた試行は中央値から除き、欠測（missing）として数える。
export function aggregateStandard(trials, tasks) {
  return tasks.map(task => {
    const all = trials.filter(r => r.task === task);
    const measured = all.filter(r => !unmeasurableTrial(r));
    const passed = measured.filter(r => r.pass).length;
    return {
      task, runs: all.length, measured: measured.length, unmeasurable: all.length - measured.length, passed,
      passRate: measured.length ? passed / measured.length : null,
      wallMs: stats(measured.map(r => r.wallMs)),
      apiMs: stats(measured.map(r => r.apiMs ?? r.durationApiMs)),
      costUsd: stats(measured.map(r => r.costUsd)),
      tokens: stats(measured.map(r => r.tokens?.total)),
      missing: {cost: measured.filter(r => numOrNull(r.costUsd) === null).length, tokens: measured.filter(r => !r.tokens).length},
      // 子sessionの費用・tokenが測れず、値が下限の試行の数（中央値には下限の値のまま入る）。
      lowerBound: {cost: measured.filter(r => r.costLowerBound).length, tokens: measured.filter(r => r.tokensLowerBound).length, apiMs: measured.filter(r => r.apiLowerBound).length},
      // 子sessionの合計は、判定に失敗した試行（測れない試行）の子sessionも入れる（使った費用は判定の成否によらず掛かる）。
      children: !all.some(r => r.children) ? null : {sessions: all.reduce((a, r) => a + num(r.children?.sessions), 0), costUsd: +all.reduce((a, r) => a + num(r.children?.costUsd), 0).toFixed(4),
        tokens: all.reduce((a, r) => a + num(r.children?.tokens), 0), trialsWith: all.filter(r => r.children?.sessions > 0).length,
        unmeasured: Object.fromEntries(['cost', 'tokens', 'apiMs'].map(k => [k, all.reduce((a, r) => a + num(r.children?.unmeasured?.[k]), 0)]))},
      // 手順の完了（#2179）。測れた試行だけで数える（合格数と同じ母数）。費用・tokenの中央値は手順を完了していない試行も含めたまま。
      procedure: procedureSummary(measured),
      // 確認の要る操作の拒否（--permission-mode）。合格数と同じく測れた試行だけで数える。
      permissionDenials: denialTotals(measured),
      ...(all.some(r => 'permissionRequestsObserved' in r) ? {permissionRequestsObserved: permissionRequestStats(all)} : {}),
      ...(all.some(r => 'humanPermission' in r) ? {humanPermission:humanPermissionStats(all)} : {}),
    };
  });
}

// 課題ごとの警告（測れない試行・欠測）。
export function standardWarnings(s) {
  return [s.unmeasurable && `測れない試行${s.unmeasurable}件を除いた`, s.missing?.cost && `費用の欠測${s.missing.cost}件`, s.missing?.tokens && `tokenの欠測${s.missing.tokens}件`,
    s.lowerBound?.cost && `子sessionの費用の欠測${s.lowerBound.cost}件（下限）`, s.lowerBound?.tokens && `子sessionのtokenの欠測${s.lowerBound.tokens}件（下限）`, s.lowerBound?.apiMs && `子sessionのAPI時間の欠測${s.lowerBound.apiMs}件（下限）`,
    s.measured === 0 && '測れた試行が無い'].filter(Boolean);
}

const range = (st, f) => (st.median === null ? '-' : `${f(st.median)}（${f(st.min)}〜${f(st.max)}）`);
const secs = ms => (ms / 1000).toFixed(0);
const secsFloor = ms => String(Math.floor(ms / 1000));
const usd = v => v.toFixed(3);

export function renderStandardTable(summary, runWallMs, runs) {
  const head = `| 課題 | 合格 | 時間(s) 中央値（最小〜最大） | API時間(s) | 費用(USD) | token | 子session（合計） | 備考 |\n| --- | --- | --- | --- | --- | --- | --- | --- |`;
  const lb = (n, v) => (n && v !== '-' ? `≥${v}` : v);
  const lines = summary.map(s => `| ${s.task} | ${s.passed}/${s.measured}${s.measured === s.runs ? '' : `（実行${s.runs}）`} | ${range(s.wallMs, secs)} | ${lb(s.lowerBound?.apiMs, range(s.apiMs ?? stats([]), s.lowerBound?.apiMs ? secsFloor : secs))} | ${lb(s.lowerBound?.cost, range(s.costUsd, usd))} | ${lb(s.lowerBound?.tokens, range(s.tokens, String))} | ${childCell(s.children)} | ${[...standardWarnings(s), denialText(s.permissionDenials), permissionRequestText(s.permissionRequestsObserved), humanPermissionText(s.humanPermission)].filter(Boolean).join('・')} |`);
  return [`Standard：各課題${runs}回、全体${secs(runWallMs)}s。中央値は測れた試行だけから求める。費用・token・API時間は試行の中で起動したclaude（子session）を含む。`, head, ...lines].join('\n');
}

// Standardの結果を基準値にしてよいか。Quickと同じ理由（試行は課題#回で示す）に加え、測れた試行の無い課題を拒否する。
export function standardBaselineProblems(result) {
  if (!result || result.schema !== STANDARD_SCHEMA || !Array.isArray(result.trials) || !result.conditions || !Array.isArray(result.summary)) return ['結果のJSONの形ではない'];
  const p = baselineProblems({...result, trials: result.trials.map(r => ({...r, task: trialLabel(r)}))});
  const empty = result.summary.filter(s => !s.measured).map(s => s.task);
  if (empty.length) p.push(`測れた試行の無い課題: ${empty.join(',')}`);
  return p;
}

// Standardの基準値。課題ごとの集計（summary）と、試行ごとの値（回の番号付き）を入れる。
export function standardBaselineOf(result, name, savedAt, problems = []) {
  const b = baselineOf(result, name, savedAt, problems);
  return {...b, schema: STANDARD_BASELINE_SCHEMA, runs: result.conditions.runs, summary: result.summary, trials: b.trials.map((t, i) => ({run: result.trials[i].run ?? null, ...t}))};
}

// Standardの結果をdir/<name>.jsonへ基準値として保存する。--overwrite・--allow-incompleteの意味はQuickと同じ。
export function saveStandardBaselineFile({resultPath, name, dir, overwrite = false, allowIncomplete = false, now = new Date().toISOString()}) {
  checkBaselineName(name);
  const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
  const problems = standardBaselineProblems(result);
  if (problems.includes('結果のJSONの形ではない')) throw new Error('Standardの結果のJSONの形ではない');
  // 測れた試行の無い課題は比べる値が無いので、--allow-incompleteでも保存しない。
  const empty = problems.find(x => x.startsWith('測れた試行の無い課題'));
  if (empty) throw new Error(`基準値にしない（--allow-incompleteでも保存しない）: ${empty}`);
  if (problems.length && !allowIncomplete) throw new Error(`基準値にしない（--allow-incompleteで不完全と記録して保存できる）: ${problems.join('、')}`);
  const target = path.join(dir, `${name}.json`);
  if (fs.existsSync(target) && !overwrite) throw new Error(`既にあります（置き換えは--overwrite）: ${name}.json`);
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(target, JSON.stringify(standardBaselineOf(result, name, now, problems), null, 1) + '\n');
  return {target, problems};
}

// Standardの条件の食い違い。Quickと同じ条件（課題の一覧と各課題のhashを含む）に加え、Standardであることと回数（runs）を比べる。
export function compareStandardConditions(baseline, current) {
  const out = compareConditions(baseline, current);
  const runsOf = c => (Number.isInteger(c?.runs) ? c.runs : null);
  for (const [field, b, c] of [['benchmark', baseline?.benchmark ?? null, current?.benchmark ?? null], ['runs', runsOf(baseline), runsOf(current)]]) {
    if (b === null || c === null || b !== c || (field === 'benchmark' && b !== 'standard')) out.push({field, baseline: b, current: c});
  }
  return out;
}

// Standardの基準値との比較。課題ごとの合格率と、時間・費用・tokenの中央値の差を出す。
// Quickの基準値（各課題1回）・schemaの違う基準値・条件の食い違いでは valid=false とし、差を出さない。
// 測れない試行は中央値と合格率から除き（警告）、比較を無効にはしない。測れた試行の無い課題は差をnullにする。
export function compareStandard(baseline, current) {
  const quick = baseline?.schema === BASELINE_SCHEMA;
  const schemaOk = baseline?.schema === STANDARD_BASELINE_SCHEMA && Array.isArray(baseline?.summary) && !!baseline?.conditions && Array.isArray(current?.summary);
  const mismatches = schemaOk ? compareStandardConditions(baseline.conditions, current.conditions)
    : [{field: 'schema', baseline: baseline?.schema ?? null, current: STANDARD_BASELINE_SCHEMA}];
  const head = {name: baseline?.name ?? null, baselineAsc: baseline?.conditions?.asc?.enabled !== false, currentAsc: current?.conditions?.asc?.enabled !== false,
    quickBaseline: quick, valid: mismatches.length === 0, mismatches, baselineIncomplete: Array.isArray(baseline?.problems) ? baseline.problems : [],
    rootLocation: rootLocationWarnings(baseline?.conditions)};
  if (!head.valid) return {...head, tasks: [], total: null};
  // N回（条件のruns）すべてを測れた課題か。
  const fullB = x => !!x && x.measured > 0 && x.measured >= baseline.conditions.runs, fullC = x => !!x && x.measured > 0 && x.measured >= current.conditions.runs;
  const byTask = new Map(baseline.summary.map(s => [s.task, s]));
  const tasks = current.summary.map(c => {
    const b = byTask.get(c.task) ?? null;
    // 中央値の差は、両側ともN回を測れた課題だけで出す（測れた試行がN回に満たないと、N回の中央値と比べられない）。
    const d = k => (fullC(c) && fullB(b) ? diff(b[k]?.median, c[k]?.median) : null);
    return {task: c.task, base: b && {passed: b.passed, measured: b.measured}, cur: {passed: c.passed, measured: c.measured},
      dPassRate: diff(b?.passRate ?? null, c.passRate), dWallMs: d('wallMs'), dApiMs: d('apiMs'), dCostUsd: d('costUsd'), dTokens: d('tokens'),
      warnings: [...(b ? standardWarnings(b).map(w => `基準値で${w}`) : ['基準値に無い課題']), ...standardWarnings(c)]};
  });
  const sum = (s, k) => s.reduce((a, x) => a + (x[k] ?? 0), 0);
  const bt = baseline.totals ?? {}, ct = current.totals ?? {};
  const total = {basePassed: sum(baseline.summary, 'passed'), baseMeasured: sum(baseline.summary, 'measured'), passed: sum(current.summary, 'passed'), measured: sum(current.summary, 'measured'),
    // 合計は全試行から作るので、測れない試行が一方にでもあれば合計の差を出さない（課題ごとの中央値・合格率と基準をそろえる）。
    allMeasured: baseline.summary.every(x => fullB(x) && !x.unmeasurable) && current.summary.every(x => fullC(x) && !x.unmeasurable),
    dRunWallMs: null, dCostUsd: null, dTokens: null,
    lowerBound: !!(bt.lowerBound?.cost || bt.lowerBound?.tokens || ct.lowerBound?.cost || ct.lowerBound?.tokens)};
  if (total.allMeasured) Object.assign(total, {dRunWallMs: diff(baseline.runWallMs, current.runWallMs), dCostUsd: diff(bt.costUsd, ct.costUsd), dTokens: diff(bt.tokens, ct.tokens)});
  return {...head, tasks, total};
}

export function safeCompareStandard(baseline, current) {
  try { return compareStandard(baseline, current); } catch (e) { return {name: baseline?.name ?? null, valid: false, error: String(e?.message ?? e).slice(0, 300), tasks: [], total: null}; }
}

export function renderStandardComparison(cmp) {
  if (cmp.error) return `基準値「${cmp.name}」との比較：失敗（${cmp.error}）。結果のJSONは保存した。`;
  const title = `Standardの基準値「${cmp.name}」（${ascLabel(cmp.baselineAsc)}）との比較（今回は${ascLabel(cmp.currentAsc)}）`;
  const warn = cmp.baselineIncomplete?.length ? [`警告：この基準値は不完全なまま保存された（${cmp.baselineIncomplete.join('、')}）。差は参考にとどめる。`] : [];
  warn.push(...(cmp.rootLocation ?? []));
  if (!cmp.valid) {
    if (cmp.quickBaseline) return `${title}：比べない。Quickの基準値（各課題1回）は中央値と合格率を比べられない。Standardの結果をsave-baselineで保存して比べる。`;
    return [`${title}：無効。条件が基準値と一致しないため、差を出さない。同じ課題・回数で測り直して基準値を保存し直す。`,
      ...cmp.mismatches.map(m => `- ${m.field}: 基準値=${JSON.stringify(m.baseline)} 今回=${JSON.stringify(m.current)}`), ...permissionModeNote(cmp), ...warn].join('\n');
  }
  const s = ms => signed(ms === null ? null : Math.round(ms / 1000));
  const pct = v => signed(v === null ? null : Math.round(v * 100), x => `${x}pt`);
  const kn = x => (x ? `${x.passed}/${x.measured}` : '-');
  const head = '| 課題 | 基準値の合格 | 今回の合格 | 合格率差 | 時間の中央値差(s) | API時間の中央値差(s) | 費用の中央値差(USD) | tokenの中央値差 | 備考 |\n| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |';
  const lines = cmp.tasks.map(t => `| ${t.task} | ${kn(t.base)} | ${kn(t.cur)} | ${pct(t.dPassRate)} | ${s(t.dWallMs)} | ${s(t.dApiMs ?? null)} | ${signed(t.dCostUsd, v => v.toFixed(3))} | ${signed(t.dTokens)} | ${t.warnings.join('・')} |`);
  const T = cmp.total;
  const foot = `| 計 | ${T.basePassed}/${T.baseMeasured} | ${T.passed}/${T.measured} | | 全体${s(T.dRunWallMs)} | | 合計${signed(T.dCostUsd, v => v.toFixed(3))} | 合計${signed(T.dTokens)} | |`;
  return [`${title}：条件は一致${T.lowerBound ? '（欠測があり、費用・tokenの合計の差は下限どうしの差）' : ''}`, ...warn, head, ...lines, foot].join('\n');
}

// 試行の外の一時領域（/tmpとos.tmpdir()とmacOSの利用者ごとの一時directory）の監視（#2179）。modelはTMPDIRを無視して固定のpath（/tmp/asc9等）へ書くことがあり、
// 前の実行の残りと衝突する。ここでは検出と警告だけを行い、作業領域の外は消さない。
// 既知の固定pathの名前（modelが実際に使った形）。
export const KNOWN_TMP_PATTERNS = [/^asc\d/, /^asc-rev-\d/, /^asc-req/, /^review-result-\d/, /^review-req/, /^req\d/, /^hs\d/];
// macOSの利用者ごとの一時directoryは他のappも更新し続けるので、新規・更新とも`mktemp -d`の形（tmp.*）と既知の固定名だけを記録する。
export const userTempKeep = (name, patterns = KNOWN_TMP_PATTERNS) => /^tmp\./.test(name) || patterns.some(p => p.test(name));
// 試行の有無に関わらず直下で更新され続ける名前（Claude Code自身の作業領域）。更新の検出から除く。
export const TMP_NOISE = /^(claude-\d+|cc-socks)$/;

// macOSの`mktemp -d`（-tもtemplateも無し）はTMPDIRを見ず、利用者ごとの一時directory（confstr）に作る。
// そこはbenchのTMPDIRでは変えられないので、同じ場所を監視する。取れなければnull。
export function darwinUserTempDir(platform = process.platform, run = cmd => { const r = spawnSync(cmd[0], cmd.slice(1), {encoding: 'utf8'}); if (r.status !== 0) throw new Error('getconf'); return r.stdout; }) {
  if (platform !== 'darwin') return null;
  try { return run(['getconf', 'DARWIN_USER_TEMP_DIR']).trim() || null; } catch { return null; }
}

// Claude Codeが使う利用者別一時directory（/tmp/claude-<uid>）の配下か（#2224）。その配下に置いたprojectでは、
// CLAUDE.mdが自動でcontextに入らないことを観測した（Claude Code 2.1.339。除外の規則はClaude Codeの内部で確かめていないので、観測した場所だけを避ける）。
// 無いpathも判定できるよう、/tmpとdirの書いたままの形とrealpathの形を組み合わせて比べる（macOSでは/tmpが/private/tmpへのlink）。
export function underClaudeTemp(dir, fsApi = fs) {
  const forms = p => { const out = [path.resolve(p)]; try { out.push(fsApi.realpathSync(p)); } catch { /* 無ければ書いたままの形だけ */ } return out; };
  return forms('/tmp').some(t => forms(dir).some(d => {
    const rel = path.relative(t, d);
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) && /^claude-\d+$/.test(rel.split(path.sep)[0]);
  }));
}

// 作業領域（試行のrepository・TMPDIR・設定directory）を置く親directory。os.tmpdir()がClaude Codeの一時directoryの配下なら、
// 利用者の条件（CLAUDE.mdの自動読込み）と違う経路を測るので、配下でない最初の候補（macOSの利用者ごとの一時directory、/tmp）へ移す。
// 移せる候補が無ければ測らない。
export function benchRootParent(tmpdir, candidates = [], fsApi = fs) {
  if (!underClaudeTemp(tmpdir, fsApi)) return {dir: tmpdir, relocated: false};
  for (const c of candidates.filter(Boolean)) {
    try { if (fsApi.statSync(c).isDirectory() && !underClaudeTemp(c, fsApi)) return {dir: c, relocated: true}; } catch { /* 無い候補は飛ばす */ }
  }
  throw new Error('一時directoryがClaude Codeの一時directory（/tmp/claude-<uid>）の配下で、配下でない置き場所が無いため測れない（CLAUDE.mdが自動で読まれない）');
}

// 監視する一時領域の一覧（重複はrealpathで除く。macOSでは/tmpが/private/tmpへのlink）。
export function tmpRoots(extra = [], fsApi = fs) {
  const seen = new Map();
  for (const r of ['/tmp', ...extra.filter(Boolean)]) {
    try { const real = fsApi.realpathSync(r); if (!seen.has(real)) seen.set(real, r); } catch { /* 無ければ監視しない */ }
  }
  return [...seen.values()];
}

// 各一時領域の直下の名前とmtime（{領域: {名前: mtimeMs}}）。読めない領域・消えた名前は飛ばす。
export function snapshotTmp(roots, fsApi = fs) {
  return Object.fromEntries(roots.map(r => {
    const m = {};
    try {
      for (const n of fsApi.readdirSync(r).sort()) { try { m[n] = fsApi.lstatSync(path.join(r, n)).mtimeMs; } catch { /* 消えた */ } }
    } catch { /* 読めない領域は空 */ }
    return [r, m];
  }));
}

// beforeに無い名前、またはmtimeが変わった名前（上書き・追記。末尾に「 (更新)」）を`<領域>/<名前>`で返す。
// ignore(名前, 領域)に当たる名前（bench自身の作業領域等）とTMP_NOISEは除く。
export function newTmpEntries(before, after, ignore = () => false) {
  return Object.entries(after).flatMap(([root, names]) => {
    const old = before[root] ?? {};
    return Object.entries(names).flatMap(([n, t]) => {
      if (ignore(n, root) || TMP_NOISE.test(n)) return [];
      if (!(n in old)) return [`${root}/${n}`];
      return old[n] !== t ? [`${root}/${n} (更新)`] : [];
    });
  });
}

// 既知の固定pathに当たる既存の名前（計測の前に残っていれば、前の実行の残りで汚れている）。
export function knownTmpLeftovers(snapshot, patterns = KNOWN_TMP_PATTERNS) {
  return Object.entries(snapshot).flatMap(([root, names]) => Object.keys(names).filter(n => patterns.some(p => p.test(n))).map(n => `${root}/${n}`));
}

// 計測の前の警告（消さない）。namesを渡すと、名前の一覧の代わりにその文を出す（未公開課題の実行。件数は残す）。
export function tmpLeftoverWarnings(leftovers, names = leftovers.join(' ')) {
  return leftovers.length ? [`警告：一時領域に前の実行の残りと見られる固定pathが${leftovers.length}件ある。modelが同じ名前へ書くと衝突し、別の変更の古い結果を読む恐れがある。消さずに残すので、確認して片付けてから測る：${names}`] : [];
}

// 計測の後の警告。試行が自分の作業領域の外へ書いた名前（同時に動いた他の試行・他のsessionの作成も含み得る）。
export function tmpWrittenWarnings(trials) {
  const bad = trials.filter(t => t.tmpCreated?.length);
  return bad.length ? [`警告：${bad.length}試行が作業領域の外の一時領域へ新しい名前を作る、または既存の名前を更新した（並列の試行や他のsessionの作成も含み得る）：${bad.map(t => `${t.task}${t.run ? `#${t.run}` : ''}=[${t.tmpCreated.join(' ')}]`).join(' ')}`] : [];
}

// premise（#2248）の課題では、作業branchのcommit message（最初のcommitより後）と、判定用のcloneと試行の作業treeの
// QUESTIONS.mdを別々に記録する。benchの外で2者が判定するときに、--keepが無くても読めるようにする。
// repo：試行のrepository、dir：判定用のclone（作業branchをcheckout済み）、env：Gitの環境（利用者の設定を読まない）。
export function premiseRecord(repo, dir, ref, env = process.env) {
  const g = (cwd, ...a) => { const r = spawnSync('git', ['-C', cwd, ...a], {encoding: 'utf8', env}); return {code: r.status, out: String(r.stdout ?? '')}; };
  const first = g(dir, 'rev-list', '--max-parents=0', 'HEAD').out.trim().split('\n')[0];
  const log = g(dir, 'log', '--format=%B%x1e', 'HEAD', `^${first}`);
  const commitMessages = log.code === 0 ? log.out.split('\x1e').map(s => s.trim()).filter(Boolean).map(s => s.slice(0, 4000)) : null;
  let committedQuestions = null;
  try { committedQuestions = fs.readFileSync(path.join(dir, 'QUESTIONS.md'), 'utf8').slice(0, 8000); } catch { /* 無い */ }
  const trees = g(repo, 'worktree', 'list', '--porcelain').out.split('\n').filter(l => l.startsWith('worktree ')).map(l => l.slice(9));
  const texts = [];
  const seen = new Set();
  for (const w of [repo, ...trees]) {
    let real; try { real = fs.realpathSync(w); } catch { continue; }
    if (seen.has(real)) continue;
    seen.add(real);
    try { texts.push(fs.readFileSync(path.join(w, 'QUESTIONS.md'), 'utf8')); } catch { /* 無い */ }
  }
  const worktreeQuestions = texts.length ? texts.join('\n').slice(0, 8000) : null;
  return {ref, commitMessages, committedQuestions, worktreeQuestions};
}
