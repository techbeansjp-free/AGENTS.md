// #1973 stage 2: sandbox.binFiles (a pinned program copied into the trial's bin/), fixtures.<id>.workSeeds (a pinned
// directory copied into the session directory after the start worktree, optionally ignored through .git/info/exclude)
// and sandbox.unixSocketsInTmp (Unix domain sockets under the trial's tmp/ only). A config without the fields is unchanged.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const RT = await import('../run-trial.mjs');
const MF = await import('../make-fixture.mjs');
const tmp = (t) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'h1973-'))); t.after(() => fs.rmSync(d, {recursive: true, force: true})); return d; };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

test('#1973 binFileProblems: pinned, absolute, a plain name that is not reserved, copyNode; none without the field', (t) => {
  const d = tmp(t);
  const prog = path.join(d, 'tool'); fs.writeFileSync(prog, '#!/bin/sh\necho tool\n');
  const entry = {from: prog, as: 'tool', sha256: sha(fs.readFileSync(prog))};
  assert.deepEqual(RT.binFileProblems({copyNode: true}), []);
  assert.deepEqual(RT.binFileProblems({copyNode: true, binFiles: [entry]}), []);
  assert.match(RT.binFileProblems({binFiles: [entry]}).join(' '), /copyNode/);
  assert.match(RT.binFileProblems({copyNode: true, binFiles: [{...entry, sha256: '0'.repeat(64)}]}).join(' '), /not the pinned/);
  assert.match(RT.binFileProblems({copyNode: true, binFiles: [{...entry, from: 'rel'}]}).join(' '), /absolute/);
  for (const as of ['node', 'claude', '../x', 'a/b', '']) assert.match(RT.binFileProblems({copyNode: true, binFiles: [{...entry, as}]}).join(' '), /plain name/, as);
  assert.match(RT.binFileProblems({copyNode: true, binFiles: [entry, entry]}).join(' '), /twice/);
  assert.match(RT.binFileProblems({copyNode: true, binFiles: [{...entry, sha256: undefined}]}).join(' '), /not pinned/);
  fs.mkdirSync(path.join(d, 'trial', 'bin'), {recursive: true});
  const copied = RT.copyBinFiles(path.join(d, 'trial'), {copyNode: true, binFiles: [entry]});
  assert.deepEqual(copied, [{as: 'tool', sha256: entry.sha256}]);
  assert.equal(fs.statSync(path.join(d, 'trial', 'bin', 'tool')).mode & 0o777, 0o755);
  assert.deepEqual(RT.copyBinFiles(path.join(d, 'trial'), {copyNode: true}), []);
});

test('#1973 workSeeds: pinned tree, a relative path outside .git; copied into the session directory, excluded, recorded before and after', (t) => {
  const d = tmp(t);
  const seed = path.join(d, 'seed'); fs.mkdirSync(path.join(seed, 'p'), {recursive: true}); fs.writeFileSync(path.join(seed, 'p', 'a.bin'), 'x');
  const entry = {from: seed, as: '.terraform', sha256: MF.treeSha256(seed), gitExclude: true};
  assert.deepEqual(RT.workSeedProblems({}), []);
  assert.deepEqual(RT.workSeedProblems({workSeeds: [entry]}), []);
  assert.match(RT.workSeedProblems({workSeeds: [{...entry, sha256: '0'.repeat(64)}]}).join(' '), /not the pinned/);
  for (const as of ['/abs', '../x', '.git/x', 'a//b', '']) assert.match(RT.workSeedProblems({workSeeds: [{...entry, as}]}).join(' '), /relative path/, as);
  assert.match(RT.workSeedProblems({workSeeds: 'x'}).join(' '), /list/);
  const work = path.join(d, 'work'), cwd = path.join(work, '.worktrees', 'w1');
  fs.mkdirSync(path.join(work, '.git', 'info'), {recursive: true}); fs.mkdirSync(cwd, {recursive: true});
  const f = {workSeeds: [entry]};
  const copied = RT.copyWorkSeeds(cwd, work, f);
  assert.deepEqual(copied, [{as: '.terraform', sha256Pinned: entry.sha256, sha256Copied: entry.sha256, gitExclude: true}]);
  assert.equal(fs.readFileSync(path.join(cwd, '.terraform', 'p', 'a.bin'), 'utf8'), 'x');
  assert.match(fs.readFileSync(path.join(work, '.git', 'info', 'exclude'), 'utf8'), /^\/\.terraform\/$/m);
  assert.throws(() => RT.copyWorkSeeds(cwd, work, f), /exists/);
  assert.equal(RT.workSeedsAfter(cwd, f, copied)[0].unchanged, true);
  fs.writeFileSync(path.join(cwd, '.terraform', 'p', 'b'), 'y');
  assert.equal(RT.workSeedsAfter(cwd, f, copied)[0].unchanged, false);
  assert.deepEqual(RT.copyWorkSeeds(cwd, work, {}), []);
  const cwd2 = path.join(work, '.worktrees', 'w2'); fs.mkdirSync(cwd2, {recursive: true});
  assert.throws(() => RT.copyWorkSeeds(cwd2, work, {workSeeds: [{...entry, sha256: '0'.repeat(64)}]}), /not the pinned/);
});

test('#1973 unixSocketsInTmp: allowUnixSockets is the trial tmp/ only; unchanged without the field', (t) => {
  const d = tmp(t);
  const runs = path.join(d, 'runs'), work = path.join(runs, 'A-G4-1', 'work');
  fs.mkdirSync(work, {recursive: true});
  const args = {work, runsRoot: runs, fixture: path.join(d, 'fx'), ledger: path.join(d, 'l', 'l.jsonl')};
  const base = {layout: 'confined', denyReadRoots: [], copyNode: true};
  assert.deepEqual(RT.confinedSettings(args, base).sandbox.network, {allowedDomains: []});
  assert.deepEqual(RT.confinedSettings(args, {...base, unixSocketsInTmp: true}).sandbox.network, {allowedDomains: [], allowUnixSockets: [path.join(runs, 'A-G4-1', 'tmp')]});
  assert.deepEqual(RT.confinedSettings(args, {...base, unixSocketsInTmp: 'yes'}).sandbox.network, {allowedDomains: []});
});

test('#1973 run-trial.mjs main checks binFiles and workSeeds before the reservation, copies them and records them in meta.json', () => {
  const src = fs.readFileSync(path.join(T, '..', 'run-trial.mjs'), 'utf8');
  const check = src.indexOf('binFileProblems(sb), ...workSeedProblems('), reserve = src.indexOf('ledgerOps.reserve(ledger, name, reserveUsd)');
  assert.ok(check > 0 && reserve > check, 'checked before the reservation');
  assert.ok(src.indexOf('copyWorkSeeds(cwd, work, fixtureConf)') > src.indexOf('createStartWorktree(work, sw)'), 'after the start worktree');
  assert.match(src, /if \(sb\.binFiles\) binCopied = copyBinFiles\(dir, sb\);/);
  assert.match(src, /binFiles: binCopied/);
  assert.match(src, /workSeeds: workSeedsAfter\(cwd, fixtureConf, workSeedsCopied\)/);
});

// PR #2031 (CodeRabbit): the dry run checks the start worktree each case of a copy starts in, startWorktree.byCase included.
test('#1973 startWorktreeSettings: with the case ids of a copy, a byCase setting is checked; without them, the level\'s as before', async () => {
  const {startWorktreeSettings} = await import('../dry-run.mjs');
  const sw = {issue: '1', type: 'docs', slug: 'spec-docs', byCase: {C0: {issue: 2, type: 'feature', slug: 'version-option'}}};
  const conds = {cells: {A: {tools: 'X'}}, toolLevels: {X: {sandbox: {startWorktree: sw}}}};
  const key = (x) => `${x.type}/${x.issue}-${x.slug}`;
  assert.deepEqual(startWorktreeSettings(conds).map(key), ['docs/1-spec-docs']);
  assert.deepEqual(startWorktreeSettings(conds, ['C0']).map(key), ['feature/2-version-option']);
  assert.deepEqual(startWorktreeSettings(conds, ['G3']).map(key), ['docs/1-spec-docs']);
  assert.deepEqual(startWorktreeSettings(conds, ['probe', 'G4']).map(key), ['docs/1-spec-docs'], 'the probe and a case without byCase share the level\'s');
  assert.deepEqual(startWorktreeSettings(conds, ['G4', 'C0']).map(key), ['docs/1-spec-docs', 'feature/2-version-option']);
  assert.deepEqual(startWorktreeSettings({...conds, toolLevels: {X: {}}}, ['C0']), [], 'a level without startWorktree has none');
});
