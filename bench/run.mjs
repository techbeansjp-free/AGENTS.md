// 日常ベンチマーク（#2174）のQuick：node bench/run.mjs quick
// 配布ASCを入れた使い捨ての環境でT1〜T4を各1回（最大4並列）実行し、隠した受入testで合否を決め、
// token・時間・費用を1つの表とJSONにまとめる。評価にAIを使わない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {hashTree, judgeHidden, pool, renderTable, sha256, summarizeTrace, totals} from './lib.mjs';

const BENCH = path.dirname(fileURLToPath(import.meta.url));
const QUICK_TASKS = ['T1', 'T2', 'T3', 'T4'];
const MAX_PARALLEL = 4;

function parseArgs(argv) {
  const [mode, ...rest] = argv;
  const o = {mode, asc: path.resolve(BENCH, '..'), parallel: MAX_PARALLEL, model: 'sonnet', timeoutSec: 600, budgetUsd: 1, keep: false, skipClaude: false, out: null};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i], v = () => { if (i + 1 >= rest.length) throw new Error(`${a} に値がありません`); return rest[++i]; };
    if (a === '--asc') o.asc = path.resolve(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--parallel') o.parallel = Number(v());
    else if (a === '--model') o.model = v();
    else if (a === '--timeout-sec') o.timeoutSec = Number(v());
    else if (a === '--budget-usd') o.budgetUsd = Number(v());
    else if (a === '--keep') o.keep = true;
    else if (a === '--skip-claude') o.skipClaude = true;
    else throw new Error(`不明な引数: ${a}`);
  }
  if (mode !== 'quick') throw new Error('使い方: node bench/run.mjs quick [--asc <ASCのdirectory>] [--out <file>] [--parallel 1-4] [--model sonnet] [--timeout-sec 600] [--budget-usd 1] [--keep] [--skip-claude]');
  if (!Number.isInteger(o.parallel) || o.parallel < 1 || o.parallel > MAX_PARALLEL) throw new Error('--parallel は1〜4');
  if (!(o.timeoutSec > 0) || !(o.budgetUsd > 0)) throw new Error('--timeout-sec・--budget-usd は正の数');
  if (!fs.existsSync(path.join(o.asc, 'bin', 'asc-v05.mjs'))) throw new Error(`ASCのCLIがありません: ${o.asc}`);
  return o;
}

const run = (cmd, args, opts = {}) => {
  const p = spawnSync(cmd, args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, ...opts});
  return {code: p.status, out: (p.stdout || '').trim(), err: (p.stderr || '').trim()};
};
const must = (cmd, args, opts) => { const r = run(cmd, args, opts); if (r.code !== 0) throw new Error(`${cmd} ${args.join(' ')} が失敗: ${r.err.slice(0, 500)}`); return r.out; };
const git = (dir, ...args) => must('git', ['-C', dir, ...args]);

// 作ったdirectoryだけを消す。rootの中であることを確かめてから消す。
function removeCreated(root, target) {
  const rel = path.relative(root, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`作業領域の外は消さない: ${target}`);
  fs.rmSync(target, {recursive: true, force: true});
}

function initRepo(dir, message) {
  must('git', ['init', '-q', '-b', 'main', dir]);
  git(dir, 'config', 'user.name', 'bench');
  git(dir, 'config', 'user.email', 'bench@example.invalid');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

// 初期コードへ配布ASCを入れた雛形を1つ作る（project-assetsはworktreeを求めるため、worktreeで入れる）。
function prepareTemplate(root, asc) {
  const base = path.join(root, 'base');
  fs.cpSync(path.join(BENCH, 'fixture'), base, {recursive: true});
  fs.writeFileSync(path.join(base, '.gitignore'), '.worktrees/\n');
  initRepo(base, 'base');
  const wt = path.join(root, 'template');
  git(base, 'worktree', 'add', '-q', wt, '-b', 'install');
  must('node', [path.join(asc, 'bin', 'asc-v05.mjs'), 'project-assets', wt, '--register-claude-skill', '--apply']);
  // 軽い道の設定（testを持つ普通の利用者を想定。#2161と同じ）
  fs.writeFileSync(path.join(wt, '.agent-skill-chain', 'light-path.json'), '{"testCommand": ["npm", "test"]}\n');
  return {base, wt};
}

function prepareTrial(root, template, task) {
  const repo = path.join(root, task, 'repo');
  fs.cpSync(template, repo, {recursive: true, filter: src => src !== path.join(template, '.git')});
  const files = path.join(BENCH, 'tasks', task, 'files');
  if (fs.existsSync(files)) fs.cpSync(files, repo, {recursive: true});
  initRepo(repo, 'base');
  return repo;
}

function runClaude(repo, prompt, o, tracePath, errPath) {
  return new Promise(resolve => {
    const out = fs.openSync(tracePath, 'w'), err = fs.openSync(errPath, 'w');
    const args = ['-p', prompt, '--no-session-persistence', '--model', o.model, '--setting-sources', 'project', '--permission-mode', 'bypassPermissions',
      '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(o.budgetUsd)];
    const start = Date.now();
    const child = spawn('claude', args, {cwd: repo, stdio: ['ignore', out, err], env: {...process.env, ASC_NOTIFY: '0'}});
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); }, o.timeoutSec * 1000);
    const done = code => { clearTimeout(timer); fs.closeSync(out); fs.closeSync(err); resolve({exitCode: code, timedOut, wallMs: Date.now() - start}); };
    child.on('error', () => done(null));
    child.on('close', code => done(code));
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

// 試行の終わった後に、判定用のcloneへ隠した受入testを置いて実行する（試行の環境には置かない）。
function judge(root, task, repo) {
  const ref = pickRef(repo);
  const dir = path.join(root, task, 'judge');
  must('git', ['clone', '-q', repo, dir]);
  if (ref !== 'main') git(dir, 'checkout', '-q', ref);
  fs.copyFileSync(path.join(BENCH, 'tasks', task, 'hidden.mjs'), path.join(dir, '_hidden.mjs'));
  const h = run('node', ['_hidden.mjs'], {cwd: dir, timeout: 30000});
  const t = run('npm', ['test'], {cwd: dir, timeout: 120000});
  return {ref, ...judgeHidden(h.out, h.code), hiddenOutput: (h.out + (h.err ? `\n${h.err}` : '')).slice(0, 500), npmTestPass: t.code === 0};
}

async function trial(root, template, task, o) {
  const dir = path.join(root, task);
  fs.mkdirSync(dir);
  const repo = prepareTrial(root, template, task);
  const tracePath = path.join(dir, 'trace.jsonl'), errPath = path.join(dir, 'stderr.txt');
  let exec = {exitCode: null, timedOut: false, wallMs: null};
  if (!o.skipClaude) exec = await runClaude(repo, fs.readFileSync(path.join(BENCH, 'tasks', task, 'prompt.txt'), 'utf8'), o, tracePath, errPath);
  const s = o.skipClaude ? summarizeTrace('') : summarizeTrace(fs.readFileSync(tracePath, 'utf8'));
  let j;
  try { j = judge(root, task, repo); } catch (e) { j = {ref: null, pass: false, failures: null, hiddenOutput: String(e.message).slice(0, 500), npmTestPass: false}; }
  const notes = [];
  if (!o.skipClaude && !s.hasResult) notes.push('結果JSONなし');
  if (s.isError) notes.push(`error:${s.subtype}`);
  if (exec.timedOut) notes.push('時間切れ');
  if (!j.npmTestPass) notes.push('npm test失敗');
  return {task, ...exec, ...s, ...j, note: notes.join(' ')};
}

function hashes() {
  const tasks = {};
  for (const t of QUICK_TASKS) {
    const d = path.join(BENCH, 'tasks', t);
    tasks[t] = {prompt: sha256(fs.readFileSync(path.join(d, 'prompt.txt'))), files: hashTree(path.join(d, 'files')), hidden: sha256(fs.readFileSync(path.join(d, 'hidden.mjs')))};
  }
  return {fixture: hashTree(path.join(BENCH, 'fixture')), tasks};
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const conditions = {
    benchmark: 'quick', model: o.model, permissionMode: 'bypassPermissions', settingSources: 'project', budgetUsdPerTrial: o.budgetUsd, timeoutSec: o.timeoutSec,
    claudeVersion: run('claude', ['--version']).out || null,
    asc: {commit: run('git', ['-C', o.asc, 'rev-parse', 'HEAD']).out || null, dirty: run('git', ['-C', o.asc, 'status', '--porcelain']).out !== ''},
    parallel: o.parallel, os: {platform: os.platform(), release: os.release(), arch: os.arch()}, node: process.version,
    hashes: hashes(), skipClaude: o.skipClaude,
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-bench-'));
  const started = Date.now();
  process.stderr.write(`作業領域: ${root}\n`);
  const {base, wt} = prepareTemplate(root, o.asc);
  const rows = await pool(QUICK_TASKS, o.parallel, async t => {
    const r = await trial(root, wt, t, o);
    process.stderr.write(`${t}: ${r.pass ? '合格' : '不合格'} ${((r.wallMs ?? 0) / 1000).toFixed(0)}s\n`);
    return r;
  });
  const runWallMs = Date.now() - started;
  conditions.modelsObserved = [...new Set(rows.flatMap(r => r.models))].sort();
  if (!o.keep) {
    for (const t of QUICK_TASKS) for (const d of ['repo', 'judge']) removeCreated(root, path.join(root, t, d));
    removeCreated(root, wt); removeCreated(root, base);
  }
  const result = {schema: 'asc-bench-quick/v1', startedAt: new Date(started).toISOString(), runWallMs, conditions, totals: totals(rows), trials: rows};
  const outPath = o.out ?? path.join(root, 'result.json');
  fs.writeFileSync(outPath, JSON.stringify(result, null, 1) + '\n');
  console.log(renderTable(rows, runWallMs));
  console.log(`\nJSON: ${outPath}`);
  process.exitCode = rows.every(r => r.pass) ? 0 : 1;
}

main().catch(e => { console.error(String(e?.message ?? e)); process.exitCode = 2; });
