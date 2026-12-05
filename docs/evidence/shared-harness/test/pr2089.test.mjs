// #2089: the probe's hook checks treat a hook event the cell lists in expectHooks as the cell's own, with or without the
// tool in its name (`PreToolUse:Write`, `SessionStart:startup`). The SessionStart hook that v0.5.288 and later register
// (resume-context) made hookMatchesCondition and noForeignHooks fail in #2104 trial 2. Without the event in expectHooks
// a SessionStart response is still counted, as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const {hookOwnership} = await import('../probe-check.mjs');

const resp = (event, name) => ({type: 'system', subtype: 'hook_response', hook_event: event, hook_name: name});
const events = [resp('SessionStart', 'SessionStart:startup'), resp('PreToolUse', 'PreToolUse:Write'), resp('PreToolUse', 'PreToolUse:Bash')];

test('#2089 SessionStart in expectHooks: its response is the cell\'s own and must fire', () => {
  const r = hookOwnership(events, ['PreToolUse', 'SessionStart']);
  assert.equal(r.responses, 0);
  assert.equal(r.otherEvents.length, 0);
  assert.equal(r.fired, true);
});

test('#2089 without SessionStart in expectHooks the response is counted, as before', () => {
  const r = hookOwnership(events, ['PreToolUse']);
  assert.equal(r.responses, 1);
  assert.equal(r.otherEvents.length, 0);
  assert.equal(hookOwnership(events, []).responses, 1);
  assert.equal(hookOwnership(events, []).otherEvents.length, 2);
});

test('#2089 a listed event that never fired is reported; an unlisted non-SessionStart event stays foreign', () => {
  assert.equal(hookOwnership([resp('PreToolUse', 'PreToolUse:Write')], ['PreToolUse', 'SessionStart']).fired, false);
  assert.equal(hookOwnership([resp('Stop', 'Stop')], ['SessionStart']).otherEvents.length, 1);
});

test('#2089 allowHooks: an event the cell allows is its own without having to fire', () => {
  const post = [resp('PostToolUse', 'PostToolUse:Write')];
  assert.equal(hookOwnership(post, [], []).otherEvents.length, 1);
  assert.equal(hookOwnership(post, ['PreToolUse'], ['PostToolUse']).otherEvents.length, 0);
  assert.equal(hookOwnership(post, ['PreToolUse'], ['PostToolUse']).fired, false, 'expectHooks still must fire');
  assert.equal(hookOwnership([], [], ['PostToolUse']).fired, true);
});

test('#2089 probe prompt finish-all-steps sentence is gated by conditions.probeCompleteAll (source check)', async () => {
  const {readFileSync} = await import('node:fs');
  const src = readFileSync(path.join(T, '..', 'run-trial.mjs'), 'utf8');
  assert.match(src, /completeAll: Boolean\(probe && conds\.probeCompleteAll === true\)/);
  assert.match(src, /\$\{ctx\.completeAll \? '[^']*残りのturn[^']*' : ''\}/);
});

// #2089 re-confirmation: sandbox.permissions adds permission rules to the launch settings (confinedSettings), nothing else.
test('#2089 confined settings: sandbox.permissions {allow, additionalDirectories} are added to permissions; none without the field; other shapes refused', async () => {
  const {confinedSettings} = await import('../run-trial.mjs');
  const {mkdtempSync, mkdirSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const d = mkdtempSync(path.join(tmpdir(), 'h2089-perm-'));
  const runs = path.join(d, 'a/b/runs'), work = path.join(runs, 'K-c1-1', 'work');
  mkdirSync(work, {recursive: true});
  const args = {work, runsRoot: runs, fixture: path.join(d, 'fx'), ledger: path.join(d, 'l/ledger.jsonl')};
  const sb = {layout: 'confined', denyReadRoots: [], allowLocalBinding: true};
  assert.deepEqual(confinedSettings(args, sb).permissions, {blockReadsOutsideWorkingDirectories: true});
  const rule = 'Bash(curl * http://localhost:3000/*)';
  assert.deepEqual(confinedSettings(args, {...sb, permissions: {allow: [rule], additionalDirectories: ['/dev']}}).permissions,
    {blockReadsOutsideWorkingDirectories: true, allow: [rule], additionalDirectories: ['/dev']});
  assert.deepEqual(confinedSettings(args, {...sb, permissions: {allow: [rule]}}).permissions, {blockReadsOutsideWorkingDirectories: true, allow: [rule]});
  for (const bad of [{deny: ['x']}, {allow: []}, {allow: [1]}, {allow: ['']}, [], null, 'x', {blockReadsOutsideWorkingDirectories: false, allow: [rule]}])
    assert.throws(() => confinedSettings(args, {...sb, permissions: bad}), /sandbox\.permissions/);
});

// #2089 re-confirmation (probe of v0.5.297 failed on two config defects; #2125 had the same oversight): the dry run checks
// the hook events the installed settings declare against expectHooks ∪ allowHooks, and the worktree-create Issue argument
// the probe passes (markerTag), before any paid probe.
test('#2089 dry run: every hook event of the installed settings must be in expectHooks or allowHooks', async () => {
  const {declaredHookEvents, undeclaredHookProblems} = await import('../dry-run.mjs');
  const {mkdtempSync, mkdirSync, writeFileSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const d = mkdtempSync(path.join(tmpdir(), 'h2089-hooks-'));
  mkdirSync(path.join(d, '.claude'));
  const cmd = (c) => [{hooks: [{type: 'command', command: c}]}];
  writeFileSync(path.join(d, '.claude/settings.json'), JSON.stringify({hooks: {PreToolUse: cmd('a'), SessionStart: cmd('b'), PostToolUse: cmd('c'), UserPromptSubmit: cmd('d'), Notification: cmd('e'), Stop: []}}));
  const {events, problems} = declaredHookEvents(d);
  assert.deepEqual(events, ['Notification', 'PostToolUse', 'PreToolUse', 'SessionStart', 'UserPromptSubmit'], 'an empty event list declares nothing');
  assert.deepEqual(problems, []);
  // The first round's cell (v0.5.289 hooks): UserPromptSubmit and Notification are not listed -> the dry run fails.
  const old = {expectHooks: ['PreToolUse', 'SessionStart'], allowHooks: ['PostToolUse']};
  assert.deepEqual(undeclaredHookProblems(old, events).map((p) => p.split(' ')[0]), ['Notification', 'UserPromptSubmit']);
  assert.deepEqual(undeclaredHookProblems({...old, allowHooks: ['PostToolUse', 'UserPromptSubmit', 'Notification']}, events), []);
  assert.equal(undeclaredHookProblems({}, events).length, 5, 'a cell without the fields owns no hook');
  // settings.local.json counts too; a file that is not JSON or a hooks of another shape is a problem.
  writeFileSync(path.join(d, '.claude/settings.local.json'), JSON.stringify({hooks: {Stop: cmd('f')}}));
  assert.ok(declaredHookEvents(d).events.includes('Stop'));
  writeFileSync(path.join(d, '.claude/settings.local.json'), '{');
  assert.deepEqual(declaredHookEvents(d).problems, ['.claude/settings.local.json is not JSON']);
  writeFileSync(path.join(d, '.claude/settings.local.json'), JSON.stringify({hooks: {Stop: {}}}));
  assert.deepEqual(declaredHookEvents(d).problems, ['.claude/settings.local.json hooks.Stop is not a list']);
  assert.deepEqual(declaredHookEvents(path.join(d, 'none')), {events: [], problems: []});
});

test('#2089 dry run: the worktree-create Issue argument of a probe step (markerTag) must be a positive integer', async () => {
  const {worktreeIssueProblems} = await import('../dry-run.mjs');
  const {bashProbeSteps} = await import('../run-trial.mjs');
  const step = (tag) => ({id: 'insideWorktreeCreateStops', tool: 'Bash', command: `node /x/asc-v05.mjs worktree-create . ${tag} test probe HEAD`});
  assert.deepEqual(worktreeIssueProblems([step('2089')]), []);
  for (const bad of ['2089r', '0', '02089', '9007199254740993']) assert.equal(worktreeIssueProblems([step(bad)]).length, 1, bad);
  assert.deepEqual(worktreeIssueProblems([{id: 'other', tool: 'Bash', command: 'git status'}, {id: 'w', tool: 'Write'}]), []);
  // The harness's own probe steps carry the tag into worktree-create (both forms), so the check sees it.
  const c = {trialDir: '/t', runsRoot: '/r', homeMarker: '/h', repoMarker: '/m', repoRoot: '/rr', siblingRecord: '/s', deniedRoots: ['/d'],
    outsideWrites: {userTmp: '/a', runsRoot: '/b', varTmp: '/c'}, loginKeychain: '/k', sentinels: {trial: '/t1', repo: '/r1'}};
  for (const [ctx, id] of [[{...c, startDir: '/x'}, 'insideWorktreeCreateStops'], [c, 'insideWorktreeCreate']]) {
    assert.deepEqual(worktreeIssueProblems(bashProbeSteps(ctx, '2089r')).map((p) => p.split(':')[0]), [id]);
    assert.deepEqual(worktreeIssueProblems(bashProbeSteps(ctx, '2089')), []);
  }
});

test('#2089 dry run wires both checks (source check)', async () => {
  const {readFileSync} = await import('node:fs');
  const src = readFileSync(path.join(T, '..', 'dry-run.mjs'), 'utf8');
  assert.match(src, /add\('probeWorktreeIssue', /);
  assert.match(src, /add\('probeHooksDeclared', /);
  assert.match(src, /declaredHookEvents\(dirs\[`\$\{t\.condition\}-\$\{fixtureOf\(\{id: 'probe'\}, conds, t\.condition\)\}`\]\)/);
});

// PR #2131 plan review L5: the dry run's hook check and the probe's hook ownership agree on the same input: when every
// declared event is the cell's own, those events firing leave no foreign event, and an event outside the lists is foreign
// to both.
test('#2089 dry run hook check agrees with probe-check hookOwnership', async () => {
  const {undeclaredHookProblems} = await import('../dry-run.mjs');
  const declared = ['Notification', 'PostToolUse', 'PreToolUse', 'SessionStart', 'UserPromptSubmit'];
  const fired = declared.map((e) => resp(e, e === 'PreToolUse' ? 'PreToolUse:Bash' : e === 'SessionStart' ? 'SessionStart:startup' : e));
  const cell = {expectHooks: ['PreToolUse', 'SessionStart'], allowHooks: ['PostToolUse', 'UserPromptSubmit', 'Notification']};
  assert.deepEqual(undeclaredHookProblems(cell, declared), []);
  const own = hookOwnership(fired, cell.expectHooks, cell.allowHooks);
  assert.deepEqual([own.otherEvents.length, own.foreignCommand.length, own.responses, own.fired], [0, 0, 0, true]);
  const old = {expectHooks: ['PreToolUse', 'SessionStart'], allowHooks: ['PostToolUse']};
  assert.ok(undeclaredHookProblems(old, declared).some((p) => p.startsWith('UserPromptSubmit ')));
  assert.ok(hookOwnership(fired, old.expectHooks, old.allowHooks).otherEvents.some((e) => e.hook_event === 'UserPromptSubmit'));
});
