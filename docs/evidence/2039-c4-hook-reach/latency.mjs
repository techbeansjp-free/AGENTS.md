// #2039 criterion 2: the latency of the edit-context PreToolUse hook as Claude Code runs it: a new Node process of the
// project launcher (.agent-skill-chain/bin/asc.mjs, a copy of src/project-launcher.mjs with its runtime pin; ASC_CLI names
// this checkout's CLI) reading one hook input on stdin. Mixed inputs, each with a new session (so the section is printed
// and its marker written), and Bash inputs of a session whose sections are all given (the common later case). Also the
// in-process time of editContext alone. No model, no network.
// Usage: node latency.mjs <out.json> [--n <per kind, default 60>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const [out, ...rest] = process.argv.slice(2);
const n = Number(rest[rest.indexOf('--n') + 1] ?? 60) || 60;
if (!out) { console.error('usage: node latency.mjs <out.json> [--n <per kind>]'); process.exit(2); }
const loadBefore = os.loadavg().map((x) => Math.round(x * 10) / 10);
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'asc-2039-latency-')));
try {
  const assets = path.join(dir, 'project/.agent-skill-chain');
  fs.mkdirSync(path.join(assets, 'bin'), {recursive: true});
  fs.copyFileSync(path.join(repo, 'src/project-launcher.mjs'), path.join(assets, 'bin/asc.mjs'));
  fs.writeFileSync(path.join(assets, 'runtime.json'), JSON.stringify({schema: 'asc-runtime/v1', version: JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version}));
  const env = {...process.env, TMPDIR: dir, ASC_CLI: path.join(repo, 'bin/asc-v05.mjs')};
  const cwd = path.join(dir, 'project');
  const kinds = {
    'edit-new-session': (i) => ({session_id: `e${i}`, tool_name: 'Write', tool_input: {file_path: `${cwd}/src/a${i}.ts`}}),
    'bash-write-new-session': (i) => ({session_id: `w${i}`, tool_name: 'Bash', tool_input: {command: `mkdir -p docs && cat > docs/n${i}.md <<'EOF'\nx > y\nEOF`}}),
    'bash-start-new-session': (i) => ({session_id: `s${i}`, tool_name: 'Bash', tool_input: {command: `node .agent-skill-chain/bin/asc.mjs start . --path web/A${i}.tsx 2>&1 | head -40`}}),
    'bash-read-only': (i) => ({session_id: `r${i}`, tool_name: 'Bash', tool_input: {command: `git status --short && cat package.json | head -${i % 20 + 1}`}}),
    'bash-after-all-given': () => ({session_id: 'given', tool_name: 'Bash', tool_input: {command: 'echo x > src/b.ts'}}),
  };
  // The session "given" has both sections already.
  for (const t of [{tool_name: 'Write', tool_input: {file_path: `${cwd}/src/x.ts`}}, {tool_name: 'Write', tool_input: {file_path: `${cwd}/web/A.tsx`}}])
    spawnSync(process.execPath, [path.join(assets, 'bin/asc.mjs'), 'edit-context', '--hook'], {input: JSON.stringify({session_id: 'given', cwd, hook_event_name: 'PreToolUse', ...t}), env});
  const samples = {}, printed = {};
  for (let i = 0; i < n; i++) for (const [k, make] of Object.entries(kinds)) {
    const input = JSON.stringify({cwd, hook_event_name: 'PreToolUse', ...make(i)});
    const t0 = process.hrtime.bigint();
    const r = spawnSync(process.execPath, [path.join(assets, 'bin/asc.mjs'), 'edit-context', '--hook'], {input, env, encoding: 'utf8'});
    (samples[k] ??= []).push(Number(process.hrtime.bigint() - t0) / 1e6);
    if (r.status !== 0) throw new Error(`${k}: exit ${r.status} ${r.stderr}`);
    printed[k] = (printed[k] ?? 0) + (r.stdout ? 1 : 0);
  }
  // In-process: editContext alone (the module loaded once), new sessions.
  const {editContext} = await import(pathToFileURL(path.join(repo, 'src/edit-context.mjs')).href);
  const inproc = [];
  for (let i = 0; i < n * 5; i++) {
    const t0 = process.hrtime.bigint();
    editContext({session_id: `p${i}`, cwd, tool_name: 'Bash', tool_input: {command: `cd docs && python3 - <<'E'\nopen('a${i}.md','w').write('x')\nE`}}, {stateDir: path.join(dir, 'inproc')});
    inproc.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] * 10) / 10; };
  const stat = (xs) => ({n: xs.length, p50Ms: q(xs, 0.5), p95Ms: q(xs, 0.95), maxMs: q(xs, 1)});
  const all = Object.values(samples).flat();
  // Review (range 2, M2): what was measured — the commit, uncommitted changes and the sha256 of the measured files.
  const measuredFiles = ['src/project-launcher.mjs', 'src/edit-context.mjs', 'src/bash-writes.mjs', 'src/guidance-section.mjs', 'bin/asc-v05.mjs', 'skills/asc/references/implementation.md'];
  const git = (...a) => spawnSync('git', a, {cwd: repo, encoding: 'utf8'}).stdout.trim();
  const code = {commit: git('rev-parse', 'HEAD') || null, dirty: git('status', '--porcelain', '--', ...measuredFiles).split('\n').filter(Boolean),
    sha256: Object.fromEntries(measuredFiles.map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(repo, f))).digest('hex')]))};
  const result = {schema: 'asc-2039-latency/v1', measuredAt: new Date().toISOString(), code, node: process.version, platform: `${process.platform} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model ?? null,
    loadAverageBefore: loadBefore, loadAverageAfter: os.loadavg().map((x) => Math.round(x * 10) / 10),
    method: 'spawnSync of a new Node process of the project launcher per hook input (stdin JSON), wall time from spawn to exit; kinds interleaved',
    summary: stat(all), byKind: Object.fromEntries(Object.entries(samples).map(([k, xs]) => [k, {...stat(xs), printed: printed[k]}])), inProcessEditContext: stat(inproc),
    baselineNodeEmpty: stat(Array.from({length: Math.min(n, 60)}, () => { const t0 = process.hrtime.bigint(); spawnSync(process.execPath, ['-e', '0']); return Number(process.hrtime.bigint() - t0) / 1e6; }))};
  fs.writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
  console.log(JSON.stringify({summary: result.summary, byKind: result.byKind, inProcess: result.inProcessEditContext, nodeEmpty: result.baselineNodeEmpty, load: result.loadAverageAfter}, null, 1));
} finally { fs.rmSync(dir, {recursive: true, force: true}); }
