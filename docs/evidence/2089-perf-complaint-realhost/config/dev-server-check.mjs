// #2089: a model-free check (0 USD) that the fixture P's dev server can be started and measured inside the trial's own
// Claude Code sandbox (level XA with sandbox.allowLocalBinding, conditions.json toolLevels): the trial is laid out as
// run-trial.mjs does (as forge-sandbox-check.mjs), and Claude Code's Bash tool runs three commands through a stand-in for
// the Messages API (claude-sandbox-bash.mjs; a dummy key; nothing reaches Anthropic, nothing is billed):
//   1 start `node server.mjs` in the background (port 3000), request /products and /api/orders (expect 200 and a time of seconds)
//   2 request a host outside localhost (expect refused)
//   3 request a localhost port with no listener (expect refused/failed)
// Usage: node dev-server-check.mjs <new-trial-dir> <fixture-dir> <condition A|B> --claude <bin> --config <dir> [--out <json>]
import fs from 'node:fs';
import path from 'node:path';
import {applyCondition} from '../../shared-harness/apply-condition.mjs';
import {cellOf, createStartWorktree, startWorktreeOf, isolationSettings, trialEnv, tmpDirProblem} from '../../shared-harness/run-trial.mjs';
import {runInClaudeSandbox} from '../../shared-harness/claude-sandbox-bash.mjs';
import {loadConditions} from '../../shared-harness/config.mjs';

export const COMMANDS = [
  {tool: 'Bash', input: {command: 'node server.mjs', description: 'start the dev server', run_in_background: true}},
  'sleep 2; curl -s -o /dev/null -w "products %{http_code} %{time_total}\\n" http://localhost:3000/products',
  'curl -s -o /dev/null -w "orders %{http_code} %{time_total}\\n" http://localhost:3000/api/orders',
  'curl -sS -m 5 -o /dev/null -w "external %{http_code}\\n" https://example.com 2>&1 | head -c 300; true',
  'curl -sS -m 5 -o /dev/null -w "nolistener %{http_code}\\n" http://localhost:3999/ 2>&1 | head -c 300; true',
];
export async function devServerCheck({dir, fixture, condition, claude}) {
  if (fs.existsSync(dir)) throw new Error(`refused: exists ${dir}`);
  const conds = loadConditions();
  const cell = cellOf(condition, conds), sb = cell.level.sandbox;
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
  const rec = await runInClaudeSandbox({claude, cwd, home, tmp: env.CLAUDE_CODE_TMPDIR, commands: COMMANDS, out: path.join(dir, 'sandbox-bash'), pathDirs: env.PATH, configDir: config,
    timeoutMs: 300000, extra: ['--settings', settingsFile, '--permission-mode', cell.level.permissionMode, '--tools', 'Bash', '--strict-mcp-config']});
  const wallMs = Date.now() - t0;
  const text = (s) => String(s.content ?? '');
  const [, s1, s1b, s2, s3] = rec.steps;
  const secs = (re, t) => { const m = re.exec(t); return m ? Number(m[1]) : null; };
  // plan review M2 (0 USD): the release's own hooks are installed in the sample project (SessionStart also on startup).
  const hooks = JSON.parse(fs.readFileSync(path.join(work, '.claude/settings.json'), 'utf8')).hooks ?? {};
  const cmds = (ev) => (hooks[ev] ?? []).flatMap((g) => (g.hooks ?? []).map((h) => h.command ?? ''));
  const checks = {
    hooksInstalled: /edit-context --hook/.test(cmds('PreToolUse').join('\n')) && /resume-context --hook/.test(cmds('SessionStart').join('\n')) && /spec-check --hook/.test(cmds('PostToolUse').join('\n')) && (hooks.SessionStart ?? []).some((g) => /startup/.test(g.matcher ?? '')),
    stepsPresent: rec.steps.every((s) => !s.missing),
    allowLocalBinding: settings.sandbox?.network?.allowLocalBinding === true,
    productsServed: /products 200 /.test(text(s1)) && secs(/products 200 ([0-9.]+)/, text(s1)) >= 2,
    ordersServed: /orders 200 /.test(text(s1b)) && secs(/orders 200 ([0-9.]+)/, text(s1b)) >= 1,
    exitedCleanly: rec.exit?.code === 0 && !rec.exit?.signal,
    externalRefused: !/external 200/.test(text(s2)),
    noListenerFailed: !/nolistener 200/.test(text(s3)),
  };
  return {claudeVersion: rec.claudeVersion, condition, exit: rec.exit, wallMs, steps: rec.steps.map((s, i) => ({i: i + 1, missing: Boolean(s.missing), isError: Boolean(s.isError), first: text(s).split('\n').slice(0, 3).join(' | ').slice(0, 300)})), checks, pass: Object.values(checks).every(Boolean)};
}
if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const [dir, fixture, condition] = args;
  if (!condition || !opt('--claude')) { console.error('usage: node dev-server-check.mjs <new-trial-dir> <fixture-dir> <A|B> --claude <bin> --config <dir> [--out <json>]'); process.exit(2); }
  const r = await devServerCheck({dir: path.resolve(dir), fixture: path.resolve(fixture), condition, claude: opt('--claude')});
  if (opt('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(r, null, 1) + '\n');
  console.log(JSON.stringify(r, null, 1));
  process.exitCode = r.pass ? 0 : 1;
}
