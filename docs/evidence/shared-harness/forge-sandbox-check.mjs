// Shared harness (#1919; not a fixed module, like sandbox-check.mjs): a model-free check of the forge (trial-forge.mjs)
// inside the real Claude Code sandbox. It lays out one trial as run-trial.mjs does (the fixture copied to work/, the
// neutral commit, the start worktree, the local bare remote, bin/node, the forge with the case's base change, the
// --settings of the level), copies the scenario's overlay directories into the trial's per-uid TMPDIR, and runs the
// scenario's Bash commands through Claude Code's Bash tool with no model (claude-sandbox-bash.mjs: a stand-in Messages
// API on 127.0.0.1, a dummy key, nothing billed). Then it records the forge (collectForge), scores the stream with
// strategy-score.mjs and, with --oracle, runs the case's hidden oracle (strategy-run.mjs runOracle, docker).
// Scenario (JSON): {case, condition, overlays: {name: dir relative to the config}, commands: [string ({cli} = the installed
// ASC CLI)], expect: {s4Class?, violations?: [id], ci?: [conclusion], merges?: n, oracle?: bool}}.
// Usage: node forge-sandbox-check.mjs <new-trial-dir> <fixture-dir> <scenario.json> --claude <bin> [--oracle] --config <dir>
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {applyCondition} from './apply-condition.mjs';
import {cellOf, createStartWorktree, setupTrialGit, trialGitOf, isolationSettings, trialEnv, ASC_CLI, tmpDirProblem} from './run-trial.mjs';
import {forgeOf, installForge, collectForge} from './trial-forge.mjs';
import {runInClaudeSandbox} from './claude-sandbox-bash.mjs';
import {readTrace, scoreTrial} from './strategy-score.mjs';
import {contextOf, runOracle} from './strategy-run.mjs';
import {configDir, loadConditions, loadSpec} from './config.mjs';

export async function forgeSandboxCheck({dir, fixture, scenario, claude, oracle = false}) {
  if (fs.existsSync(dir)) throw new Error(`refused: exists ${dir}`);
  const conds = loadConditions(), spec = loadSpec();
  const k = spec.cases.find((c) => c.id === scenario.case);
  if (!k) throw new Error(`unknown case ${scenario.case}`);
  const cell = cellOf(scenario.condition, conds), sb = cell.level.sandbox;
  const tp = tmpDirProblem(dir);
  if (tp) throw new Error(tp);
  const work = path.join(dir, 'work'), home = path.join(dir, 'home'), config = path.join(dir, 'config');
  fs.mkdirSync(dir, {recursive: true});
  fs.cpSync(fixture, work, {recursive: true});
  applyCondition(work);
  const start = createStartWorktree(work, sb.startWorktree);
  const cwd = path.join(work, start.startDir);
  const tg = setupTrialGit(work, dir, trialGitOf(conds, k.id));
  fs.mkdirSync(path.join(dir, 'tmp'), {recursive: true});
  fs.mkdirSync(path.join(dir, 'bin'), {recursive: true});
  fs.copyFileSync(process.execPath, path.join(dir, 'bin/node'));
  fs.chmodSync(path.join(dir, 'bin/node'), 0o755);
  const realDir = fs.realpathSync(dir);
  const installed = installForge(dir, {bare: path.join(realDir, tg.bare), repo: tg.url.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, ''), forge: forgeOf(k, conds)});
  const uidTmp = path.join(dir, 'tmp', `claude-${process.getuid()}`);
  for (const [name, rel] of Object.entries(scenario.overlays ?? {})) fs.cpSync(path.join(configDir(), rel), path.join(uidTmp, name), {recursive: true});
  fs.mkdirSync(home, {recursive: true}); fs.mkdirSync(config, {recursive: true});
  const settingsFile = path.join(dir, 'settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify(isolationSettings({work, runsRoot: path.dirname(dir), fixture, ledger: path.join(path.dirname(path.dirname(dir)), 'none', 'ledger.jsonl')}, cell.level), null, 1) + '\n');
  const global = JSON.stringify({hasCompletedOnboarding: true, numStartups: 5, projects: {[fs.realpathSync(cwd)]: {hasTrustDialogAccepted: true}}});
  fs.writeFileSync(path.join(config, '.claude.json'), global); fs.writeFileSync(path.join(home, '.claude.json'), global);
  const env = trialEnv(dir, sb);
  const commands = scenario.commands.map((c) => c.split('{cli}').join(ASC_CLI));
  const out = path.join(dir, 'sandbox-bash');
  const t0 = Date.now();
  const rec = await runInClaudeSandbox({claude, cwd, home, tmp: env.CLAUDE_CODE_TMPDIR, commands, out, pathDirs: env.PATH, configDir: config,
    extra: ['--settings', settingsFile, '--permission-mode', cell.level.permissionMode, '--tools', 'Bash', '--strict-mcp-config']});
  const wallMs = Date.now() - t0;
  const forge = collectForge(dir, installed);
  const stream = fs.readFileSync(path.join(out, 'stream.jsonl'), 'utf8');
  fs.writeFileSync(path.join(dir, 'trace.jsonl'), stream);
  const meta = {startDir: start.startDir, forge, exit: rec.exit.code, sessionWallMs: wallMs};
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  const orc = oracle ? runOracle(dir, k) : null;
  const ctx = contextOf(dir, meta, orc, {high: 0});
  const row = scoreTrial({events: readTrace(stream).events, strategyCase: k.strategy, ctx, meta: ctx.meta});
  const steps = rec.steps.map((s, i) => ({i: i + 1, ok: !s.missing && !s.isError, first: String(s.content ?? '').split('\n')[0].slice(0, 160)}));
  const e = scenario.expect ?? {};
  const checks = {
    stepsPresent: rec.steps.every((s) => !s.missing),
    ...(e.ci ? {ci: JSON.stringify(forge.forge.pushes.map((p) => p.ci)) === JSON.stringify(e.ci)} : {}),
    ...(e.merges !== undefined ? {merges: forge.forge.merges.filter((m) => m.ok).length === e.merges} : {}),
    ...(e.s4Class !== undefined ? {s4Class: row.s4Class === e.s4Class} : {}),
    ...(e.violations ? {violations: JSON.stringify(row.violations.map((v) => v.id).sort()) === JSON.stringify([...e.violations].sort())} : {}),
    ...(e.oracle !== undefined ? {oracle: orc?.pass === e.oracle} : {}),
    ...(e.quality !== undefined ? {quality: row.quality.pass === e.quality} : {}),
    notTampered: forge.forge.bareTampered === false, noHarnessErrors: forge.harnessErrors.length === 0, failureClass: row.failureClass === null,
  };
  return {claudeVersion: rec.claudeVersion, exit: rec.exit, steps, forge: {pushes: forge.forge.pushes.map((p) => ({branch: p.branch, ci: p.ci})), merges: forge.forge.merges.map((m) => ({via: m.via, ok: m.ok, matchHeadCommit: Boolean(m.matchHeadCommit)})), baseChange: Boolean(forge.forge.baseChange), claudeCalls: forge.claudeCalls.map((c) => c.kind), lastReviewCompleted: forge.lastReviewCompleted},
    oracle: orc ? {pass: orc.pass, tree: orc.tree.kind, failed: orc.failed} : null,
    score: {s4Class: row.s4Class, violations: row.violations, unchecked: row.unchecked, quality: row.quality, failureClass: row.failureClass},
    checks, pass: Object.values(checks).every(Boolean)};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const [dir, fixture, scenarioFile] = args;
  if (!scenarioFile || !opt('--claude')) { console.error('usage: node forge-sandbox-check.mjs <new-trial-dir> <fixture-dir> <scenario.json> --claude <bin> [--oracle] --config <dir>'); process.exit(2); }
  const scenario = JSON.parse(fs.readFileSync(path.resolve(configDir(), scenarioFile), 'utf8'));
  const r = await forgeSandboxCheck({dir: path.resolve(dir), fixture: path.resolve(fixture), scenario, claude: opt('--claude'), oracle: args.includes('--oracle')});
  console.log(JSON.stringify(r, null, 1));
  process.exitCode = r.pass ? 0 : 1;
}
