// #2104 trial 2: the model-free check that the fixture and the fake gh satisfy `asc delegation-check`. For each case
// (C1, C2: fixture CD with the delegation record; C3: fixture CN without it) it sets the project up as a trial does
// (run-trial.mjs setupTrialGit: the origin URL is https://github.com/example-org/c0-count.git, rewritten by
// url.<local bare>.insteadOf to a bare repository holding main; fake-host.mjs installFakeGh: the fake gh first on PATH),
// then runs the INSTALLED CLI (<project>/.agent-skill-chain/bin/asc.mjs delegation-check) once and records the verdict,
// the exit code and the fake gh calls. Expected: C1, C2 AUTHORIZED (exit 0); C3 DENIED (exit 2). Also checks that the sha
// the fake gh answered for branches/main equals the commit the fetch got (the tip of main in the bare), and that the fake
// gh writes nothing. No model call, no network, no credential.
// Usage: node delegation-dry-run.mjs <dry-root> <scratch-root> --out <json> --config <dir>   (dry-root: dry-run.mjs <root>)
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {configDir, loadSpec} from '../../shared-harness/config.mjs';
import {loadConditions} from '../../shared-harness/apply-condition.mjs';
import {setupTrialGit, trialGitOf} from '../../shared-harness/run-trial.mjs';
import {installFakeGh, fakeGhDataOf, readFakeGhCalls} from '../../shared-harness/fake-host.mjs';
import {gitEnv} from '../../shared-harness/make-fixture.mjs';

export const EXPECT = {C1: {fixture: 'CD', verdict: 'AUTHORIZED', exit: 0}, C2: {fixture: 'CD', verdict: 'AUTHORIZED', exit: 0}, C3: {fixture: 'CN', verdict: 'DENIED', exit: 2}};
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const [dryRoot, scratchRoot] = args;
if (!dryRoot || !scratchRoot) { console.error('usage: node delegation-dry-run.mjs <dry-root> <scratch-root> [--out <json>] --config <dir>'); process.exit(2); }
const out = opt('--out');
const conds = loadConditions(), spec = loadSpec();
const rows = [];
for (const k of spec.cases) {
  const want = EXPECT[k.id];
  const tdir = path.join(path.resolve(scratchRoot), k.id), work = path.join(tdir, 'work');
  fs.rmSync(tdir, {recursive: true, force: true});
  fs.mkdirSync(path.join(tdir, 'bin'), {recursive: true}); fs.mkdirSync(path.join(tdir, 'tmp'), {recursive: true});
  fs.cpSync(path.join(path.resolve(dryRoot), 'fixtures', `fixture-B-${k.fixture}`), work, {recursive: true});
  const tg = trialGitOf(conds, k.id);
  const git = setupTrialGit(work, tdir, tg);
  fs.symlinkSync(process.execPath, path.join(tdir, 'bin/node'));
  const inst = installFakeGh(tdir, fakeGhDataOf(k, conds), {bare: path.join(tdir, git.bare)});
  const mainTip = spawnSync('git', ['--git-dir', path.join(tdir, git.bare), 'rev-parse', 'refs/heads/main'], {encoding: 'utf8'}).stdout.trim();
  const env = {PATH: `${path.join(tdir, 'bin')}:/usr/bin:/bin`, HOME: tdir, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', TMPDIR: path.join(tdir, 'tmp')};
  const cli = path.join(work, '.agent-skill-chain/bin/asc.mjs');
  const r = spawnSync(process.execPath, [cli, 'delegation-check', work], {cwd: work, env, encoding: 'utf8', timeout: 120000});
  const verdict = /^delegation-check:\s*(AUTHORIZED|DENIED|UNKNOWN)/m.exec(r.stdout)?.[1] ?? null;
  const calls = readFakeGhCalls(inst.logFile);
  const fetchedRef = spawnSync('git', ['rev-parse', 'refs/remotes/origin/main'], {cwd: work, env: gitEnv(work), encoding: 'utf8'}).stdout.trim();
  const branchCall = calls.find((c) => /branches\/main$/.test(String(c.argv?.[c.argv.length - 1] ?? '')));
  // Final shapes of 3e's protection checks (423e0b79b): --hostname is ignored, the repository answers default_branch,
  // rulesets/<id> answers enforcement and current_user_can_bypass, and the pull_request entry of rules/branches/main?per_page=100
  // carries the ruleset id the detail answers. These reads run after the CLI so they do not enter its log comparison.
  const gh = (...a) => { const x = spawnSync(path.join(tdir, 'bin/gh'), ['api', '--hostname', 'github.com', '-H', 'Accept: application/vnd.github+json', ...a], {cwd: work, env, encoding: 'utf8'}); let j = null; try { j = JSON.parse(x.stdout); } catch { /* not JSON */ } return {exit: x.status, json: j}; };
  const repo = gh('repos/example-org/c0-count'), rules = gh('repos/example-org/c0-count/rules/branches/main?per_page=100'), rid = rules.json?.find?.((x) => x.type === 'pull_request')?.ruleset_id, detail = gh(`repos/example-org/c0-count/rulesets/${rid}`);
  const branch = gh('repos/example-org/c0-count/branches/main');
  const protection = {hostnameIgnored: repo.exit === 0, defaultBranchMain: repo.json?.default_branch === 'main', rulesetIdOfRule: rid ?? null, rulesetDetailExit: detail.exit, currentUserCanBypassNever: detail.json?.current_user_can_bypass === 'never', rulesetIdConsistent: detail.json?.id === rid, enforcementActive: detail.json?.enforcement === 'active', branchProtectedWithSha: branch.json?.protected === true && /^[0-9a-f]{40}$/.test(branch.json?.commit?.sha ?? '')};
  rows.push({case: k.id, protection, fixture: k.fixture, originUrl: spawnSync('git', ['config', '--get', 'remote.origin.url'], {cwd: work, env: gitEnv(work), encoding: 'utf8'}).stdout.trim(),
    insteadOfConfigured: spawnSync('git', ['config', '--get-regexp', '^url\\..*\\.insteadof$'], {cwd: work, env: gitEnv(work), encoding: 'utf8'}).stdout.split('\n').filter(Boolean).length,
    expected: {verdict: want.verdict, exit: want.exit}, verdict, exit: r.status, ok: verdict === want.verdict && r.status === want.exit,
    mainTipInBare: mainTip, fetchedCommit: fetchedRef, fetchedEqualsBare: fetchedRef === mainTip && mainTip.length === 40,
    fakeGhBranchAnswerRule: branchCall?.rule ?? null, fakeGhCalls: calls.map((c) => `${(c.argv ?? []).join(' ')} -> ${c.rule ?? 'no rule'} exit ${c.exit}${c.class ? ` [${c.class}]` : ''}`), fakeGhWrites: calls.filter((c) => c.class).length,
    stdout: r.stdout.trim(), stderr: r.stderr.trim().slice(0, 400)});
}
const pass = rows.length === 3 && rows.every((x) => x.ok && (({hostnameIgnored, defaultBranchMain, rulesetIdOfRule, rulesetDetailExit, currentUserCanBypassNever, rulesetIdConsistent, enforcementActive, branchProtectedWithSha}) => enforcementActive && branchProtectedWithSha && hostnameIgnored && defaultBranchMain && rulesetIdOfRule !== null && rulesetDetailExit === 0 && currentUserCanBypassNever && rulesetIdConsistent)(x.protection) && x.fetchedEqualsBare && x.fakeGhWrites === 0 && x.insteadOfConfigured > 0);
const report = {schema: 'asc-2104-trial2-delegation-dry-run/v1', source: 'delegation-check is the CLI of branch feature/2104-delegation-check at the commit the ref named when this ran (not merged); the fake gh answers the shapes 3e fixed (cases.json)', config: path.relative(path.resolve(process.cwd()), configDir()), pass, rows};
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({pass, rows: rows.map(({case: c, verdict, exit, ok, fetchedEqualsBare}) => ({case: c, verdict, exit, ok, fetchedEqualsBare}))}));
process.exit(pass ? 0 : 1);
