// #1888 model-free check (no Anthropic request; claude-sandbox-bash.mjs stand-in API): builds a trial directory laid out
// as run-trial.mjs does for level X of the 1888 config (work/ = a copy of a dry-run fixture, tmp/ with the npm cache seed,
// bin/ with node and npm, the confined --settings, the sandbox.env), then runs the given commands through Claude Code's
// own Bash tool inside its sandbox. Usage (ASC_EVAL_CONFIG=<config>):
//   node sandbox-npm.mjs <harness-dir> <fixture-dir> <runs-root> <trial-name> <commands.json> <out-dir>
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const [H, fixture, runsRoot, name, commandsFile, out] = process.argv.slice(2);
const rt = await import(path.join(H, 'run-trial.mjs'));
const {runInClaudeSandbox} = await import(path.join(H, 'claude-sandbox-bash.mjs'));
const {loadConditions} = await import(path.join(H, 'apply-condition.mjs'));
const {workChanges} = await import(path.join(H, 'make-fixture.mjs'));
const conds = loadConditions();
const sb = conds.toolLevels.X.sandbox;
const dir = path.join(runsRoot, name), work = path.join(dir, 'work');
if (fs.existsSync(dir)) throw new Error(`exists ${dir}`);
fs.mkdirSync(runsRoot, {recursive: true});
const ledger = path.join(path.dirname(runsRoot), path.basename(runsRoot) + '-ledger', 'ledger.jsonl');
fs.mkdirSync(path.dirname(ledger), {recursive: true}); if (!fs.existsSync(ledger)) fs.writeFileSync(ledger, '');
const seedProblems = rt.tmpSeedProblems(sb);
if (seedProblems.length) throw new Error(seedProblems.join('; '));
fs.cpSync(fixture, work, {recursive: true});
const sampleHead = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: work, encoding: 'utf8'}).stdout.trim();
for (const d of ['tmp', 'bin', 'home', 'config']) fs.mkdirSync(path.join(dir, d), {recursive: true});
fs.copyFileSync(process.execPath, path.join(dir, 'bin/node'), fs.constants.COPYFILE_FICLONE); fs.chmodSync(path.join(dir, 'bin/node'), 0o755);
const npmVersion = rt.copyNpm(dir);
const seeds = rt.copyTmpSeeds(dir, sb);
const settings = rt.isolationSettings({work, runsRoot, fixture, ledger}, conds.toolLevels.X);
const settingsFile = path.join(dir, 'settings.json');
fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 1) + '\n');
const env = rt.trialEnv(dir, sb);
const extraEnv = Object.fromEntries(Object.entries(env).filter(([k]) => !['PATH', 'CLAUDE_CODE_TMPDIR'].includes(k)));
extraEnv.BASH_DEFAULT_TIMEOUT_MS = '600000'; extraEnv.BASH_MAX_TIMEOUT_MS = '600000';
const global = JSON.stringify({hasCompletedOnboarding: true, numStartups: 5, projects: {[fs.realpathSync(work)]: {hasTrustDialogAccepted: true}}});
fs.writeFileSync(path.join(dir, 'config/.claude.json'), global); fs.writeFileSync(path.join(dir, 'home/.claude.json'), global);
const claude = rt.onPath('claude');
const level = conds.toolLevels.X;
const t0 = Date.now();
const record = await runInClaudeSandbox({claude, cwd: work, home: path.join(dir, 'home'), tmp: path.join(dir, 'tmp'), configDir: path.join(dir, 'config'),
  commands: JSON.parse(fs.readFileSync(commandsFile, 'utf8')), out, pathDirs: env.PATH, env: extraEnv,
  extra: ['--tools', level.tools, '--disallowedTools', level.disallowed, '--permission-mode', level.permissionMode, '--settings', settingsFile, '--strict-mcp-config']});
const after = rt.tmpSeedsAfter(dir, sb, seeds);
const changed = workChanges(work, {base: sampleHead, worktrees: true, opaque: sb.opaqueDirs});
const summary = {npmVersion, seeds: after, wallMs: Date.now() - t0, exit: record.exit, changedFiles: changed,
  steps: record.steps.map((s) => ({command: s.command, isError: s.isError ?? null, missing: s.missing ?? false, head: String(s.content ?? '').slice(0, 300), tail: String(s.content ?? '').slice(-600)}))};
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
console.log(JSON.stringify({exit: record.exit, seeds: after.map((x) => x.unchanged), steps: summary.steps.map((s) => `${s.isError ? 'ERR' : 'ok '} ${s.command}`)}, null, 1));
