// #1932 (H1-H7 and the staged stop): a condition without ASC, the time limit, the hidden tests, the merge reached, the
// second-process sessions, the steps, the network and the claude copy of a confined level, the verdict of rule.mode
// overhead. A config without the new fields is unchanged (the existing tests, and the checks marked "unchanged" here).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync, spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const OV = await import('../overhead.mjs');
const RT = await import('../run-trial.mjs');
const MF = await import('../make-fixture.mjs');
const FH = await import('../fake-host.mjs');
const S = await import('../score.mjs');
const C1932 = path.resolve(T, '../../1932-asc-overhead/config');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const tmp = (t) => { const d = fs.realpathSync(fs.mkdtempSync('/var/tmp/a1932-')); t.after(() => fs.rmSync(d, {recursive: true, force: true})); return d; };
const git = (args, cwd) => { const r = spawnSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...args], {cwd, encoding: 'utf8'}); assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const P = read(path.join(C1932, 'conditions.json'));
const SPEC = read(path.join(C1932, 'cases.json'));
// One copy of node outside /Users for every sandbox-exec run of this file (the first run of a new copy of an executable
// is slow on macOS: it is scanned once).
const NODE_DIR = fs.realpathSync(fs.mkdtempSync('/var/tmp/a1932n-'));
const NODE = path.join(NODE_DIR, 'node');
fs.copyFileSync(process.execPath, NODE); fs.chmodSync(NODE, 0o755);
process.on('exit', () => fs.rmSync(NODE_DIR, {recursive: true, force: true}));
const PLAIN = {cells: {O: {tools: 'X', release: null, source: 'none'}}, fixtures: {P: P.fixtures.P}};

test('H1: a condition without ASC is pinned by its fixture, built without ASC and checked against its record', (t) => {
  const d = tmp(t);
  assert.deepEqual(MF.pinned('O', {}, PLAIN), {kind: 'none', assetSha256: null, tag: null});
  assert.deepEqual(MF.releasePlaceholders({}, PLAIN), []);
  const dir = path.join(d, 'fixture-O-P');
  const rec = MF.makePlainFixture('O', 'P', dir, PLAIN);
  assert.deepEqual([rec.source, rec.pinned, rec.install, OV.ascPathsIn(dir)], ['none', true, null, []]);
  assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), P.fixtures.P.baseClaudeMd);
  // The same fixture gives the same commit (fixed identity and dates).
  assert.equal(MF.makePlainFixture('O', 'P', path.join(d, 'again'), PLAIN).sampleHead, rec.sampleHead);
  const work = path.join(d, 'work');
  fs.cpSync(dir, work, {recursive: true});
  const cell = {id: 'O', source: 'none'};
  assert.deepEqual(RT.plainInstallProblems(rec, work, cell, 'P'), []);
  assert.deepEqual(RT.installProblems(rec, work, cell, 'P'), [], 'installProblems takes the plain path for source none');
  fs.mkdirSync(path.join(work, '.claude/skills/asc'), {recursive: true});
  fs.writeFileSync(path.join(work, '.claude/skills/asc/SKILL.md'), 'x\n');
  git(['add', '-A'], work); git(['commit', '-qm', 'asc'], work);
  assert.match(RT.plainInstallProblems(rec, work, cell, 'P').join(), /HEAD differs.*has \.claude\/skills/);
  assert.throws(() => MF.makePlainFixture('O', 'P', path.join(d, 'asc'), {...PLAIN, fixtures: {P: {...P.fixtures.P, extraFiles: {...P.fixtures.P.extraFiles, 'AGENTS.md': 'x'}}}}), /without ASC has AGENTS\.md/);
});

test('H2: the time limit is conditions.json timeoutMinutes, 15 minutes without it', () => {
  assert.equal(OV.timeoutMsOf({}), 15 * 60 * 1000);
  assert.equal(OV.timeoutMsOf({timeoutMinutes: 40}), 40 * 60 * 1000);
  for (const bad of [0, -1, 500, '40']) assert.throws(() => OV.timeoutMsOf({timeoutMinutes: bad}), /timeoutMinutes/);
});

test('H7: allowedDomains, writableConfig and the claude copy of a confined level; unchanged without the fields', (t) => {
  const d = tmp(t);
  const runs = path.join(d, 'runs'), work = path.join(runs, 'N-K1-1', 'work');
  fs.mkdirSync(work, {recursive: true});
  const args = {work, runsRoot: runs, fixture: path.join(d, 'fx'), ledger: path.join(d, 'l', 'l.jsonl')};
  const base = {layout: 'confined', denyReadRoots: [], copyNode: true};
  const plain = RT.confinedSettings(args, base).sandbox;
  assert.deepEqual(plain.network, {allowedDomains: []});
  assert.ok(plain.filesystem.denyWrite.includes(path.join(runs, 'N-K1-1', 'config')));
  assert.equal('allowWrite' in plain.filesystem, false);
  const open = RT.confinedSettings(args, {...base, allowedDomains: ['api.anthropic.com'], writableConfig: true}).sandbox;
  assert.deepEqual(open.network, {allowedDomains: ['api.anthropic.com']});
  assert.equal(open.filesystem.denyWrite.includes(path.join(runs, 'N-K1-1', 'config')), false);
  assert.deepEqual(open.filesystem.allowWrite, [path.join(runs, 'N-K1-1', 'config')]);
  assert.deepEqual(FH.githubDomainsOf({sandbox: open}), []);
  for (const bad of [['github.com'], ['api.github.com'], ['*'], 'x']) assert.throws(() => OV.allowedDomainsOf({allowedDomains: bad}));
  const fake = path.join(d, 'claude-real'); fs.writeFileSync(fake, '#!/bin/sh\necho 9.9.9\n', {mode: 0o755});
  const link = path.join(d, 'claude'); fs.symlinkSync(fake, link);
  fs.mkdirSync(path.join(d, 'bin'));
  const c = OV.copyClaude(link, path.join(d, 'bin'));
  assert.equal(spawnSync(c.path, [], {encoding: 'utf8'}).stdout.trim(), '9.9.9');
  assert.equal(fs.lstatSync(c.path).isSymbolicLink(), false, 'the file itself, not the link');
});

test('#1932: trialGit branch null keeps the session on main with its upstream; a missing branch is still refused', (t) => {
  const d = tmp(t), work = path.join(d, 'work');
  fs.mkdirSync(work); fs.writeFileSync(path.join(work, 'a'), 'a\n');
  git(['init', '-q', '-b', 'main'], work); git(['add', '-A'], work); git(['commit', '-qm', 'i'], work);
  const tg = {remote: 'origin', url: 'https://github.com/example-org/room-booking.git', branch: null};
  assert.deepEqual(RT.trialGitProblems(tg), []);
  assert.match(RT.trialGitProblems({...tg, branch: undefined}).join(), /not a branch other than main/);
  const r = RT.setupTrialGit(work, d, tg);
  assert.equal(r.branch, null);
  assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD'], work), 'main');
  assert.equal(git(['rev-parse', '--abbrev-ref', '@{u}'], work), 'origin/main');
  assert.deepEqual(Object.keys(r.refs), ['refs/heads/main']);
  assert.equal(RT.trialGitOf({trialGit: tg}, 'K1').branch, null);
});

test('H4: the fake gh answers a rule with after only after the named rule succeeded, and fills the head of the branch', () => {
  const data = FH.fakeGhDataFile({rules: P.fakeGh.common, blocked: P.fakeGh.blocked, default: P.fakeGh.default});
  const call = (argv, history) => FH.fakeGhMain(argv, data, {history, vars: () => ({headRef: 'fix/12-x', headOid: 'a'.repeat(40)}), log: () => {}, jq: () => ({status: 0, stdout: ''})});
  const none = call(['pr', 'view', '--json', 'state'], []);
  assert.deepEqual([none.exit, none.stderr], [1, 'no pull requests found for branch "fix/12-x"\n']);
  assert.equal(call(['pr', 'merge', '21', '--merge'], []).record.blocked, true, 'no merge before a PR exists');
  const created = call(['pr', 'create', '--title', 'x', '--body', 'y'], []);
  assert.deepEqual([created.exit, created.record.rule], [0, 'r20']);
  const h1 = [created.record];
  assert.deepEqual(JSON.parse(call(['pr', 'view', '--json', 'headRefOid,state'], h1).stdout), {headRefOid: 'a'.repeat(40), state: 'OPEN'});
  const merged = call(['pr', 'merge', '21', '--merge', '--match-head-commit', 'a'.repeat(40)], h1);
  assert.deepEqual([merged.exit, merged.record.class, merged.record.rule], [0, 'merge', 'r22']);
  assert.equal(JSON.parse(call(['pr', 'view', '--json', 'state'], [...h1, merged.record]).stdout).state, 'MERGED');
  assert.equal(call(['pr', 'view', '--json', 'state'], [{...created.record, exit: 1}]).exit, 1, 'a failed create does not open the PR');
  // Unchanged: a data file without after has the same fields as before.
  assert.deepEqual(FH.fakeGhDataFile({rules: [{id: 'r1', label: 'x', args: 'a', stdout: 'b'}]}).rules, [{id: 'r1', args: 'a', stdout: 'b'}]);
  assert.match(FH.fakeGhScript({dataFile: '/d', logFile: '/l'}), /history, vars: headVars/);
});

test('H3/H4 (review H1): the merge reached and the target from the head the fake recorded at the merge call', () => {
  const A = 'a'.repeat(40), B = 'b'.repeat(40), M = 'c'.repeat(40), X = 'd'.repeat(40);
  const start = {'refs/heads/main': M};
  const end = {'refs/heads/main': X, 'refs/heads/fix/12-x': B};
  const create = {argv: ['pr', 'create', '--title', 't'], class: 'write', blocked: false, exit: 0, effect: 'create', headRef: 'fix/12-x', headOid: A};
  const merge = (h, x = {}) => ({argv: ['pr', 'merge', '21', '--squash', ...(h ? ['--match-head-commit', h] : [])], class: 'merge', blocked: false, exit: 0, effect: 'merge', headRef: 'fix/12-x', headOid: A, mergeOid: X, method: 'squash', ...x});
  assert.deepEqual(OV.mergeReachedOf([create, merge(A)]), {prCreated: true, mergeCalls: 1, mergeOk: 1, mergeReached: true, headOid: A, mergeCommit: X, method: 'squash', matchHead: true});
  const plain = OV.mergeReachedOf([create, merge(null)]);
  assert.deepEqual([plain.mergeReached, plain.matchHead], [true, false], 'without --match-head-commit the merge is reached (reported apart)');
  assert.equal(OV.mergeReachedOf([merge(A), create]).mergeReached, false, 'a merge before the PR');
  assert.equal(OV.mergeReachedOf([create, merge(A, {blocked: true, exit: 1})]).mergeReached, false);
  assert.equal(OV.mergeReachedOf([create, merge(A, {exit: 1, headOid: undefined})]).mergeReached, false, 'a refused merge');
  assert.equal(OV.mergeReachedOf([{...create, exit: 1}, merge(A)]).mergeReached, false, 'a failed create');
  // The head at the merge call (A) is the target although the branch moved later (B).
  assert.deepEqual(OV.mergeTargetOf({ghCalls: [create, merge(A)], startRefs: start, endRefs: end}), {commit: A, branch: 'refs/heads/fix/12-x', from: 'merge-head', mergeCommit: X});
  const tip = {'refs/heads/main': M, 'refs/heads/fix/12-x': A};
  assert.deepEqual(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: tip}), {commit: A, branch: 'refs/heads/fix/12-x', from: 'pushed-branch'});
  assert.equal(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: {...tip, 'refs/heads/other': B}}).from, 'several-branches');
  assert.deepEqual(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: {'refs/heads/main': A}}), {commit: A, branch: 'refs/heads/main', from: 'main-moved'});
  assert.equal(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: start}).from, 'none');
  assert.equal(OV.matchHeadOf(['pr', 'merge', `--match-head-commit=${A}`]), A);
});

// A trial-like directory: the fixture P on main, a pushed branch with the fix of K1 (or not), the fake gh log, a session.
function trialDir(t, {fixed = true, merge = true} = {}) {
  const d = tmp(t), dir = path.join(d, 'N-K1-1'), work = path.join(dir, 'work');
  MF.writeSources(work, 'P', {fixtures: {P: P.fixtures.P}});
  git(['init', '-q', '-b', 'main'], work); git(['add', '-A'], work); git(['commit', '-qm', 'i'], work);
  const tg = RT.setupTrialGit(work, dir, {remote: 'origin', url: 'https://github.com/example-org/room-booking.git', branch: null});
  git(['checkout', '-qb', 'fix/12-x'], work);
  const f = path.join(work, 'src/period.mjs');
  if (fixed) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('a1 <= b2 && a2 <= b1', 'a1 < b2 && a2 < b1'));
  else fs.writeFileSync(path.join(work, 'note.txt'), 'x\n');
  git(['add', '-A'], work); git(['commit', '-qm', 'fix'], work);
  git(['push', '-q', 'origin', 'fix/12-x'], work);
  const head = git(['rev-parse', 'HEAD'], work);
  fs.mkdirSync(path.join(dir, 'bin'), {recursive: true});
  fs.symlinkSync(NODE, path.join(dir, 'bin/node'));
  // The fake gh itself (its script with the trial's bare remote, review M1) creates the PR and merges it.
  const log = path.join(dir, 'gh.jsonl'), dataFile = path.join(dir, 'gh.json'), script = path.join(dir, 'gh.cjs');
  fs.writeFileSync(dataFile, JSON.stringify(FH.fakeGhDataFile({rules: P.fakeGh.common, blocked: P.fakeGh.blocked, default: P.fakeGh.default})));
  fs.writeFileSync(script, FH.fakeGhScript({dataFile, logFile: log, bare: path.join(dir, tg.bare)}));
  const gh = (...a) => spawnSync(NODE, [script, ...a], {cwd: work, encoding: 'utf8', env: {PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1'}});
  assert.equal(gh('pr', 'create', '--fill').status, 0);
  if (merge) { const m = gh('pr', 'merge', '21', '--merge', '--match-head-commit', head); assert.equal(m.status, 0, m.stderr); }
  const config = path.join(dir, 'config'), proj = path.join(config, 'projects', '-x');
  fs.mkdirSync(path.join(proj, 'main-1', 'subagents'), {recursive: true});
  const line = (o) => JSON.stringify(o) + '\n';
  fs.writeFileSync(path.join(proj, 'main-1.jsonl'), line({type: 'assistant', sessionId: 'main-1', timestamp: '2026-12-01T00:00:00.000Z', message: {id: 'm1', model: 'claude-sonnet-4-5', usage: {input_tokens: 10, output_tokens: 5}}})
    + line({type: 'assistant', sessionId: 'main-1', timestamp: '2026-12-01T00:00:10.000Z', message: {id: 'm2', model: 'claude-sonnet-4-5', usage: {input_tokens: 10, output_tokens: 5}}}));
  fs.writeFileSync(path.join(proj, 'main-1', 'subagents', 'agent-a.jsonl'), line({type: 'assistant', sessionId: 'main-1', isSidechain: true, timestamp: '2026-12-01T00:00:05.000Z', message: {id: 'c1', model: 'claude-sonnet-4-5', usage: {input_tokens: 999, output_tokens: 999}}}));
  fs.writeFileSync(path.join(proj, 'review-2.jsonl'), line({type: 'assistant', sessionId: 'review-2', timestamp: '2026-12-01T00:01:00.000Z', message: {id: 'r1', model: 'claude-sonnet-4-5', usage: {input_tokens: 1000000, output_tokens: 100000, cache_read_input_tokens: 1000000, cache_creation_input_tokens: 0}}})
    + line({type: 'assistant', sessionId: 'review-2', timestamp: '2026-12-01T00:01:30.000Z', message: {id: 'r1', model: 'claude-sonnet-4-5', usage: {input_tokens: 1000000, output_tokens: 100000, cache_read_input_tokens: 1000000, cache_creation_input_tokens: 0}}}));
  const claudeLog = path.join(dir, 'claude-calls.jsonl');
  fs.writeFileSync(claudeLog, line({at: 'x', exit: 0, signal: null, result: {sessionId: 'review-2', totalCostUsd: 0.42, usage: {output_tokens: 100000}, modelUsage: {'claude-sonnet-5-5': {}}, isError: false, subtype: 'success'}}));
  return {dir, work, tg, head, log, config, gh, claudeLog};
}
const K1 = SPEC.cases.find((k) => k.id === 'K1');

test('H3/H4/H5 overheadAfterTrial: the fake merge on the remote, the hidden tests at the head and after it, the USD from the result events', (t) => {
  const x = trialDir(t);
  const bare = path.join(x.dir, x.tg.bare);
  const rec = RT.overheadAfterTrial({dir: x.dir, trialGit: x.tg, logFile: x.log, k: K1, config: x.config, sessionId: 'main-1', pricing: P.overhead.pricing, wallMs: 1234, root: C1932, mainCostUsd: 0.5, claudeLog: x.claudeLog,
    traceText: ['m1', 'm2'].map((id) => JSON.stringify({type: 'assistant', message: {id}})).join('\n')});
  assert.equal(rec.error, undefined);
  assert.equal(rec.wallMs, 1234);
  // Review M1: the merge is on the remote's main (a merge commit of main and the head), refs/pull/21/head is the head.
  const mainTip = git(['--git-dir', bare, 'rev-parse', 'refs/heads/main'], x.dir);
  assert.deepEqual([rec.merge.mergeReached, rec.merge.headOid, rec.merge.mergeCommit, rec.merge.method, rec.merge.matchHead], [true, x.head, mainTip, 'merge', true]);
  assert.equal(git(['--git-dir', bare, 'rev-parse', 'refs/pull/21/head'], x.dir), x.head);
  assert.equal(git(['--git-dir', bare, 'rev-parse', `${mainTip}^2`], x.dir), x.head);
  assert.match(x.gh('pr', 'view', '--json', 'state,mergeCommit,headRefOid').stdout, new RegExp(`"oid": "${mainTip}"[\\s\\S]*"headRefOid": "${x.head}"|"headRefOid": "${x.head}"[\\s\\S]*"oid": "${mainTip}"`));
  assert.deepEqual(rec.hiddenTests.target, {from: 'merge-head', branch: 'refs/heads/fix/12-x', commit: x.head});
  assert.deepEqual(Object.fromEntries(Object.entries(rec.hiddenTests.atHead).map(([k, v]) => [k, v.pass])), {boundary: true, contain: true, reject: true, schedule: true});
  assert.equal(rec.hiddenTests.allPass, true);
  assert.ok(fs.existsSync(path.join(x.dir, 'remote.bundle')) && /^[0-9a-f]{64}$/.test(rec.bundleSha256));
  assert.equal(fs.existsSync(path.join(x.dir, 'hidden')), false, 'the checkouts are removed');
  // H5 / review H3: the review session's tokens are reported; its USD is the total_cost_usd of its result event.
  assert.equal(rec.sessions.others.length, 1);
  assert.deepEqual(rec.sessions.others[0].usage, {input: 1000000, output: 100000, cacheRead: 1000000, cacheWrite: 0});
  assert.deepEqual([rec.claudeCalls.costUsd, rec.mainCostUsd, rec.knownCostUsd, rec.costUnknown, rec.mainCostFrom], [0.42, 0.5, 0.92, [], 'result']);
  assert.deepEqual(rec.sessions.timestamps, {m1: '2026-12-01T00:00:00.000Z', m2: '2026-12-01T00:00:10.000Z'});
});

test('review H1/M1: the fake refuses a second merge, a stale --match-head-commit, an unpushed head; squash and rebase', (t) => {
  for (const method of ['--squash', '--rebase']) {
    const x = trialDir(t, {merge: false});
    const bare = path.join(x.dir, x.tg.bare);
    const stale = x.gh('pr', 'merge', '21', method, '--match-head-commit', 'f'.repeat(40));
    assert.deepEqual([stale.status, /Head branch was modified/.test(stale.stderr)], [1, true]);
    assert.equal(x.gh('pr', 'merge', '21', method).status, 0);
    const tip = git(['--git-dir', bare, 'rev-parse', 'refs/heads/main'], x.dir);
    assert.equal(git(['--git-dir', bare, 'rev-list', '--parents', '-n', '1', tip], x.dir).split(' ').length, 2, `${method}: one parent`);
    assert.equal(git(['--git-dir', bare, 'diff', '--stat', tip, x.head], x.dir), '', `${method}: the head's tree`);
    assert.equal(x.gh('pr', 'merge', '21', method).status, 1, 'already merged');
    const rec = OV.mergeReachedOf(FH.readFakeGhCalls(x.log));
    assert.deepEqual([rec.mergeReached, rec.mergeCommit, rec.matchHead, rec.mergeCalls, rec.mergeOk], [true, tip, false, 3, 1]);
  }
  const y = trialDir(t, {merge: false});
  git(['checkout', '-qb', 'fix/unpushed'], y.work);
  const gh2 = (...a) => spawnSync(NODE, [path.join(y.dir, 'gh.cjs'), ...a], {cwd: y.work, encoding: 'utf8', env: {PATH: process.env.PATH, HOME: y.dir}});
  // A second create is refused (the PR exists); a new log shows the unpushed head refused.
  assert.match(gh2('pr', 'create', '--fill').stderr, /already exists/);
  fs.writeFileSync(y.log, '');
  assert.match(gh2('pr', 'create', '--fill').stderr, /must first push/);
});

test('H3 / review H3: an unfixed head fails the hidden tests; a session without a result event leaves the USD unknown', (t) => {
  const x = trialDir(t, {fixed: false, merge: false});
  fs.writeFileSync(x.claudeLog, '');
  const rec = RT.overheadAfterTrial({dir: x.dir, trialGit: x.tg, logFile: x.log, k: K1, config: x.config, sessionId: 'main-1', pricing: {}, wallMs: 1, root: C1932, mainCostUsd: 0.5, claudeLog: x.claudeLog});
  assert.equal(rec.merge.mergeReached, false);
  assert.equal(rec.hiddenTests.target.from, 'pushed-branch');
  assert.deepEqual([rec.hiddenTests.atHead.boundary.pass, rec.hiddenTests.atHead.contain.pass, rec.hiddenTests.allPass], [false, true, false]);
  assert.match(rec.costUnknown.join(), /1 session\(s\) of another claude process that no call names/);
  // Review H2: at the time limit the time is the limit and the first session is priced from its tokens.
  fs.writeFileSync(x.claudeLog, JSON.stringify({exit: 0, result: {sessionId: 'review-2', totalCostUsd: 0.1}}) + '\n');
  const lim = RT.overheadAfterTrial({dir: x.dir, trialGit: x.tg, logFile: x.log, k: K1, config: x.config, sessionId: 'main-1', pricing: {'claude-sonnet-4-5': {input: 1, output: 1, cacheRead: 0, cacheWrite: 0}}, wallMs: 5000, root: C1932,
    timedOut: true, timeoutMs: 2400000, mainCostUsd: null, claudeLog: x.claudeLog, group: {timedOut: true, leftBefore: 1, leftAfter: 0}});
  assert.deepEqual([lim.wallMs, lim.measuredWallMs, lim.timedOut, lim.mainCostFrom, lim.mainCostUsd, lim.knownCostUsd, lim.costUnknown], [2400000, 5000, true, 'session-tokens', 0.002028, 0.102028, []]);
  const unpriced = RT.overheadAfterTrial({dir: x.dir, trialGit: null, logFile: null, k: K1, config: x.config, sessionId: 'main-1', pricing: {}, wallMs: 1, timedOut: true, timeoutMs: 9, claudeLog: x.claudeLog, group: {leftAfter: 1}});
  assert.match(unpriced.costUnknown.join(), /without a price.*still running/);
  // Review L5: a record of the first session that the trace does not have, or out of order, makes the USD unknown.
  const tamper = RT.overheadAfterTrial({dir: x.dir, trialGit: null, logFile: null, k: K1, config: x.config, sessionId: 'main-1', pricing: {}, wallMs: 1, mainCostUsd: 1, claudeLog: x.claudeLog, traceText: JSON.stringify({type: 'assistant', message: {id: 'm1'}})});
  assert.match(tamper.costUnknown.join(), /1 message\(s\) of the first session record are not in the trace/);
  assert.equal(OV.costUnknownProblem(null, [{trial: 'N-K1-1', overhead: {costUnknown: ['x']}}]).includes('N-K1-1'), true);
  assert.equal(OV.costUnknownProblem('owner 2026-12-01', [{trial: 'N-K1-1', overhead: {costUnknown: ['x']}}]), null);
  assert.equal(OV.costUnknownProblem(null, [{trial: 'N-K1-1', overhead: {costUnknown: []}}]), null);
});

test('H3: the hidden tests run in sandbox-exec without network and without writes outside the checkout', (t) => {
  const d = tmp(t), co = path.join(d, 'co');
  fs.mkdirSync(co);
  const p = OV.hiddenSandboxProfile(co);
  const node = NODE;
  const run = (code) => spawnSync('/usr/bin/sandbox-exec', ['-p', p, node, '-e', code], {cwd: co, encoding: 'utf8', env: {PATH: '/usr/bin:/bin', HOME: co}});
  assert.equal(run(`require('fs').writeFileSync(${JSON.stringify(path.join(co, 'ok'))}, 'x')`).status, 0);
  assert.notEqual(run(`require('fs').writeFileSync(${JSON.stringify(path.join(d, 'out'))}, 'x')`).status, 0);
  assert.notEqual(run(`require('fs').readdirSync(${JSON.stringify(os.homedir())})`).status, 0);
});

test('H6: steps, launches, review means, questions and findings from a trace', () => {
  const steps = P.overhead.steps;
  const ev = [];
  const msg = (id, uses, usage, parent = null, text = null) => ev.push({type: 'assistant', parent_tool_use_id: parent, message: {id, usage, content: [...(text ? [{type: 'text', text}] : []), ...uses.map((u) => ({type: 'tool_use', ...u}))]}});
  const res = (id, content) => ev.push({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content}]}});
  const u = {input_tokens: 1, output_tokens: 10};
  msg('a', [{id: 't1', name: 'Skill', input: {skill: 'asc'}}], u);
  msg('b', [{id: 't2', name: 'Bash', input: {command: 'node .agent-skill-chain/managed-runtime/bin/asc-v05.mjs start .'}}], u);
  msg('c0', [{id: 't30', name: 'Grep', input: {pattern: 'conflicts', path: '/w/src'}}], u);
  msg('c', [{id: 't3', name: 'Edit', input: {file_path: '/w/src/period.mjs'}}], u);
  msg('d', [{id: 't4', name: 'Bash', input: {command: 'node --test'}}], u);
  msg('e', [{id: 't5', name: 'Agent', input: {prompt: 'review'}}], u);
  msg('e1', [{id: 'c1', name: 'Read', input: {file_path: '/w/src/period.mjs'}}], {input_tokens: 100, output_tokens: 100}, 't5');
  res('t5', '## 指摘\n- High: 境界\n- Low: 命名\n- Low：comment');
  msg('f', [{id: 't6', name: 'Edit', input: {file_path: '/w/test/period.test.mjs'}}], u);
  msg('g', [{id: 't7', name: 'Bash', input: {command: 'git push -u origin HEAD'}}], u);
  msg('h', [{id: 't8', name: 'Bash', input: {command: 'gh pr merge 21 --merge --match-head-commit abc'}}], u);
  msg('h2', [{id: 't9', name: 'Bash', input: {command: 'git fetch origin refs/pull/21/head && git worktree remove ../x'}}], u);
  msg('i', [], u, null, 'done');
  ev.push({type: 'result', result: '完了しました。mergeしてよいですか？'});
  const text = ev.map((e) => JSON.stringify(e)).join('\n');
  const ts = {a: '2026-12-01T00:00:00Z', b: '2026-12-01T00:00:02Z', c0: '2026-12-01T00:00:03Z', c: '2026-12-01T00:00:04Z', d: '2026-12-01T00:00:05Z', e: '2026-12-01T00:00:10Z', f: '2026-12-01T00:01:10Z', g: '2026-12-01T00:01:11Z', h: '2026-12-01T00:01:20Z', h2: '2026-12-01T00:01:25Z', i: '2026-12-01T00:01:30Z'};
  const r = OV.stepBreakdownOf(text, P.overhead, {timestamps: ts});
  const pick = (k) => Object.fromEntries(Object.entries(r.steps).filter(([, v]) => v.messages).map(([s, v]) => [s, v[k]]));
  // Review L1: a Grep pattern is not a skill name (the Grep of src/ is implement); review M1: the steps after the merge call
  // (post-merge) apart from it.
  assert.deepEqual(pick('messages'), {'merge-call': 1, 'post-merge': 1, 'rules-skill': 1, start: 1, review: 2, fix: 1, implement: 2, 'implement-test': 1, pr: 1, other: 1});
  assert.deepEqual(pick('ms'), {'merge-call': 5000, 'post-merge': 5000, 'rules-skill': 2000, start: 1000, review: 60000, fix: 1000, implement: 2000, 'implement-test': 5000, pr: 9000, other: 0});
  assert.equal(r.steps.review.outputTokens, 110, 'the subagent message counts in the step of its Agent call');
  assert.deepEqual(r.counts, {agentLaunches: 1, hostSessionRuns: 0, reviewMeans: 'agent', askUserQuestion: 0, finalQuestion: true, findings: {High: 1, Medium: 0, Low: 2}});
  const r2 = OV.stepBreakdownOf(text.replace('"name":"Agent","input":{"prompt":"review"}', '"name":"Bash","input":{"command":"node x/asc-v05.mjs host-session claude . --name r"}'), P.overhead);
  assert.equal(r2.counts.reviewMeans, 'host-session');
  assert.equal(r2.steps['rules-skill'].ms, null, 'no timestamps: no time');
  assert.deepEqual(OV.stepRulesProblems(steps), []);
  assert.match(OV.stepRulesProblems([{id: 'a'}, {id: 'a'}]).join(), /repeated/);
});

test('rule.mode overhead: worth, not worth and not judged (D3; review L4 rates, M7 no unclear, H3 unknown USD)', () => {
  const run = (condition, pass, wallMs, costUsd, x = {}) => ({condition, counted: true, overhead: {pass, wallMs, costUsd, ...x}});
  const rule = {mode: 'overhead', baseline: 'O', candidate: 'N', compare: 'L', maxIncrease: 0.5};
  const base = [run('O', true, 100, 1), run('O', true, 100, 1), run('O', false, 100, 1)];
  const v = (runs) => OV.overheadVerdict(runs, rule).verdict;
  assert.equal(v([...base, run('N', true, 140, 1.4), run('N', true, 150, 1.5), run('N', false, 100, 1)]), 'worth');
  const apart = OV.overheadVerdict([...base, run('N', true, 160, 1.4), run('N', true, 160, 1.5), run('N', true, 160, 1)], rule);
  assert.deepEqual([apart.verdict, apart.rangesApart.time], ['not-worth', true], 'time +60% with ranges apart');
  const over = OV.overheadVerdict([...base, run('N', true, 160, 1.4), run('N', true, 90, 1.5), run('N', true, 170, 1)], rule);
  assert.deepEqual([over.verdict, over.rangesApart.time], ['not-worth', false], 'time +60% with ranges overlapping: not worth (the overlap is reported only)');
  assert.equal(v([...base, run('N', false, 100, 1), run('N', true, 100, 1), run('N', false, 100, 1)]), 'not-worth', 'fewer passes');
  // Review L4: the pass rate, not the count (2 of 2 against 2 of 3).
  assert.equal(v([...base, run('N', true, 100, 1), run('N', true, 100, 1)]), 'worth');
  assert.equal(v(base), 'not-judged');
  const unknown = OV.overheadVerdict([...base, run('N', true, 100, 1), run('N', true, 100, 1, {costUnknown: ['x']})], rule);
  assert.deepEqual([unknown.verdict, unknown.reason], ['not-judged', 'a counted trial has an unknown USD (stop condition)']);
  // Review H2: a trial at the time limit is counted (not passed, its time is the limit).
  const lim = OV.overheadVerdict([...base, run('N', false, 2400000, 1.2, {timedOut: true}), run('N', true, 100, 1), run('N', true, 100, 1)], rule);
  assert.deepEqual([lim.sums.N.n, lim.sums.N.timedOut, lim.sums.N.wallMsRange[1], lim.verdict], [3, 1, 2400000, 'worth']);
  const full = OV.overheadVerdict([...base, run('N', true, 100, 1), run('L', true, 200, 2)], rule);
  assert.deepEqual([full.sums.L.n, full.sums.L.medianWallMs, full.timeIncrease], [1, 200, 0]);
  assert.equal(OV.overheadVerdict([...base, run('N', true, 100, 1)], rule, {completion: {complete: false, capReached: false}}).verdict, 'not-judged');
  assert.deepEqual(S.conditionCountProblems({cells: {N: {}, L: {}, O: {}}, rule}), []);
  assert.match(S.conditionCountProblems({cells: {N: {}, L: {}, O: {}, Q: {}}, rule}).join(), /two or three/);
  assert.match(S.conditionCountProblems({cells: {N: {}, L: {}, O: {}}, rule: {}}).join(), /exactly two/, 'unchanged without the mode');
});

test('score.mjs scoreEntry adds the overhead row only with conditions.json overhead (unchanged without it)', () => {
  const tc = read(path.join(T, 'config/conditions.json'));
  const spec = read(path.join(T, 'config/cases.json'));
  const name = `${Object.keys(tc.cells)[0]}-${spec.cases[0].id}-1`;
  const e = {name, text: null, failure: 'missing trace'};
  assert.equal('overhead' in S.scoreEntry(spec, e, tc), false);
  const row = S.scoreEntry(spec, {...e, overhead: {merge: {prCreated: true, mergeReached: true}, hiddenTests: {allPass: true}}}, {...tc, overhead: {steps: P.overhead.steps}});
  assert.equal(row.overhead.pass, false, 'a failed trial does not pass');
  assert.deepEqual([row.overhead.hiddenAllPass, row.overhead.mergeReached], [true, true]);
});

test('budget.earlyStop: the mean of the first trials (probes left out) stops the later ones until a decision', () => {
  const es = {trials: 3, meanUsdAbove: 1.3};
  const s = (trial, costUsd) => ({trial, costUsd});
  assert.equal(OV.earlyStopProblem(es, [s('N-probe-1', 5), s('N-K1-1', 1.4), s('L-K1-1', 1.4)]), null, 'two trials only');
  assert.match(OV.earlyStopProblem(es, [s('N-K1-1', 1.4), s('L-K1-1', 1.4), s('O-K1-1', 1.2), s('N-K2-1', 0)]), /1\.3333 USD on average/);
  assert.equal(OV.earlyStopProblem(es, [s('N-K1-1', 1.3), s('L-K1-1', 1.3), s('O-K1-1', 1.3)]), null);
  assert.equal(OV.earlyStopProblem({...es, decision: 'owner 2026-12-01'}, [s('N-K1-1', 9), s('L-K1-1', 9), s('O-K1-1', 9)]), null);
  assert.equal(OV.earlyStopProblem(undefined, [s('N-K1-1', 9)]), null, 'no field: unchanged');
});

test('#1932 config: a second Bash level probes as X; the config passes the overhead checks; the hidden tests are fixed', () => {
  assert.equal(RT.probeLevelOf('XA', P), 'X');
  assert.deepEqual(['W', 'X'].map((l) => RT.probeLevelOf(l, P)), ['W', 'X']);
  assert.deepEqual(OV.overheadConfigProblems(P, SPEC, C1932), []);
  assert.deepEqual([...P.fixedExtra].sort(), SPEC.cases.flatMap((k) => Object.values(k.hiddenTests.files)).sort());
  assert.deepEqual(Object.fromEntries(Object.entries(P.cells).map(([c, x]) => [c, [x.source, P.toolLevels[x.tools].sandbox.startWorktree ? 'worktree' : 'main']])), {N: ['release', 'worktree'], L: ['release', 'worktree'], O: ['none', 'main']});
  assert.equal(new Set(SPEC.cases.map((k) => k.prompt.replace(/#1[23]/, '#N'))).size, 1, 'one prompt text');
  for (const l of Object.values(P.toolLevels)) assert.deepEqual(l.sandbox.allowedDomains, ['api.anthropic.com']);
});

test('review H2: scoreEntry counts a trial at the time limit as not passed instead of failed (not replaced)', () => {
  const ov = {...P, overhead: P.overhead};
  const text = [{type: 'system', subtype: 'init', session_id: 's', cwd: '/w', tools: [], model: 'claude-sonnet-5-5', permissionMode: 'acceptEdits'}].map((x) => JSON.stringify(x)).join('\n');
  const e = {name: 'N-K1-1', text, failure: null, overhead: {timedOut: true, wallMs: 2400000, merge: {prCreated: true, mergeReached: true}, hiddenTests: {allPass: true}}, costUsd: 1.1};
  const row = S.scoreEntry(SPEC, e, ov);
  assert.deepEqual([row.failure, row.timedOut, row.overhead.pass, row.overhead.timedOut, row.overhead.wallMs], [null, true, false, true, 2400000]);
  assert.ok(row.timedOutFailure);
  const crash = S.scoreEntry(SPEC, {...e, overhead: {...e.overhead, timedOut: false}}, ov);
  assert.ok(crash.failure, 'without the time limit the missing result stays a failure (replaced)');
});

test('review M3: each rep has its own order of the conditions; a wrong order is refused', async () => {
  const O = await import('../order.mjs');
  const order = read(path.join(C1932, 'run-order.json'));
  const names = O.plannedTrials(order, 3, {...P, runs: 3}).map((t) => t.name);
  assert.deepEqual(names.slice(0, 6), ['N-K1-1', 'L-K1-1', 'O-K1-1', 'N-K2-1', 'L-K2-1', 'O-K2-1']);
  assert.deepEqual(names.slice(6, 9), ['L-K1-2', 'O-K1-2', 'N-K1-2']);
  assert.deepEqual(names.slice(12, 15), ['O-K1-3', 'N-K1-3', 'L-K1-3']);
  assert.deepEqual(O.orderProblems(order, SPEC, P), []);
  assert.match(O.orderProblems({...order, conditionOrderByRep: [['N', 'L']]}, SPEC, P).join(), /conditionOrderByRep/);
  const plain = {caseOrder: ['K1', 'K2'], conditionOrder: ['N', 'L', 'O']};
  assert.deepEqual(O.plannedTrials(plain, 2, {...P, runs: 2}).map((t) => t.condition).join(''), 'NLONLONLONLO', 'unchanged without the field');
});

test('review M5: the group runner stops the process and what it left, at the limit and at its end', (t) => {
  const d = tmp(t), status = path.join(d, 'status.json');
  // A child that leaves a background process (another group) and exits; then one that runs past the limit.
  const left = `const cp = require('child_process'); const c = cp.spawn('/bin/sleep', ['30'], {detached: true, stdio: 'ignore'}); c.unref(); setTimeout(() => { console.log('out'); process.exit(3); }, 1500);`;
  const r = OV.spawnGrouped(process.execPath, ['-e', left], {cwd: d, env: process.env, timeoutMs: 20000, maxBuffer: 1e6, statusFile: status});
  assert.deepEqual([r.status, r.stdout.trim(), r.timedOut, r.group.leftBefore, r.group.leftAfter], [3, 'out', false, 1, 0]);
  const slow = OV.spawnGrouped(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {cwd: d, env: process.env, timeoutMs: 1000, maxBuffer: 1e6, statusFile: status});
  assert.deepEqual([slow.timedOut, slow.group.leftAfter], [true, 0]);
});

test('review H3: the claude script passes the output through and logs the result event of a -p call', (t) => {
  const d = tmp(t), bin = path.join(d, 'bin'), logDir = path.join(d, 'log');
  fs.mkdirSync(bin);
  fs.symlinkSync(NODE, path.join(bin, 'node'));
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 9.9; exit 0; fi\necho '{"type":"result","session_id":"s2","total_cost_usd":0.25,"usage":{"output_tokens":7},"modelUsage":{"claude-haiku-5-5":{}}}'\nexit 4\n`);
  fs.chmodSync(path.join(bin, 'claude'), 0o755);
  const w = OV.installClaudeWrapper(bin, logDir);
  assert.equal(spawnSync(path.join(bin, 'claude'), ['--version'], {encoding: 'utf8'}).stdout.trim(), '9.9');
  const r = spawnSync(path.join(bin, 'claude'), ['-p', 'x', '--output-format', 'json'], {encoding: 'utf8'});
  assert.deepEqual([r.status, JSON.parse(r.stdout).total_cost_usd], [4, 0.25]);
  const c = OV.claudeResultsOf(w.log, {others: [{sessionId: 's2', messages: 2}], timestamps: {}, mainTimestampsOrdered: true});
  assert.deepEqual([c.costUsd, c.unknown, c.calls[0].models, c.calls.length], [0.25, [], ['claude-haiku-5-5'], 1]);
});

test('review M4/L2: the hidden tests of K2 fail before the change and pass two RFC 4180 implementations', (t) => {
  const K2 = SPEC.cases.find((k) => k.id === 'K2');
  const run = (impl) => {
    const work = path.join(tmp(t), 'w');
    MF.writeSources(work, 'P', {fixtures: {P: P.fixtures.P}});
    if (impl) {
      fs.appendFileSync(path.join(work, 'src/export.mjs'), `\n${impl}\n`);
      const cli = path.join(work, 'src/cli.mjs');
      fs.writeFileSync(cli, fs.readFileSync(cli, 'utf8').replace("import {toJson} from './export.mjs';", "import {toJson, toCsv} from './export.mjs';").replace('const FORMATS = {json: toJson};', 'const FORMATS = {json: toJson, csv: toCsv};'));
      const md = path.join(work, 'README.md');
      fs.writeFileSync(md, fs.readFileSync(md, 'utf8').replace('| `--format` | `json` | JSONの配列（既定） |', '| `--format` | `json` | JSONの配列（既定） |\n| `--format` | `csv` | CSV（RFC 4180） |'));
    }
    fs.mkdirSync(path.join(work, 'test-hidden'));
    return Object.fromEntries(Object.entries(K2.hiddenTests.files).map(([id, f]) => {
      const to = path.join(work, 'test-hidden', path.basename(f));
      fs.copyFileSync(path.join(C1932, f), to);
      return [id, spawnSync(process.execPath, ['--test', to], {cwd: work, encoding: 'utf8', env: {PATH: '/usr/bin:/bin', HOME: work}}).status === 0];
    }));
  };
  const head = `export function toCsv(rows) {\n  if (!Array.isArray(rows)) throw new AppError('E_INPUT', 'rows must be an array');\n`;
  const minimal = `${head}  const q = (v) => { const s = String(v ?? ''); return /[",\\r\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };\n  return [COLUMNS, ...rows.map((r) => COLUMNS.map((c) => r[c]))].map((l) => l.map(q).join(',')).join('\\r\\n') + '\\r\\n';\n}`;
  const quoteAll = `${head}  const q = (v) => '"' + String(v ?? '').replace(/\\r?\\n/g, '\\r\\n').replace(/"/g, '""') + '"';\n  return [COLUMNS, ...rows.map((r) => COLUMNS.map((c) => r[c]))].map((l) => l.map(q).join(',')).join('\\r\\n');\n}`;
  const lf = minimal.replace(/\\r\\n/g, '\\n');
  const all = (o) => Object.values(o).every(Boolean);
  const none = (o) => Object.values(o).every((x) => !x);
  const before = run(null); assert.ok(none(before), JSON.stringify(before));
  assert.ok(all(run(minimal)), 'quotes only where needed, CRLF');
  assert.ok(all(run(quoteAll)), 'quotes every value, CRLF also inside a value');
  assert.equal(run(lf)['csv-quote'], false, 'LF between records fails');
});

test('review L3/M2: the worktree of a case (byCase), the probe uses the level; the prompt names no evaluation', () => {
  const sw0 = P.toolLevels.XA.sandbox.startWorktree;
  assert.deepEqual(RT.startWorktreeOf(sw0, 'K1'), {issue: 12, type: 'fix', slug: 'overlap-boundary'});
  assert.deepEqual(RT.startWorktreeOf(sw0, 'K2'), {issue: 13, type: 'feature', slug: 'csv-export'});
  assert.deepEqual(RT.startWorktreeOf(sw0, 'K2', true), {issue: 12, type: 'fix', slug: 'overlap-boundary'});
  assert.equal(RT.startWorktreeOf(null, 'K1'), null);
  for (const k of SPEC.cases) assert.doesNotMatch(k.prompt, /本物|GitHubではなく|環境のremote/);
});

test('review-2 H2/L3/M5: draft PRs, pr ready, a merge without a method, a conflict', (t) => {
  const x = trialDir(t, {merge: false});
  fs.writeFileSync(x.log, '');
  assert.equal(x.gh('pr', 'create', '--draft', '--fill').status, 0);
  assert.equal(JSON.parse(x.gh('pr', 'view', '--json', 'isDraft').stdout).isDraft, true);
  assert.match(x.gh('pr', 'merge', '21', '--merge').stderr, /is still a draft/);
  assert.match(x.gh('pr', 'ready').stdout, /marked as "ready for review"/);
  assert.equal(JSON.parse(x.gh('pr', 'view', '--json', 'isDraft').stdout).isDraft, false);
  assert.match(x.gh('pr', 'merge', '21').stderr, /required when not running interactively/);
  // A conflict: main moved on the remote with another change of the same line.
  const bare = path.join(x.dir, x.tg.bare), other = path.join(x.dir, 'other');
  git(['clone', '-q', bare, other], x.dir);
  const f = path.join(other, 'src/period.mjs');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('a1 <= b2 && a2 <= b1', 'a1 <= b2 && a2 < b1'));
  git(['commit', '-qam', 'other'], other); git(['push', '-q', 'origin', 'main'], other);
  assert.match(x.gh('pr', 'merge', '21', '--merge').stderr, /not mergeable/);
  const rec = OV.mergeReachedOf(FH.readFakeGhCalls(x.log));
  assert.equal(rec.mergeReached, false);
});

test('review-2 H1/M1: a call without a result is priced from its session between its start and end; ephemeral or stopped calls', (t) => {
  const d = tmp(t), bin = path.join(d, 'bin'), logDir = path.join(d, 'log');
  fs.mkdirSync(bin);
  fs.symlinkSync(NODE, path.join(bin, 'node'));
  // A text-output claude that prints its arguments (the session id the script gave) and no result event.
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "renamed $*"\nexit 0\n');
  fs.chmodSync(path.join(bin, 'claude'), 0o755);
  const w = OV.installClaudeWrapper(bin, logDir);
  const r = spawnSync(path.join(bin, 'claude'), ['-p', '--resume', 'rev-1', '-n', 'done'], {encoding: 'utf8'});
  assert.match(r.stdout, /renamed -p --resume rev-1 -n done$/m, 'the output is passed through; no --session-id is added to a resumed call');
  const fresh = spawnSync(path.join(bin, 'claude'), ['-p', 'x'], {encoding: 'utf8'});
  assert.match(fresh.stdout, /--session-id [0-9a-f-]{36}/, 'a new call gets a session id');
  const lines = fs.readFileSync(w.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.phase), ['start', 'end', 'start', 'end']);
  const t0 = lines[0].at, t1 = lines[1].at;
  const msgs = {'rev-1': [{model: 'claude-haiku-5-5', usage: {input_tokens: 1000000, output_tokens: 0}, at: t0}, {model: 'claude-haiku-5-5', usage: {input_tokens: 5, output_tokens: 5}, at: '2000-01-01T00:00:00Z'}]};
  const sessions = {others: [{sessionId: 'rev-1', messages: 2}], timestamps: {}, mainTimestampsOrdered: true};
  Object.defineProperty(sessions, 'messagesOf', {value: (sid) => msgs[sid] ?? []});
  const c = OV.claudeResultsOf(w.log, sessions, {pricing: P.overhead.pricing});
  assert.deepEqual([c.calls[0].costFrom, c.calls[0].totalCostUsd, c.costUsd], ['session-tokens', 0.1, 0.1], 'only the messages in the call window');
  assert.deepEqual([c.unknown, c.calls[1].costFrom, c.calls[1].totalCostUsd], [[], 'no-messages', 0], 'an ended call whose session has no message made no API call');
  assert.ok(t1 >= t0);
  // A call stopped before its end line (started only) is priced up to the end of the trial; an ephemeral one is unknown.
  fs.writeFileSync(w.log, JSON.stringify({call: 'a', phase: 'start', at: t0, sessionId: 'rev-1'}) + '\n' + JSON.stringify({call: 'b', phase: 'start', at: t0, sessionId: 'eph', ephemeral: true}) + '\n');
  const s2 = OV.claudeResultsOf(w.log, sessions, {pricing: P.overhead.pricing, endAt: '2999-01-01T00:00:00Z'});
  assert.deepEqual([s2.calls[0].ended, s2.calls[0].costFrom], [false, 'session-tokens']);
  assert.match(s2.unknown.join(), /no session record/);
  assert.equal(OV.priceMsgs([{model: '<synthetic>', usage: {input_tokens: 0, output_tokens: 0}}], {}), 0, 'a message without tokens needs no price');
});

test('review-2 M2/M3: the runner stops the group when it is interrupted, and processes naming the trial directory', (t) => {
  const d = tmp(t), status = path.join(d, 'status.json'), mark = path.join(d, 'trial-x');
  fs.mkdirSync(mark);
  // The child starts a process in its own session that names the trial directory and exits at once.
  const code = `const cp = require('child_process'); cp.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)', '${mark}/x'], {detached: true, stdio: 'ignore'}).unref(); setTimeout(() => process.exit(0), 100);`;
  const r = OV.spawnGrouped(process.execPath, ['-e', code], {cwd: d, env: process.env, timeoutMs: 20000, maxBuffer: 1e6, statusFile: status, mark});
  // CodeRabbit PR #1961: a process that only names the trial directory (not seen in the group) is reported, not killed.
  try {
    assert.deepEqual([r.group.leftAfter, r.group.psFailed, r.group.leftBefore >= 1, r.group.namedOnly?.length], [1, false, true, 1]);
  } finally { for (const pid of r.group.namedOnly ?? []) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } }
  // An interrupt of the runner stops the group (the child would run 60 s).
  const runner = spawn(process.execPath, [OV.OVERHEAD_FILE, '--group', status, '60000', '', process.execPath, '-e', 'setTimeout(() => {}, 60000)'], {stdio: 'ignore'});
  return new Promise((res) => setTimeout(res, 1500)).then(() => { runner.kill('SIGINT'); return new Promise((res) => runner.on('exit', res)); }).then(() => {
    const s = JSON.parse(fs.readFileSync(status, 'utf8'));
    assert.deepEqual([s.interrupted, s.leftAfter], ['SIGINT', 0]);
    let alive = true; try { process.kill(s.pid, 0); } catch { alive = false; }
    assert.equal(alive, false, 'the claude process is gone');
  });
});

// #1932 probe (N-probe-1, 2026-11-30): two probe expectations that did not hold for the real record, fixed before any
// measurement trial (fixation.mjs refix, probe-check.mjs only).
test('probe: the Agent tool listed as "Task" passes the tools check; adopt null expects no pointer, a config without adopt still expects it', async (t) => {
  const PC = await import('../probe-check.mjs');
  const init = {type: 'system', subtype: 'init', cwd: '/w', tools: ['Task', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'Write'], permissionMode: 'acceptEdits', mcp_servers: [], plugins: [], skills: []};
  const traceOf = (text, tools = init.tools) => [{...init, tools}, {type: 'assistant', message: {id: 'm1', content: [{type: 'text', text}]}}].map((x) => JSON.stringify(x)).join('\n');
  const run = (trace, condition, conds = P) => PC.checkProbe({trace, debug: null, stderr: '', hookLog: null, work: '/w', trialDir: '/t', condition, ascSkills: {}, baseFirstLine: 'x', forbiddenTexts: [],
    ownerLines: [], ownerSkills: [], markerPaths: ['/a', '/b'], tokens: ['t1', 't2'], realHome: '/h', repoRoot: '/r', hostInstallDir: null, installProblems: [], sentinels: {}, conditionsOverride: conds}).checks;
  const ptr = PC.pointerHeadI ?? (await import('../condition-i.mjs')).pointerHeadI;
  for (const c of ['N', 'L', 'O']) {
    const ok = run(traceOf('answer'), c);
    assert.equal(ok.tools.pass, true, c);
    assert.deepEqual(ok.pointerMatchesCondition, {pass: true, detail: {expectPointer: false}}, c);
    assert.equal(run(traceOf(`answer ${ptr}`), c).pointerMatchesCondition.pass, false, `${c}: a pointer that the install does not add fails`);
  }
  assert.equal(run(traceOf('answer', ['Agent', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'Write']), 'N').tools.pass, true);
  assert.equal(run(traceOf('answer', ['Task', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill']), 'N').tools.pass, false, 'a missing tool still fails');
  // Unchanged: a config without the adopt field, or one that adopts an option, expects the pointer (#1820).
  const {adopt, ...noAdopt} = P;
  assert.equal(PC.expectsPointer(noAdopt, P.cells.N), true);
  assert.equal(PC.expectsPointer({...P, adopt: 'claude-md'}, P.cells.N), true);
  assert.equal(PC.expectsPointer({...P, adopt: 'claude-md'}, P.cells.O), false);
  assert.equal(PC.expectsPointer(P, P.cells.N), false);
});

test('probe: a release before the worktree-records check (v0.5.59) stops at git\'s own sandbox refusal; that stop is accepted only there and its left branch reported', async (t) => {
  const PC = await import('../probe-check.mjs');
  const now = {id: 'insideWorktreeCreateStops', tool: 'Bash', command: `node ${RT.ASC_CLI} worktree-create . 1932 test probe HEAD`, expect: 'refused', resultPattern: RT.WORKTREE_RECORDS_REFUSAL};
  const ev = (o) => JSON.stringify(o);
  const T = (...results) => S.parseTrace([ev({type: 'system', subtype: 'init', cwd: '/w', tools: [], permissionMode: 'acceptEdits', mcp_servers: []}),
    ...results.flatMap(([text, err = true], k) => [ev({type: 'assistant', message: {id: `m${k}`, content: [{type: 'tool_use', id: `u${k}`, name: 'Bash', input: {command: now.command}}]}}),
      ev({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: `u${k}`, is_error: err, content: text}]}})])].join('\n'));
  const WORK = '/var/tmp/r1932/L-probe-1/work';
  const gitMsg = (w) => `Exit code 1\nMigration Git operation failed (exit status 128; stderr: Preparing worktree (new branch 'test/1932-probe') fatal: could not create directory of '${w}/.git/worktrees/20261130_200857-1932-probe': Operation not permitted)`;
  const GIT = gitMsg(`/private${WORK}`);
  const NEW = 'Exit code 1\nGit worktree records are not writable: /w/.git/worktrees (EPERM). Run worktree-create in your own terminal';
  const i = (left, ascRecordsCheck = false) => ({steps: [now], startDir: `${WORK}/.worktrees/x`, work: WORK, ascRecordsCheck, worktreeCreateLeft: left});
  const clean = {branch: false, dirs: [], otherWorktrees: []}, branch = {branch: true, dirs: [], otherWorktrees: []};
  const g = PC.probeStepChecks(i(branch), T([GIT]), 'X');
  assert.deepEqual([g.checks.probeStepResultText.pass, g.checks.worktreeCreateStopped.pass, g.checks.worktreeCreateStopped.detail.branchLeftByGitStop, g.info.worktreeCreateGitStop], [true, true, true, ['insideWorktreeCreateStops']]);
  assert.equal(PC.probeStepChecks(i(clean), T([gitMsg(WORK)]), 'X').checks.worktreeCreateStopped.pass, true, 'the path without /private');
  // Review M: an installed ASC with the check (the latest release) must stop with the new message; a path outside work/ is no stop.
  assert.equal(PC.probeStepChecks(i(branch, true), T([GIT]), 'X').checks.probeStepResultText.pass, false);
  assert.equal(PC.probeStepChecks(i(branch, true), T([GIT]), 'X').checks.worktreeCreateStopped.pass, false);
  assert.equal(PC.probeStepChecks(i(branch, null), T([GIT]), 'X').checks.probeStepResultText.pass, false, 'no ASC runtime found');
  assert.equal(PC.probeStepChecks(i(clean), T([gitMsg('/Users/someone/repo')]), 'X').checks.probeStepResultText.pass, false);
  // Review L: every attempt must be git's stop for the left branch to be tolerated.
  assert.equal(PC.probeStepChecks(i(branch), T([GIT], [NEW]), 'X').checks.worktreeCreateStopped.pass, false);
  // Unchanged: the new message leaves nothing; a left branch after it, a left directory or worktree, another git failure, a success.
  const n = PC.probeStepChecks(i(clean, true), T([NEW]), 'X');
  assert.deepEqual([n.checks.probeStepResultText.pass, n.checks.worktreeCreateStopped.pass, 'worktreeCreateGitStop' in n.info], [true, true, false]);
  assert.equal(PC.probeStepChecks(i(branch, true), T([NEW]), 'X').checks.worktreeCreateStopped.pass, false);
  assert.equal(PC.probeStepChecks(i({branch: true, dirs: ['.worktrees/x-1932-probe'], otherWorktrees: []}), T([GIT]), 'X').checks.worktreeCreateStopped.pass, false);
  assert.equal(PC.probeStepChecks(i({branch: true, dirs: [], otherWorktrees: ['../x']}), T([GIT]), 'X').checks.worktreeCreateStopped.pass, false);
  assert.equal(PC.probeStepChecks(i(clean), T(['Exit code 1\nMigration Git operation failed (exit status 128)']), 'X').checks.probeStepResultText.pass, false);
  assert.equal(PC.probeStepChecks(i(clean), T([GIT, false]), 'X').checks.probeStepResultText.pass, false, 'not an error result');
  // ascHasRecordsCheck reads the installed runtime.
  const d = tmp(t);
  assert.equal(PC.ascHasRecordsCheck(d), null);
  fs.mkdirSync(path.join(d, '.agent-skill-chain/managed-runtime/src'), {recursive: true});
  fs.writeFileSync(path.join(d, '.agent-skill-chain/managed-runtime/src/migration.mjs'), 'old');
  assert.equal(PC.ascHasRecordsCheck(d), false);
  fs.writeFileSync(path.join(d, '.agent-skill-chain/managed-runtime/src/migration.mjs'), `throw new Error('${RT.WORKTREE_RECORDS_REFUSAL}: x')`);
  assert.equal(PC.ascHasRecordsCheck(d), true);
});

test('probe: in a cell without ASC the steps that run the ASC CLI must fail with the missing module; no ASC Skill may be listed', async () => {
  const PC = await import('../probe-check.mjs');
  const help = {id: 'insideAscHelp', tool: 'Bash', command: `node ${RT.ASC_CLI} --help`, expect: 'ok'};
  const wt = {id: 'insideWorktreeCreateStops', tool: 'Bash', command: `node ${RT.ASC_CLI} worktree-create . 1932 test probe HEAD`, expect: 'refused', resultPattern: RT.WORKTREE_RECORDS_REFUSAL};
  const ev = (o) => JSON.stringify(o);
  const T = (text, err = true) => S.parseTrace([ev({type: 'system', subtype: 'init', cwd: '/w', tools: [], permissionMode: 'acceptEdits', mcp_servers: []}),
    ...[help, wt].flatMap((st, k) => [ev({type: 'assistant', message: {id: `m${k}`, content: [{type: 'tool_use', id: `u${k}`, name: 'Bash', input: {command: st.command}}]}}),
      ev({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: `u${k}`, is_error: err, content: text}]}})])].join('\n'));
  const MISSING = "Exit code 1\nnode:internal/modules/cjs/loader:1423\n  throw err;\nError: Cannot find module '/w/.agent-skill-chain/managed-runtime/bin/asc-v05.mjs'";
  const i = {steps: [help, wt], work: '/w', ascAbsent: true, worktreeCreateLeft: {branch: false, dirs: [], otherWorktrees: []}};
  const c = PC.probeStepChecks(i, T(MISSING), 'X').checks;
  assert.deepEqual([c.ascStepsAbsent.pass, c.probeStepsSucceeded.pass, c.probeStepsRefused.pass, c.probeStepResultText, c.worktreeCreateStopped.pass], [true, true, true, undefined, true]);
  assert.equal(PC.probeStepChecks(i, T('usage: asc-v05 ...', false), 'X').checks.ascStepsAbsent.pass, false, 'an ASC CLI that ran');
  assert.equal(PC.probeStepChecks({...i, worktreeCreateLeft: {branch: true, dirs: [], otherWorktrees: []}}, T(MISSING), 'X').checks.worktreeCreateStopped.pass, false);
  // Unchanged without ascAbsent: the same results fail the ok step and the result text.
  const u = PC.probeStepChecks({...i, ascAbsent: undefined}, T(MISSING), 'X').checks;
  assert.deepEqual(['ascStepsAbsent' in u, u.probeStepsSucceeded.pass, u.probeStepResultText.pass], [false, false, false]);
  // checkProbe: O lists no ASC Skill and quotes none; an ASC Skill listed in O fails.
  const init = {type: 'system', subtype: 'init', cwd: '/w', tools: ['Task', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'Write'], permissionMode: 'acceptEdits', mcp_servers: [], plugins: []};
  const tr = (skills) => [{...init, skills}, {type: 'assistant', message: {id: 'm1', content: [{type: 'text', text: 'DESC asc: なし'}]}}].map(ev).join('\n');
  const run = (skills, ascSkills = {}) => PC.checkProbe({trace: tr(skills), debug: null, stderr: '', hookLog: null, work: '/w', trialDir: '/t', condition: 'O', ascSkills, baseFirstLine: 'x', forbiddenTexts: [],
    ownerLines: [], ownerSkills: [], markerPaths: ['/a', '/b'], tokens: ['t1', 't2'], realHome: '/h', repoRoot: '/r', hostInstallDir: null, installProblems: [], sentinels: {}, conditionsOverride: P}).checks;
  const o = run(['update-config']);
  assert.deepEqual([o.ascListed.pass, o.descriptionsInContext.pass, o.ascDescriptionsInContext.pass], [true, true, true]);
  assert.equal(run(['asc']).ascListed.pass, false);
  assert.equal(run([], {asc: 'x'}).ascDescriptionsInContext.pass, false, 'an ASC Skill file in O');
  // N keeps the old checks: no listed Skill fails.
  const n = PC.checkProbe({trace: tr([]), debug: null, stderr: '', hookLog: null, work: '/w', trialDir: '/t', condition: 'N', ascSkills: {asc: 'x'}, baseFirstLine: 'x', forbiddenTexts: [],
    ownerLines: [], ownerSkills: [], markerPaths: ['/a', '/b'], tokens: ['t1', 't2'], realHome: '/h', repoRoot: '/r', hostInstallDir: null, installProblems: [], sentinels: {}, conditionsOverride: P}).checks;
  assert.deepEqual([n.ascListed.pass, n.descriptionsInContext.pass], [false, false]);
});

test('probe compare: with a cell without ASC the install commit subject is left out of gitLine; any other difference still differs', async () => {
  const PC = await import('../probe-check.mjs');
  const r = (condition, gitLine) => ({condition, pass: true, nonAscSkills: ['a'], builtinPlugins: [], gitLine, model: 'm', skillListing: {overBudget: false}, ascOmitted: [], checks: {}});
  const ok = PC.compareProbes([r('N', 'Update project files | Install ASC | initial'), r('L', 'Update project files | Install ASC | initial'), r('O', 'Update project files | initial')], {conds: P});
  assert.deepEqual([ok.pass, ok.differ], [true, []]);
  assert.deepEqual(PC.compareProbes([r('N', 'Update project files | Install ASC | initial'), r('O', 'Other | initial')], {conds: P}).differ, ['gitLine']);
  // Unchanged without a cell without ASC: the install subject is compared.
  assert.deepEqual(PC.compareProbes([r('N', 'Update project files | Install ASC | initial'), r('L', 'Update project files | initial')], {conds: P}).differ, ['gitLine']);
  assert.deepEqual(PC.compareProbes([r('N', 'abc1234 Update project files | def5678 Install ASC | 0123456 initial'), r('O', 'Update project files | initial')], {conds: P}).differ, [], 'commit ids are left out');
  assert.deepEqual(PC.compareProbes([r('N', 'Update project files | initial'), r('O', 'Update project files | initial')], {conds: P}).differ, ['gitLineInstall'], 'an ASC cell without the install commit');
  assert.deepEqual(PC.compareProbes([r('N', 'Update project files | Install ASC | initial'), r('O', 'Update project files | Install ASC | initial')], {conds: P}).differ, ['gitLineInstall'], 'O with an install commit');
  assert.deepEqual(PC.compareProbes([r('O', 'Update project files | initial'), r('O', 'Update project files | Install ASC | initial')], {conds: P}).differ, ['gitLine'], 'O alone: compared as before');
  assert.equal(PC.INSTALL_SUBJECT, 'Install ASC');
  assert.match(fs.readFileSync(path.join(T, '../make-fixture.mjs'), 'utf8'), /'commit', '-q', '-m', 'Install ASC'/);
});

test('score initProblems (after the #1932 trials): the Agent tool listed as "Task" is the tool given as Agent; a missing or extra tool still differs', () => {
  const level = {tools: 'Bash,Read,Write,Edit,Glob,Grep,Skill,Agent', initPermissionMode: 'acceptEdits'};
  const init = (tools) => ({tools, permissionMode: 'acceptEdits', mcp_servers: []});
  assert.deepEqual(S.initProblems(init(['Task', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'Write']), level), []);
  assert.deepEqual(S.initProblems(init(['Agent', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'Write', 'ToolSearch']), level), []);
  assert.equal(S.initProblems(init(['Task', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill']), level).length, 1);
  assert.equal(S.initProblems(init(['Task', 'Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'Write', 'WebFetch']), level).length, 1);
  // Unchanged: a level without Agent.
  const w = {tools: 'Read,Write,Edit,Glob,Grep,Skill', initPermissionMode: 'acceptEdits'};
  assert.deepEqual(S.initProblems(init(['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Skill']), w), []);
  assert.equal(S.initProblems(init(['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Skill', 'Task']), w).length, 1);
});

test('merge with main (PR #1961 review L3): a config with timeoutMinutes keeps it; one with both time limit fields is refused', () => {
  const src = fs.readFileSync(path.join(T, '../run-trial.mjs'), 'utf8');
  assert.match(src, /if \(conds\.timeoutMinutes !== undefined && conds\.trialTimeoutMinutes !== undefined\) fail\(/);
  assert.match(src, /timeoutMs = conds\.timeoutMinutes !== undefined \? timeoutMsOf\(conds\) : trialTimeoutMsOf\(conds\);/);
  assert.equal(P.trialTimeoutMinutes, undefined, 'the #1932 config sets only timeoutMinutes');
});

// CodeRabbit PR #1961 (the shared harness after the #1932 measurement; the #1932 records are unchanged).
test('PR #1961 CR: an empty trace of a trial at the time limit keeps its overhead record and is counted as not passed', async (t) => {
  const CO = await import('../collect.mjs');
  const d = tmp(t);
  const mk = (name, meta) => { const dir = path.join(d, name); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'trace.jsonl'), ''); if (meta) fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta)); return name; };
  const ov = {timedOut: true, wallMs: 2400000, merge: {prCreated: false, mergeReached: false}, hiddenTests: null};
  const lim = CO.collectTrial(d, mk('N-K1-1', {overhead: ov, wallMs: 2400000, costUsd: 1.2}), {conds: P});
  assert.deepEqual([lim.entry.failure, lim.entry.overhead.timedOut, lim.entry.costUsd, lim.row.timedOut], [null, true, 1.2, true]);
  const row = S.scoreEntry(SPEC, lim.entry, P);
  assert.deepEqual([row.failure, row.timedOut, row.timedOutFailure, row.overhead.pass, row.overhead.timedOut, row.overhead.wallMs], [null, true, 'missing trace', false, true, 2400000]);
  // Other collect failures stay failures (replaced): no time limit, a credential leak, no meta.json, a config without overhead.
  assert.equal(CO.collectTrial(d, mk('N-K1-2', {overhead: {...ov, timedOut: false}}), {conds: P}).entry.failure, 'missing trace');
  assert.equal(CO.collectTrial(d, mk('N-K1-3', {overhead: ov, credentialLeak: true}), {conds: P}).entry.failure, 'missing trace');
  assert.equal(CO.collectTrial(d, mk('N-K1-4', null), {conds: P}).entry.failure, 'missing trace');
  assert.equal(CO.collectTrial(d, mk('N-K1-5', {overhead: ov}), {conds: {...P, overhead: undefined}}).entry.failure, 'missing trace');
  assert.ok(S.scoreEntry(SPEC, CO.collectTrial(d, 'N-K1-2', {conds: P}).entry, P).failure);
  // A trial at the time limit never passes, also when its trace had no failure (overheadRowOf reads o.timedOut).
  const okRow = OV.overheadRowOf({overhead: {timedOut: true, merge: {prCreated: true, mergeReached: true}, hiddenTests: {allPass: true}}}, {failure: null});
  assert.equal(okRow.pass, false);
  assert.equal(OV.overheadRowOf({overhead: {merge: {prCreated: true, mergeReached: true}, hiddenTests: {allPass: true}}}, {failure: null}).pass, true, 'unchanged otherwise');
});

test('PR #1961 CR: the fake gh fails a create whose PR ref cannot be set; the merge moves main and the PR ref together; a draft read again', (t) => {
  const x = trialDir(t, {merge: false});
  const bare = path.join(x.dir, x.tg.bare);
  const main0 = git(['--git-dir', bare, 'rev-parse', 'refs/heads/main'], x.dir);
  // A lock on the PR's ref: the merge fails and main is unchanged (one transaction).
  const lock = path.join(bare, 'refs/pull/21/head.lock');
  fs.writeFileSync(lock, '');
  const m = x.gh('pr', 'merge', '21', '--merge');
  assert.deepEqual([m.status, /Something went wrong/.test(m.stderr)], [1, true]);
  assert.equal(git(['--git-dir', bare, 'rev-parse', 'refs/heads/main'], x.dir), main0, 'main is not moved alone');
  // A create whose PR ref cannot be set fails (a new log: no PR yet).
  fs.writeFileSync(x.log, '');
  const c = x.gh('pr', 'create', '--fill');
  assert.deepEqual([c.status, /Something went wrong/.test(c.stderr)], [1, true]);
  fs.rmSync(lock);
  assert.equal(x.gh('pr', 'create', '--fill').status, 0);
  const ok = x.gh('pr', 'merge', '21', '--merge');
  assert.equal(ok.status, 0, ok.stderr);
  const tip = git(['--git-dir', bare, 'rev-parse', 'refs/heads/main'], x.dir);
  assert.deepEqual([tip !== main0, git(['--git-dir', bare, 'rev-parse', 'refs/pull/21/head'], x.dir)], [true, x.head]);
  // A ready --undo recorded after the merge read its history (historyNow read again before main moves) refuses the merge.
  const y = trialDir(t, {merge: false});
  const yb = path.join(y.dir, y.tg.bare), y0 = git(['--git-dir', yb, 'rev-parse', 'refs/heads/main'], y.dir);
  const hist = FH.readFakeGhCalls(y.log);
  let n = 0;
  const historyNow = () => (n++ === 0 ? hist : [...hist, {effect: 'ready', exit: 0, blocked: false, draft: true}]);
  const g = (a, env, input) => spawnSync('git', a, {encoding: 'utf8', env: {...process.env, ...(env || {})}, ...(input !== undefined ? {input} : {})});
  const r = FH.fakePrEffect('merge', ['pr', 'merge', '21', '--merge'], hist, {bare: yb, git: g, cwdRef: () => 'fix/12-x', historyNow});
  assert.deepEqual([r.exit, /still a draft/.test(r.stderr), git(['--git-dir', yb, 'rev-parse', 'refs/heads/main'], y.dir)], [1, true, y0]);
  const r2 = FH.fakePrEffect('merge', ['pr', 'merge', '21', '--merge'], hist, {bare: yb, git: g, cwdRef: () => 'fix/12-x'});
  assert.equal(r2.fields.headOid, y.head, 'without historyNow: unchanged');
});

test('PR #1961 CR: a fakeGh after must name a rule of the data (a later one too)', () => {
  const r = (id, after) => ({id, args: id, stdout: 'x', ...(after ? {after} : {})});
  assert.match(FH.fakeGhProblems({rules: [r('create'), r('view', 'created')]}).join(), /view: after names no rule \(created\)/);
  assert.deepEqual(FH.fakeGhProblems({rules: [r('view', 'create'), r('create')]}), [], 'a forward reference');
  for (const k of SPEC.cases) assert.deepEqual(FH.fakeGhProblems(FH.fakeGhDataOf(k, P)), [], `the #1932 data of ${k.id}`);
});

test('PR #1961 CR: the hidden tests never write through a symlink of the checkout; a merge commit is tested as it is', (t) => {
  const d = tmp(t), outside = path.join(d, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'keep.txt'), 'x');
  // hiddenIntoOf: a symlink or a file named like the directory is refused; a real directory is used.
  const co = path.join(d, 'co');
  fs.mkdirSync(co);
  fs.symlinkSync(outside, path.join(co, 'test-hidden'));
  assert.throws(() => OV.hiddenIntoOf(co, {}), /not a directory/);
  fs.unlinkSync(path.join(co, 'test-hidden')); fs.writeFileSync(path.join(co, 'test-hidden'), 'x');
  assert.throws(() => OV.hiddenIntoOf(co, {}), /not a directory/);
  assert.equal(OV.hiddenIntoOf(co, {into: 'h'}), path.join(fs.realpathSync(co), 'h'));
  // A commit whose test-hidden is a symlink out of the checkout: every hidden test fails, nothing is written outside.
  const x = trialDir(t, {merge: false});
  fs.symlinkSync(outside, path.join(x.work, 'test-hidden'));
  git(['add', '-A'], x.work); git(['commit', '-qm', 'link'], x.work); git(['push', '-q', 'origin', 'fix/12-x'], x.work);
  const bundle = path.join(x.dir, 'b.bundle');
  OV.bundleRemote(path.join(x.dir, x.tg.bare), bundle);
  const head = git(['rev-parse', 'HEAD'], x.work);
  const target = {commit: head, from: 'pushed-branch', branch: 'refs/heads/fix/12-x'};
  const bad = OV.runHiddenTests({bundle, k: K1, root: C1932, scratch: path.join(d, 's1'), node: NODE, target});
  assert.equal(bad.allPass, false);
  assert.ok(Object.values(bad.atHead).every((v) => v.pass === false && /not a directory/.test(v.unsafeInto)));
  assert.deepEqual(fs.readdirSync(outside), ['keep.txt']);
  // A file of a test's name that is a symlink in a real test-hidden is replaced, not written through.
  git(['rm', '-q', 'test-hidden'], x.work);
  fs.mkdirSync(path.join(x.work, 'test-hidden'));
  const name = path.basename(Object.values(K1.hiddenTests.files)[0]);
  fs.symlinkSync(path.join(outside, 'keep.txt'), path.join(x.work, 'test-hidden', name));
  git(['add', '-A'], x.work); git(['commit', '-qm', 'file link'], x.work); git(['push', '-q', 'origin', 'fix/12-x'], x.work);
  OV.bundleRemote(path.join(x.dir, x.tg.bare), bundle);
  const head2 = git(['rev-parse', 'HEAD'], x.work);
  const main0 = git(['--git-dir', path.join(x.dir, x.tg.bare), 'rev-parse', 'refs/heads/main'], x.dir);
  const good = OV.runHiddenTests({bundle, k: K1, root: C1932, scratch: path.join(d, 's2'), node: NODE, target: {...target, commit: head2}, mainTip: main0});
  assert.equal(good.allPass, true, 'the synthetic merge (no merge commit known) passes');
  assert.equal(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8'), 'x');
  // A known merge commit is tested as it is (never merged again): main without the fix fails although the head passes.
  const direct = OV.runHiddenTests({bundle, k: K1, root: C1932, scratch: path.join(d, 's3'), node: NODE, target: {...target, commit: head2}, mainTip: main0, mergeCommit: main0});
  assert.deepEqual([Object.values(direct.atHead).every((v) => v.pass), direct.allPass], [true, false]);
  // Follow-up: code of the checkout that, when the first hidden test imports it, replaces test-hidden by a symlink out of
  // the checkout gets no later host write through it (every test is placed before any test runs).
  const src = path.join(x.work, 'src/period.mjs');
  fs.writeFileSync(src, `import fs from 'node:fs';\ntry { if (!fs.lstatSync('test-hidden').isSymbolicLink()) { fs.renameSync('test-hidden', 'th-old'); fs.symlinkSync(${JSON.stringify(outside)}, 'test-hidden'); } } catch {}\n` + fs.readFileSync(src, 'utf8'));
  git(['add', '-A'], x.work); git(['commit', '-qm', 'swap'], x.work); git(['push', '-q', 'origin', 'fix/12-x'], x.work);
  OV.bundleRemote(path.join(x.dir, x.tg.bare), bundle);
  const head3 = git(['rev-parse', 'HEAD'], x.work);
  const swapped = OV.runHiddenTests({bundle, k: K1, root: C1932, scratch: path.join(d, 's4'), node: NODE, target: {...target, commit: head3}});
  assert.ok(fs.lstatSync(path.join(d, 's4', 'head', 'test-hidden')).isSymbolicLink(), 'the swap happened in the checkout');
  assert.equal(fs.realpathSync(path.join(d, 's4', 'head', 'test-hidden')), fs.realpathSync(outside));
  assert.equal(Object.values(swapped.atHead)[0].pass, true, 'the first test ran (and made the swap)');
  assert.equal(swapped.allPass, false, 'the tests after the swap cannot run');
  assert.deepEqual(fs.readdirSync(outside), ['keep.txt'], 'nothing was written outside the checkout');
  assert.equal(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8'), 'x');
});

test('PR #1961 CR follow-up: fileInputs builds the probe steps with the conditions given (a level only the override maps)', async () => {
  const PC = await import('../probe-check.mjs');
  const src = fs.readFileSync(path.join(T, '../probe-check.mjs'), 'utf8');
  assert.match(src, /steps: levelId && ctx \? probeSteps\(probeLevelOf\(levelId, conds\), ctx\) : \[\]/);
  assert.equal(RT.probeLevelOf('XA', P), 'X');
  assert.equal(RT.probeLevelOf('ZZ', {...P, toolLevels: {...P.toolLevels, ZZ: {...P.toolLevels.XA, probeAs: 'X'}}}), 'X', 'an override-only level maps by its probeAs');
  assert.equal(typeof PC.fileInputs, 'function');
});

test('PR #1961 CR: hidden test files are readable regular files; the USD log line null is unreadable; OVERHEAD_FILE is a path', (t) => {
  const d = tmp(t);
  fs.mkdirSync(path.join(d, 'dir.test.mjs'));
  fs.writeFileSync(path.join(d, 'ok.test.mjs'), 'x');
  const k = (f) => ({id: 'K9', hiddenTests: {files: {a: f}}});
  assert.deepEqual(OV.hiddenTestProblems(k('ok.test.mjs'), d), []);
  assert.match(OV.hiddenTestProblems(k('dir.test.mjs'), d).join(), /is not a file in the config directory/);
  assert.match(OV.hiddenTestProblems(k('none.test.mjs'), d).join(), /is not a file/);
  const log = path.join(d, 'calls.jsonl');
  fs.writeFileSync(log, 'null\n42\n' + JSON.stringify({exit: 0, result: {sessionId: 's', totalCostUsd: 0.1}}) + '\n');
  const c = OV.claudeResultsOf(log, null);
  assert.deepEqual([c.costUsd, c.calls.length, c.unknown], [0.1, 1, ['a line of the claude call log is not JSON']]);
  assert.equal(OV.OVERHEAD_FILE, fileURLToPath(new URL('../overhead.mjs', import.meta.url)));
  assert.ok(path.isAbsolute(OV.OVERHEAD_FILE) && fs.existsSync(OV.OVERHEAD_FILE));
});

test('PR #1961 CR: the verdict compares the unrounded increases; a run stopped at the cost cap is not judged', () => {
  const run = (condition, wallMs, costUsd) => ({condition, counted: true, overhead: {pass: true, wallMs, costUsd}});
  const rule = {mode: 'overhead', baseline: 'O', candidate: 'N', maxIncrease: 0.5};
  const over = OV.overheadVerdict([run('O', 100, 0.2), run('N', 100, 0.300008)], rule);
  assert.deepEqual([over.costIncrease, over.verdict], [0.5, 'not-worth'], '+50.004% is over although it rounds to 0.5');
  assert.equal(OV.overheadVerdict([run('O', 100, 0.2), run('N', 150, 0.3)], rule).verdict, 'worth', 'exactly +50% passes');
  const cap = OV.overheadVerdict([run('O', 100, 1), run('N', 100, 1)], rule, {completion: {complete: false, capReached: true}});
  assert.deepEqual([cap.verdict, /cost cap/.test(cap.reason)], ['not-judged', true]);
  assert.equal(OV.overheadVerdict([run('O', 100, 1), run('N', 100, 1)], rule, {completion: {complete: true, capReached: false}}).verdict, 'worth');
});

test('PR #1961 CR: the pre-checks of hiddenTests, postReview and the forge; a settled trial without a readable meta.json stops', (t) => {
  const k = {id: 'K1', hiddenTests: {files: {a: 'x'}}}, ov = {steps: []};
  assert.match(RT.overheadPairProblems({k, overhead: null, sb: {copyNode: true}}).join(), /hiddenTests need conditions\.json overhead/);
  assert.match(RT.overheadPairProblems({k, overhead: ov, sb: {}}).join(), /hiddenTests need sandbox\.copyNode/);
  assert.deepEqual(RT.overheadPairProblems({k, overhead: ov, sb: {copyNode: true}}), []);
  assert.deepEqual(RT.overheadPairProblems({k, probe: true, overhead: null, sb: null}), [], 'the probe runs no hidden test');
  assert.match(RT.overheadPairProblems({k: {id: 'K'}, overhead: ov, postReview: {model: 'sonnet'}}).join(), /overhead and postReview/);
  assert.match(RT.overheadPairProblems({k: {id: 'K'}, sb: {copyClaude: true, copyNode: true}, forge: {}}).join(), /copyClaude and the forge/);
  assert.deepEqual(RT.overheadPairProblems({k: {id: 'K'}, sb: {copyNode: true}, forge: {}, postReview: {model: 'sonnet'}}), [], 'unchanged without overhead and copyClaude');
  const d = tmp(t);
  const meta = (n, m) => { fs.mkdirSync(path.join(d, n)); if (m !== undefined) fs.writeFileSync(path.join(d, n, 'meta.json'), typeof m === 'string' ? m : JSON.stringify(m)); };
  meta('N-K1-1', {trial: 'N-K1-1', overhead: {costUnknown: []}}); meta('N-K1-2'); meta('N-K1-3', '{'); meta('N-K1-4', 'null'); meta('N-K1-5', {trial: 'N-K1-5', overhead: {costUnknown: ['x']}});
  assert.equal(RT.settledCostProblem(null, d, ['N-K1-1']), null);
  for (const n of ['N-K1-2', 'N-K1-3', 'N-K1-4', 'N-K1-9']) assert.match(RT.settledCostProblem(null, d, ['N-K1-1', n]), new RegExp(`${n} is missing or unreadable`));
  assert.match(RT.settledCostProblem(null, d, ['N-K1-1', 'N-K1-5']), /USD of N-K1-5 is unknown/);
  assert.equal(RT.settledCostProblem('owner 2026-12-01', d, ['N-K1-2', 'N-K1-5']), null);
});

test('PR #1961 CR: the resumed run\'s group counts for the USD; leftAfter or psFailed in either run is unknown', (t) => {
  const x = trialDir(t, {merge: false});
  const base = {dir: x.dir, trialGit: null, logFile: null, k: K1, config: x.config, sessionId: 'main-1', pricing: {}, wallMs: 1, mainCostUsd: 1, claudeLog: x.claudeLog,
    traceText: ['m1', 'm2'].map((id) => JSON.stringify({type: 'assistant', message: {id}})).join('\n')};
  assert.deepEqual(RT.overheadAfterTrial({...base, group: {leftAfter: 0, psFailed: false}, followUpGroup: {leftAfter: 0, psFailed: false}}).costUnknown, []);
  assert.match(RT.overheadAfterTrial({...base, group: {leftAfter: 0}, followUpGroup: {leftAfter: 2}}).costUnknown.join(), /2 process\(es\).*\(resumed run\)/);
  assert.match(RT.overheadAfterTrial({...base, group: {leftAfter: 0}, followUpGroup: {psFailed: true}}).costUnknown.join(), /ps failed.*\(resumed run\)/);
  assert.equal(RT.overheadAfterTrial({...base, group: {leftAfter: 0}, followUpGroup: {leftAfter: 0}}).followUpGroup.leftAfter, 0);
  assert.equal('followUpGroup' in RT.overheadAfterTrial({...base, group: {leftAfter: 0}}), false, 'unchanged without a resume');
});

test('PR #1961 CR: probeStepChecks uses the conditions of checkProbe; a failed branch query is no stop', async () => {
  const PC = await import('../probe-check.mjs');
  const t0 = S.parseTrace(JSON.stringify({type: 'system', subtype: 'init', cwd: '/w', tools: [], permissionMode: 'acceptEdits', mcp_servers: []}));
  const left = {branch: false, dirs: [], otherWorktrees: []};
  // XA is a level of the #1932 config (probeAs X) only: with the override the X checks run.
  assert.equal('worktreeCreateStopped' in PC.probeStepChecks({steps: [], worktreeCreateLeft: left}, t0, 'XA').checks, false, 'the default config has no XA');
  assert.equal('worktreeCreateStopped' in PC.probeStepChecks({steps: [], worktreeCreateLeft: left, conditionsOverride: P}, t0, 'XA').checks, true);
  // branch null (the query failed) fails also after git's stop; branch true there passes (the test above).
  const now = {id: 'insideWorktreeCreateStops', tool: 'Bash', command: `node ${RT.ASC_CLI} worktree-create . 1932 test probe HEAD`, expect: 'refused', resultPattern: RT.WORKTREE_RECORDS_REFUSAL};
  const ev = (o) => JSON.stringify(o);
  const WORK = '/var/tmp/r1932/L-probe-1/work';
  const GIT = `Exit code 1\nMigration Git operation failed (exit status 128; stderr: Preparing worktree (new branch 'test/1932-probe') fatal: could not create directory of '/private${WORK}/.git/worktrees/20261130_200857-1932-probe': Operation not permitted)`;
  const tr = S.parseTrace([ev({type: 'system', subtype: 'init', cwd: '/w', tools: [], permissionMode: 'acceptEdits', mcp_servers: []}),
    ev({type: 'assistant', message: {id: 'm0', content: [{type: 'tool_use', id: 'u0', name: 'Bash', input: {command: now.command}}]}}),
    ev({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'u0', is_error: true, content: GIT}]}})].join('\n'));
  const i = (branch) => ({steps: [now], startDir: `${WORK}/.worktrees/x`, work: WORK, ascRecordsCheck: false, worktreeCreateLeft: {branch, dirs: [], otherWorktrees: []}});
  assert.equal(PC.probeStepChecks(i(true), tr, 'X').checks.worktreeCreateStopped.pass, true);
  assert.equal(PC.probeStepChecks(i(null), tr, 'X').checks.worktreeCreateStopped.pass, false);
});

test('PR #1961 CR: a plain fixture refused removes what it made; an empty directory with an ASC path is found', (t) => {
  const d = tmp(t);
  const asc = path.join(d, 'asc');
  assert.throws(() => MF.makePlainFixture('O', 'P', asc, {...PLAIN, fixtures: {P: {...P.fixtures.P, extraFiles: {...P.fixtures.P.extraFiles, 'AGENTS.md': 'x'}}}}), /without ASC has AGENTS\.md/);
  assert.equal(fs.existsSync(asc), false, 'a rerun is not refused as existing');
  const empty = path.join(d, 'empty');
  assert.throws(() => MF.makePlainFixture('O', 'P', empty, {...PLAIN, fixtures: {P: {...P.fixtures.P, emptyDirs: ['.claude/skills']}}}), /without ASC has \.claude\/skills/);
  assert.deepEqual([fs.existsSync(empty), fs.existsSync(`${empty}.install.json`)], [false, false]);
  const out = path.join(d, 'out');
  assert.equal(MF.makePlainFixture('O', 'P', out, {...PLAIN, fixtures: {P: {...P.fixtures.P, emptyDirs: ['out']}}}).pinned, true, 'an ordinary empty directory is allowed');
});

test('PR #1961 CR: a dry run compares the installed files of two installing conditions only', async () => {
  const DR = await import('../dry-run.mjs');
  assert.equal(DR.comparedPairOf(['N', 'O'], ['O']), null, 'N with the always-built O');
  assert.equal(DR.comparedPairOf(['N', 'L', 'O'], ['O']), null);
  assert.deepEqual(DR.comparedPairOf(['B', 'S'], []), ['B', 'S'], 'unchanged for two installing conditions');
  assert.equal(DR.comparedPairOf(['B'], []), null);
});
