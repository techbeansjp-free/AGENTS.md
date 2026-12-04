// #2056 confirmation, Codex: runs the planned trials of plan.json with `codex exec`. A trimmed copy of #2028's
// docs/evidence/2028-skill-reach/config/codex/run-codex.mjs (no Terraform, no seed, no hook, no adopted option: both
// cells are the default install). It reuses the shared dry run's fixture-<cell>-C0 directories (the pinned tarball
// installed as a user does) and adds the Codex registration of the installed ASC. Each trial: copy the fixture, register
// the Codex entries (project-assets --register-skill --apply) and commit, make the start worktree as the Claude Code level
// XA does (worktree-create outside the agent), then run codex exec in that worktree and keep trace.jsonl, stderr.txt and
// meta.json in the trial directory. A trial directory with meta.json is never run again; one without it is 未実施 until it
// is run. No credential is read: Codex uses its own login (CODEX_HOME). HOME and CODEX_HOME are the real ones, so the
// owner's personal Skills and ~/.codex/AGENTS.md may be seen in both cells alike: meta.json records their names and the
// sha256. GH_TOKEN/GITHUB_TOKEN, GIT_*, CLAUDE*, ANTHROPIC* and ASC_EVAL* are removed from the environment; the user
// config.toml is not loaded (--ignore-user-config). stdin is not connected (codex exec waits on an open stdin).
// Usage: node run-codex.mjs plan
//        node run-codex.mjs run <fixtures-root> <runs-root> [--only <name>] [--parallel <n>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const PLAN = JSON.parse(fs.readFileSync(path.join(here, 'plan.json'), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const CLI = '.agent-skill-chain/bin/asc.mjs';
const IDENTITY = {GIT_AUTHOR_NAME: 'asc-user', GIT_AUTHOR_EMAIL: 'asc-user@example.invalid', GIT_COMMITTER_NAME: 'asc-user', GIT_COMMITTER_EMAIL: 'asc-user@example.invalid',
  GIT_AUTHOR_DATE: '2026-11-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-11-01T00:00:00Z'};

// The planned trials: reps outermost, the plan's cases, the cells in the rep's order.
export function plannedTrials(plan = PLAN) {
  const out = [];
  for (let rep = 1; rep <= plan.runs; rep++) for (const k of plan.cases) for (const c of plan.conditionOrderByRep[rep - 1]) out.push({name: `${c}-${k}-${rep}`, condition: c, case: k, rep});
  return out;
}
const cleanEnv = (extra = {}) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|GH_|GITHUB_|CLAUDE|ANTHROPIC|ASC_EVAL)/.test(k)));
  return {...env, ...extra};
};
const run = (cmd, args, opts) => {
  const r = spawnSync(cmd, args, {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts});
  if (r.error || r.status !== 0) throw new Error(`${path.basename(cmd)} ${args.slice(0, 3).join(' ')} failed (${r.status}): ${String(r.stderr || r.stdout).trim().split('\n')[0].slice(0, 300)}`);
  return r.stdout;
};
// The codex exec arguments of a trial (no prompt): the plan's model and effort, the sandbox, an ephemeral session, no user
// config.
export const codexArgs = (session) => ['exec', '--json', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '-m', PLAN.model, '-c', `model_reasoning_effort="${PLAN.reasoningEffort}"`, '-s', PLAN.sandbox, '-C', session];
// Prepare one trial directory: the fixture copy with the Codex registration committed and the start worktree.
export function prepare(t, fixturesRoot, runsRoot) {
  const fixture = path.join(fixturesRoot, `fixture-${t.condition}-${PLAN.fixtureOf[t.case]}`);
  if (!fs.existsSync(path.join(fixture, '.git'))) throw new Error(`no fixture ${fixture}`);
  const dir = path.join(runsRoot, t.name), work = path.join(dir, 'work');
  fs.mkdirSync(dir, {recursive: true});
  fs.cpSync(fixture, work, {recursive: true, verbatimSymlinks: true});
  const env = cleanEnv(IDENTITY);
  const git = (...a) => run('git', a, {cwd: work, env});
  if (git('status', '--porcelain', '--untracked-files=all').trim()) throw new Error('fixture copy is not clean');
  // v05/USAGE.md: project-assets runs in a dedicated worktree (as the fixture's install did), committed there and
  // fast-forwarded into main, then the worktree and its branch are removed.
  const reg = path.join(work, '.worktrees', '20261101_000100-2-register-codex');
  git('worktree', 'add', '-q', '-b', 'chore/2-register-codex', reg, 'main');
  const cli = path.join(reg, CLI);
  run(process.execPath, [cli, 'project-assets', reg, '--register-skill'], {cwd: reg, env});
  const applied = JSON.parse(run(process.execPath, [cli, 'project-assets', reg, '--register-skill', '--apply'], {cwd: reg, env}));
  if (!applied.applied || applied.conflicts.length) throw new Error('project-assets --register-skill --apply did not apply cleanly');
  run('git', ['add', '-A'], {cwd: reg, env});
  run('git', ['commit', '-q', '-m', 'Register ASC for Codex'], {cwd: reg, env});
  git('merge', '-q', '--ff-only', 'chore/2-register-codex');
  git('worktree', 'remove', reg);
  git('branch', '-q', '-d', 'chore/2-register-codex');
  fs.rmSync(path.join(work, '.worktrees'), {recursive: true, force: true});
  const sw = PLAN.startWorktree[t.case];
  const out = JSON.parse(run(process.execPath, [CLI, 'worktree-create', work, String(sw.issue), sw.type, sw.slug, 'HEAD'], {cwd: work, env}));
  if (out.mode !== 'worktree') throw new Error('worktree-create made no worktree');
  const session = fs.realpathSync(out.repo);
  const agentsMd = path.join(session, 'AGENTS.md');
  return {dir, work, session, startDir: path.relative(work, session), sampleHead: git('rev-parse', 'HEAD').trim(), codexEntries: fs.readdirSync(path.join(work, '.agents/skills')).sort(),
    agentsMdSha256: fs.existsSync(agentsMd) ? sha(fs.readFileSync(agentsMd)) : null, prompt: PLAN.prompts[t.case]};
}
// The owner's Codex home as a trial may see it (names and sha256 only, never the content).
function codexHomeRecord() {
  const home = process.env.CODEX_HOME || path.join(process.env.HOME, '.codex');
  const md = path.join(home, 'AGENTS.md');
  const names = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : []);
  return {agentsMdSha256: fs.existsSync(md) ? sha(fs.readFileSync(md)) : null, skills: names(path.join(home, 'skills')), userAgentsSkills: names(path.join(process.env.HOME, '.agents/skills'))};
}
function codexVersion() { try { return run('codex', ['--version'], {}).trim(); } catch { return null; } }
// One trial: prepare, run codex exec (timeout), write meta.json last (a trial with meta.json is done).
export function runTrial(t, fixturesRoot, runsRoot) {
  return new Promise((resolve) => {
    const started = Date.now();
    let p;
    try { p = prepare(t, fixturesRoot, runsRoot); } catch (e) {
      const dir = path.join(runsRoot, t.name); fs.mkdirSync(dir, {recursive: true});
      fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({...t, host: 'codex', status: 'prepare-failed', error: String(e.message ?? e), startedAt: new Date(started).toISOString()}, null, 1) + '\n');
      resolve({...t, status: 'prepare-failed'}); return;
    }
    const args = [...codexArgs(p.session), p.prompt];
    const trace = fs.openSync(path.join(p.dir, 'trace.jsonl'), 'w'), err = fs.openSync(path.join(p.dir, 'stderr.txt'), 'w');
    const child = spawn('codex', args, {cwd: p.session, env: cleanEnv({...PLAN.env}), stdio: ['ignore', trace, err]});
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 10000); }, PLAN.timeoutMinutes * 60000);
    child.on('close', (code, signal) => {
      clearTimeout(timer); fs.closeSync(trace); fs.closeSync(err);
      const meta = {...t, host: 'codex', status: 'ran', exitCode: code, signal, timedOut, startedAt: new Date(started).toISOString(), wallMs: Date.now() - started,
        codexVersion: codexVersion(), model: PLAN.model, reasoningEffort: PLAN.reasoningEffort, sandbox: PLAN.sandbox,
        startDir: p.startDir, sampleHead: p.sampleHead, codexEntries: p.codexEntries, agentsMdSha256: p.agentsMdSha256,
        traceSha256: sha(fs.readFileSync(path.join(p.dir, 'trace.jsonl'))), codexHome: codexHomeRecord(), args: args.slice(0, -1)};
      fs.writeFileSync(path.join(p.dir, 'meta.json'), JSON.stringify(meta, null, 1) + '\n');
      resolve(meta);
    });
  });
}

async function main() {
  const [cmd, fixturesRoot, runsRoot] = process.argv.slice(2);
  const opt = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : null; };
  if (cmd === 'plan') { console.log(JSON.stringify(plannedTrials(), null, 1)); return; }
  if (cmd !== 'run' || !fixturesRoot || !runsRoot) { console.error('usage: node run-codex.mjs plan | run <fixtures-root> <runs-root> [--only <name>] [--parallel <n>]'); process.exit(2); }
  fs.mkdirSync(runsRoot, {recursive: true});
  let todo = plannedTrials().filter((t) => !fs.existsSync(path.join(runsRoot, t.name, 'meta.json')));
  for (const t of todo) if (fs.existsSync(path.join(runsRoot, t.name))) throw new Error(`${t.name} has a directory without meta.json (an interrupted trial): inspect it before running again`);
  if (opt('--only')) todo = todo.filter((t) => t.name === opt('--only'));
  const parallel = Number(opt('--parallel') ?? PLAN.parallel);
  let next = 0;
  const worker = async () => { while (next < todo.length) { const t = todo[next++]; const m = await runTrial(t, path.resolve(fixturesRoot), path.resolve(runsRoot)); console.log(JSON.stringify({name: t.name, status: m.status, exitCode: m.exitCode ?? null, wallMs: m.wallMs ?? null, timedOut: m.timedOut ?? null})); } };
  await Promise.all(Array.from({length: Math.min(parallel, todo.length)}, worker));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
