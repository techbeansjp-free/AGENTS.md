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
  assert.deepEqual(confinedSettings(args, {...sb, permissions: {allow: [rule], additionalDirectories: ['/dev/null']}}).permissions,
    {blockReadsOutsideWorkingDirectories: true, allow: [rule], additionalDirectories: ['/dev/null']});
  assert.deepEqual(confinedSettings(args, {...sb, permissions: {allow: [rule]}}).permissions, {blockReadsOutsideWorkingDirectories: true, allow: [rule]});
  for (const bad of [{deny: ['x']}, {allow: []}, {allow: [1]}, {allow: ['']}, [], null, 'x', {blockReadsOutsideWorkingDirectories: false, allow: [rule]}])
    assert.throws(() => confinedSettings(args, {...sb, permissions: bad}), /sandbox\.permissions/);
});
