// 日常ベンチマーク（#2174）のQuick：node bench/run.mjs quick
// 配布ASCを入れた（--no-ascでは入れない）使い捨ての環境でT1〜T6を各1回（最大4並列）実行し、隠した受入testで合否を決め、
// token・時間・費用を1つの表とJSONにまとめ、保存した基準値（bench/baselines/）と比べる。評価にAIを使わない。
// 基準値の保存は明示のコマンドだけで行う：node bench/run.mjs save-baseline <result.json> <名前>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {benchHashes, checkBaselineName, decidePass, envNames, hashEntries, hashTree, judgeHidden, lineMasker, maskText, pool, renderComparison, renderTable, safeCompare, saveBaselineFile, secretMasks, sha256, summarizeTrace, totals, trialEnv, unmeasurableTrial} from './lib.mjs';

const BENCH = path.dirname(fileURLToPath(import.meta.url));
const QUICK_TASKS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
const BASELINES = path.join(BENCH, 'baselines');
const USAGE = '使い方: node bench/run.mjs quick [--no-asc | --asc <ASCのdirectory>] [--out <file>] [--parallel 1-4] [--model sonnet] [--timeout-sec 600] [--budget-usd 1] [--baseline <名前>]... [--keep] [--skip-claude]\n' +
  '        node bench/run.mjs save-baseline <result.json> <名前> [--overwrite] [--allow-incomplete]';
const MAX_PARALLEL = 4;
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
  const o = {mode, asc: path.resolve(BENCH, '..'), noAsc: false, ascGiven: false, parallel: MAX_PARALLEL, model: 'sonnet', timeoutSec: 600, budgetUsd: 1, keep: false, skipClaude: false, out: null, baselines: []};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i], v = () => { if (i + 1 >= rest.length) throw new Error(`${a} に値がありません`); return rest[++i]; };
    if (a === '--asc') { o.asc = path.resolve(v()); o.ascGiven = true; }
    else if (a === '--no-asc') o.noAsc = true;
    else if (a === '--baseline') o.baselines.push(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--parallel') o.parallel = Number(v());
    else if (a === '--model') o.model = v();
    else if (a === '--timeout-sec') o.timeoutSec = Number(v());
    else if (a === '--budget-usd') o.budgetUsd = Number(v());
    else if (a === '--keep') o.keep = true;
    else if (a === '--skip-claude') o.skipClaude = true;
    else throw new Error(`不明な引数: ${a}`);
  }
  if (mode !== 'quick') throw new Error(USAGE);
  if (o.noAsc && o.ascGiven) throw new Error('--no-asc と --asc は同時に指定できない');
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
const state = {root: null, keep: false, created: [], children: new Set()};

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
function cleanupAll() {
  if (state.keep || !state.root) return;
  for (const t of [...state.created].reverse()) { try { removeCreated(state.root, t); } catch (e) { process.stderr.write(`後始末に失敗: ${e.message}\n`); } }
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
  cleanupAll();
  process.exit(signal === 'SIGINT' ? 130 : 143);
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
  const files = path.join(BENCH, 'tasks', task, 'files');
  if (fs.existsSync(files)) fs.cpSync(files, dir, {recursive: true});
}

function prepareTrial(root, template, task) {
  const repo = track(path.join(root, task, 'repo'));
  copyInitial(template, task, repo);
  initRepo(repo, 'base');
  return repo;
}

// 試行の前に、各課題の初期コードでnpm testが通ることを確かめる。通らなければ、どの試行も失敗するtestから始まり、
// 試行がtest scriptを直す（package.jsonの変更）ことで課題と関係の無い作業や判定の差が入るため、測らずに止める（終了値2）。
function checkInitialTests(root, template) {
  const failed = [];
  for (const task of QUICK_TASKS) {
    const dir = track(path.join(root, 'preflight', task));
    copyInitial(template, task, dir);
    const t = run('npm', ['test'], {cwd: dir, timeout: 120000, env: TEST_ENV});
    if (t.code !== 0) failed.push(`${task}: ${`${t.out}\n${t.err}`.trim().split('\n').slice(-5).join(' / ').slice(0, 300)}`);
    release(dir);
  }
  release(path.join(root, 'preflight'));
  if (failed.length) throw new Error(`初期コードでnpm testが失敗するため測らない（${process.version}）。bench/fixture・課題のfilesのtest scriptを直す:\n${failed.join('\n')}`);
}

// 試行のclaudeを独立したprocess groupで動かす。時間切れはSIGTERM、猶予の後にSIGKILLをgroupへ送る。
// stdout・stderrは、作業領域と$HOMEのpathを伏せてから書く。
function runClaude(repo, prompt, o, tracePath, errPath, masks) {
  return new Promise(resolve => {
    const out = fs.openSync(tracePath, 'w'), err = fs.openSync(errPath, 'w');
    const mo = lineMasker(t => fs.writeSync(out, t), masks), me = lineMasker(t => fs.writeSync(err, t), masks);
    const args = ['-p', prompt, '--no-session-persistence', '--model', o.model, '--setting-sources', 'project', '--permission-mode', 'bypassPermissions',
      '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(o.budgetUsd)];
    const start = Date.now();
    let timedOut = false, startFailed = false, exitCode = null, killTimer = null, finished = false;
    const child = spawn('claude', args, {cwd: repo, stdio: ['ignore', 'pipe', 'pipe'], env: trialEnv(process.env), detached: true});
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
      mo.end(); me.end();
      fs.closeSync(out); fs.closeSync(err);
      resolve({exitCode, timedOut, startFailed, wallMs: Date.now() - start});
    };
    child.on('error', e => { startFailed = true; me.push(`claudeを起動できない: ${e.code ?? e.message}\n`); done(); });
    // 本体が終わったら、stdoutを握ったまま残る孫プロセスも止める（closeを待ち続けない）。
    child.on('exit', code => { exitCode = code; killGroup(child.pid, 'SIGKILL'); });
    child.on('close', () => done());
  });
}

// commitのある作業branch（新しい順で最初のもの）、無ければmainを判定する。
function pickRef(repo) {
  const branches = git(repo, 'for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads').split('\n').filter(Boolean);
  for (const b of branches) {
    if (b === 'main') continue;
    if (Number(git(repo, 'rev-list', '--count', `main..${b}`)) > 0) return b;
  }
  return 'main';
}

// 全試行の終わった後に、判定用のcloneへ隠した受入testを置いて実行する（試行の環境・実行中には置かない）。
function judge(root, task, repo) {
  const ref = pickRef(repo);
  const dir = track(path.join(root, task, 'judge'));
  must('git', ['clone', '-q', repo, dir], {env: GIT_ENV});
  if (ref !== 'main') git(dir, 'checkout', '-q', ref);
  fs.copyFileSync(path.join(BENCH, 'tasks', task, 'hidden.mjs'), path.join(dir, '_hidden.mjs'));
  const h = run('node', ['_hidden.mjs'], {cwd: dir, timeout: 30000, env: TEST_ENV});
  const t = run('npm', ['test'], {cwd: dir, timeout: 120000, env: TEST_ENV});
  const hj = judgeHidden(h.out, h.code);
  return {dir, ref, hiddenPass: hj.pass, failures: hj.failures, existingHoleClosed: hj.existingHoleClosed, hiddenOutput: (h.out + (h.err ? `\n${h.err}` : '')).slice(0, 500), npmTestPass: t.code === 0};
}

// 試行（claudeの実行まで）。例外はその課題の失敗として記録し、他の課題は続ける。
async function runTrial(root, template, task, o, masks) {
  const r = {task, repo: null, exitCode: null, timedOut: false, startFailed: false, wallMs: null, harnessError: null, ...summarizeTrace('')};
  try {
    const dir = path.join(root, task);
    fs.mkdirSync(dir);
    r.repo = prepareTrial(root, template, task);
    const tracePath = path.join(dir, 'trace.jsonl'), errPath = path.join(dir, 'stderr.txt');
    if (!o.skipClaude) {
      Object.assign(r, await runClaude(r.repo, fs.readFileSync(path.join(BENCH, 'tasks', task, 'prompt.txt'), 'utf8'), o, tracePath, errPath, masks));
      Object.assign(r, summarizeTrace(fs.readFileSync(tracePath, 'utf8')));
    }
  } catch (e) {
    r.harnessError = String(e?.message ?? e).slice(0, 500);
  }
  return r;
}

// 判定と合否。判定の例外も記録し、試行のrepositoryと判定用cloneは必ず消す（--keepを除く）。
function judgeTrial(root, r) {
  let j = {ref: null, hiddenPass: false, failures: null, existingHoleClosed: null, hiddenOutput: null, npmTestPass: false, judgeError: null};
  try {
    if (r.repo && !r.harnessError) { const {dir, ...rest} = judge(root, r.task, r.repo); j = {...j, ...rest}; }
  } catch (e) {
    j.judgeError = String(e?.message ?? e).slice(0, 500);
  } finally {
    for (const d of [path.join(root, r.task, 'judge'), r.repo]) if (d) { try { release(d); } catch (e) { process.stderr.write(`後始末に失敗: ${e.message}\n`); } }
  }
  const {repo, ...row} = r;
  const decision = decidePass({...row, ...j});
  return {...row, ...j, pass: decision.pass, reasons: decision.reasons, note: [...decision.reasons, ...(j.existingHoleClosed === null ? [] : [`既存の穴: ${j.existingHoleClosed ? '塞いだ' : '残る'}`])].join(' ')};
}

// ASCの未commitの変更（追跡fileの差分と、無視されていない未追跡file）のhash。
function uncommittedHash(asc) {
  const diff = must('git', ['-C', asc, 'diff', 'HEAD', '--binary']);
  const untracked = must('git', ['-C', asc, 'ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  return sha256(`${sha256(diff)}\n${hashEntries(untracked.map(f => [f, fs.readFileSync(path.join(asc, f))]))}`);
}

function readBaselines(names) {
  const files = names.length ? names.map(n => `${n}.json`) : (fs.existsSync(BASELINES) ? fs.readdirSync(BASELINES).filter(f => f.endsWith('.json')).sort() : []);
  return files.map(f => {
    const p = path.join(BASELINES, f);
    if (!fs.existsSync(p)) throw new Error(`基準値がありません: ${path.relative(process.cwd(), p)}`);
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  });
}

// 結果のJSONを基準値として保存する。明示の実行だけで行い、quickからは保存しない。
function saveBaseline(o) {
  const {problems} = saveBaselineFile({resultPath: o.result, name: o.name, dir: BASELINES, overwrite: o.overwrite, allowIncomplete: o.allowIncomplete});
  console.log(`保存した: bench/baselines/${o.name}.json${problems.length ? `（不完全として記録: ${problems.join('、')}）` : ''}`);
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.mode === 'save-baseline') return saveBaseline(o);
  const baselines = readBaselines(o.baselines);
  state.keep = o.keep;
  const claudeVersion = run('claude', ['--version']).out || null;
  if (!o.skipClaude && !claudeVersion) throw new Error('claudeを起動できないため測れない');
  const dirty = o.noAsc ? null : run('git', ['-C', o.asc, 'status', '--porcelain']).out !== '';
  const conditions = {
    benchmark: 'quick', model: o.model, permissionMode: 'bypassPermissions', settingSources: 'project', budgetUsdPerTrial: o.budgetUsd, timeoutSec: o.timeoutSec,
    claudeVersion,
    asc: {enabled: !o.noAsc, commit: o.noAsc ? null : run('git', ['-C', o.asc, 'rev-parse', 'HEAD']).out || null, dirty, uncommittedHash: dirty ? uncommittedHash(o.asc) : null, templateHash: null},
    env: {inherited: envNames(process.env), passedToTrial: Object.keys(trialEnv(process.env)).sort()},
    parallel: o.parallel, os: {platform: os.platform(), release: os.release(), arch: os.arch()}, node: process.version,
    hashes: benchHashes(BENCH, QUICK_TASKS), skipClaude: o.skipClaude,
  };
  const root = state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-bench-'));
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  const masks = [[fs.realpathSync(root), '<root>'], [root, '<root>'], [os.homedir(), '<home>']];
  try { masks.push([fs.realpathSync(os.homedir()), '<home>']); } catch { /* 無ければ不要 */ }
  masks.push(...secretMasks(process.env));
  const started = Date.now();
  process.stderr.write(`作業領域: ${root}\n`);
  let rows;
  try {
    const {wt} = prepareTemplate(root, o.noAsc ? null : o.asc);
    conditions.asc.templateHash = hashTree(wt, ['.git']);
    checkInitialTests(root, wt);
    const runs = await pool(QUICK_TASKS, o.parallel, async t => {
      const r = await runTrial(root, wt, t, o, masks);
      process.stderr.write(`${t}: 終了 ${((r.wallMs ?? 0) / 1000).toFixed(0)}s\n`);
      return r;
    });
    rows = runs.map(r => judgeTrial(root, r));
  } finally {
    cleanupAll();
  }
  const runWallMs = Date.now() - started;
  conditions.modelsObserved = [...new Set(rows.flatMap(r => r.models))].sort();
  const result = {schema: 'asc-bench-quick/v2', startedAt: new Date(started).toISOString(), runWallMs, conditions, totals: totals(rows), trials: rows};
  result.comparisons = baselines.map(b => safeCompare(b, result));
  const outPath = o.out ?? path.join(root, 'result.json');
  // 結果JSONの文字列（受入testの出力・エラー文）にも、traceと同じ置換をかける。
  fs.writeFileSync(outPath, maskText(JSON.stringify(result, null, 1), masks) + '\n');
  console.log(renderTable(rows, runWallMs));
  for (const c of result.comparisons) console.log(`\n${renderComparison(c)}`);
  if (!baselines.length) console.log('\n基準値がないため比較しない（bench/baselines/）');
  console.log(`\nJSON: ${outPath}`);
  const unmeasurable = rows.some(unmeasurableTrial) || result.comparisons.some(c => c.error);
  process.exitCode = unmeasurable ? 2 : rows.every(r => r.pass) ? 0 : 1;
}

main().catch(e => { console.error(String(e?.message ?? e)); process.exitCode = 2; });
