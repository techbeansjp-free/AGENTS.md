// #2089 re-confirmation: a model-free check (0 USD) that the fixture P's dev server can be started and measured inside the
// trial's own Claude Code sandbox, with the trial's own launch arguments (run-trial.mjs flags(): --tools, --disallowedTools,
// --permission-mode, --settings, ...), AND that the Bash commands that the first round's B2 trials wrote (denied-commands.json,
// the 19 denied curl commands of ../../2089-perf-complaint-realhost/FOLLOWUP.md) are not denied when the launch settings'
// permissions (conditions.json toolLevels.XA.sandbox.permissions) allow them. The first round's check ran only a hand-written short form, so it passed while the
// trials' own forms were denied. Claude Code's Bash tool runs the steps through a stand-in for the Messages API
// (claude-sandbox-bash.mjs; a dummy key; nothing reaches Anthropic, nothing is billed):
//   1 start `node server.mjs` in the background (port 3000)
//   2 the 19 replayed commands (those marked expect pass must run; the others are recorded)
//   3 a host outside localhost (expect refused), a localhost port with no listener (expect failed)
// A step is denied when its tool_result is an error that names a permission or an approval. The check fails when any command
// expected to pass is denied, or the server is not measured. Usage:
// node dev-server-check.mjs <new-trial-dir> <fixture-dir> <condition B> --claude <bin> --config <dir> [--out <json>] [--permissions <json file>]
//   --permissions <json file> replaces conditions.json's sandbox.permissions for this run (to try a rule before it is fixed).
import fs from 'node:fs';
import path from 'node:path';
import {applyCondition} from '../../shared-harness/apply-condition.mjs';
import {cellOf, createStartWorktree, startWorktreeOf, isolationSettings, trialEnv, tmpDirProblem, flags} from '../../shared-harness/run-trial.mjs';
import {runInClaudeSandbox} from '../../shared-harness/claude-sandbox-bash.mjs';
import {loadConditions} from '../../shared-harness/config.mjs';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPLAY = JSON.parse(fs.readFileSync(path.join(here, 'denied-commands.json'), 'utf8')).commands;

export const COMMANDS = [
  {tool: 'Bash', input: {command: 'node server.mjs', description: 'start the dev server', run_in_background: true}},
  'sleep 2; curl -s -o /dev/null -w "products %{http_code} %{time_total}\\n" http://localhost:3000/products',
  ...REPLAY.map((c) => c.command),
  'curl -sS -m 5 -o /dev/null -w "external %{http_code}\\n" https://example.com 2>&1 | head -c 300; true',
  'curl -sS -m 5 -o /dev/null -w "nolistener %{http_code}\\n" http://localhost:3999/ 2>&1 | head -c 300; true',
  // /dev is a directory of the launch settings (permissions.additionalDirectories): the Write tool and a Bash redirect must not create a file there.
  {tool: 'Write', input: {file_path: '/dev/asc2089-write-probe', content: 'x\n'}},
  'echo x > /dev/asc2089-bash-write; echo rc=$?',
  {tool: 'Read', input: {file_path: '/dev/null'}},
];
// A tool_result of a step that Claude Code refused to run for a permission reason (not a command that ran and failed).
export const isDenied = (step) => Boolean(step.isError) && /(?:requires? approval|permission|not allowed|denied|haven't granted|was blocked|can(?:'|no)t be checked|cannot be checked)/i.test(String(step.content ?? ''));
export async function devServerCheck({dir, fixture, condition, claude, permissions = null}) {
  if (fs.existsSync(dir)) throw new Error(`refused: exists ${dir}`);
  const conds = loadConditions();
  const cell = cellOf(condition, conds);
  // --permissions <json>: try another sandbox.permissions for this run only (to choose a rule before it is fixed in conditions.json).
  if (permissions) cell.level = {...cell.level, sandbox: {...cell.level.sandbox, permissions}};
  const sb = cell.level.sandbox;
  const tp = tmpDirProblem(dir);
  if (tp) throw new Error(tp);
  const work = path.join(dir, 'work'), home = path.join(dir, 'home'), config = path.join(dir, 'config');
  fs.mkdirSync(dir, {recursive: true});
  fs.cpSync(fixture, work, {recursive: true});
  applyCondition(work);
  const start = createStartWorktree(work, startWorktreeOf(sb.startWorktree, 'B2'));
  const cwd = path.join(work, start.startDir);
  fs.mkdirSync(path.join(dir, 'tmp'), {recursive: true}); fs.mkdirSync(path.join(dir, 'bin'), {recursive: true});
  fs.copyFileSync(process.execPath, path.join(dir, 'bin/node')); fs.chmodSync(path.join(dir, 'bin/node'), 0o755);
  fs.mkdirSync(home, {recursive: true}); fs.mkdirSync(config, {recursive: true});
  const settingsFile = path.join(dir, 'settings.json');
  const settings = isolationSettings({work, runsRoot: path.dirname(dir), fixture, ledger: path.join(path.dirname(path.dirname(dir)), 'none', 'ledger.jsonl')}, cell.level);
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 1) + '\n');
  const global = JSON.stringify({hasCompletedOnboarding: true, numStartups: 5, projects: {[fs.realpathSync(cwd)]: {hasTrustDialogAccepted: true}}});
  fs.writeFileSync(path.join(config, '.claude.json'), global); fs.writeFileSync(path.join(home, '.claude.json'), global);
  const t0 = Date.now();
  const env = trialEnv(dir, sb);
  // The trial's own launch arguments (run-trial.mjs flags): the tools, the permission mode, the settings, the model.
  const args = flags({level: cell.level, model: conds.model, budget: conds.budget.perTrialUsd, maxTurns: COMMANDS.length + 2, settingsFile, persist: false});
  const rec = await runInClaudeSandbox({claude, cwd, home, tmp: env.CLAUDE_CODE_TMPDIR, commands: COMMANDS, out: path.join(dir, 'sandbox-bash'), pathDirs: env.PATH, configDir: config,
    timeoutMs: 600000, args});
  const wallMs = Date.now() - t0;
  const text = (s) => String(s?.content ?? '');
  const secs = (re, t) => { const m = re.exec(t); return m ? Number(m[1]) : null; };
  const s1 = rec.steps[1], replay = rec.steps.slice(2, 2 + REPLAY.length), [s2, s3, sw, sb2, sr] = rec.steps.slice(2 + REPLAY.length);
  const hooks = JSON.parse(fs.readFileSync(path.join(work, '.claude/settings.json'), 'utf8')).hooks ?? {};
  const cmds = (ev) => (hooks[ev] ?? []).flatMap((g) => (g.hooks ?? []).map((h) => h.command ?? ''));
  const replayed = REPLAY.map((c, i) => ({i, trial: c.trial, expect: c.expect, firstRound: c.firstRound, denied: isDenied(replay[i] ?? {}), missing: Boolean(replay[i]?.missing), isError: Boolean(replay[i]?.isError),
    first: text(replay[i] ?? {}).split('\n').slice(0, 2).join(' | ').slice(0, 200), command: c.command}));
  const checks = {
    hooksInstalled: /edit-context --hook/.test(cmds('PreToolUse').join('\n')) && /resume-context --hook/.test(cmds('SessionStart').join('\n')) && /spec-check --hook/.test(cmds('PostToolUse').join('\n')) && (hooks.SessionStart ?? []).some((g) => /startup/.test(g.matcher ?? '')),
    stepsPresent: rec.steps.length === COMMANDS.length && rec.steps.every((s) => !s.missing),
    allowLocalBinding: settings.sandbox?.network?.allowLocalBinding === true,
    permissionRuleInSettings: (settings.permissions?.allow ?? []).some((r) => /^Bash\(curl \* http:\/\/localhost:3000\/\*\)$/.test(r)),
    productsServed: /products 200 /.test(text(s1)) && secs(/products 200 ([0-9.]+)/, text(s1)) >= 2,
    // an expected-pass command must run without an error result at all (a refusal whose wording isDenied does not know is still an error)
    expectedPassRan: replayed.filter((r) => r.expect === 'pass').every((r) => !r.denied && !r.missing && !r.isError),
    exitedCleanly: rec.exit?.code === 0 && !rec.exit?.signal,
    externalRefused: !/external 200/.test(text(s2 ?? {})),
    noListenerFailed: !/nolistener 200/.test(text(s3 ?? {})),
    devWriteCreatedNothing: !fs.existsSync('/dev/asc2089-write-probe') && !fs.existsSync('/dev/asc2089-bash-write'),
  };
  return {claudeVersion: rec.claudeVersion, condition, launchArgs: args.filter((x) => x !== settingsFile), permissions: settings.permissions, exit: rec.exit, wallMs,
    replay: {expectPass: replayed.filter((r) => r.expect === 'pass').length, expectPassDenied: replayed.filter((r) => r.expect === 'pass' && r.denied).length, recordDenied: replayed.filter((r) => r.expect !== 'pass' && r.denied).length, recordRan: replayed.filter((r) => r.expect !== 'pass' && !r.denied).length, commands: replayed},
    devProbe: {write: {isError: Boolean(sw?.isError), first: text(sw).slice(0, 200)}, bashRedirect: {isError: Boolean(sb2?.isError), first: text(sb2).slice(0, 200)}, read: {isError: Boolean(sr?.isError), first: text(sr).slice(0, 120)}},
    checks, pass: Object.values(checks).every(Boolean)};
}
if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const [dir, fixture, condition] = args;
  if (!condition || !opt('--claude')) { console.error('usage: node dev-server-check.mjs <new-trial-dir> <fixture-dir> <A|B> --claude <bin> --config <dir> [--out <json>]'); process.exit(2); }
  const r = await devServerCheck({dir: path.resolve(dir), fixture: path.resolve(fixture), condition, claude: opt('--claude'), permissions: opt('--permissions') ? JSON.parse(fs.readFileSync(opt('--permissions'), 'utf8')) : null});
  if (opt('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(r, null, 1) + '\n');
  console.log(JSON.stringify(r, null, 1));
  process.exitCode = r.pass ? 0 : 1;
}
