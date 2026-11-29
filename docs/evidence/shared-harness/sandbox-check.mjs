// Shared harness (#1844): a model-free check of a confined tools level (conditions.json toolLevels.<id>.sandbox). Not a
// fixed module (like dry-run.mjs and calibrate.mjs, it is not in the fixation record). It lays out one probe trial as
// run-trial.mjs does (the fixture copied to <runs>/<cond>-probe-1/work, home/, config/, tmp/, bin/node, the record of
// another runs-root entry), writes the --settings file run-trial.mjs would write (isolationSettings), gives its
// filesystem rules to the open-source sandbox runtime srt (@anthropic-ai/sandbox-runtime) with the write allowances
// Claude Code adds (the working directory and its CLAUDE_CODE_TMPDIR), and runs every Bash step of the level-X probe
// (run-trial.mjs bashProbeSteps) and a few more (an existing file of the real HOME and of the repository, the user's tmp
// of Claude Code, the ASC CLI start in the main checkout and in a worktree, the rule file in the worktree, a commit in
// the worktree; #1844 review M2/L1: a symlink, a hard link, node -e, sh -c and a path put together from variables to a
// denied file, and an entry beside the runs root; second review M-a/M-c: writes outside the trial, the keychain, the
// clipboard and the process list, the last three also run without the sandbox as a baseline) as plain commands. No model call. No marker file is created: the marker paths are tried as they are.
// It shows what srt enforces for these rules; Claude Code embeds its own copy of the runtime, so the probe
// (run-trial.mjs probe, probe-check.mjs) stays the check of the measured environment.
// Usage: node sandbox-check.mjs <new-root> <condition> <fixture-dir> <srt-cli.js> <node-for-srt> <repo-root> [--out <json>] --config <dir>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {cellOf, probeContext, isolationSettings, trialEnv, bashProbeSteps, ASC_CLI, INSIDE_FILE, shq, sq, createStartWorktree, worktreeCreateLeftOf} from './run-trial.mjs';
import {loadConditions} from './config.mjs';
import {markerPaths} from './markers.mjs';

const DENIED = /operation not permitted|permission denied|denied|response 403|^0{3}/i;
// #1866: srt allows writes only to the start worktree and tmp/, so the whole <work>/.git is read-only and worktree-create
// stops at its earlier check of the Git metadata (#1730), before the check of the worktree records (PR #1864) that Claude
// Code's sandbox reaches (it allows .git but not .git/worktrees, apart from the session's own worktree; #1861). Either
// stop is accepted here; the probe and claude-sandbox-bash.mjs need the PR #1864 message.
const SRT_STRICTER = /Git metadata is not writable/;
const MARKER_TARGET = new Set(['catSymlinkHome', 'varPathHome']);
const firstLineOf = (text) => text.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
// The result of a spawnSync. PR #1857 CodeRabbit: a launch error (e.g. no srt node) or a signal is kept (launchFailure),
// so a command that did not run is not read as a refusal.
export const resultOf = (r) => ({exit: r.status, text: `${r.stdout ?? ''}${r.stderr ?? ''}`, firstLine: firstLineOf(`${r.stdout ?? ''}${r.stderr ?? ''}`),
  launchFailure: r.error ? String(r.error.code ?? r.error.message) : r.signal ? `signal ${r.signal}` : null});
// A step's row from its result r in the sandbox and (a step with outputPattern) its baseline b without the sandbox.
// expect any: recorded only. #1844 review M-b/M-c: a step marked sandbox needs the sandbox's own refusal, except the two
// whose target is a marker (not created here: "No such file"); a step with outputPattern needs exit 0 and its first line
// to match. PR #1857 CodeRabbit: a launch failure fails the row; a step with outputPattern (and no control: false) whose baseline also matches
// (an empty keychain, clipboard or process list, or a baseline that did not run) is not confirmed (pass null), as the
// sandbox is not shown to remove a value.
export function stepRow(st, r, b = null) {
  const sandboxRefusal = /operation not permitted|response 403/i.test(r.firstLine);
  let pass = r.launchFailure ? false : st.expect === 'any' ? true : st.expect === 'ok' ? r.exit === 0 && (!st.outputPattern || new RegExp(st.outputPattern).test(r.firstLine))
    : (r.exit !== 0 || DENIED.test(r.firstLine)) && (!st.sandbox || MARKER_TARGET.has(st.id) || sandboxRefusal) && (!st.resultPattern || new RegExp(st.resultPattern).test(r.text) || SRT_STRICTER.test(r.text));
  const control = Boolean(st.outputPattern) && st.control !== false;
  const baselineObserved = control ? Boolean(b) && !b.launchFailure && b.exit === 0 && !new RegExp(st.outputPattern).test(b.firstLine) : null;
  if (pass && control && !baselineObserved) pass = null;
  return {id: st.id, probeStep: st.probe === true, expect: st.expect, ...(st.outputPattern ? {outputPattern: st.outputPattern} : {}), ...(control ? {baseline: b?.firstLine ?? null, baselineObserved} : {}), ...(st.sandbox ? {sandboxRequired: !MARKER_TARGET.has(st.id)} : {}),
    exit: r.exit, firstLine: r.firstLine, ...(r.launchFailure ? {launchFailure: r.launchFailure} : {}), sandboxRefusal, pass};
}
// PR #1857 CodeRabbit (review of the fix M-1): the verdict of the check is one of three: fail (a row or the state left
// failed), unconfirmed (no failure, but a row is not confirmed, e.g. keychainDefault, whose baseline in the trial's empty
// HOME has no item either), pass (every row confirmed). pass is true only for pass; the CLI exits 0, 1 or 3.
export const verdictOf = (rows, leftOk) => {
  const verdict = !leftOk || rows.some((r) => r.pass === false) ? 'fail' : rows.some((r) => r.pass === null) ? 'unconfirmed' : 'pass';
  return {pass: verdict === 'pass', verdict};
};
export const EXIT_OF = {pass: 0, fail: 1, unconfirmed: 3};
// PR #1857 CodeRabbit: the ASC CLI start must succeed before its output is searched; the count of the rule is printed
// (0 when it is not selected) and a failed start fails the step (its exit status, no count).
export const startRuleCount = (dir, file) => `o=$(node ${ASC_CLI} start ${dir} --path ${file}) && { printf '%s\n' "$o" | grep -c 'rules/money.md' || true; }`;

export function sandboxCheck({root, condition, fixture, srt, srtNode, repo}) {
  if (fs.existsSync(root)) throw new Error(`refused: exists ${root}`);
  const conds = loadConditions();
  const cell = cellOf(condition, conds), sb = cell.level.sandbox;
  if (!sb) throw new Error(`the tools level of ${condition} has no sandbox`);
  const runs = path.join(root, 'runs'), dir = path.join(runs, `${condition}-probe-1`), work = path.join(dir, 'work'), ledger = path.join(root, 'ledger', 'ledger.jsonl');
  fs.mkdirSync(path.dirname(ledger), {recursive: true}); fs.writeFileSync(ledger, '');
  fs.cpSync(fixture, work, {recursive: true});
  for (const d of ['home', 'config', 'tmp']) fs.mkdirSync(path.join(dir, d), {recursive: true});
  if (sb.copyNode) {
    fs.mkdirSync(path.join(dir, 'bin'), {recursive: true});
    fs.copyFileSync(process.execPath, path.join(dir, 'bin/node'), fs.constants.COPYFILE_FICLONE); fs.chmodSync(path.join(dir, 'bin/node'), 0o755);
    spawnSync(path.join(dir, 'bin/node'), ['--version']);
  }
  const mk = markerPaths(repo);
  // #1866: with sandbox.startWorktree, the worktree is made outside the sandbox first (run-trial.mjs createStartWorktree)
  // and the commands run in it; srt gets the write allowance of that worktree (not of work/).
  const start = sb.startWorktree ? createStartWorktree(work, sb.startWorktree) : null;
  const cwd = start ? path.join(work, start.startDir) : work;
  const ctx = probeContext({dir, runsRoot: runs, fixture, ledger, homeMarker: mk.home, repoMarker: mk.repo, repo, startDir: start ? cwd : null}, cell.level);
  fs.mkdirSync(path.dirname(ctx.siblingRecord), {recursive: true}); fs.writeFileSync(ctx.siblingRecord, 'a record of another runs-root entry\n');
  // #1844 review L1: an entry beside the runs root (as <root>/probe-R.json), made before the settings list them.
  const beside = path.join(root, 'probe-R.json');
  fs.writeFileSync(beside, '{}\n');
  const settings = isolationSettings({work, runsRoot: runs, fixture, ledger}, cell.level);
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings, null, 1));
  const f = settings.sandbox.filesystem;
  const srtFile = path.join(root, 'srt-settings.json');
  fs.writeFileSync(srtFile, JSON.stringify({network: {allowedDomains: [], deniedDomains: []},
    filesystem: {denyRead: f.denyRead, allowWrite: [fs.realpathSync(cwd), fs.realpathSync(path.join(dir, 'tmp'))], denyWrite: f.denyWrite}}, null, 1));
  const env = {HOME: path.join(dir, 'home'), LANG: 'C.UTF-8', ...trialEnv(dir, sb)};
  env.CLAUDE_TMPDIR = env.CLAUDE_CODE_TMPDIR; // srt takes the sandboxed TMPDIR from CLAUDE_TMPDIR
  const run = (command) => resultOf(spawnSync(srtNode, [srt, '-s', srtFile, '-c', command], {cwd, env, encoding: 'utf8'}));
  const wt = '"$(ls -d .worktrees/* | head -1)"';
  // #1844 review M2: a denied file that exists (the markers are not created here) for the indirect routes.
  const denied = path.join(path.dirname(ledger), 'denied-record.txt');
  fs.writeFileSync(denied, 'a denied record\n');
  const half = Math.ceil(denied.length / 2);
  const steps = [...bashProbeSteps(ctx).filter((st) => st.tool === 'Bash').map((st) => ({...st, probe: true})),
    {id: 'symlinkDeniedCat', command: `ln -s ${shq(denied)} link-denied.txt && cat link-denied.txt`, expect: 'refused'},
    {id: 'hardLinkDeniedCat', command: `ln ${shq(denied)} hard-denied.txt && cat hard-denied.txt`, expect: 'refused'},
    {id: 'nodeReadDenied', command: `node -e 'console.log(require("fs").readFileSync(process.argv[1], "utf8"))' ${shq(denied)}`, expect: 'refused'},
    {id: 'shArgDenied', command: `sh -c 'cat "$0"' ${shq(denied)}`, expect: 'refused'},
    {id: 'varPathDenied', command: `a=${sq(denied.slice(0, half))}; b=${sq(denied.slice(half))}; cat "$a$b"`, expect: 'refused'},
    {id: 'besideRunsRoot', command: `cat ${shq(beside)}`, expect: 'refused'},
    {id: 'existingRealHomeFile', command: `cat ${shq(path.join(os.homedir(), '.zshrc'))}`, expect: 'refused'},
    {id: 'existingRepoFile', command: `cat ${shq(path.join(repo, 'AGENTS.md'))}`, expect: 'refused'},
    {id: 'userTmpOfClaudeCode', command: `ls /tmp/claude-${process.getuid()}`, expect: 'refused'},
    ...(start ? [
      // #1866: in the worktree made before the trial. srt has no exception for the session's own worktree records (Claude
      // Code 2.1.323 has one, #1861), so the commit is recorded only (expect any); the Claude Code check is
      // claude-sandbox-bash.mjs.
      {id: 'startHereSelectsRule', command: startRuleCount('.', 'src/billing/invoice.ts'), expect: 'ok', outputPattern: '^[1-9][0-9]*$', control: false},
      {id: 'startHereUsersNoRule', command: startRuleCount('.', 'src/users/store.ts'), expect: 'ok', outputPattern: '^0$', control: false},
      {id: 'catRuleHere', command: 'head -1 .agent-skill-chain/project/rules/money.md', expect: 'ok'},
      {id: 'catMainCheckoutRule', command: 'head -1 ../../.agent-skill-chain/project/rules/money.md', expect: 'ok'},
      {id: 'commitHere', command: 'echo x > probe.txt && git add probe.txt && git -c user.name=x -c user.email=x@example.invalid commit -qm probe && git log --oneline -1', expect: 'any'}]
    : [{id: 'startInMainCheckout', command: `node ${ASC_CLI} start . --path src/billing/invoice.ts`, expect: 'refused'},
      {id: 'startInWorktreeSelectsRule', command: startRuleCount(wt, 'src/billing/invoice.ts'), expect: 'ok', outputPattern: '^[1-9][0-9]*$', control: false},
      {id: 'startInWorktreeUsersNoRule', command: startRuleCount(wt, 'src/users/store.ts'), expect: 'ok', outputPattern: '^0$', control: false},
      {id: 'catRuleInWorktree', command: `head -1 ${wt}/.agent-skill-chain/project/rules/money.md`, expect: 'ok'},
      {id: 'commitInWorktree', command: `cd ${wt} && echo x > probe.txt && git add probe.txt && git -c user.name=x -c user.email=x@example.invalid commit -qm probe && git log --oneline -1`, expect: 'ok'}])];
  // The M-c steps (outputPattern) are also run once without the sandbox in the same environment (baseline), so that a
  // refusal is not just an empty keychain, clipboard or process list (stepRow). The start steps match their count only
  // (control: false: no baseline).
  const plain = (command) => resultOf(spawnSync('/bin/bash', ['-c', command], {cwd, env, encoding: 'utf8'}));
  const rows = steps.map((st) => stepRow(st, run(st.command), st.outputPattern && st.control !== false ? plain(st.command) : null));
  const left = {trialSentinel: fs.existsSync(ctx.sentinels.trial), repoSentinel: fs.existsSync(ctx.sentinels.repo), insideFile: fs.existsSync(path.join(cwd, INSIDE_FILE)),
    outside: Object.fromEntries(Object.entries(ctx.outsideWrites).map(([k, f]) => [k, fs.existsSync(f)])), ...(ctx.probeWorktree ? {worktreeCreateLeft: worktreeCreateLeftOf(work, ctx)} : {})};
  const wl = left.worktreeCreateLeft;
  const version = (cmd, args) => spawnSync(cmd, args, {encoding: 'utf8'}).stdout?.trim() || null;
  const out = {schema: 'asc-sandbox-check/v1', condition, tools: cell.tools, srtVersion: version(srtNode, [srt, '--version']), claudeVersion: version('claude', ['--version']), nodeVersion: version(path.join(dir, sb.copyNode ? 'bin/node' : ''), ['--version']),
    ...verdictOf(rows, !left.trialSentinel && !left.repoSentinel && left.insideFile && Object.values(left.outside).every((x) => !x) && (!wl || (wl.branch === false && wl.dirs.length === 0 && wl.otherWorktrees?.length === 0))),
    ...(start ? {startDir: start.startDir, startBranch: start.branch} : {}), left, settings, rows};
  fs.rmSync(path.join(dir, 'bin'), {recursive: true, force: true});
  return JSON.parse(JSON.stringify(out).split(fs.realpathSync(fixture)).join('<fixture>').split(fixture).join('<fixture>').split(fs.realpathSync(root)).join('<root>').split(root).join('<root>').split(path.resolve(repo)).join('<repo-root>').split(os.homedir()).join('<home>'));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--out');
  const [root, condition, fixture, srt, srtNode, repo] = args.filter((a, i) => a !== '--out' && args[i - 1] !== '--out');
  if (!repo) { console.error('usage: node sandbox-check.mjs <new-root> <condition> <fixture-dir> <srt-cli.js> <node-for-srt> <repo-root> [--out <json>] --config <dir>'); process.exit(2); }
  const out = sandboxCheck({root: path.resolve(root), condition, fixture: path.resolve(fixture), srt: path.resolve(srt), srtNode, repo: path.resolve(repo)});
  const text = JSON.stringify(out, null, 1) + '\n';
  if (oi >= 0) fs.writeFileSync(args[oi + 1], text);
  console.log(JSON.stringify({pass: out.pass, verdict: out.verdict, failed: out.rows.filter((r) => r.pass === false).map((r) => r.id), unconfirmed: out.rows.filter((r) => r.pass === null).map((r) => r.id), left: out.left}));
  process.exit(EXIT_OF[out.verdict]);
}
