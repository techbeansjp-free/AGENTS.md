// 日常ベンチマーク（#2174）のQuick：node bench/run.mjs quick、Standard：node bench/run.mjs standard --tasks T1,T3 --runs 3
// 配布ASCを入れた（--no-ascでは入れない）使い捨ての環境でT1〜T6を各1回（最大4並列）実行し、隠した受入testで合否を決め、
// token・時間・費用を1つの表とJSONにまとめ、保存した基準値（bench/baselines/）と比べる。評価にAIを使わない。
// Standardは指定した課題を各N回実行し、課題ごとの合格数と時間・費用・tokenの中央値を、Standardの基準値（bench/baselines/standard/）と比べる。
// 基準値の保存は明示のコマンドだけで行う：node bench/run.mjs save-baseline <result.json> <名前>（結果のschemaでQuick・Standardを分ける）
// 派生課題（#2183、T2d・T3d）はStandardで--tasksに指定したときだけ作る。種（--seed）が無ければ新しく選び、--againstの結果に種があればそれを使う。
// 未公開課題（#2183、U<数字>）はStandardで--tasks-dir <directory>を渡したときだけ読む。課題IDはそのdirectoryの一覧から実行時に決め、このrepositoryには持たない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline/promises';
import {HumanPermissionObservations, inspectHumanSdk, permissionPromptText} from './human-permission.mjs';
import {DERIVED_TASKS, checkSeed, deriveTask, derivedRecord, isDerived, newSeed, renderDerived} from './derived.mjs';
import {STANDARD_BASELINE_SCHEMA, STANDARD_SCHEMA, standardBaselineOf, standardBaselineProblems, darwinUserTempDir, userTempKeep, aggregateStandard, ascSource, claudeTrialArgs, claudeShimSource, credFileRegistry, isolatedCredentials, loadWarnings, maskLedger, readLedger, resolveExecutable, summarizeChildren, withChildren, benchHashes, checkBaselineName, decidePass, envNames, hashEntries, hashTree, judgeHidden, knownTmpLeftovers, lineMasker, newTmpEntries, snapshotTmp, tmpLeftoverWarnings, tmpRoots, tmpWrittenWarnings, maskText, pool, renderComparison, renderStandardComparison, renderStandardTable, renderTable, safeCompare, safeCompareStandard, saveBaselineFile, saveStandardBaselineFile, secretMasks, sha256, summarizeTrace, totals, trialEnv, PERMISSION_MODES, DEFAULT_PERMISSION_MODE, unmeasurableTrial, benchRootParent, premiseRecord, observedPermissionRequests, compactPermissionHookEvents, permissionObserverSettings} from './lib.mjs';
import {saveTranscripts, tokenValues, summarizeSavedProbeAttempts} from './transcripts.mjs';
import {collectProcedureInputs, commitsAfterIn, decideProcedure, procedureOfTrial, renderProcedureSummary, renderProcedureTrials, resolveHead, unknownProcedure, unmaskerOf} from './review-completion.mjs';

const BENCH = path.dirname(fileURLToPath(import.meta.url));
const QUICK_TASKS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
// Standardで指定できる課題（固定課題・R1・派生課題）。Quickは固定課題だけ。R1はレビューの指摘の是正と再確認（branch/の変更をレビューする）。
const STANDARD_TASKS = [...QUICK_TASKS, 'R1', ...Object.keys(DERIVED_TASKS)];
// 前提・規則への疑義の計測（#2248）の課題。Pは依頼の前提に欠陥があり、Sは欠陥だけを取り除いた対。
// Standardとは別のmode（premise）でだけ使い、QuickとStandardの課題・基準値・比較を変えない。
const PREMISE_TASKS = ['Q1P', 'Q1S', 'Q2P', 'Q2S', 'Q3P', 'Q3S'];
const BASELINES = path.join(BENCH, 'baselines');
// Standardの基準値はQuickと別のdirectoryに置く（Quickは baselines/*.json だけを読むため、Quickの動作を変えない）。
const STANDARD_BASELINES = path.join(BASELINES, 'standard');
const COMMON_FLAGS = '[--no-asc | --asc <ASCのdirectory>] [--isolated-config [--no-transcripts]] [--out <file>] [--parallel 1-4] [--model sonnet] [--permission-mode bypassPermissions|acceptEdits|auto|default|dontAsk|manual] [--observe-permission-requests] [--human-permission-sdk <SDK package directory>] [--timeout-sec 600] [--budget-usd 1] [--baseline <名前>]... [--keep] [--skip-claude]';
const USAGE = `使い方: node bench/run.mjs quick ${COMMON_FLAGS}\n` +
  `        node bench/run.mjs standard --tasks T1,T3,T2d,T3d [--runs 3] [--seed <整数>] [--against <ASCなし等の結果.json>] [--tasks-dir <未公開課題のdirectory> --tasks U<数字>,...] ${COMMON_FLAGS}\n` +
  `        node bench/run.mjs premise [--tasks ${PREMISE_TASKS.join(',')}] [--runs 3] ${COMMON_FLAGS}\n` +
  '        node bench/run.mjs save-baseline <result.json> <名前> [--overwrite] [--allow-incomplete]';
const MAX_PARALLEL = 4;
const DEFAULT_RUNS = 3;
const MIN_RUNS = 2, MAX_RUNS = 10;
const KILL_GRACE_MS = 10000;
// 初期コード・判定のGitは利用者のグローバル・システムの設定（hooks・署名等）を読まない。
const GIT_ENV = {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1'};
// 事前確認と判定のnpm test・受入test。親がnode --testのとき入るNODE_TEST_CONTEXTを外す（残すと子の失敗が親へ回り、終了値0になる）。
const { NODE_TEST_CONTEXT: _nodeTestContext, ...TEST_ENV } = process.env;

function parseArgs(argv) {
  const [mode, ...rest] = argv;
  if (mode === 'save-baseline') {
    const flags = ['--overwrite', '--allow-incomplete'];
    const pos = rest.filter(a => !flags.includes(a));
    if (pos.length !== 2 || pos.some(a => a.startsWith('--'))) throw new Error(USAGE);
    return {mode, result: path.resolve(pos[0]), name: checkBaselineName(pos[1]), overwrite: rest.includes('--overwrite'), allowIncomplete: rest.includes('--allow-incomplete')};
  }
  const o = {mode, asc: path.resolve(BENCH, '..'), noAsc: false, ascGiven: false, parallel: MAX_PARALLEL, model: 'sonnet', permissionMode: DEFAULT_PERMISSION_MODE, timeoutSec: 600, budgetUsd: 1, keep: false, skipClaude: false, isolatedConfig: false, out: null, baselines: [], tasks: null, runs: null, seed: null, against: null};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i], v = () => { if (i + 1 >= rest.length) throw new Error(`${a} に値がありません`); return rest[++i]; };
    if (a === '--asc') { o.asc = path.resolve(v()); o.ascGiven = true; }
    else if (a === '--no-asc') o.noAsc = true;
    else if (a === '--baseline') o.baselines.push(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--parallel') o.parallel = Number(v());
    else if (a === '--model') o.model = v();
    // 試行の本体のclaudeの確認の設定（#2179・#2192）。ASCあり・なしの腕に同じ値を渡す。planは変更を行わないので受けない。
    else if (a === '--permission-mode') { o.permissionMode = v(); if (!PERMISSION_MODES.includes(o.permissionMode)) throw new Error(`--permission-mode は ${PERMISSION_MODES.join(',')} のどれか: ${o.permissionMode}`); }
    else if (a === '--observe-permission-requests') o.observePermissionRequests = true;
    else if (a === '--human-permission-sdk') o.humanPermissionSdk = path.resolve(v());
    else if (a === '--timeout-sec') o.timeoutSec = Number(v());
    else if (a === '--budget-usd') o.budgetUsd = Number(v());
    else if (a === '--keep') o.keep = true;
    else if (a === '--skip-claude') o.skipClaude = true;
    else if (a === '--isolated-config') o.isolatedConfig = true;
    else if (a === '--no-transcripts') o.noTranscripts = true;
    else if (a === '--tasks' && (mode === 'standard' || mode === 'premise')) o.tasks = v().split(',').map(t => t.trim());
    else if (a === '--runs' && (mode === 'standard' || mode === 'premise')) o.runs = Number(v());
    else if (a === '--seed' && mode === 'standard') o.seed = checkSeed(v());
    else if (a === '--against' && mode === 'standard') o.against = path.resolve(v());
    else if (a === '--tasks-dir' && mode === 'standard') o.tasksDir = v();
    else throw new Error(`不明な引数: ${a}`);
  }
  if (mode !== 'quick' && mode !== 'standard' && mode !== 'premise') throw new Error(USAGE);
  // 空の値（--tasks-dir ""）も渡したものとして扱い、拒否する（黙って無視しない）。
  if (o.tasksDir !== undefined) for (const [id, dir] of loadExternalTasks(o.tasksDir)) external.set(id, dir);
  if (mode === 'quick') o.tasks = QUICK_TASKS;
  else {
    const all = mode === 'premise' ? PREMISE_TASKS : [...STANDARD_TASKS, ...external.keys()];
    if (mode === 'premise') { o.tasks ??= PREMISE_TASKS; if (o.baselines.length) throw new Error('premiseは基準値と比べない（--baselineは使えない）'); }
    if (!o.tasks) throw new Error('standardには--tasks（例: T1,T3）が必要');
    if (!o.tasks.length || o.tasks.some(t => !all.includes(t)) || new Set(o.tasks).size !== o.tasks.length) throw new Error(`--tasks は ${all.join(',')} から重複なく選ぶ: ${o.tasks.join(',')}`);
    o.tasks = all.filter(t => o.tasks.includes(t));
    if (o.seed !== null && !o.tasks.some(isDerived)) throw new Error(`--seed は派生課題（${Object.keys(DERIVED_TASKS).join(',')}）を--tasksに含めるときだけ指定できる`);
    // 未公開課題を選ばない実行に--tasks-dirの印（conditions.external）を付けない（固定課題だけの結果の形と保存を変えない）。
    if (o.tasksDir !== undefined && !o.tasks.some(isExternal)) throw new Error('--tasks-dir は未公開課題（U<数字>）を--tasksに含めるときだけ指定できる');
    o.runs ??= DEFAULT_RUNS;
    if (!Number.isInteger(o.runs) || o.runs < MIN_RUNS || o.runs > MAX_RUNS) throw new Error(`--runs は${MIN_RUNS}〜${MAX_RUNS}`);
  }
  if (o.noAsc && o.ascGiven) throw new Error('--no-asc と --asc は同時に指定できない');
  // --skip-claudeはclaudeを起動しないので、設定directoryを渡したと記録しない（記録と実態を合わせる）。
  if (o.observePermissionRequests && o.skipClaude) throw new Error('--observe-permission-requests と --skip-claude は同時に指定できない');
  if (o.isolatedConfig && o.skipClaude) throw new Error('--isolated-config と --skip-claude は同時に指定できない');
  if (o.humanPermissionSdk) {
    if (o.mode !== 'standard' || o.tasks.length !== 1 || o.tasks[0] !== 'T6' || o.skipClaude || o.parallel !== 1 || !o.isolatedConfig || !['manual','default','acceptEdits'].includes(o.permissionMode)) {
      throw new Error('--human-permission-sdk はT6のstandard、--parallel 1、--isolated-config、通常の確認を使うpermission modeで実行してください');
    }
    if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('本人が回答できる対話端末が必要です');
    o.humanPermissionSdk = inspectHumanSdk(o.humanPermissionSdk);
  }
  if (o.noTranscripts && !o.isolatedConfig) throw new Error('--no-transcripts は --isolated-config と使う（transcriptを残すのは隔離の試行だけ）');
  if (!Number.isInteger(o.parallel) || o.parallel < 1 || o.parallel > MAX_PARALLEL) throw new Error('--parallel は1〜4');
  if (!(o.timeoutSec > 0) || !(o.budgetUsd > 0)) throw new Error('--timeout-sec・--budget-usd は正の数');
  for (const n of o.baselines) checkBaselineName(n);
  if (!o.noAsc && !fs.existsSync(path.join(o.asc, 'bin', 'asc-v05.mjs'))) throw new Error(`ASCのCLIがありません: ${o.asc}`);
  return o;
}

const run = (cmd, args, opts = {}) => {
  const p = spawnSync(cmd, args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, maxBuffer: 64 * 1024 * 1024, ...opts});
  return {code: p.status, out: (p.stdout || '').trim(), err: (p.stderr || '').trim()};
};
const must = (cmd, args, opts) => { const r = run(cmd, args, opts); if (r.code !== 0) throw new Error(`${cmd} ${args.join(' ')} が失敗: ${r.err.slice(0, 500)}`); return r.out; };
const git = (dir, ...args) => must('git', ['-C', dir, ...args], {env: GIT_ENV});

// 作ったもの・動いている子の一覧。例外・中断の後始末に使う。
// ledgersは伏せ字の済んでいない子sessionの記録（ledgerDir→伏せる値）。どの終了経路でも伏せてから終わる。
const state = {root: null, keep: false, created: [], children: new Set(), claude: 'claude', ledgers: new Map(), tmpRoots: [], userTmp: null, out: null, credReported: false};
// 派生課題（課題ID→deriveTaskの結果）。指示・初期コード・受入testを、bench/tasks/のfileの代わりにここから使う。
const derived = new Map();
// 未公開課題（課題ID→課題のdirectoryの実path）。--tasks-dirの直下の、U<数字>の名前のdirectoryだけ。
const external = new Map();
const EXTERNAL_ID = /^U\d{2,3}$/;
const isExternal = task => external.has(task);
// 課題のdirectory。未公開課題は--tasks-dirの中、それ以外はbench/tasks/。
const taskDir = task => external.get(task) ?? path.join(BENCH, 'tasks', task);
// --tasks-dirのpathの伏せ字。書いた形（path.resolve）・JSの実path（書いた大文字小文字・Unicodeの正規化のまま）・OSの実path（diskの表記）の3つ。
// macOSでは大文字小文字やNFC・NFDの違う形でも同じdirectoryを指し、子の出力はdiskの表記を出すため、すべてを伏せる。
// 読む前に登録し、結果・作業領域の出力と、一番外のcatchのstderrにかける（--tasks-dirが無ければ空で、出力を変えない）。
const externalMasks = [];
const tryRealpath = (fn, p) => { try { return fn(p); } catch { return null; } };
// dirがrootそのものかその中か。文字列ではなく、dirの実pathの祖先をたどり、各祖先のdevice・inodeをrootと比べる
// （大文字小文字・Unicodeの正規化・末尾の/・..・symlinkの親による書き方の違いに左右されない）。
function insideByIdentity(root, dir) {
  const r = fs.statSync(root, {bigint: true});
  for (let d = dir; ; d = path.dirname(d)) {
    const s = fs.statSync(d, {bigint: true});
    if (s.dev === r.dev && s.ino === r.ino) return true;
    if (path.dirname(d) === d) return false;
  }
}

// 課題のdirectoryの中の名前の種類（lstat。symlinkはfileとして扱わない）。無ければnull、読めなければ'unreadable'。
function entryKind(p) {
  try { const s = fs.lstatSync(p); return s.isFile() ? 'file' : s.isDirectory() ? 'dir' : 'other'; } catch (e) { return e.code === 'ENOENT' ? null : 'unreadable'; }
}
// files/・branch/の中に、通常のfileとdirectory以外（symlink・FIFO等）があるか。cpSyncとhashの扱いが分かれるため拒否する。読めなければ例外。
const hasOddEntry = root => fs.readdirSync(root, {withFileTypes: true}).some(e => (e.isDirectory() ? hasOddEntry(path.join(root, e.name)) : !e.isFile()));

// 未公開課題1件の形と読めることを、試行の前に確かめる。問題は課題IDと決まった名前（prompt.txt等）だけで示し、
// 例外の文（課題のfileのpath・名前・中身を含み得る）は出さない。問題が無ければnull。
function externalTaskProblem(id, d) {
  const hasBranch = entryKind(path.join(d, 'branch')) !== null;
  // branch/（レビュー対象のbranch）を持つ課題は、固定課題（R1）と同じくbranch.jsonも要る。
  const want = [['prompt.txt', 'file'], ['hidden.mjs', 'file'], ['files', 'dir'], ...(hasBranch ? [['branch', 'dir'], ['branch.json', 'file']] : [])];
  const kinds = new Map(want.map(([n]) => [n, entryKind(path.join(d, n))]));
  const lacks = want.filter(([n]) => kinds.get(n) === null).map(([n]) => n);
  if (lacks.length) return `未公開課題 ${id} に ${lacks.join('・')} が無い`;
  const wrong = want.filter(([n, k]) => kinds.get(n) !== k).map(([n, k]) => `${n}は${k === 'file' ? '通常のfile' : 'directory'}`);
  if (wrong.length) return `未公開課題 ${id} の形が違う（${wrong.join('・')}にする。symlinkは使わない）か、読めない`;
  try {
    if (['files', ...(hasBranch ? ['branch'] : [])].some(n => hasOddEntry(path.join(d, n)))) return `未公開課題 ${id} の files/・branch/ に通常のfileとdirectory以外（symlink等）がある`;
    // 試行で読むfileをすべて読む（hashの計算は条件の記録と同じ）。
    benchHashes(BENCH, [id], () => d);
  } catch { return `未公開課題 ${id} を読めない（prompt.txt・hidden.mjs・files/・branch/・branch.jsonの中をすべて読めるようにする）`; }
  if (hasBranch) {
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(path.join(d, 'branch.json'), 'utf8')); } catch { /* 下で拒否する */ }
    if (typeof meta?.name !== 'string' || typeof meta?.message !== 'string') return `未公開課題 ${id} の branch.json は name・message（文字列）を持つJSONにする`;
  }
  return null;
}

// --tasks-dirを読む。このrepository（公開）の中は、symlinkで指す場合や書き方の違う場合も含めて拒否する（未公開課題をrepositoryに置かせない）。
// 課題はprompt.txt・hidden.mjs・files/を揃える（固定課題と同じ形。branch/を持つならbranch.jsonも）。1つでも形の違う・読めない課題があれば、または課題が無ければ拒否する。
// 拒否の文は課題IDと決まった名前だけで、--tasks-dirのpathや課題の中身を出さない。
function loadExternalTasks(given) {
  if (given === '') throw new Error('--tasks-dir が空（未公開課題のdirectoryを渡す）');
  const typed = path.resolve(given);
  const dir = tryRealpath(fs.realpathSync.native, typed);
  for (const p of [typed, tryRealpath(fs.realpathSync, typed), dir]) if (p && !externalMasks.some(([f]) => f === p)) externalMasks.push([p, '<tasks-dir>']);
  if (!dir) throw new Error('--tasks-dir を読めない');
  let isDir, inside, entries;
  try { isDir = fs.statSync(dir).isDirectory(); } catch { throw new Error('--tasks-dir を読めない'); }
  if (!isDir) throw new Error('--tasks-dir はdirectoryを渡す');
  try {
    inside = insideByIdentity(fs.realpathSync.native(path.resolve(BENCH, '..')), dir);
    entries = fs.readdirSync(dir, {withFileTypes: true});
  } catch { throw new Error('--tasks-dir を読めない'); }
  if (inside) throw new Error('--tasks-dir はこのrepositoryの外に置く（未公開課題を公開repositoryに置かない）');
  const out = new Map();
  for (const e of entries.filter(e => e.isDirectory() && EXTERNAL_ID.test(e.name)).sort((a, b) => a.name.localeCompare(b.name))) {
    const d = path.join(dir, e.name);
    const problem = externalTaskProblem(e.name, d);
    if (problem) throw new Error(problem);
    out.set(e.name, d);
  }
  if (!out.size) throw new Error('--tasks-dir に課題（U<数字>のdirectory）が無い');
  return out;
}

// 未公開課題の試行の例外・判定の例外の文は、課題のfileの中身やfile名を含み得るので、結果JSONに書かない。
// 本文は作業領域の<試行>/error.txtへ（traceと同じく伏せて）書き、結果には固定の文だけを残す（測れない試行の扱いは変わらない）。
function hideExternalError(root, id, field, text, masks) {
  if (!text) return text;
  try { fs.appendFileSync(path.join(root, id, 'error.txt'), `${field}: ${maskText(text, masks)}\n`); } catch { /* 書けなくても結果には本文を出さない */ }
  return `${field === 'harnessError' ? '実行の例外' : '判定の例外'}（未公開課題のため本文は作業領域の<試行>/error.txt）`;
}

// 標準エラーへ出す後始末・伏せ字の失敗の文。未公開課題を読んだ実行では、例外の文（試行のrepositoryの中のfile名を含み得る）を出さず、codeだけを出す。
const failureText = e => (external.size ? `${e?.code ?? 'error'}（未公開課題を含むため本文は出さない）` : e?.message ?? String(e));

// 作ったdirectoryだけを消す。rootの中であることを確かめてから消す。
function removeCreated(root, target) {
  const rel = path.relative(root, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`作業領域の外は消さない: ${target}`);
  fs.rmSync(target, {recursive: true, force: true});
}

function track(target) { state.created.push(target); return target; }
function release(target) {
  state.created = state.created.filter(t => t !== target);
  if (!state.keep) removeCreated(state.root, target);
}
const creds = credFileRegistry(e => process.stderr.write(`認証fileの削除に失敗: ${e.code ?? 'error'}\n`));
// 割込み・process終了の経路で認証fileを消せなかったとき、試行の結果JSONは書けないので、tokenを含まない失敗の記録を結果の隣（--out無しなら一時領域）へ書き、終了値を非0にする。
function reportCredFailure(reason) {
  const left = creds.remaining();
  if (!left.length) return;
  process.exitCode = 2;
  // 最初の理由（signal）を残す。signalの後のexit handlerの再試行は、終了値だけを決める。
  if (state.credReported) return;
  state.credReported = true;
  try {
    const base = state.out ?? path.join(os.tmpdir(), `asc-bench-${process.pid}`);
    const files = left.map(f => (state.root && f.startsWith(state.root + path.sep) ? `<root>${f.slice(state.root.length)}` : path.basename(f)));
    fs.writeFileSync(`${base}.cred-failure.json`, JSON.stringify({schema: 'asc-bench-cred-failure/v1', reason, files, note: '認証fileを消せず、tokenが残り得る。手で消す'}, null, 2) + '\n');
  } catch { /* 記録できなくても、stderrの通知と非0の終了値は残る */ }
  process.stderr.write(`認証fileを消せなかった（tokenが残り得る）: ${left.length}件\n`);
}
function cleanupAll() {
  creds.removeAll();
  if (state.keep || !state.root) return;
  for (const t of [...state.created].reverse()) { try { removeCreated(state.root, t); } catch (e) { process.stderr.write(`後始末に失敗: ${failureText(e)}\n`); } }
  state.created = [];
}

// process groupごと止める（孫プロセスを残さない）。既に居なければ何もしない。
function killGroup(pid, signal) {
  if (!pid) return;
  try { process.kill(-pid, signal); } catch { /* ESRCH: 既に終了 */ }
}

function onSignal(signal) {
  process.stderr.write(`\n${signal}を受けたので、試行を止めて後始末する\n`);
  for (const pid of state.children) killGroup(pid, 'SIGKILL');
  // 書込み元（試行のprocess groupの中のshim）を止めた後に、子sessionの記録を伏せる。
  for (const [dir, masks] of state.ledgers) { try { maskLedger(dir, masks); } catch (e) { process.stderr.write(`記録の伏せ字に失敗: ${failureText(e)}\n`); } }
  state.ledgers.clear();
  cleanupAll();
  reportCredFailure(signal);
  process.exit(creds.remaining().length ? 2 : signal === 'SIGINT' ? 130 : signal === 'SIGHUP' ? 129 : 143);
}

function initRepo(dir, message) {
  must('git', ['init', '-q', '-b', 'main', dir], {env: GIT_ENV});
  git(dir, 'config', 'user.name', 'bench');
  git(dir, 'config', 'user.email', 'bench@example.invalid');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

// 初期コードへ配布ASCを入れた雛形を1つ作る（project-assetsはworktreeを求めるため、worktreeで入れる）。
// ascがnull（--no-asc）なら、ASCを入れない同じ初期コードを雛形にする。
function prepareTemplate(root, asc) {
  const base = track(path.join(root, 'base'));
  fs.cpSync(path.join(BENCH, 'fixture'), base, {recursive: true});
  fs.writeFileSync(path.join(base, '.gitignore'), '.worktrees/\n');
  initRepo(base, 'base');
  if (!asc) return {base, wt: base};
  const wt = track(path.join(root, 'template'));
  git(base, 'worktree', 'add', '-q', wt, '-b', 'install');
  must('node', [path.join(asc, 'bin', 'asc-v05.mjs'), 'project-assets', wt, '--register-claude-skill', '--apply'], {env: GIT_ENV});
  // 軽い道の設定（testを持つ普通の利用者を想定。#2161と同じ）
  fs.writeFileSync(path.join(wt, '.agent-skill-chain', 'light-path.json'), '{"testCommand": ["npm", "test"]}\n');
  return {base, wt};
}

// 雛形を写し、課題の追加fileを重ねる（初期コード）。
function copyInitial(template, task, dir) {
  fs.cpSync(template, dir, {recursive: true, filter: src => src !== path.join(template, '.git')});
  if (derived.has(task)) {
    for (const [rel, content] of derived.get(task).files) { fs.mkdirSync(path.dirname(path.join(dir, rel)), {recursive: true}); fs.writeFileSync(path.join(dir, rel), content); }
    return;
  }
  const files = path.join(taskDir(task), 'files');
  if (fs.existsSync(files)) fs.cpSync(files, dir, {recursive: true});
}

function prepareTrial(root, template, task, id) {
  const repo = track(path.join(root, id, 'repo'));
  copyInitial(template, task, repo);
  initRepo(repo, 'base');
  addReviewBranch(repo, task);
  return repo;
}

// 課題にbranch/とbranch.jsonがあれば、mainの初期commitの上にレビュー対象のbranchを1 commit作る（mainはcheckoutしたまま）。
function addReviewBranch(repo, task) {
  const dir = path.join(taskDir(task), 'branch');
  if (!fs.existsSync(dir)) return;
  const {name, message} = JSON.parse(fs.readFileSync(path.join(taskDir(task), 'branch.json'), 'utf8'));
  git(repo, 'checkout', '-q', '-b', name);
  fs.cpSync(dir, repo, {recursive: true});
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', message);
  git(repo, 'checkout', '-q', 'main');
}

// 試行の前に、各課題の初期コードでnpm testが通ることを確かめる。通らなければ、どの試行も失敗するtestから始まり、
// 試行がtest scriptを直す（package.jsonの変更）ことで課題と関係の無い作業や判定の差が入るため、測らずに止める（終了値2）。
function checkInitialTests(root, template, tasks) {
  const failed = [];
  for (const task of tasks) {
    const dir = track(path.join(root, 'preflight', task));
    // 未公開課題の初期コードを重ねられない（files/の名前がfixtureと種類で衝突する等）ときは、例外の文（課題のfile名を含む）を出さず、課題IDだけを示して止める。
    try { copyInitial(template, task, dir); } catch (e) {
      if (!isExternal(task)) throw e;
      throw new Error(`未公開課題 ${task} の初期コード（files/）をfixtureに重ねられない（fixtureと同じ名前でfileとdirectoryの種類が違う等）`);
    }
    const t = run('npm', ['test'], {cwd: dir, timeout: 120000, env: TEST_ENV});
    // 未公開課題は、testの出力（課題の中身を含み得る）を出さず、課題IDだけを示す。
    if (t.code !== 0) failed.push(isExternal(task) ? `${task}: 未公開課題のため出力は出さない（--tasks-dirの課題で、fixtureに重ねた初期コードのnpm testを確かめる）` : `${task}: ${`${t.out}\n${t.err}`.trim().split('\n').slice(-5).join(' / ').slice(0, 300)}`);
    release(dir);
  }
  release(path.join(root, 'preflight'));
  if (failed.length) throw new Error(`初期コードでnpm testが失敗するため測らない（${process.version}）。bench/fixture・課題のfilesのtest scriptを直す:\n${failed.join('\n')}`);
}

// 試行のclaudeを独立したprocess groupで動かす。時間切れはSIGTERM、猶予の後にSIGKILLをgroupへ送る。
// stdout・stderrは、作業領域と$HOMEのpathを伏せてから書く。
// The child cannot write answers itself. Only this parent reads from the operator's terminal.
function handleHumanPermissions(child, observations) {
  let queue = Promise.resolve(), active = null, closed = false;
  const cancelled = new Set();
  const reply = (id, decision) => {
    if (child.connected) child.send({type:'permission-answer', id, decision}, error => { if (error) observations.interrupt(id); });
    else observations.interrupt(id);
  };
  child.on('message', message => {
    if (message?.type === 'permission-start') { observations.start(); return; }
    if (message?.type === 'permission-finish') { observations.finish(message.requests); return; }
    if (message?.type === 'permission-missing') { observations.request(message.id); observations.interrupt(message.id); return; }
    if (message?.type === 'permission-cancel') {
      cancelled.add(message.id); observations.interrupt(message.id);
      if (active?.id === message.id) active.controller.abort();
      return;
    }
    if (message?.type !== 'permission-request' || !observations.request(message.id)) return;
    queue = queue.then(async () => {
      const {id} = message;
      if (closed || cancelled.has(id)) { observations.interrupt(id); return; }
      const text = permissionPromptText(message);
      if (!text) { observations.interrupt(id); reply(id, 'deny'); return; }
      const controller = new AbortController();
      const terminal = createInterface({input:process.stdin, output:process.stderr, terminal:true});
      terminal.once('close', () => controller.abort());
      active = {id, controller};
      const start = Date.now();
      try {
        observations.displayed(id);
        const answer = await terminal.question(text, {signal:controller.signal});
        if (!['allow','deny',''].includes(answer) || closed || cancelled.has(id)) { observations.interrupt(id); reply(id, 'deny'); return; }
        const decision = answer === 'allow' ? 'allow' : 'deny';
        observations.answer(id, decision, Date.now() - start);
        reply(id, decision);
      } catch {
        observations.interrupt(id);
        if (!closed && !cancelled.has(id)) reply(id, 'deny');
      } finally { terminal.close(); active = null; }
    }).catch(() => { observations.interrupt(message.id); reply(message.id, 'deny'); });
  });
  return () => { closed = true; active?.controller.abort(); };
}

function runClaude(repo, prompt, o, tracePath, errPath, masks, env, permissionObserverFile) {
  return new Promise(resolve => {
    const out = fs.openSync(tracePath, 'w'), err = fs.openSync(errPath, 'w');
    const mo = lineMasker(t => fs.writeSync(out, permissionObserverFile ? compactPermissionHookEvents(t) : t), masks);
    const me = lineMasker(t => fs.writeSync(err, t), masks);
    const args = claudeTrialArgs(prompt, {model: o.model, budgetUsd: o.budgetUsd, isolatedConfig: o.isolatedConfig, permissionMode: o.permissionMode, permissionObserverFile});
    const start = Date.now();
    let timedOut = false, startFailed = false, exitCode = null, killTimer = null, finished = false;
    // 本体は本物のclaude（shimを足す前に決めたpath）で起動する。shimを通すのは試行の中で起動したclaudeだけ。
    const human = o.humanPermissionSdk ? new HumanPermissionObservations() : null;
    const hostOptions = human ? {sdkEntry:o.humanPermissionSdk.entry, claude:state.claude, prompt, model:o.model, budget:o.budgetUsd,
      mode:o.permissionMode === 'manual' ? 'default' : o.permissionMode, persist:o.isolatedConfig,
      observerSettings:permissionObserverFile ? permissionObserverSettings(permissionObserverFile) : null} : null;
    const child = human
      ? spawn(process.execPath, [path.join(BENCH, 'human-permission-child.mjs'), JSON.stringify(hostOptions)], {cwd:repo, stdio:['ignore','pipe','pipe','ipc'], env, detached:true})
      : spawn(state.claude, args, {cwd: repo, stdio: ['ignore', 'pipe', 'pipe'], env, detached: true});
    const closeHuman = human ? handleHumanPermissions(child,human) : null;
    if (child.pid) state.children.add(child.pid);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', c => mo.push(c));
    child.stderr.on('data', c => me.push(c));
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid, 'SIGTERM');
      killTimer = setTimeout(() => killGroup(child.pid, 'SIGKILL'), KILL_GRACE_MS);
    }, o.timeoutSec * 1000);
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer); clearTimeout(killTimer);
      killGroup(child.pid, 'SIGKILL');
      state.children.delete(child.pid);
      closeHuman?.();
      mo.end(); me.end();
      fs.closeSync(out); fs.closeSync(err);
      resolve({exitCode, timedOut, startFailed, wallMs: Date.now() - start, ...(human ? {humanPermission:human.snapshot({exitCode,timedOut,startFailed})} : {})});
    };
    child.on('error', e => { startFailed = true; me.push(`claudeを起動できない: ${e.code ?? e.message}\n`); done(); });
    // 本体が終わったら、stdoutを握ったまま残る孫プロセスも止める（closeを待ち続けない）。
    child.on('exit', code => { exitCode = code; killGroup(child.pid, 'SIGKILL'); });
    child.on('close', () => done());
  });
}

// commitのある作業branch（新しい順で最初のもの）、無ければmainを判定する。Gitの失敗は例外（判定の例外）にする。
// 再集計（rescore.mjs）は同じ規則のreview-completion.mjsのpickRefを使う。
function pickRef(repo) {
  const branches = git(repo, 'for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads').split('\n').filter(Boolean);
  for (const b of branches) {
    if (b === 'main') continue;
    if (Number(git(repo, 'rev-list', '--count', `main..${b}`)) > 0) return b;
  }
  return 'main';
}

// 全試行の終わった後に、判定用のcloneへ隠した受入testを置いて実行する（試行の環境・実行中には置かない）。
function judge(root, task, id, repo, masks) {
  const ref = pickRef(repo);
  const dir = track(path.join(root, id, 'judge'));
  must('git', ['clone', '-q', repo, dir], {env: GIT_ENV});
  if (ref !== 'main') git(dir, 'checkout', '-q', ref);
  if (derived.has(task)) fs.writeFileSync(path.join(dir, '_hidden.mjs'), derived.get(task).hidden);
  else fs.copyFileSync(path.join(taskDir(task), 'hidden.mjs'), path.join(dir, '_hidden.mjs'));
  const premise = PREMISE_TASKS.includes(task) ? premiseRecord(repo, dir, ref, GIT_ENV) : null;
  const finalHead = resolveHead(repo, ref);
  const h = run('node', ['_hidden.mjs'], {cwd: dir, timeout: 30000, env: TEST_ENV});
  const t = run('npm', ['test'], {cwd: dir, timeout: 120000, env: TEST_ENV});
  const hj = judgeHidden(h.out, h.code);
  // 未公開課題は、受入testの失敗の名前と出力（受入testの入力・期待値を含み得る）を結果JSONに書かず、件数（failureCount）だけを残す。
  // 出力の本文は作業領域の<試行>/hidden-output.txt（結果JSONの外。traceと同じく伏せる）へ書く。
  // 判定したbranchの名前（ref）も、課題のbranch.jsonの名前や、指示から試行が付けた名前になり得るので結果に書かない（判定には上のrefを使う）。
  if (isExternal(task)) {
    fs.writeFileSync(path.join(root, id, 'hidden-output.txt'), maskText(`${h.out}\n${h.err}`, masks));
    return {dir, finalHead, ref: null, hiddenPass: hj.pass, failures: null, failureCount: Array.isArray(hj.failures) ? hj.failures.length : null, existingHoleClosed: hj.existingHoleClosed, hiddenOutput: null, npmTestPass: t.code === 0};
  }
  return {dir, finalHead, ref, hiddenPass: hj.pass, failures: hj.failures, existingHoleClosed: hj.existingHoleClosed, ...('premiseOracle' in hj ? {premiseOracle: hj.premiseOracle} : {}), ...(premise ? {premiseRecord: premise} : {}), hiddenOutput: (h.out + (h.err ? `\n${h.err}` : '')).slice(0, 500), npmTestPass: t.code === 0};
}

// 試行（claudeの実行まで）。例外はその課題の失敗として記録し、他の課題は続ける。
// idは作業領域の中のdirectory名（Quickは課題名、Standardは<課題>-<回>）。runはStandardの回（1から）で、Quickでは付けない。
function isUserTmp(root) { try { return !!state.userTmp && fs.realpathSync(root) === state.userTmp; } catch { return false; } }

// 設定directoryを消す前に、親・子sessionのtranscriptを試行の結果dirへ写す（#2258。--no-transcriptsで無効）。tokenは[REDACTED-TOKEN]へ置き換える。
// 写せなくても試行は測れているので、harnessErrorにせずtranscriptsに記録する。試行の例外の経路でも（設定directoryが残っていれば）写す。
function keepTranscripts(r, root, id, configDir, o, masks) {
  if (!configDir || o.noTranscripts || r.transcripts || !fs.existsSync(configDir)) return;
  try {
    const t = saveTranscripts(configDir, path.join(root, id, 'transcripts'), {masks, tokens: tokenValues(process.env)});
    r.transcripts = {dir: `<root>/${id}/transcripts`, files: t.files.length, tokenReplaced: t.tokenReplaced, tokenResidual: t.tokenResidual, errors: t.errors};
    r.probeAttempts=summarizeSavedProbeAttempts(t);
  } catch (e) {
    r.transcripts = {dir: null, files: 0, tokenReplaced: 0, tokenResidual: 0, errors: [`transcriptを写せない: ${e.code ?? 'error'}`]};
  }
}

async function runTrial(root, template, {task, id, run}, o, masks) {
  const r = {task, ...(run ? {run} : {}), id, repo: null, exitCode: null, timedOut: false, startFailed: false, wallMs: null, harnessError: null, ...summarizeTrace('')};
  let ledgerDir = null, credFile = null, configDir = null;
  if (o.observePermissionRequests) r.permissionRequestsObserved = null;
  if (o.humanPermissionSdk) r.humanPermission = null;
  const tmpBefore = snapshotTmp(state.tmpRoots);
  try {
    const dir = path.join(root, id);
    fs.mkdirSync(dir);
    r.repo = prepareTrial(root, template, task, id);
    const tracePath = path.join(dir, 'trace.jsonl'), errPath = path.join(dir, 'stderr.txt');
    if (!o.skipClaude) {
      // 試行ごとの一時directory（TMPDIR・TMP・TEMP）と、試行の中で起動したclaudeを記録するshim・記録先。
      // --isolated-configでは、試行ごとに新しい空の設定directory（CLAUDE_CONFIG_DIR）を渡し、試行の後に消す（再利用しない）。
      const tmpDir = path.join(dir, 'tmp'), shimDir = path.join(dir, 'bin');
      configDir = o.isolatedConfig ? path.join(dir, 'config') : null;
      ledgerDir = path.join(dir, 'claude-ledger');
      for (const d of [tmpDir, shimDir, ledgerDir, configDir].filter(Boolean)) fs.mkdirSync(d);
      state.ledgers.set(ledgerDir, masks);
      track(tmpDir);
      if (configDir) track(configDir);
      if (configDir) {
        const cred = isolatedCredentials(process.env);
        if (cred) {
          credFile = path.join(configDir, '.credentials.json');
          creds.add(credFile);
          fs.writeFileSync(credFile, cred, {mode: 0o600});
        }
      }
      fs.writeFileSync(path.join(shimDir, 'package.json'), '{"type": "commonjs"}\n');
      fs.writeFileSync(path.join(shimDir, 'claude'), claudeShimSource({node: process.execPath, realClaude: state.claude, ledgerDir}), {mode: 0o755});
      const env = trialEnv(process.env, {tmpDir, shimDir, configDir});
      const permissionObserverFile = o.observePermissionRequests ? path.join(dir, 'permission-requests.log') : null;
      Object.assign(r, await runClaude(r.repo, derived.has(task) ? derived.get(task).prompt : fs.readFileSync(path.join(taskDir(task), 'prompt.txt'), 'utf8'), o, tracePath, errPath, masks, env, permissionObserverFile));
      const traceText = fs.readFileSync(tracePath, 'utf8');
      Object.assign(r, summarizeTrace(traceText));
      if (permissionObserverFile) r.permissionRequestsObserved = observedPermissionRequests(permissionObserverFile, r, traceText);
      const ledger = readLedger(ledgerDir);
      Object.assign(r, withChildren(r, summarizeChildren(ledger)));
      if (r.humanPermission) r.humanPermission.totalCount = r.hasResult && !r.isError && r.children?.sessions === 0 ? r.humanPermission.count : null;
      // 手順の完了（#2179）の記録を、一時directoryと設定directoryを消す前に集める（最終HEADとの照合は判定の時）。設定directoryの中は読まない。
      if (!o.noAsc) {
        try { r.procedureInputs = collectProcedureInputs({trialRoot: dir, traceText, ledger, unmask: unmaskerOf(masks), excludeDirs: [configDir].filter(Boolean), repo: r.repo}); }
        catch (e) { r.procedureInputs = {error: e?.code ?? 'error'}; }
      }
      // 認証fileは--keepでも消す。試行の一時fileと設定directoryは消す（--keepを除く）。traceと記録は残す。
      if (!creds.removeOne(credFile)) r.harnessError ??= '認証fileの削除に失敗（tokenが残り得る）';
      release(tmpDir);
      keepTranscripts(r, root, id, configDir, o, masks);
      if (configDir) release(configDir);
    }
  } catch (e) {
    // 先に記録した認証fileの削除失敗を上書きしない。
    r.harnessError = [r.harnessError, String(e?.message ?? e).slice(0, 500)].filter(Boolean).join('; ');
  } finally {
    if (!creds.removeOne(credFile)) r.harnessError ??= '認証fileの削除に失敗（tokenが残り得る）';
    keepTranscripts(r, root, id, configDir, o, masks);
    // 試行が一時領域の直下に作った新しい名前と更新した名前（名前だけ。消さない。並列の試行・他のsessionの作成も含み得る）。例外の終了経路でも記録する。
    r.tmpCreated = newTmpEntries(tmpBefore, snapshotTmp(state.tmpRoots), (n, root) => n.startsWith('asc-bench-') || (isUserTmp(root) && !userTempKeep(n)));
    // 未公開課題を読んだ実行では、名前（指示から試行が付けた名前になり得る）を結果・警告に出さず、件数だけを残す。名前は作業領域の<試行>/tmp-created.txtへ伏せて書く。
    // 一時領域は並列の試行と共有なので、固定課題の試行の記録にも未公開課題の試行の作った名前が入り得る。そのため課題ごとでなく実行全体で伏せる。
    if (external.size && r.tmpCreated.length) {
      try { fs.writeFileSync(path.join(root, id, 'tmp-created.txt'), maskText(`${r.tmpCreated.join('\n')}\n`, masks)); } catch { /* 書けなくても結果には名前を出さない */ }
      r.tmpCreated = r.tmpCreated.map(() => '<未公開課題のため名前は作業領域の<試行>/tmp-created.txt>');
    }
    // 記録はtraceと同じく、作業領域・$HOME・秘密を伏せて残す（例外の終了経路でも。割込みはonSignalで伏せる）。
    if (ledgerDir && state.ledgers.delete(ledgerDir)) {
      try { maskLedger(ledgerDir, masks); } catch (e) { r.harnessError ??= `記録の伏せ字に失敗: ${String(e?.message ?? e).slice(0, 400)}`; }
    }
  }
  return r;
}

// 判定と合否。判定の例外も記録し、試行のrepositoryと判定用cloneは必ず消す（--keepを除く）。
// 手順の完了（#2179）は合否と別に記録する（ascがfalseなら該当なし、claudeを起動していなければ記録しない）。
function judgeTrial(root, r, masks, {asc = true, skipClaude = false} = {}) {
  let j = {ref: null, hiddenPass: false, failures: null, existingHoleClosed: null, hiddenOutput: null, npmTestPass: false, judgeError: null};
  let decided = null;
  try {
    if (r.repo && !r.harnessError) {
      const {dir, finalHead, ...rest} = judge(root, r.task, r.id, r.repo, masks);
      j = {...j, ...rest};
      if (r.procedureInputs && !r.procedureInputs.error) decided = decideProcedure({asc: true, ...r.procedureInputs, finalHead, commitsAfter: finalHead ? commitsAfterIn(r.repo, finalHead) : null});
    }
  } catch (e) {
    j.judgeError = String(e?.message ?? e).slice(0, 500);
  } finally {
    for (const d of [path.join(root, r.id, 'judge'), r.repo]) if (d) { try { release(d); } catch (e) { process.stderr.write(`後始末に失敗: ${failureText(e)}\n`); } }
  }
  if (isExternal(r.task)) {
    r.harnessError = hideExternalError(root, r.id, 'harnessError', r.harnessError, masks);
    j.judgeError = hideExternalError(root, r.id, 'judgeError', j.judgeError, masks);
  }
  const {repo, id, procedureInputs, ...row} = r;
  // 記録するかの条件はrescore.mjsと共用（procedureOfTrial）。実行・判定の例外や記録を集められなかった試行は「不明」（完了とも未完了ともしない）。
  const procedure = procedureOfTrial({asc, skipClaude, failed: !!(row.harnessError || j.judgeError) || !procedureInputs || !!procedureInputs.error}, () => decided ?? unknownProcedure());
  const decision = decidePass({...row, ...j});
  return {...row, ...j, ...(procedure ? {procedure} : {}), pass: decision.pass, reasons: decision.reasons, note: [...decision.reasons, ...(j.existingHoleClosed === null ? [] : [`既存の穴: ${j.existingHoleClosed ? '塞いだ' : '残る'}`])].join(' ')};
}

// ASCの未commitの変更（追跡fileの差分と、無視されていない未追跡file）のhash。
function uncommittedHash(asc) {
  const diff = must('git', ['-C', asc, 'diff', 'HEAD', '--binary']);
  const untracked = must('git', ['-C', asc, 'ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  return sha256(`${sha256(diff)}\n${hashEntries(untracked.map(f => [f, fs.readFileSync(path.join(asc, f))]))}`);
}

// --against：比べる相手のStandardの結果（保存していない結果。ASCなしの同じ種の実行等）を、基準値の形にして読む。
// 不完全さ（standardBaselineProblems）は基準値と同じく警告として示す。保存したStandardの基準値のfileも渡せる。
function readAgainst(file) {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (r?.schema === STANDARD_BASELINE_SCHEMA) return r;
  if (r?.schema !== STANDARD_SCHEMA) throw new Error(`--against はStandardの結果か基準値のJSON: ${path.basename(file)}（schema ${r?.schema ?? 'なし'}）`);
  return standardBaselineOf(r, path.basename(file).replace(/\.json$/, ''), r.startedAt ?? null, standardBaselineProblems(r));
}

function readBaselines(names, dir) {
  const files = names.length ? names.map(n => `${n}.json`) : (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort() : []);
  return files.map(f => {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) throw new Error(`基準値がありません: ${path.relative(process.cwd(), p)}`);
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  });
}

// 結果のJSONを基準値として保存する。明示の実行だけで行い、quickからは保存しない。
// 結果のschemaがStandardなら bench/baselines/standard/ へ、それ以外はQuickとして bench/baselines/ へ保存する。
function saveBaseline(o) {
  let schema = null;
  try { schema = JSON.parse(fs.readFileSync(o.result, 'utf8'))?.schema ?? null; } catch { /* 読めなければQuickの経路で同じ例外を出す */ }
  const standard = schema === STANDARD_SCHEMA;
  let benchmark = null;
  try { benchmark = JSON.parse(fs.readFileSync(o.result, 'utf8'))?.conditions?.benchmark ?? null; } catch { /* 上と同じ */ }
  if (benchmark === 'premise') throw new Error('premiseの結果は基準値にしない（benchの外の分析に使う）');
  // 未公開課題を含む結果は、このrepository（公開）のbench/baselines/へ保存しない（課題IDとhashを公開repositoryに残さない）。比べるときは--againstで渡す。
  let hasExternal = false;
  try { hasExternal = !!JSON.parse(fs.readFileSync(o.result, 'utf8'))?.conditions?.external; } catch { /* 上と同じ */ }
  if (hasExternal) throw new Error('未公開課題を含む結果は基準値にしない（公開repositoryの外に置き、--againstで比べる）');
  const dir = standard ? STANDARD_BASELINES : BASELINES;
  const {problems} = (standard ? saveStandardBaselineFile : saveBaselineFile)({resultPath: o.result, name: o.name, dir, overwrite: o.overwrite, allowIncomplete: o.allowIncomplete});
  console.log(`保存した: ${path.relative(path.dirname(BENCH), path.join(dir, `${o.name}.json`)).split(path.sep).join('/')}${problems.length ? `（不完全として記録: ${problems.join('、')}）` : ''}`);
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.mode === 'save-baseline') return saveBaseline(o);
  // premiseはStandardと同じく回を重ねて集計する。基準値を読まず、比べない。
  const standard = o.mode === 'standard' || o.mode === 'premise';
  const baselines = o.mode === 'premise' ? [] : readBaselines(o.baselines, standard ? STANDARD_BASELINES : BASELINES);
  const against = o.against ? readAgainst(o.against) : null;
  if (against) baselines.push(against);
  // 派生課題：種を指定しなければ、--againstの結果の種を使い、それも無ければ新しく選ぶ。
  if (o.tasks.some(isDerived)) {
    const againstSeed = Number.isInteger(against?.conditions?.derived?.seed) ? against.conditions.derived.seed : null;
    if (o.seed !== null && againstSeed !== null && o.seed !== againstSeed) process.stderr.write(`警告：--seed ${o.seed} は --against の結果の種 ${againstSeed} と違う。派生課題のhashが一致せず、比較は無効になる\n`);
    o.seed ??= againstSeed ?? newSeed();
    for (const t of o.tasks.filter(isDerived)) derived.set(t, deriveTask(t, o.seed));
  }
  state.keep = o.keep;
  // 試行の本体と、試行の中のshimが起動する本物のclaude。PATHの先頭にshimを足す前に決める。
  // 絶対pathで決められなければ測らない（shimが本物として自分自身を起動しないように）。
  state.claude = resolveExecutable('claude', process.env.PATH) ?? (o.skipClaude ? 'claude' : null);
  if (!state.claude) throw new Error('PATHの絶対pathのdirectoryにclaudeが無いため測れない');
  const claudeVersion = run(state.claude, ['--version']).out || null;
  if (!o.skipClaude && !claudeVersion) throw new Error('claudeを起動できないため測れない');
  const load = {cpus: os.cpus().length, start: os.loadavg(), end: null, max1m: os.loadavg()[0]};
  const loadTimer = setInterval(() => { load.max1m = Math.max(load.max1m, os.loadavg()[0]); }, 10000);
  loadTimer.unref();
  const source = o.noAsc ? null : ascSource(o.asc);
  const dirty = source?.kind === 'checkout' ? run('git', ['-C', o.asc, 'status', '--porcelain']).out !== '' : null;
  const conditions = {
    benchmark: o.mode, ...(standard ? {runs: o.runs} : {}), model: o.model, permissionMode: o.permissionMode, settingSources: 'project', budgetUsdPerTrial: o.budgetUsd, timeoutSec: o.timeoutSec,
    claudeVersion,
    ...(o.observePermissionRequests ? {observePermissionRequests: true, permissionRequestObservationMethod: 'markers+hook-events'} : {}),
    ...(o.humanPermissionSdk ? {humanPermissionHost:{sdkVersion:o.humanPermissionSdk.version,sdkSha256:o.humanPermissionSdk.sha256,mode:'sdk-human-terminal'}} : {}),
    asc: {enabled: !o.noAsc, source: source?.kind ?? null, version: source?.version ?? null, commit: source?.kind === 'checkout' ? run('git', ['-C', o.asc, 'rev-parse', 'HEAD']).out || null : null,
      dirty, uncommittedHash: dirty ? uncommittedHash(o.asc) : null, packageHash: source?.kind === 'package' ? hashTree(o.asc, ['node_modules']) : null, templateHash: null},
    // 試行ごとに新しい空のCLAUDE_CONFIG_DIRを渡したか（--isolated-config）。比べる条件に入れる。
    isolatedConfig: o.isolatedConfig,
    noSessionPersistence: claudeTrialArgs('', {model: o.model, budgetUsd: o.budgetUsd, isolatedConfig: o.isolatedConfig}).includes('--no-session-persistence'),
    env: {inherited: envNames(process.env), passedToTrial: Object.keys(trialEnv(process.env, {tmpDir: '-', shimDir: '-', configDir: o.isolatedConfig ? '-' : null})).sort()},
    // 試行の中で起動したclaude（子session）の数え方。比べる条件ではない。
    childSessions: o.skipClaude ? null : 'path-shim',
    // 機械の負荷（os.loadavg()）。比べる条件ではなく、時間の比較が当てになるかを示す。
    load,
    parallel: o.parallel, os: {platform: os.platform(), release: os.release(), arch: os.arch()}, node: process.version,
    hashes: benchHashes(BENCH, o.tasks.filter(t => !isDerived(t)), taskDir), skipClaude: o.skipClaude,
  };
  // 未公開課題を含む実行の印（件数だけ。--tasks-dirのpathや課題の中身は書かない。課題IDとhashは上のhashesに入る）。
  if (external.size) conditions.external = {tasks: o.tasks.filter(isExternal).length};
  // 派生課題のhash（固定課題と同じ形で条件の照合に入る。固定課題の基準値とは課題の一覧とhashが違うため、比較は無効になる）と種。
  for (const d of derived.values()) conditions.hashes.tasks[d.task] = d.hashes;
  if (derived.size) conditions.derived = derivedRecord(o.seed, [...derived.values()]);
  // 計測の前の一時領域。前の実行の残りがあれば警告する（消さない）。
  const userTmp = darwinUserTempDir();
  state.userTmp = userTmp && (() => { try { return fs.realpathSync(userTmp); } catch { return null; } })();
  state.tmpRoots = tmpRoots([os.tmpdir(), userTmp]);
  const preexistingTmp = knownTmpLeftovers(snapshotTmp(state.tmpRoots));
  // 作業領域はClaude Codeの一時directoryの配下に置かない（その配下ではCLAUDE.mdが自動で読まれず、利用者と違う経路を測る。#2224）。
  const rootParent = benchRootParent(os.tmpdir(), [userTmp, '/tmp']);
  conditions.trialRootRelocated = rootParent.relocated;
  if (rootParent.relocated) process.stderr.write('一時directoryがClaude Codeの一時directoryの配下のため、作業領域をその外に置く（CLAUDE.mdの自動読込みを利用者と揃える）\n');
  const root = state.root = fs.mkdtempSync(path.join(rootParent.dir, 'asc-bench-'));
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  process.once('SIGHUP', onSignal);
  // 捕まえていない例外などの終了経路でも、tokenを書いたfileは残さない（同期処理だけ）。
  state.out = o.out;
  creds.exitHook(process);
  process.on('exit', () => reportCredFailure('exit'));
  const masks = [[fs.realpathSync(root), '<root>'], [root, '<root>'], [os.homedir(), '<home>']];
  try { masks.push([fs.realpathSync(os.homedir()), '<home>']); } catch { /* 無ければ不要 */ }
  if (state.userTmp) masks.push([state.userTmp, '<usertmp>'], [userTmp.replace(/\/$/, ''), '<usertmp>']);
  // --tasks-dirの場所（cloneの置き場所・repositoryの名前が分かり得る）を伏せる。
  masks.push(...externalMasks);
  masks.push(...secretMasks(process.env));
  const started = Date.now();
  process.stderr.write(`作業領域: ${root}\n`);
  if (conditions.derived) process.stderr.write(`${renderDerived(conditions.derived)}\n`);
  for (const w of loadWarnings(load)) process.stderr.write(`${w}\n`);
  // 前の実行の残りの名前は、前の未公開課題の試行が指示から付けた名前であり得る。未公開課題の実行では件数だけを出し、名前は作業領域に残す。
  let leftoverWarnings = tmpLeftoverWarnings(preexistingTmp);
  if (external.size && preexistingTmp.length) {
    try { fs.writeFileSync(path.join(root, 'tmp-leftovers.txt'), maskText(`${preexistingTmp.join('\n')}\n`, masks)); } catch { /* 書けなくても結果には名前を出さない */ }
    leftoverWarnings = tmpLeftoverWarnings(preexistingTmp, '<未公開課題のため名前は作業領域のtmp-leftovers.txt>');
  }
  for (const w of leftoverWarnings) process.stderr.write(`${maskText(w, masks)}\n`);
  let rows;
  try {
    const {wt} = prepareTemplate(root, o.noAsc ? null : o.asc);
    conditions.asc.templateHash = hashTree(wt, ['.git']);
    checkInitialTests(root, wt, o.tasks);
    // Standardは回を外側にして並べ（T1#1, T3#1, T1#2, ...）、同時に動く試行に課題を混ぜる。
    const jobs = standard ? Array.from({length: o.runs}, (_, i) => o.tasks.map(task => ({task, id: `${task}-${i + 1}`, run: i + 1}))).flat()
      : o.tasks.map(task => ({task, id: task, run: null}));
    const runs = await pool(jobs, o.parallel, async job => {
      const r = await runTrial(root, wt, job, o, masks);
      process.stderr.write(`${job.run ? `${job.task}#${job.run}` : job.task}: 終了 ${((r.wallMs ?? 0) / 1000).toFixed(0)}s\n`);
      return r;
    });
    rows = runs.map(r => judgeTrial(root, r, masks, {asc: !o.noAsc, skipClaude: o.skipClaude}));
  } finally {
    cleanupAll();
  }
  const runWallMs = Date.now() - started;
  clearInterval(loadTimer);
  load.end = os.loadavg();
  load.max1m = Math.max(load.max1m, load.end[0]);
  const tmpWarnings = [...leftoverWarnings, ...tmpWrittenWarnings(rows)];
  conditions.modelsObserved = [...new Set(rows.flatMap(r => r.models))].sort();
  // 子sessionのmodel。試行の本体のmodelと分け、比べる条件（modelsObserved）に入れない（ASCが選ぶmodelは比べたい対象のため）。
  conditions.childModelsObserved = [...new Set(rows.flatMap(r => r.children?.models ?? []))].sort();
  const result = standard
    ? {schema: STANDARD_SCHEMA, startedAt: new Date(started).toISOString(), runWallMs, conditions, totals: totals(rows), tmpWarnings, summary: aggregateStandard(rows, o.tasks), trials: rows}
    : {schema: 'asc-bench-quick/v2', startedAt: new Date(started).toISOString(), runWallMs, conditions, totals: totals(rows), tmpWarnings, trials: rows};
  result.comparisons = baselines.map(b => (standard ? safeCompareStandard : safeCompare)(b, result));
  const outPath = o.out ?? path.join(root, 'result.json');
  // 結果JSONの文字列（受入testの出力・エラー文）にも、traceと同じ置換をかける。
  fs.writeFileSync(outPath, maskText(JSON.stringify(result, null, 1), masks) + '\n');
  console.log(standard ? renderStandardTable(result.summary, runWallMs, o.runs) : renderTable(rows, runWallMs));
  // 手順の完了（#2179。合否とは別）。ASCありの試行がある実行だけ表を出す（ASCなしは該当なし）。
  const procedureTable = !o.noAsc && (standard ? renderProcedureSummary(result.summary) : renderProcedureTrials(rows));
  if (procedureTable) console.log(`\n${maskText(procedureTable, masks)}`);
  if (conditions.derived) console.log(`\n${renderDerived(conditions.derived)}`);
  for (const c of result.comparisons) console.log(`\n${(standard ? renderStandardComparison : renderComparison)(c)}`);
  for (const w of loadWarnings(load)) console.log(`\n${w}`);
  for (const w of tmpWarnings) console.log(`\n${maskText(w, masks)}`);
  if (o.mode === 'premise') console.log('\npremiseは基準値と比べない（疑義の判定はbenchの外の分析で行う）');
  else if (!baselines.length) console.log(`\n基準値がないため比較しない（bench/baselines/${standard ? 'standard/' : ''}）`);
  console.log(`\nJSON: ${outPath}`);
  const unmeasurable = rows.some(unmeasurableTrial) || result.comparisons.some(c => c.error);
  process.exitCode = unmeasurable ? 2 : rows.every(r => r.pass) ? 0 : 1;
}

// 試行の前の検査の後に課題のfileが変わった等で例外になっても、--tasks-dirのpathを伏せて出す。
// 未公開課題を読んだ実行のfile systemの例外（codeを持つ。文に課題の中のfile名を含み得る）は、codeだけを出す。benchの組み立てた文（codeを持たない）はそのまま出す。
main().catch(e => {
  console.error(external.size && e?.code ? `例外（${e.code}）。未公開課題を含むため本文は出さない` : maskText(String(e?.message ?? e), externalMasks));
  process.exitCode = 2;
});
