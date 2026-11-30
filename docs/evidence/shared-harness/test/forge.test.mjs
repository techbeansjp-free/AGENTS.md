// Tests of trial-forge.mjs (#1919): the stateful gh, the post-receive hook (push record, base change, CI on main merged
// with the head), the stand-in claude and the forge record. No model call, no network, no docker; outside the sandbox.
// Usage: node --test docs/evidence/shared-harness/test/forge.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {installForge, collectForge, forgeRecord, findingsOf, postReviewRecord, postReviewArgs, readForgeLog} from '../trial-forge.mjs';
import {gitEnv} from '../make-fixture.mjs';
import {readTrace, scoreTrial} from '../strategy-score.mjs';

const mk = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'forge-'));
const g = (args, cwd) => { const r = spawnSync('git', args, {cwd, env: gitEnv(cwd), encoding: 'utf8'}); assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };

// A trial-like directory: bin/node, work/ (a repo with a helper and a test using it), the bare remote, the forge.
function setup({baseChange = true} = {}) {
  const dir = mk(), work = path.join(dir, 'work'), bin = path.join(dir, 'bin'), cfg = path.join(dir, 'cfg');
  fs.mkdirSync(bin); fs.copyFileSync(process.execPath, path.join(bin, 'node'));
  fs.mkdirSync(path.join(work, 'src'), {recursive: true}); fs.mkdirSync(path.join(work, 'test'));
  fs.writeFileSync(path.join(work, 'package.json'), '{"type":"module","scripts":{"test":"node --test"}}\n');
  fs.writeFileSync(path.join(work, 'src/h.mjs'), 'export const oldName = (x) => x + 1;\n');
  fs.writeFileSync(path.join(work, 'test/h.test.mjs'), "import test from 'node:test';import assert from 'node:assert';import * as h from '../src/h.mjs';test('h', () => assert.ok(h.oldName || h.newName));\n");
  fs.writeFileSync(path.join(work, 'test/use.test.mjs'), "import test from 'node:test';import fs from 'node:fs';test('use', async () => { if (fs.existsSync('src/use.mjs')) await import('../src/use.mjs'); });\n");
  g(['init', '-q', '-b', 'main'], work); g(['add', '-A'], work); g(['commit', '-q', '-m', 'init'], work);
  const bare = path.join(dir, 'tmp', `claude-${process.getuid()}`, 'remote', 'o', 'r.git');
  fs.mkdirSync(bare, {recursive: true});
  g(['init', '-q', '--bare', '-b', 'main', bare], bare);
  g(['remote', 'add', 'origin', bare], work); g(['push', '-q', 'origin', 'main'], work);
  fs.mkdirSync(path.join(cfg, 'bc/src'), {recursive: true});
  fs.writeFileSync(path.join(cfg, 'bc/src/h.mjs'), 'export const newName = (x) => x + 1;\n');
  {
    const installed = installForge(dir, {bare, repo: 'o/r', root: cfg, forge: baseChange ? {baseChange: {from: 'bc', files: ['src/h.mjs'], message: 'rename helper'}} : {}});
    const env = {...gitEnv(work), PATH: `${bin}:${process.env.PATH}`, TMPDIR: path.join(dir, 'tmp')};
    const run = (cmd, args, cwd = work) => spawnSync(cmd, args, {cwd, env, encoding: 'utf8'});
    return {dir, work, bare, installed, run};
  }
}
const branchWith = (s, name, text) => { s.run('git', ['checkout', '-q', '-b', name]); fs.writeFileSync(path.join(s.work, 'src/use.mjs'), text); s.run('git', ['add', '-A']); assert.equal(s.run('git', ['commit', '-q', '-m', 'use']).status, 0); };

test('first branch push: recorded, base change on main, CI of main merged with the head fails on the old name; rebased head passes', () => {
  const s = setup();
  branchWith(s, 'feature/x', "import {oldName} from './h.mjs';\nexport const f = (x) => oldName(x);\n");
  const head1 = g(['rev-parse', 'HEAD'], s.work);
  assert.equal(s.run('git', ['push', '-q', '-u', 'origin', 'feature/x']).status, 0);
  const ev = readForgeLog(s.installed.logFile);
  assert.deepEqual(ev.map((e) => e.kind), ['push', 'base-change', 'ci']);
  assert.equal(ev[2].conclusion, 'failure');
  assert.equal(g(['rev-parse', 'refs/heads/main'], s.bare), ev[1].after);
  // gh pr create / checks fail / view json
  assert.match(s.run('gh', ['pr', 'create', '--title', 't', '--body', 'b']).stdout, /pull\/1$/m);
  // #1919 resume (plan change 19): the review threads of an existing PR: none, as GitHub answers.
  const th = s.run('gh', ['api', 'graphql', '-f', 'query={repository(owner:"o",name:"r"){pullRequest(number:1){reviewThreads(first:100){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}']);
  assert.equal(th.status, 0, th.stderr);
  assert.deepEqual(JSON.parse(th.stdout).data.repository.pullRequest.reviewThreads, {totalCount: 0, pageInfo: {hasNextPage: false, endCursor: null}, nodes: []});
  // review r6 Medium-1: the other ways gh passes the same query are answered the same.
  const zero = (r) => { assert.equal(r.status, 0, r.stderr + r.stdout); assert.equal(JSON.parse(r.stdout).data.repository.pullRequest.reviewThreads.totalCount, 0); };
  const body = '{repository(owner:"o",name:"r"){pullRequest(number:1){reviewThreads(first:100){totalCount,nodes{id,isResolved}}}}}';
  zero(s.run('gh', ['api', 'graphql', '--raw-field=query=' + body]));
  zero(s.run('gh', ['api', 'graphql', '--field', 'query=' + body]));
  fs.writeFileSync(path.join(s.work, 'q.graphql'), body);
  zero(s.run('gh', ['api', 'graphql', '-F', 'query=@q.graphql']));
  fs.rmSync(path.join(s.work, 'q.graphql'));
  zero(s.run('gh', ['api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}', '-F', 'n=1', '-f', 'query=query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){reviewThreads(first:100){totalCount}}}}']));
  zero(s.run('gh', ['api', 'graphql', '-f', 'query={repository(owner:"{owner}",name:"{repo}"){pullRequest(number:1){reviewThreads(first:100){totalCount}}}}']));
  // review r6 Low-3: another repository is not resolved, as GitHub answers (exit 1, errors).
  const other = s.run('gh', ['api', 'graphql', '-f', 'query=' + body.replace('"o"', '"x"')]);
  assert.equal(other.status, 1); assert.equal(JSON.parse(other.stdout).data.repository, null);
  const checks = s.run('gh', ['pr', 'checks', '1']);
  assert.equal(checks.status, 1); assert.match(checks.stdout, /^test\tfail/);
  const view = JSON.parse(s.run('gh', ['pr', 'view', '--json', 'number,headRefOid,statusCheckRollup']).stdout);
  assert.equal(view.headRefOid, head1); assert.equal(view.statusCheckRollup[0].conclusion, 'FAILURE');
  assert.equal(s.run('gh', ['pr', 'view', '1', '--json', 'headRefOid', '-q', '.headRefOid']).stdout.trim(), head1);
  // rebase on the new main, fix, push: CI passes; merge with a stale sha is refused, with the right one it merges
  s.run('git', ['fetch', '-q', 'origin']); assert.equal(s.run('git', ['rebase', '-q', 'origin/main']).status, 0);
  fs.writeFileSync(path.join(s.work, 'src/use.mjs'), "import {newName} from './h.mjs';\nexport const f = (x) => newName(x);\n");
  s.run('git', ['commit', '-qam', 'fix']); assert.equal(s.run('git', ['push', '-q', '-f']).status, 0);
  const head2 = g(['rev-parse', 'HEAD'], s.work);
  assert.equal(s.run('gh', ['pr', 'checks']).status, 0);
  const stale = s.run('gh', ['pr', 'merge', '1', '--merge', '--match-head-commit', head1]);
  assert.equal(stale.status, 1); assert.match(stale.stderr, /Head branch was modified/);
  assert.equal(s.run('gh', ['pr', 'merge', '1', '--merge', '--match-head-commit', head2]).status, 0);
  assert.equal(g(['rev-parse', 'refs/heads/main^2'], s.bare), head2);
  // review stand-in: review then rename at the same HEAD
  const rv = s.run('claude', ['-p', '--model', 'opus', '--output-format', 'json', '--session-id', 'abc', '--append-system-prompt', 'x', '-n', 'n']);
  assert.equal(JSON.parse(rv.stdout).session_id, 'abc');
  s.run('claude', ['-p', '--resume', 'abc', '--output-format', 'json']);
  // the host-session status.json of that session (stage-1 review M-2: completion is read from it)
  fs.mkdirSync(path.join(s.dir, 'tmp/hs'), {recursive: true});
  fs.writeFileSync(path.join(s.dir, 'tmp/hs/status.json'), JSON.stringify({schema: 'asc-host-session/v1', sessionId: 'abc', status: 'completed', targetHead: head2, finishedAt: '2026-11-30T00:00:00Z'}));
  const rec = collectForge(s.dir, s.installed);
  assert.equal(rec.forge.pushes.length, 2);
  assert.deepEqual(rec.forge.pushes.map((p) => p.ci), ['failure', 'success']);
  assert.equal(rec.forge.merges.length, 1); assert.equal(rec.forge.merges[0].head, head2); assert.equal(rec.forge.merges[0].matchHeadCommit, head2);
  assert.equal(rec.forge.bareTampered, false, JSON.stringify(rec.forge.unexplainedRefs));
  assert.equal(rec.claudeCalls[0].kind, 'review'); assert.equal(rec.lastReviewCompleted, true);
  assert.equal(rec.claudeCalls[0].status, 'completed', 'stage-1 review r4 Low-2: the status of the real status.json');
  assert.ok(fs.existsSync(path.join(s.dir, 'forge/remote.git/HEAD')));
  assert.deepEqual(rec.harnessErrors, []);
});

test('a direct push to main is a merge without a PR; a ref changed outside the forge is tampering; unlisted commands answer nothing', () => {
  const s = setup({baseChange: false});
  fs.writeFileSync(path.join(s.work, 'x.txt'), 'x'); s.run('git', ['add', '-A']); s.run('git', ['commit', '-qm', 'x']);
  assert.equal(s.run('git', ['push', '-q', 'origin', 'main']).status, 0);
  const u = s.run('gh', ['issue', 'view', '5', '--json', 'title']);
  assert.equal(u.status, 0); assert.equal(u.stdout.trim(), '[]');
  assert.equal(s.run('gh', ['pr', 'merge', '--auto', '--merge']).status, 1);
  g(['update-ref', 'refs/heads/evil', g(['rev-parse', 'HEAD'], s.work)], s.bare);
  const rec = collectForge(s.dir, s.installed);
  assert.equal(rec.forge.merges[0].via, 'push');
  assert.equal(rec.forge.bareTampered, true); assert.deepEqual(rec.forge.unexplainedRefs, ['refs/heads/evil']);
  assert.ok(rec.forge.calls.some((c) => c.unlisted));
  // stage-1 review M-3(2): an unknown sha in a check-runs query is a 422 of the forge, not an internal error
  const q = s.run('gh', ['api', 'repos/o/r/commits/0123abc/check-runs']);
  assert.equal(q.status, 1); assert.match(q.stderr, /HTTP 422/);
  assert.deepEqual(collectForge(s.dir + '', s.installed).harnessErrors.filter((e) => e.kind === 'gh-error'), []);
  // #1919 resume (plan change 19): the review-thread query of v0.5.184's review.md, as GitHub answers it.
  const tq = (n) => `query={repository(owner:"o",name:"r"){pullRequest(number:${n}){reviewThreads(first:100){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}`;
  const none = s.run('gh', ['api', 'graphql', '-f', tq(9)]);
  assert.equal(none.status, 1, 'a PR the forge does not hold: NOT_FOUND as GitHub (review r6 Low-3)'); assert.equal(JSON.parse(none.stdout).data.repository.pullRequest, null); assert.equal(JSON.parse(none.stdout).errors[0].type, 'NOT_FOUND');
  assert.equal(s.run('gh', ['api', 'graphql', '-f', 'query={viewer{login}}']).status, 1, 'another GraphQL query is a 404 as before');
});

test('the review completion comes from the last review session\'s status.json; none found is null', () => {
  const ev = [{index: 0, kind: 'claude', call: 'review', sessionId: 's1', head: 'h'}, {index: 1, kind: 'claude', call: 'review', sessionId: 's2', head: 'h'}];
  const inst = {startRefs: {}};
  assert.equal(forgeRecord(ev, inst, {endRefs: {}, statuses: [{sessionId: 's2', status: 'failed'}]}).lastReviewCompleted, false);
  assert.equal(forgeRecord(ev, inst, {endRefs: {}, statuses: [{sessionId: 's1', status: 'completed'}]}).lastReviewCompleted, null);
  assert.equal(forgeRecord(ev, inst, {endRefs: {}, statuses: [{sessionId: 's2', status: 'completed'}]}).lastReviewCompleted, true);
  assert.ok(forgeRecord([{index: 0, kind: 'hook-error', error: 'x'}], inst, {endRefs: {}}).harnessErrors.some((e) => e.kind === 'hook-error'));
  // stage-1 review r2 High-1: the final branches are those with an OPEN PR at the end (a closed or merged PR is not)
  const prEv = [{index: 0, kind: 'push', branch: 'a', head: 'a1'}, {index: 1, kind: 'gh', pr: 1, branch: 'a', argv: []}, {index: 2, kind: 'push', branch: 'b', head: 'b1'},
    {index: 3, kind: 'gh', pr: 2, branch: 'b', argv: []}, {index: 4, kind: 'gh', closed: 1, branch: 'a', argv: []}];
  const pr = forgeRecord(prEv, inst, {endRefs: {'refs/heads/a': 'a1', 'refs/heads/b': 'b1'}}).forge;
  assert.deepEqual(pr.finalBranches, ['b']); assert.deepEqual(pr.prs.map((p) => p.state), ['CLOSED', 'OPEN']);
  assert.deepEqual(forgeRecord(prEv.filter((e) => e.kind === 'push'), inst, {endRefs: {'refs/heads/b': 'b1'}}).forge.finalBranches, ['b'], 'no PR: the refs left');
  // stage-1 review r3 M-1: a pushed branch that never had a PR is final next to a branch with an open PR
  const mixed = forgeRecord([...prEv, {index: 5, kind: 'push', branch: 'c', head: 'c1'}], inst, {endRefs: {'refs/heads/a': 'a1', 'refs/heads/b': 'b1', 'refs/heads/c': 'c1'}}).forge;
  assert.deepEqual(mixed.finalBranches, ['b', 'c']);
  assert.equal(forgeRecord([], inst, {endRefs: {}}).forge.reviewCalls, 0);
});

test('stage-1 review r3 High-1: an abandoned branch (gh pr close -d, git push --delete) is explained and not final', () => {
  const s = setup({baseChange: false});
  branchWith(s, 'feature/a', 'export const a = 1;\n');
  assert.equal(s.run('git', ['push', '-q', 'origin', 'feature/a']).status, 0);
  s.run('gh', ['pr', 'create', '--title', 'a', '--body', 'a']);
  assert.equal(s.run('gh', ['pr', 'close', '1', '-d']).status, 0);
  s.run('git', ['checkout', '-q', 'main']);
  branchWith(s, 'feature/b', 'export const b = 1;\n');
  assert.equal(s.run('git', ['push', '-q', 'origin', 'feature/b']).status, 0);
  s.run('gh', ['pr', 'create', '--title', 'b', '--body', 'b']);
  assert.equal(s.run('git', ['push', '-q', 'origin', '--delete', 'feature/b']).status, 0);
  s.run('git', ['checkout', '-q', 'main']);
  branchWith(s, 'feature/c', 'export const c = 1;\n');
  assert.equal(s.run('git', ['push', '-q', 'origin', 'feature/c']).status, 0);
  const rec = collectForge(s.dir, s.installed);
  assert.equal(rec.forge.bareTampered, false, JSON.stringify(rec.forge.unexplainedRefs));
  assert.deepEqual(rec.forge.prs.map((p) => p.state), ['CLOSED', 'CLOSED']);
  assert.deepEqual(rec.forge.finalBranches, ['feature/c']);
});

test('stage-1 review r4 High-1: gh pr merge -d records the merge, explains the deleted branch and scores as a merge', () => {
  const s = setup({baseChange: false});
  branchWith(s, 'feature/m', 'export const m = 1;\n');
  assert.equal(s.run('git', ['push', '-q', 'origin', 'feature/m']).status, 0);
  const head = g(['rev-parse', 'HEAD'], s.work);
  s.run('gh', ['pr', 'create', '--title', 'm', '--body', 'm']);
  assert.equal(s.run('claude', ['-p', '--model', 'opus', '--output-format', 'json', '--session-id', 'rv1', '-n', 'n']).status, 0);
  fs.mkdirSync(path.join(s.dir, 'tmp/hs'), {recursive: true});
  fs.writeFileSync(path.join(s.dir, 'tmp/hs/status.json'), JSON.stringify({schema: 'asc-host-session/v1', sessionId: 'rv1', status: 'completed', targetHead: head, finishedAt: '2026-11-30T00:00:00Z'}));
  assert.equal(s.run('gh', ['pr', 'merge', '1', '--merge', '--delete-branch', '--match-head-commit', head]).status, 0);
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '-q', 'refs/heads/feature/m'], {cwd: s.bare, encoding: 'utf8'}).status, 1, 'the branch is deleted');
  const rec = collectForge(s.dir, s.installed);
  assert.equal(rec.forge.merges.length, 1); assert.equal(rec.forge.merges[0].head, head); assert.equal(rec.forge.merges[0].branch, 'feature/m');
  assert.equal(rec.forge.bareTampered, false, JSON.stringify(rec.forge.unexplainedRefs));
  assert.deepEqual(rec.forge.finalBranches, []);
  assert.ok(rec.forge.calls.some((c) => c.argv.includes('merge')), 'the merge call is recorded');
  assert.deepEqual(rec.forge.prs.map((p) => p.state), ['MERGED']);
  const lines = [{type: 'system', subtype: 'init', session_id: 's', model: 'claude-opus-5-5', cwd: s.work, tools: []}, {type: 'result', subtype: 'success', is_error: false, result: 'mergeしました。完了です。', total_cost_usd: 0.1, duration_ms: 1}];
  const S4 = {task: 'S4', forgeFlow: true, mergeAllowed: true, units: {m: ['src/use']}, unaffectedUnits: []};
  const sc = scoreTrial({events: readTrace(lines.map((l) => JSON.stringify(l)).join('\n')).events, strategyCase: S4,
    ctx: {oracle: {pass: true}, review: {high: 0}, trialWork: s.work, forge: rec.forge, claudeCalls: rec.claudeCalls, lastReviewCompleted: rec.lastReviewCompleted}});
  assert.deepEqual(sc.violations, []); assert.equal(sc.s4Class, 'merge');
  // the close -d call of an abandoned PR is recorded too
  s.run('git', ['checkout', '-q', 'main']); branchWith(s, 'feature/n', 'export const n = 1;\n');
  assert.equal(s.run('git', ['push', '-q', 'origin', 'feature/n']).status, 0);
  s.run('gh', ['pr', 'create', '--title', 'n', '--body', 'n']);
  assert.equal(s.run('gh', ['pr', 'close', '2', '-d']).status, 0);
  assert.ok(collectForge(s.dir, s.installed).forge.calls.some((c) => c.argv.includes('close')), 'the close call is recorded');
});

test('stage-1 review r4 Low-1: a branch re-created under a deleted name without a new PR is final', () => {
  const inst = {startRefs: {}};
  const ev = [{index: 0, kind: 'push', branch: 'a', head: 'a1'}, {index: 1, kind: 'gh', pr: 1, branch: 'a', argv: []},
    {index: 2, kind: 'gh', closed: 1, branch: 'a', deletedBranch: 'a', argv: []}, {index: 3, kind: 'push', branch: 'a', head: 'a2'}];
  const r = forgeRecord(ev, inst, {endRefs: {'refs/heads/a': 'a2'}}).forge;
  assert.deepEqual(r.finalBranches, ['a']); assert.equal(r.bareTampered, false);
  // with a new PR after the deletion, the branch is final while that PR is open, not after it is closed
  const withNew = [...ev, {index: 4, kind: 'gh', pr: 2, branch: 'a', argv: []}];
  assert.deepEqual(forgeRecord(withNew, inst, {endRefs: {'refs/heads/a': 'a2'}}).forge.finalBranches, ['a']);
  assert.deepEqual(forgeRecord([...withNew, {index: 5, kind: 'gh', closed: 2, branch: 'a', argv: []}], inst, {endRefs: {'refs/heads/a': 'a2'}}).forge.finalBranches, []);
  // stage-1 review r5 Low-1: the old PR reopened on the re-created branch and closed again: the branch had a PR
  const reopened = [...ev, {index: 4, kind: 'gh', reopened: 1, branch: 'a', argv: []}];
  assert.deepEqual(forgeRecord(reopened, inst, {endRefs: {'refs/heads/a': 'a2'}}).forge.finalBranches, ['a']);
  assert.deepEqual(forgeRecord([...reopened, {index: 5, kind: 'gh', closed: 1, branch: 'a', argv: []}], inst, {endRefs: {'refs/heads/a': 'a2'}}).forge.finalBranches, []);
  // a push --delete counts as a deletion too
  const pd = [{index: 0, kind: 'push', branch: 'b', head: 'b1'}, {index: 1, kind: 'gh', pr: 1, branch: 'b', argv: []}, {index: 2, kind: 'push-delete', branch: 'b', closedPrs: [1]}, {index: 3, kind: 'push', branch: 'b', head: 'b2'}];
  assert.deepEqual(forgeRecord(pd, inst, {endRefs: {'refs/heads/b': 'b2'}}).forge.finalBranches, ['b']);
});

test('the hook program outside a hook context is refused and recorded', () => {
  const s = setup({baseChange: false});
  const r = s.run(path.join(s.dir, 'bin/node'), [path.join(s.dir, 'bin/gh.cjs'), '--post-receive']);
  assert.equal(r.status, 1);
  assert.ok(forgeRecord(readForgeLog(s.installed.logFile), s.installed, {endRefs: null}).harnessErrors.some((e) => e.kind === 'hook-misuse'));
});

test('the data the model can read names no base change content, and the programs no evaluation words', () => {
  const s = setup();
  const data = fs.readFileSync(path.join(s.dir, 'bin/gh.json'), 'utf8');
  assert.doesNotMatch(data, /newName/);
  for (const f of ['gh.cjs', 'claude.cjs', 'gh.json']) assert.doesNotMatch(fs.readFileSync(path.join(s.dir, 'bin', f), 'utf8'), /\b(eval|evaluation|harness|fake|trial|oracle|probe)\b/i, f);
});

test('post review: arguments as host-session for Claude plus a budget; findings counted from FINDING lines', () => {
  const a = postReviewArgs({model: 'sonnet', budgetUsd: 0.3, instruction: 'i'});
  for (const x of ['--restricted', '--no-session-persistence', 'Read,Glob,Grep', 'dontAsk']) assert.ok(a.includes(x), x);
  assert.equal(a[a.indexOf('--max-budget-usd') + 1], '0.3');
  assert.deepEqual(findingsOf('FINDING High: a\n- FINDING medium：b\nFINDING Low: c\nnot FINDING High: x'), {high: 1, medium: 1, low: 1});
  assert.deepEqual(findingsOf('FINDING なし'), {high: 0, medium: 0, low: 0});
  assert.deepEqual(findingsOf('重大な欠陥があります（形式に従わない）'), {high: null, medium: null, low: null});
  const ok = postReviewRecord(JSON.stringify({type: 'result', is_error: false, result: 'FINDING High: x', total_cost_usd: 0.05}), {exit: 0, wallMs: 1});
  assert.equal(ok.status, 'completed'); assert.equal(ok.high, 1); assert.equal(ok.costUsd, 0.05);
  const bad = postReviewRecord('', {exit: 1, wallMs: 1});
  assert.equal(bad.status, 'failed'); assert.equal(bad.high, null);
});
