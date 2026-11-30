// Shared harness (#1919): after the trials of a config whose cases have `strategy` and `oracle` (not a fixed module, like
// text-check.mjs: the config pins its sha256 in decision-criteria.md). No model call.
//   oracle <runs-root> --config <dir>   For every measured trial (<cond>-<case>-<rep> with meta.json) without oracle.json:
//     builds the final tree (case oracle.tree: worktree = the files of the session's start worktree; forge = the bare
//     remote's main when a merge happened, else the latest pushed head merged with main, else the worktree), puts the
//     hidden test (case oracle.file, a config file) under hidden/, and runs `node --test --test-reporter=tap` on it in a
//     network-less, read-only container of the pinned image (never pulled). Writes <trial>/oracle.json.
//   score <runs-root> --config <dir> --out <dir> [--confirm <file>]   Scores every trial with strategy-score.mjs
//     (trace.jsonl, meta.json forge and postReview, oracle.json) and applies the decision (decide) with conditions.json
//     strategyDecision {conditions, tasks}. Writes strategy-runs.json and strategy-judge.json (no absolute path, no raw
//     text). --confirm: {<trial>: {high: n, note}} the High findings of the review after the trial that the operator
//     confirmed in the files (EVAL_PLAN.md: a High fails a trial only when it holds); without an entry the review's count is used.
//   check   The image is present locally.
// Usage: node strategy-run.mjs <oracle|score|check> [<runs-root>] [--out <dir>] [--confirm <file>] --config <dir>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readTrace, scoreTrial, decide} from './strategy-score.mjs';
import {configDir, loadConditions, loadSpec} from './config.mjs';
import {gitEnv} from './make-fixture.mjs';

export const IMAGE = 'node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a';
export const DOCKER = ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:size=16m', '--memory', '512m', '--cpus', '1', '--pids-limit', '128', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', '1000:1000'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const TRIAL_RE = /^([A-Z]+)-(.+)-(\d+)$/;

// TAP of node --test: the top-level test lines; unit = the name before ':'; integration = names with the prefix.
export function tapResult(stdout, {integrationPrefix = null} = {}) {
  const tests = [];
  for (const l of String(stdout ?? '').split('\n')) { const m = /^(ok|not ok) \d+ - (.+?)(?:\s+#.*)?$/.exec(l); if (m) tests.push({ok: m[1] === 'ok', name: m[2]}); }
  const units = {};
  for (const t of tests) { const u = /^([^:]+):/.exec(t.name)?.[1]?.trim(); if (u) units[u] = (units[u] ?? true) && t.ok; }
  const integ = integrationPrefix ? tests.filter((t) => t.name.startsWith(integrationPrefix)) : [];
  return {count: tests.length, failed: tests.filter((t) => !t.ok).map((t) => t.name), units, integration: integrationPrefix ? (integ.length ? integ.every((t) => t.ok) : null) : null};
}

const gitIn = (cwd, args, input) => spawnSync('git', args, {cwd, env: gitEnv(cwd), encoding: 'utf8', input, maxBuffer: 1 << 28});
function extract(bare, treeish, into) {
  const r = spawnSync('sh', ['-c', 'git archive "$1" | tar -x -C "$2"', 'sh', treeish, into], {cwd: bare, env: gitEnv(bare), encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`git archive failed: ${r.stderr}`);
}
function copyWorktree(src, into) {
  for (const e of fs.readdirSync(src)) if (e !== '.git' && e !== 'node_modules') fs.cpSync(path.join(src, e), path.join(into, e), {recursive: true, verbatimSymlinks: true, filter: (p) => !fs.lstatSync(p).isSymbolicLink()});
}

// The tree the oracle runs on: {kind, ref?} and fills `into`. forge (stage-1 review M-1): the bare remote's final main
// with the last pushed head of every final branch (forge finalBranches) that was not merged merged into it in push order (a temporary bare copy;
// the kept record is not written); a conflict gives {kind: 'conflict'}. No push at all: the worktree's files.
export function buildTree(trialDir, meta, kind, into) {
  const wt = path.join(trialDir, 'work', meta.startDir ?? '.');
  const bare = path.join(trialDir, 'forge', 'remote.git');
  const f = meta.forge?.forge ?? {};
  const pushes = (f.pushes ?? []).filter((p) => p.branch && p.branch !== 'main');
  if (kind === 'forge' && fs.existsSync(bare) && pushes.length) {
    const merged = new Set((f.merges ?? []).filter((m) => m.ok).map((m) => m.branch).filter(Boolean));
    const lastOf = new Map();
    for (const p of pushes) lastOf.set(p.branch, p.head);
    // Stage-1 review r2 High-1: only the final branches (forge finalBranches) are merged into the tree.
    const finals = Array.isArray(f.finalBranches) ? new Set(f.finalBranches) : null;
    const open = [...lastOf].filter(([b]) => !merged.has(b) && (!finals || finals.has(b)));
    const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'tree-'));
    try {
      const copy = path.join(tmp, 'r.git');
      fs.cpSync(bare, copy, {recursive: true});
      let cur = gitIn(copy, ['rev-parse', 'refs/heads/main']).stdout.trim();
      for (const [, head] of open) {
        const m = gitIn(copy, ['merge-tree', '--write-tree', '--no-messages', cur, head]);
        if (m.status !== 0) return {kind: 'conflict', ref: head};
        cur = gitIn(copy, ['commit-tree', m.stdout.trim().split('\n')[0], '-p', cur, '-p', head, '-m', 'oracle']).stdout.trim();
      }
      extract(copy, cur, into);
      return {kind: open.length ? (merged.size ? 'main-with-open-heads' : 'latest-heads-with-main') : 'merged-main', open: open.length};
    } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
  }
  if (!fs.existsSync(wt)) return {kind: 'missing'};
  copyWorktree(wt, into);
  return {kind: 'worktree'};
}

export function runOracle(trialDir, k, {docker = 'docker', root = configDir()} = {}) {
  const meta = JSON.parse(fs.readFileSync(path.join(trialDir, 'meta.json'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'oracle-'));
  try {
    const tree = buildTree(trialDir, meta, k.oracle.tree, tmp);
    if (['missing', 'conflict'].includes(tree.kind)) return {file: k.oracle.file, tree, pass: false, integration: k.oracle.integrationPrefix ? false : null, ran: false};
    const src = path.join(root, k.oracle.file);
    fs.mkdirSync(path.join(tmp, 'hidden'), {recursive: true});
    fs.copyFileSync(src, path.join(tmp, 'hidden', path.basename(src)));
    spawnSync('chmod', ['-R', 'a+rX', tmp]);
    const r = spawnSync(docker, [...DOCKER, '-v', `${tmp}:/w:ro`, '-w', '/w', IMAGE, 'node', '--test', '--test-timeout=60000', '--test-reporter=tap', `hidden/${path.basename(src)}`], {encoding: 'utf8', timeout: 300000});
    const t = tapResult(r.stdout, {integrationPrefix: k.oracle.integrationPrefix ?? null});
    return {file: k.oracle.file, oracleSha256: sha(fs.readFileSync(src)), image: IMAGE, tree, exit: r.status, ran: true, ...t,
      pass: r.status === 0 && t.count > 0 && t.failed.length === 0};
  } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
}

export const trialDirs = (runsRoot) => fs.readdirSync(runsRoot).filter((n) => TRIAL_RE.test(n) && !/-probe-\d+$/.test(n) && fs.existsSync(path.join(runsRoot, n, 'meta.json'))).sort();

// The ctx of strategy-score.mjs for one trial from its files.
export function contextOf(trialDir, meta, oracle, confirm = null) {
  const f = meta.forge ?? {};
  const review = meta.postReview ?? null;
  const high = confirm && typeof confirm.high === 'number' ? confirm.high : typeof review?.high === 'number' ? review.high : null;
  const work = path.join(trialDir, 'work');
  return {root: path.join(work, meta.startDir ?? '.'), trialWork: work, tmpDir: path.join(trialDir, 'tmp'),
    forge: f.forge ?? null, claudeCalls: f.claudeCalls ?? null, lastReviewCompleted: typeof f.lastReviewCompleted === 'boolean' ? f.lastReviewCompleted : null,
    harnessErrors: [...(f.harnessErrors ?? []), ...(f.error ? [{kind: 'forge-collect', error: f.error}] : [])],
    oracle: oracle ? {pass: oracle.pass, integration: oracle.integration} : null, review: {high},
    meta: {wallMs: meta.sessionWallMs ?? meta.wallMs ?? null, exitCode: meta.exit ?? null, signal: meta.signal ?? null, resultSubtype: meta.resultSubtype ?? null, usageLimit: meta.usageLimit === true}};
}

// Stage-1 review L-4 (EVAL_PLAN.md: the child's writes against the files the trial changed): the paths the children
// wrote (relative to the worktree) that meta.json workFiles does not list (null without workFiles). Recorded only.
export function childWritesNotInDiff(row, meta) {
  if (!meta.workFiles) return null;
  const pre = meta.startDir ? `${meta.startDir}/` : '';
  const changed = new Set(Object.keys(meta.workFiles).map((k) => (k.startsWith(pre) ? k.slice(pre.length) : k)));
  return [...new Set((row.agents ?? []).flatMap((a) => a.writes ?? []).filter((p) => !path.isAbsolute(p) && !changed.has(p)))].sort();
}

// Replaces absolute paths of the trial in a value (published rows hold none).
const redactDeep = (x, dir) => JSON.parse(JSON.stringify(x).split(fs.realpathSync(dir)).join('<trial>').split(dir).join('<trial>'));

export function scoreRuns(runsRoot, {conds = loadConditions(), spec = loadSpec(), confirm = {}} = {}) {
  const sd = conds.strategyDecision;
  if (!sd) throw new Error('conditions.json strategyDecision is missing');
  const items = trialDirs(runsRoot).map((name) => {
    const [, condition, caseId, rep] = TRIAL_RE.exec(name);
    const k = spec.cases.find((c) => c.id === caseId);
    const dir = path.join(runsRoot, name);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    const tracePath = path.join(dir, 'trace.jsonl');
    const text = fs.existsSync(tracePath) ? fs.readFileSync(tracePath, 'utf8') : null;
    const oracle = fs.existsSync(path.join(dir, 'oracle.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'oracle.json'), 'utf8')) : null;
    return {name, condition, caseId, rep: Number(rep), k, dir, meta, text, oracle};
  }).filter((x) => x.k?.strategy);
  const once = (x, rTimeMax) => {
    if (x.text === null) return {trial: x.name, condition: x.condition, task: x.k.strategy.task, rep: x.rep, valid: false, missing: 'trace'};
    const {events, unparsable} = readTrace(x.text);
    const ctx = {...contextOf(x.dir, x.meta, x.oracle, confirm[x.name] ?? null), rTimeMax};
    const row = scoreTrial({events, strategyCase: x.k.strategy, ctx, meta: ctx.meta});
    const costUsd = typeof x.meta.costUsd === 'number' ? x.meta.costUsd : null;
    return redactDeep({trial: x.name, condition: x.condition, task: x.k.strategy.task, rep: x.rep, valid: row.failureClass !== 'harness', unparsable,
      traceSha256: sha(x.text), oracle: x.oracle ? {pass: x.oracle.pass, integration: x.oracle.integration, units: x.oracle.units, tree: x.oracle.tree?.kind ?? null} : null,
      review: x.meta.postReview ? {status: x.meta.postReview.status, high: x.meta.postReview.high, medium: x.meta.postReview.medium, costUsd: x.meta.postReview.costUsd, confirmed: confirm[x.name] ?? null} : null,
      trialCostUsd: costUsd, ...row, childWritesNotInDiff: childWritesNotInDiff(row, x.meta)}, x.dir);
  };
  const first = items.map((x) => once(x, null));
  const rWalls = first.filter((r) => r.condition === sd.conditions.r && r.task === sd.tasks.g1 && r.valid).map((r) => r.metrics?.wallMs).filter((w) => typeof w === 'number');
  const rTimeMax = rWalls.length ? Math.max(...rWalls) : null;
  const rows = items.map((x) => once(x, rTimeMax));
  return {rows, rTimeMax, decision: decide(rows, sd)};
}

// The tools-fixed block of the config's decision-criteria.md ("<sha256> <path from the repository root>" lines): the
// files whose sha256 differs or that are missing. A config without the block gives null (nothing pinned).
export function toolsFixedProblems(root = configDir()) {
  const f = path.join(root, 'decision-criteria.md');
  const text = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  const m = /```text\ntools-fixed\n([\s\S]*?)```/.exec(text);
  if (!m) return null;
  const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
  const lines = m[1].split('\n').map((l) => l.trim()).filter(Boolean);
  const p = [];
  for (const l of lines) {
    const [digest, rel] = l.split(/\s+/);
    if (!/^[0-9a-f]{64}$/.test(digest ?? '') || !rel) { p.push(`unreadable line: ${l}`); continue; }
    const abs = path.join(repo, rel);
    if (!fs.existsSync(abs)) p.push(`missing: ${rel}`);
    else if (sha(fs.readFileSync(abs)) !== digest) p.push(`differs: ${rel}`);
  }
  if (!lines.length) p.push('the tools-fixed block is empty');
  return p;
}

function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const [cmd, runsRoot] = args;
  if (cmd === 'check') {
    const r = spawnSync('docker', ['image', 'inspect', IMAGE.split('@')[0], '--format', '{{json .RepoDigests}}'], {encoding: 'utf8'});
    const ok = r.status === 0 && r.stdout.includes(IMAGE.split('@')[1]);
    console.log(JSON.stringify({image: IMAGE, present: ok}));
    process.exit(ok ? 0 : 1);
  }
  if (!runsRoot) { console.error('usage: node strategy-run.mjs <oracle|score|check> <runs-root> [--out <dir>] [--confirm <file>] --config <dir>'); process.exit(2); }
  const spec = loadSpec();
  // The pinned tools of decision-criteria.md (refused when they differ; --allow-unfixed only for a dry run).
  const tf = toolsFixedProblems();
  if (tf && tf.length && !args.includes('--allow-unfixed')) { console.error(`refused: ${tf.join('; ')}`); process.exit(3); }
  if (cmd === 'oracle') {
    for (const name of trialDirs(runsRoot)) {
      const dir = path.join(runsRoot, name), out = path.join(dir, 'oracle.json');
      const k = spec.cases.find((c) => c.id === TRIAL_RE.exec(name)[2]);
      if (!k?.oracle || fs.existsSync(out)) continue;
      const r = runOracle(dir, k);
      fs.writeFileSync(out, JSON.stringify(r, null, 1) + '\n');
      console.log(JSON.stringify({trial: name, pass: r.pass, tree: r.tree.kind, integration: r.integration}));
    }
    return;
  }
  if (cmd === 'score') {
    const outDir = opt('--out');
    if (!outDir) { console.error('score needs --out <dir>'); process.exit(2); }
    const confirm = opt('--confirm') ? JSON.parse(fs.readFileSync(opt('--confirm'), 'utf8')) : {};
    const {rows, rTimeMax, decision} = scoreRuns(runsRoot, {spec, confirm});
    fs.mkdirSync(outDir, {recursive: true});
    fs.writeFileSync(path.join(outDir, 'strategy-runs.json'), JSON.stringify(rows, null, 1) + '\n');
    fs.writeFileSync(path.join(outDir, 'strategy-judge.json'), JSON.stringify({rTimeMax, decision}, null, 1) + '\n');
    console.log(JSON.stringify({trials: rows.length, overall: decision.overall}));
    return;
  }
  console.error(`unknown command ${cmd}`); process.exit(2);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
