// #2028: a cell may adopt its own read-trigger option (cells.<id>.adopt), add its own files after the install
// (cells.<id>.afterInstallFiles, e.g. a Host hook setting) and declare the hook events of that setting
// (cells.<id>.expectHooks), so one measurement compares install variants of the same tarball. A config without the
// fields behaves as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const OV = await import('../overhead.mjs');
const PC = await import('../probe-check.mjs');

test('#2028 adoptOf: the cell field wins (null included); without it the config value as it is', () => {
  const conds = {adopt: 'claude-md', cells: {A: {}, T: {adopt: null}, U: {adopt: 'agents-md'}}};
  assert.equal(OV.adoptOf(conds, 'A'), 'claude-md');
  assert.equal(OV.adoptOf(conds, 'T'), null);
  assert.equal(OV.adoptOf(conds, 'U'), 'agents-md');
  assert.equal(OV.adoptOf({cells: {A: {}}}, 'A'), undefined, 'a config without adopt keeps undefined (as before)');
  assert.equal(OV.adoptOf({adopt: null, cells: {T: {adopt: 'claude-md'}}}, 'T'), 'claude-md');
});

test('#2028 afterInstallFilesOf: fixture and cell files merged; the same name in both is refused', () => {
  const conds = {fixtures: {F: {afterInstallFiles: {'a.txt': 'a'}}}, cells: {H: {afterInstallFiles: {'.claude/settings.json': '{}'}}, A: {}, X: {afterInstallFiles: {'a.txt': 'b'}}}};
  assert.deepEqual(OV.afterInstallFilesOf(conds, 'H', 'F'), {'a.txt': 'a', '.claude/settings.json': '{}'});
  assert.deepEqual(OV.afterInstallFilesOf(conds, 'A', 'F'), {'a.txt': 'a'});
  assert.deepEqual(OV.afterInstallFilesOf({fixtures: {G: {}}, cells: {}}, 'A', 'G'), {});
  assert.throws(() => OV.afterInstallFilesOf(conds, 'X', 'F'), /both name a\.txt/);
});

test('#2028 expectsPointer follows the cell adopt; expectHooksOf lists the cell hook events', () => {
  assert.equal(PC.expectsPointer({adopt: null}, {source: 'release', adopt: 'claude-md'}), true);
  assert.equal(PC.expectsPointer({adopt: 'claude-md'}, {source: 'release', adopt: null}), false);
  assert.equal(PC.expectsPointer({adopt: null}, {source: 'release'}), false);
  assert.equal(PC.expectsPointer({}, {source: 'release'}), true, 'no field anywhere: as #1820');
  assert.equal(PC.expectsPointer({adopt: null}, {source: 'none', adopt: 'claude-md'}), false);
  assert.deepEqual(OV.expectHooksOf({expectHooks: ['UserPromptSubmit']}), ['UserPromptSubmit']);
  assert.deepEqual(OV.expectHooksOf({}), []);
  assert.deepEqual(OV.expectHooksOf(undefined), []);
});

test('#2028 the fixture, dry run, trial and probe use the cell helpers (source check)', () => {
  const src = (f) => fs.readFileSync(path.join(T, '..', f), 'utf8');
  assert.match(src('make-fixture.mjs'), /installAsc\(tarball, digest, wt, tempParent, \{adopt: adoptOf\(conds, condition\)\}\)/);
  assert.match(src('make-fixture.mjs'), /Object\.entries\(afterInstallFilesOf\(conds, condition, fixtureId\)\)/);
  assert.match(src('dry-run.mjs'), /row\.adopted === adoptOf\(conds, c\)/);
  assert.match(src('run-trial.mjs'), /!== adoptOf\(loadConditions\(\), cell\.id\)/);
  assert.match(src('probe-check.mjs'), /const expected = expectHooksOf\(cellDef\);/);
  assert.match(src('probe-check.mjs'), /add\('expectedHooksFired'/);
});

test('#2028 rule.mode report accepts any number of conditions with the deciding scorer named; judge gives no verdict', async () => {
  const SC = await import('../score.mjs');
  const cells = {A: {}, G: {}, T: {}, H: {}, P: {}};
  assert.deepEqual(SC.conditionCountProblems({cells, rule: {mode: 'report', decidedBy: 'score/reach.mjs'}}), []);
  assert.equal(SC.conditionCountProblems({cells, rule: {mode: 'report'}}).length, 1, 'the deciding scorer must be named');
  assert.equal(SC.conditionCountProblems({cells: {}, rule: {mode: 'report', decidedBy: 'x'}}).length, 1);
  assert.equal(SC.conditionCountProblems({cells, rule: {mode: 'levels'}}).length, 1, 'levels still judges one or two');
});
