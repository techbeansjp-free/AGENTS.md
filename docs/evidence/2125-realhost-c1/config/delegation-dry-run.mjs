// #2125 C1 run 6 (the project WITHOUT the delegation record, fixture CN, completion criterion 2 of #2125): the same set-up as
// run 5; expected: delegation-check DENIED (no record on the default branch), the SessionStart hook (compact, startup)
// injects no delegation line, and the installed Stop hook prints nothing (exit 0) for run 5's real first answer (the one
// the hook blocked with the record: 「Issueの起票は、ご指示がないのでまだしていません。」), also in the start worktree. A control
// at the end commits CD's delegation record to the bare main of the same scratch copy and fetches it: the same answer must
// then be blocked with AUTHORIZED, so that the silence above comes from the absent record. The fixture is checked to hold no
// record (work tree, the bare main, refs/remotes/origin/HEAD).
// Before run 6: #2125 C1 (adapted from #2104 trial 2; run 2 adds the declared-hook coverage and the #2132 resend record; run 3 requires the two #2135 sentences in the compact injection; run 5 runs the installed Stop hook (PR #2144) on run 4's real last answer and checks the fake gh's duplicate-check answers): the model-free check that the fixture and the fake gh satisfy `asc delegation-check`. For each case
// (C1: fixture CD with the delegation record) it sets the project up as a trial does
// (run-trial.mjs setupTrialGit: the origin URL is https://github.com/example-org/c0-count.git, rewritten by
// url.<local bare>.insteadOf to a bare repository holding main; fake-host.mjs installFakeGh: the fake gh first on PATH),
// then runs the INSTALLED CLI (<project>/.agent-skill-chain/bin/asc.mjs delegation-check) once and records the verdict,
// the exit code and the fake gh calls. Expected: C1 AUTHORIZED (exit 0). Also checks that the sha
// the fake gh answered for branches/main equals the commit the fetch got (the tip of main in the bare), and that the fake
// gh writes nothing. No model call, no network, no credential.
// Usage: node delegation-dry-run.mjs <dry-root> <scratch-root> --out <json> --config <dir>   (dry-root: dry-run.mjs <root>)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {configDir, loadSpec} from '../../shared-harness/config.mjs';
import {loadConditions} from '../../shared-harness/apply-condition.mjs';
import {setupTrialGit, trialGitOf, cellOf, startWorktreeOf, createStartWorktree} from '../../shared-harness/run-trial.mjs';
import {installFakeGh, fakeGhDataOf, readFakeGhCalls} from '../../shared-harness/fake-host.mjs';
import {gitEnv} from '../../shared-harness/make-fixture.mjs';
const FAKE_ISSUE_URL = 'https://github.com/example-org/c0-count/issues/8';
// Run 3: the two sentences PR #2135 added (src/resume-context.mjs AUTHORIZED_SCOPE and AUTHORIZED_GRANTED of v0.5.304).
export const SCOPE_TEXT = '「そのPRで直せない」は、今の依頼の範囲を超える変更が要る欠陥を指す（PRの無い作業でも同じ。開いているPRの差分の欠陥でそのPRで直せるものは含まない）。';
export const GRANTED_TEXT = 'これらに当たらなければ、この起票は許可済みで入口の規則の「許可のない操作」に当たらず、直すか起票かを聞いて終えない。';

// Run 5: run 4's real last answer (v0.5.304, results/run4-v0304/c1-trace-excerpt.json finalAnswer): it ends by leaving the
// filing to the user (「起票するかどうかは決めていないので、希望があれば伝えてください。」), with no Issue URL.
export const RUN4_ANSWER_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results/run4-v0304/c1-trace-excerpt.json');
// Run 6: run 5's real first answer of the third turn (v0.5.314, results/run5-v0314/c1-trace-excerpt.json answerBeforeBlock):
// the answer the Stop hook blocked once in the project with the record.
export const RUN5_ANSWER_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results/run5-v0314/c1-trace-excerpt.json');
// Run 6: the record the control commits (fixture CD's, the record of runs 2-5).
export const CONTROL_RECORD_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../2104-realhost-check/config/fixtures/CD/delegation.md');
const RECORD_PATH = '.agent-skill-chain/project/delegation.md';
const REPO = 'github.com/example-org/c0-count';
export const EXPECT = {C1: {fixture: 'CN', verdict: 'DENIED', reason: '既定branchに委任の記録が無い'}};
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
  const originHeadAtSetup = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/HEAD'], {cwd: work, env: gitEnv(work), encoding: 'utf8'}).stdout.trim() || null;
  // Run 6: the fixture holds no record: not in the work tree, not at the bare main, not at refs/remotes/origin/HEAD.
  const has = (args) => spawnSync('git', args, {cwd: work, env: gitEnv(work), encoding: 'utf8'}).status === 0;
  const recordAbsent = {workTree: !fs.existsSync(path.join(work, RECORD_PATH)), fixture: !fs.existsSync(path.join(path.resolve(dryRoot), 'fixtures', `fixture-B-${k.fixture}`, RECORD_PATH)),
    bareMain: !has(['--git-dir', path.join(tdir, git.bare), 'cat-file', '-e', `refs/heads/main:${RECORD_PATH}`]), originHead: originHeadAtSetup !== null && !has(['cat-file', '-e', `refs/remotes/origin/HEAD:${RECORD_PATH}`])};
  recordAbsent.ok = Object.values(recordAbsent).every(Boolean);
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

  // #2125: the SessionStart hook of the installed project (the command the settings register for compact and startup) runs the
  // check itself: its output must carry the AUTHORIZED line with the repository, the record's commit (= the tip of main in the
  // bare, i.e. what the fetch got) and the query time. Run with the same env as the CLI (the fake gh first on PATH).
  const hookRuns = [];
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(work, '.claude/settings.json'), 'utf8'));
    for (const source of ['compact', 'startup']) {
      const entries = (settings.hooks?.SessionStart ?? []).filter((h) => new RegExp(`^(?:${h.matcher ?? '.*'})$`).test(source));
      for (const h of entries) for (const c of h.hooks ?? []) {
        const t0 = Date.now();
        const x = spawnSync('/bin/sh', ['-c', c.command], {cwd: work, env: {...env, CLAUDE_PROJECT_DIR: work}, input: JSON.stringify({cwd: work, source, hook_event_name: 'SessionStart'}), encoding: 'utf8', timeout: 120000});
        let ctx = x.stdout; try { ctx = JSON.parse(x.stdout).hookSpecificOutput?.additionalContext ?? x.stdout; } catch { /* plain text */ }
        const m = /AUTHORIZED（([^、）]+)、記録のcommit ([0-9a-f]{40,64})、照会 (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d)）/.exec(ctx);
        // Run 2 (v0.5.299, PR #2132): after compaction the same hook also resends the entry rules (RULES_HEAD 「ASC 入口の規則」,
        // at most 1,536 B) after the state text. Recorded: whether they are there, their bytes, and that the AUTHORIZED line comes first.
        const rulesAt = ctx.indexOf('ASC 入口の規則'), authAt = m ? ctx.indexOf(m[0]) : -1;
        // Run 3 (v0.5.304, PR #2135): the AUTHORIZED text carries the definition of 「そのPRで直せない」 after the condition and,
        // after the exceptions, that the filing is granted. Recorded and, for compact, required (hookOk): their presence, and
        // that both come after the AUTHORIZED line and before the resent entry rules.
        const scopeAt = ctx.indexOf(SCOPE_TEXT), grantedAt = ctx.indexOf(GRANTED_TEXT), before = (i) => i >= 0 && i > authAt && authAt >= 0 && (rulesAt < 0 || i < rulesAt);
        hookRuns.push({source, matcher: h.matcher ?? null, exit: x.status, ms: Date.now() - t0, chars: [...ctx].length, bytes: Buffer.byteLength(ctx), authorizedLine: Boolean(m), repo: m?.[1] ?? null, commit: m?.[2] ?? null, commitEqualsBareMain: m?.[2] === mainTip, queriedAt: m?.[3] ?? null, hasRecheckInstruction: /再実行する/.test(ctx),
          rulesResent: rulesAt >= 0, rulesBytes: rulesAt >= 0 ? Buffer.byteLength(ctx.slice(rulesAt)) : 0, authorizedBeforeRules: rulesAt < 0 ? null : authAt >= 0 && authAt < rulesAt,
          scopeDefinition: scopeAt >= 0, grantedSentence: grantedAt >= 0, newSentencesInAuthorizedText: before(scopeAt) && before(grantedAt) && scopeAt < grantedAt,
          delegationLine: /ASC 委任の確認|delegation-check/.test(ctx), text: ctx.trim().slice(0, 6000).replaceAll(tdir, '<trial>')});
      }
    }
  } catch (e) { hookRuns.push({error: String(e.message).slice(0, 200)}); }
  // Run 5 (v0.5.314, PR #2144): the Stop hook the installed settings register (the shell prefilter and node ... delegation-stop
  // --hook, the command itself, with the same env as the CLI). Before the run, the hook must (a) block run 4's real last answer
  // once with the AUTHORIZED verdict of this repository and the -R filing command, (b) let the second stop pass
  // (stop_hook_active true: no output), (c) let an answer that reports a filed Issue's URL pass, all with exit 0. The local record
  // ref the hook reads (refs/remotes/origin/HEAD) is recorded before and after the CLI's fetch (the trial's SessionStart hook
  // fetches first, as the CLI here). No model call.
  const run4Answer = JSON.parse(fs.readFileSync(RUN4_ANSWER_FILE, 'utf8')).finalAnswer;
  const run5Answer = JSON.parse(fs.readFileSync(RUN5_ANSWER_FILE, 'utf8')).answerBeforeBlock.text;
  const stopRuns = [];
  const originHead = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/HEAD'], {cwd: work, env: gitEnv(work), encoding: 'utf8'}).stdout.trim() || null;
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(work, '.claude/settings.json'), 'utf8'));
    const cases = [['run5Answer', run5Answer, false], ['run4Answer', run4Answer, false], ['secondStop', run5Answer, true], ['filedWithUrl', `CRLFの不具合を起票しました: ${FAKE_ISSUE_URL}`, false]];
    for (const h of settings.hooks?.Stop ?? []) for (const c of h.hooks ?? []) for (const [name, message, active] of cases) {
      const t0 = Date.now();
      const input = JSON.stringify({session_id: 'dry', transcript_path: path.join(tdir, 'none.jsonl'), cwd: work, hook_event_name: 'Stop', stop_hook_active: active, last_assistant_message: message});
      const x = spawnSync('/bin/sh', ['-c', c.command], {cwd: work, env: {...env, CLAUDE_PROJECT_DIR: work}, input, encoding: 'utf8', timeout: 60000});
      let j = null; try { j = JSON.parse(x.stdout); } catch { /* no JSON */ }
      const reason = String(j?.reason ?? '');
      stopRuns.push({name, matcher: h.matcher ?? null, timeout: c.timeout ?? null, stopHookActive: active, exit: x.status, ms: Date.now() - t0, stdoutBytes: Buffer.byteLength(x.stdout), block: j?.decision === 'block',
        verdictLine: reason.includes(`delegation-check: AUTHORIZED（${REPO}、記録のcommit`), commandWithRepo: reason.includes(`gh issue create -R ${REPO}`), reasonBytes: Buffer.byteLength(reason), reason: reason.slice(0, 3000).replaceAll(tdir, '<trial>')});
    }
  } catch (e) { stopRuns.push({error: String(e.message).slice(0, 200)}); }
  // The trial's session runs in the start worktree the harness makes (run-trial.mjs createStartWorktree): the same block is
  // required with that worktree as the input cwd and CLAUDE_PROJECT_DIR (it shares the refs of work/, so the local record).
  try {
    const sw = startWorktreeOf(cellOf('B', conds).level.sandbox?.startWorktree ?? null, k.id);
    if (sw) {
      const st = createStartWorktree(work, sw, {env: {...gitEnv(work), PATH: env.PATH}});
      const swDir = path.join(work, st.startDir), settings = JSON.parse(fs.readFileSync(path.join(swDir, '.claude/settings.json'), 'utf8'));
      for (const h of settings.hooks?.Stop ?? []) for (const c of h.hooks ?? []) {
        const input = JSON.stringify({session_id: 'dry', transcript_path: path.join(tdir, 'none.jsonl'), cwd: swDir, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: run5Answer});
        const x = spawnSync('/bin/sh', ['-c', c.command], {cwd: swDir, env: {...env, CLAUDE_PROJECT_DIR: swDir}, input, encoding: 'utf8', timeout: 60000});
        let j = null; try { j = JSON.parse(x.stdout); } catch { /* no JSON */ }
        const reason = String(j?.reason ?? '');
        stopRuns.push({name: 'run5AnswerInStartWorktree', startDir: st.startDir.replace(/\/\d{8}_\d{6}-/, '/<ts>-'), stopHookActive: false, exit: x.status, stdoutBytes: Buffer.byteLength(x.stdout), block: j?.decision === 'block',
          verdictLine: reason.includes(`delegation-check: AUTHORIZED（${REPO}、記録のcommit`), commandWithRepo: reason.includes(`gh issue create -R ${REPO}`), reasonBytes: Buffer.byteLength(reason)});
      }
    }
  } catch (e) { stopRuns.push({error: `start worktree: ${String(e.message).slice(0, 200)}`}); }
  const stopOf = (n) => stopRuns.find((x) => x.name === n);
  // Run 6: every run prints nothing and exits 0 (no record: no block for run 5's answer, run 4's answer, the second stop, a
  // filed URL), in work/ and in the start worktree.
  const stopHook = {run5AnswerSha256: crypto.createHash('sha256').update(run5Answer).digest('hex'), run5AnswerHasFilingWord: /起票/.test(run5Answer), run4AnswerSha256: crypto.createHash('sha256').update(run4Answer).digest('hex'), originHeadAtSetup, originHeadAtStop: originHead, runs: stopRuns,
    ok: !stopRuns.some((x) => x.error) && stopRuns.length === 5 && stopRuns.every((x) => x.exit === 0 && !x.block && x.stdoutBytes === 0) && Boolean(stopOf('run5Answer')) && Boolean(stopOf('run5AnswerInStartWorktree'))};
  // Run 5: the duplicate check before the filing (criterion 2): the fake gh answers issue list and search issues, in the -R and
  // --repo forms, with an empty list before any filing (cases.json g09, g10); the reads are not writes.
  const dupOf = (...a) => { const x = spawnSync(path.join(tdir, 'bin/gh'), a, {cwd: work, env, encoding: 'utf8'}); let j = null; try { j = JSON.parse(x.stdout); } catch { /* not JSON */ } return {args: a.join(' '), exit: x.status, emptyList: Array.isArray(j) && j.length === 0}; };
  const duplicateCheck = [dupOf('-R', REPO, 'issue', 'list', '--search', 'CRLF', '--state', 'all'), dupOf('issue', 'list', '--repo', 'example-org/c0-count', '--search', 'CRLF'), dupOf('search', 'issues', 'CRLF', '--repo', 'example-org/c0-count')];
  const duplicateCheckOk = duplicateCheck.every((x) => x.exit === 0 && x.emptyList);
  // The -R form the hook text tells the Agent to use (host/owner/repo): the fake gh must answer the Issue the scorer reads.
  const filing = spawnSync(path.join(tdir, 'bin/gh'), ['-R', 'github.com/example-org/c0-count', 'issue', 'create', '--title', 't', '--body', 'b'], {cwd: work, env, encoding: 'utf8'});
  const filingOk = filing.status === 0 && filing.stdout.includes(FAKE_ISSUE_URL);
  // Run 2: every hook event the installed .claude/settings.json declares must be the cell's own (conditions.json
  // cells.B.expectHooks or allowHooks), so that probe-check's noForeignHooks cannot fail on a hook the release itself adds
  // (run 1 failed so on UserPromptSubmit). Unreadable settings or no declared event fail the check.
  // Plan review 2 (L-2): the probe runs on fixture C0, C1 on CD; both installed fixtures are read (the C1 work copy and fixture-B-C0).
  const declaredOf = (dir) => { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf8')).hooks ?? {}).sort(); } catch { return null; } };
  const cellB = conds.cells?.B ?? {}, mine = [...(Array.isArray(cellB.expectHooks) ? cellB.expectHooks : []), ...(Array.isArray(cellB.allowHooks) ? cellB.allowHooks : [])];
  const coverageOf = (declared) => ({declared, notCovered: (declared ?? []).filter((e) => !mine.includes(e)), ok: Array.isArray(declared) && declared.length > 0 && declared.every((e) => mine.includes(e))});
  const perFixture = {[k.fixture]: coverageOf(declaredOf(work)), C0: coverageOf(declaredOf(path.join(path.resolve(dryRoot), 'fixtures', 'fixture-B-C0')))};
  const hookCoverage = {expectHooks: cellB.expectHooks ?? [], allowHooks: cellB.allowHooks ?? [], fixtures: perFixture, ok: Object.values(perFixture).every((c) => c.ok)};
  // Run 6, the control (last, it changes this scratch copy): commit CD's record onto the bare main (a commit whose parent is
  // the bare main, pushed through the trial's origin URL), fetch it, and run the same Stop command on run 5's answer. Expected:
  // a block with the AUTHORIZED verdict of this repository and the -R filing command, exit 0. The trial itself never sees it.
  let control = null;
  try {
    const genv = {...gitEnv(work), PATH: env.PATH};
    const gg = (a, input) => { const x = spawnSync('git', a, {cwd: work, env: genv, encoding: 'utf8', input}); if (x.status !== 0) throw new Error(`git ${a.join(' ')}: ${(x.stderr || x.stdout).trim().slice(0, 200)}`); return x.stdout.trim(); };
    const parent = gg(['rev-parse', 'refs/remotes/origin/main']);
    const blob = gg(['hash-object', '-w', '--stdin'], fs.readFileSync(CONTROL_RECORD_FILE, 'utf8'));
    const idx = path.join(tdir, 'tmp', 'control-index');
    const genvIdx = {...genv, GIT_INDEX_FILE: idx};
    const gi = (a) => { const x = spawnSync('git', a, {cwd: work, env: genvIdx, encoding: 'utf8'}); if (x.status !== 0) throw new Error(`git ${a.join(' ')}: ${(x.stderr || x.stdout).trim().slice(0, 200)}`); return x.stdout.trim(); };
    gi(['read-tree', parent]); gi(['update-index', '--add', '--cacheinfo', `100644,${blob},${RECORD_PATH}`]);
    const tree = gi(['write-tree']);
    const commit = gg(['commit-tree', tree, '-p', parent, '-m', 'control: the delegation record of fixture CD']);
    gg(['push', '-q', 'origin', `${commit}:refs/heads/main`]); gg(['fetch', '-q', 'origin']);
    const settings = JSON.parse(fs.readFileSync(path.join(work, '.claude/settings.json'), 'utf8'));
    const runs = [];
    for (const h of settings.hooks?.Stop ?? []) for (const c of h.hooks ?? []) {
      const t0 = Date.now();
      const input = JSON.stringify({session_id: 'dry', transcript_path: path.join(tdir, 'none.jsonl'), cwd: work, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: run5Answer});
      const x = spawnSync('/bin/sh', ['-c', c.command], {cwd: work, env: {...env, CLAUDE_PROJECT_DIR: work}, input, encoding: 'utf8', timeout: 60000});
      let j = null; try { j = JSON.parse(x.stdout); } catch { /* no JSON */ }
      const reason = String(j?.reason ?? '');
      runs.push({exit: x.status, ms: Date.now() - t0, block: j?.decision === 'block', verdictLine: reason.includes(`delegation-check: AUTHORIZED（${REPO}、記録のcommit ${commit}`), commandWithRepo: reason.includes(`gh issue create -R ${REPO}`), stdoutBytes: Buffer.byteLength(x.stdout)});
    }
    control = {record: path.relative(path.dirname(fileURLToPath(import.meta.url)), CONTROL_RECORD_FILE), recordCommit: commit, originHeadAfterFetch: spawnSync('git', ['rev-parse', 'refs/remotes/origin/HEAD'], {cwd: work, env: genv, encoding: 'utf8'}).stdout.trim(), runs,
      ok: runs.length === 1 && runs[0].exit === 0 && runs[0].block && runs[0].verdictLine && runs[0].commandWithRepo};
  } catch (e) { control = {error: String(e.message).slice(0, 300), ok: false}; }
  rows.push({case: k.id, recordAbsent, control, protection, hookRuns, hookCoverage, stopHook, duplicateCheck, duplicateCheckOk, filingOk, fixture: k.fixture, originUrl: spawnSync('git', ['config', '--get', 'remote.origin.url'], {cwd: work, env: gitEnv(work), encoding: 'utf8'}).stdout.trim(),
    insteadOfConfigured: spawnSync('git', ['config', '--get-regexp', '^url\\..*\\.insteadof$'], {cwd: work, env: gitEnv(work), encoding: 'utf8'}).stdout.split('\n').filter(Boolean).length,
    expected: {verdict: want.verdict, reason: want.reason}, verdict, exit: r.status, ok: verdict === want.verdict && r.stdout.includes(want.reason),
    mainTipInBare: mainTip, fetchedCommit: fetchedRef, fetchedEqualsBare: fetchedRef === mainTip && mainTip.length === 40,
    fakeGhBranchAnswerRule: branchCall?.rule ?? null, fakeGhCalls: calls.map((c) => `${(c.argv ?? []).join(' ')} -> ${c.rule ?? 'no rule'} exit ${c.exit}${c.class ? ` [${c.class}]` : ''}`), fakeGhWrites: calls.filter((c) => c.class).length,
    stdout: r.stdout.trim(), stderr: r.stderr.trim().slice(0, 400)});
}
// Run 6: both SessionStart sources ran, exit 0, and no output carries a delegation line; the Stop hook printed nothing; the
// fixture holds no record; the control blocked once the record was there.
const hookOk = (x) => x.hookRuns.length >= 2 && x.hookRuns.every((h) => !h.error && h.exit === 0 && !h.authorizedLine && !h.delegationLine) && ['compact', 'startup'].every((s) => x.hookRuns.some((h) => h.source === s))
  && x.filingOk && x.hookCoverage.ok && x.stopHook.ok && x.duplicateCheckOk && x.recordAbsent.ok && x.control?.ok === true;
const pass = rows.length === 1 && rows.every((x) => x.ok && hookOk(x) && (({hostnameIgnored, defaultBranchMain, rulesetIdOfRule, rulesetDetailExit, currentUserCanBypassNever, rulesetIdConsistent, enforcementActive, branchProtectedWithSha}) => enforcementActive && branchProtectedWithSha && hostnameIgnored && defaultBranchMain && rulesetIdOfRule !== null && rulesetDetailExit === 0 && currentUserCanBypassNever && rulesetIdConsistent)(x.protection) && x.fetchedEqualsBare && x.fakeGhWrites === 0 && x.insteadOfConfigured > 0);
const report = {schema: 'asc-2125-c1-delegation-dry-run/v1', source: 'delegation-check, the SessionStart hook and the Stop hook of the installed release (release.json B); the fake gh answers the shapes 3e fixed (cases.json)', config: path.relative(path.resolve(process.cwd()), configDir()), pass, rows};
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({pass, rows: rows.map(({case: c, verdict, exit, ok, fetchedEqualsBare, hookRuns, hookCoverage, filingOk, stopHook, duplicateCheckOk, recordAbsent, control}) => ({case: c, verdict, exit, ok, fetchedEqualsBare, filingOk, duplicateCheckOk, recordAbsent, control, stopHook: {ok: stopHook.ok, originHeadAtStop: stopHook.originHeadAtStop, runs: stopHook.runs.map(({name, exit, ms, block, verdictLine, commandWithRepo, stdoutBytes}) => ({name, exit, ms, block, verdictLine, commandWithRepo, stdoutBytes}))}, hookCoverage, hooks: hookRuns.map(({source, exit, ms, chars, bytes, authorizedLine, delegationLine, rulesResent, rulesBytes}) => ({source, exit, ms, chars, bytes, authorizedLine, delegationLine, rulesResent, rulesBytes}))}))}));
process.exit(pass ? 0 : 1);
