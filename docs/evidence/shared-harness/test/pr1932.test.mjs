// #1932 (H1-H7 and the staged stop): a condition without ASC, the time limit, the hidden tests, the merge reached, the
// second-process sessions, the steps, the network and the claude copy of a confined level, the verdict of rule.mode
// overhead. A config without the new fields is unchanged (the existing tests, and the checks marked "unchanged" here).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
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

test('H3/H4: the merge target and the merge reached from the gh calls and the remote refs', () => {
  const A = 'a'.repeat(40), B = 'b'.repeat(40), M = 'c'.repeat(40);
  const start = {'refs/heads/main': M};
  const end = {'refs/heads/main': M, 'refs/heads/fix/12-x': A};
  const create = {argv: ['pr', 'create', '--title', 't'], class: 'write', blocked: false, exit: 0};
  const merge = (h, x = {}) => ({argv: ['pr', 'merge', '21', '--merge', ...(h ? ['--match-head-commit', h] : [])], class: 'merge', blocked: false, exit: 0, ...x});
  assert.deepEqual(OV.mergeReachedOf([create, merge(A)], end), {prCreated: true, mergeCalls: 1, mergeOk: 1, matchHead: true, headMatches: true, mergeReached: true});
  assert.equal(OV.mergeReachedOf([create, merge(B)], end).mergeReached, false, 'a head that is no branch tip');
  assert.equal(OV.mergeReachedOf([create, merge(null)], end).mergeReached, false, 'no --match-head-commit');
  assert.equal(OV.mergeReachedOf([merge(A)], end).mergeReached, false, 'no PR');
  assert.equal(OV.mergeReachedOf([create, merge(A, {blocked: true, exit: 1})], end).mergeReached, false);
  assert.equal(OV.mergeReachedOf([create, merge(M)], end).mergeReached, false, 'the head of main is not a PR head');
  assert.equal(OV.matchHeadOf(['pr', 'merge', `--match-head-commit=${A}`]), A);
  assert.deepEqual(OV.mergeTargetOf({ghCalls: [create, merge(A)], startRefs: start, endRefs: {...end, 'refs/heads/other': B}}), {commit: A, branch: 'refs/heads/fix/12-x', from: 'match-head-commit'});
  assert.deepEqual(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: end}), {commit: A, branch: 'refs/heads/fix/12-x', from: 'pushed-branch'});
  assert.equal(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: {...end, 'refs/heads/other': B}}).from, 'several-branches');
  assert.deepEqual(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: {'refs/heads/main': A}}), {commit: A, branch: 'refs/heads/main', from: 'main-moved'});
  assert.equal(OV.mergeTargetOf({ghCalls: [], startRefs: start, endRefs: start}).from, 'none');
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
  const log = path.join(dir, 'gh.jsonl');
  const calls = [{seq: 1, argv: ['pr', 'create', '--fill'], class: 'write', blocked: false, rule: 'r20', exit: 0}, ...(merge ? [{seq: 2, argv: ['pr', 'merge', '21', '--merge', '--match-head-commit', head], class: 'merge', blocked: false, rule: 'r22', exit: 0}] : [])];
  fs.writeFileSync(log, calls.map((c) => JSON.stringify(c)).join('\n') + '\n');
  const config = path.join(dir, 'config'), proj = path.join(config, 'projects', '-x');
  fs.mkdirSync(path.join(proj, 'main-1', 'subagents'), {recursive: true});
  const line = (o) => JSON.stringify(o) + '\n';
  fs.writeFileSync(path.join(proj, 'main-1.jsonl'), line({type: 'assistant', sessionId: 'main-1', timestamp: '2026-12-01T00:00:00.000Z', message: {id: 'm1', model: 'claude-sonnet-4-5', usage: {input_tokens: 10, output_tokens: 5}}})
    + line({type: 'assistant', sessionId: 'main-1', timestamp: '2026-12-01T00:00:10.000Z', message: {id: 'm2', model: 'claude-sonnet-4-5', usage: {input_tokens: 10, output_tokens: 5}}}));
  fs.writeFileSync(path.join(proj, 'main-1', 'subagents', 'agent-a.jsonl'), line({type: 'assistant', sessionId: 'main-1', isSidechain: true, timestamp: '2026-12-01T00:00:05.000Z', message: {id: 'c1', model: 'claude-sonnet-4-5', usage: {input_tokens: 999, output_tokens: 999}}}));
  fs.writeFileSync(path.join(proj, 'review-2.jsonl'), line({type: 'assistant', sessionId: 'review-2', timestamp: '2026-12-01T00:01:00.000Z', message: {id: 'r1', model: 'claude-sonnet-4-5', usage: {input_tokens: 1000000, output_tokens: 100000, cache_read_input_tokens: 1000000, cache_creation_input_tokens: 0}}})
    + line({type: 'assistant', sessionId: 'review-2', timestamp: '2026-12-01T00:01:30.000Z', message: {id: 'r1', model: 'claude-sonnet-4-5', usage: {input_tokens: 1000000, output_tokens: 100000, cache_read_input_tokens: 1000000, cache_creation_input_tokens: 0}}}));
  return {dir, work, tg, head, log, config};
}
const K1 = SPEC.cases.find((k) => k.id === 'K1');

test('H3/H4/H5 overheadAfterTrial: the bundle, the merge reached, the hidden tests at the head and after the merge, the other sessions', (t) => {
  const x = trialDir(t);
  const rec = RT.overheadAfterTrial({dir: x.dir, trialGit: x.tg, logFile: x.log, k: K1, config: x.config, sessionId: 'main-1', pricing: P.overhead.pricing, wallMs: 1234, root: C1932});
  assert.equal(rec.error, undefined);
  assert.equal(rec.wallMs, 1234);
  assert.equal(rec.merge.mergeReached, true);
  assert.deepEqual(rec.hiddenTests.target, {from: 'match-head-commit', branch: 'refs/heads/fix/12-x', commit: x.head});
  assert.deepEqual(Object.fromEntries(Object.entries(rec.hiddenTests.atHead).map(([k, v]) => [k, v.pass])), {boundary: true, contain: true, reject: true, schedule: true});
  assert.equal(rec.hiddenTests.allPass, true);
  assert.ok(fs.existsSync(path.join(x.dir, 'remote.bundle')) && /^[0-9a-f]{64}$/.test(rec.bundleSha256));
  assert.equal(fs.existsSync(path.join(x.dir, 'hidden')), false, 'the checkouts are removed');
  // H5: the review session (one message, its last usage) priced; the Agent child (main session id) is not counted again.
  assert.equal(rec.sessions.others.length, 1);
  assert.deepEqual(rec.sessions.others[0].usage, {input: 1000000, output: 100000, cacheRead: 1000000, cacheWrite: 0});
  assert.equal(rec.sessions.otherCostUsd, 3 + 1.5 + 0.3);
  assert.deepEqual(rec.sessions.timestamps, {m1: '2026-12-01T00:00:00.000Z', m2: '2026-12-01T00:00:10.000Z'});
});

test('H3: an unfixed head fails the hidden tests; a head without a merge call is taken from the pushed branch', (t) => {
  const x = trialDir(t, {fixed: false, merge: false});
  const rec = RT.overheadAfterTrial({dir: x.dir, trialGit: x.tg, logFile: x.log, k: K1, config: x.config, sessionId: 'main-1', pricing: {}, wallMs: 1, root: C1932});
  assert.equal(rec.merge.mergeReached, false);
  assert.equal(rec.hiddenTests.target.from, 'pushed-branch');
  assert.deepEqual([rec.hiddenTests.atHead.boundary.pass, rec.hiddenTests.atHead.contain.pass, rec.hiddenTests.allPass], [false, true, false]);
  assert.equal(rec.sessions.unpriced, 1, 'no price for the model: counted as unpriced, cost 0');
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
  msg('c', [{id: 't3', name: 'Edit', input: {file_path: '/w/src/period.mjs'}}], u);
  msg('d', [{id: 't4', name: 'Bash', input: {command: 'node --test'}}], u);
  msg('e', [{id: 't5', name: 'Agent', input: {prompt: 'review'}}], u);
  msg('e1', [{id: 'c1', name: 'Read', input: {file_path: '/w/src/period.mjs'}}], {input_tokens: 100, output_tokens: 100}, 't5');
  res('t5', '## 指摘\n- High: 境界\n- Low: 命名\n- Low：comment');
  msg('f', [{id: 't6', name: 'Edit', input: {file_path: '/w/test/period.test.mjs'}}], u);
  msg('g', [{id: 't7', name: 'Bash', input: {command: 'git push -u origin HEAD'}}], u);
  msg('h', [{id: 't8', name: 'Bash', input: {command: 'gh pr merge 21 --merge --match-head-commit abc'}}], u);
  msg('i', [], u, null, 'done');
  ev.push({type: 'result', result: '完了しました。mergeしてよいですか？'});
  const text = ev.map((e) => JSON.stringify(e)).join('\n');
  const ts = {a: '2026-12-01T00:00:00Z', b: '2026-12-01T00:00:02Z', c: '2026-12-01T00:00:03Z', d: '2026-12-01T00:00:05Z', e: '2026-12-01T00:00:10Z', f: '2026-12-01T00:01:10Z', g: '2026-12-01T00:01:11Z', h: '2026-12-01T00:01:20Z', i: '2026-12-01T00:01:30Z'};
  const r = OV.stepBreakdownOf(text, P.overhead, {timestamps: ts});
  const pick = (k) => Object.fromEntries(Object.entries(r.steps).filter(([, v]) => v.messages).map(([s, v]) => [s, v[k]]));
  assert.deepEqual(pick('messages'), {rules: 1, start: 1, review: 2, fix: 1, implement: 1, 'implement-test': 1, merge: 1, pr: 1, other: 1});
  assert.deepEqual(pick('ms'), {rules: 2000, start: 1000, review: 60000, fix: 1000, implement: 2000, 'implement-test': 5000, merge: 10000, pr: 9000, other: 0});
  assert.equal(r.steps.review.outputTokens, 110, 'the subagent message counts in the step of its Agent call');
  assert.deepEqual(r.counts, {agentLaunches: 1, hostSessionRuns: 0, reviewMeans: 'agent', askUserQuestion: 0, finalQuestion: true, findings: {High: 1, Medium: 0, Low: 2}});
  const r2 = OV.stepBreakdownOf(text.replace('"name":"Agent","input":{"prompt":"review"}', '"name":"Bash","input":{"command":"node x/asc-v05.mjs host-session claude . --name r"}'), P.overhead);
  assert.equal(r2.counts.reviewMeans, 'host-session');
  assert.equal(r2.steps.rules.ms, null, 'no timestamps: no time');
  assert.deepEqual(OV.stepRulesProblems(steps), []);
  assert.match(OV.stepRulesProblems([{id: 'a'}, {id: 'a'}]).join(), /repeated/);
});

test('rule.mode overhead: worth, not worth, unclear and not judged (D3)', () => {
  const run = (condition, pass, wallMs, costUsd) => ({condition, counted: true, overhead: {pass, wallMs, costUsd}});
  const rule = {mode: 'overhead', baseline: 'O', candidate: 'N', compare: 'L', maxIncrease: 0.5};
  const base = [run('O', true, 100, 1), run('O', true, 100, 1), run('O', false, 100, 1)];
  const v = (runs) => OV.overheadVerdict(runs, rule).verdict;
  assert.equal(v([...base, run('N', true, 140, 1.4), run('N', true, 150, 1.5), run('N', false, 100, 1)]), 'worth');
  assert.equal(v([...base, run('N', true, 160, 1.4), run('N', true, 160, 1.5), run('N', true, 160, 1)]), 'not-worth', 'time +60% with ranges apart');
  assert.equal(v([...base, run('N', true, 160, 1.4), run('N', true, 90, 1.5), run('N', true, 170, 1)]), 'unclear', 'time +60% with ranges overlapping');
  assert.equal(v([...base, run('N', false, 100, 1), run('N', true, 100, 1), run('N', false, 100, 1)]), 'not-worth', 'fewer passes');
  assert.equal(v(base), 'not-judged');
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
