// Research record store on Git (research/lib/record-store.mjs, record-index.mjs, freeze.mjs, secrets.mjs).
// Every test uses its own temporary repositories; nothing is pushed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {setTimeout, clearTimeout} from 'node:timers';
import {createHash} from 'node:crypto';
import {tempDir} from './helpers/temp-dir.mjs';
import {git, gitEnv, GitStoreError} from '../research/lib/git.mjs';
import {
  openStore, registerResearch, registerExperiment, startRun, endRun, correct, tip, listPaths, readText, commitFiles,
} from '../research/lib/record-store.mjs';
import {rebuildIndex, indexStatus, assertIndexFresh, logicalDump, verifyStore} from '../research/lib/record-index.mjs';
import {freeze, assertTagName} from '../research/lib/freeze.mjs';
import {scanText, prePushCheck} from '../research/lib/secrets.mjs';
import {putArtifact} from '../research/lib/cas.mjs';
import {freezeTagName, parseFreezeTag, utcStamp, nextResearch, nextExperiment, NumberingError} from '../research/lib/numbering.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const LIB = path.resolve(import.meta.dirname, '../research/lib');
const EXECUTOR = {name: 'Research Tester', email: 'tester@example.invalid'};
const NOW = Date.UTC(2026, 11, 27, 3, 15, 0);

function sh(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgSign=false', '-c', 'tag.gpgSign=false', ...args], {cwd, env: gitEnv(), encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function setup() {
  const root = tempDir('asc-research-git-');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  sh(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'code.mjs'), 'export const v = 1;\n');
  fs.writeFileSync(path.join(repo, 'package-lock.json'), '{"lockfileVersion":3}\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'raw/\n');
  sh(repo, 'add', '.');
  sh(repo, 'commit', '-qm', 'init');
  const cas = path.join(root, 'cas');
  fs.mkdirSync(cas);
  const store = openStore({repo, executor: EXECUTOR, now: () => NOW});
  return {root, repo, cas, store, done: () => fs.rmSync(root, {recursive: true, force: true})};
}

function seed(store) {
  const r = registerResearch(store, {title: 'faster parser'});
  const x = registerExperiment(store, r.number, {title: 'baseline vs candidate'});
  return {research: r.number, experiment: x.number};
}

// Commit arbitrary files on the store branch, bypassing the API (to build broken histories).
function rawCommit(repo, files, {remove = []} = {}) {
  const idx = path.join(tempDir('asc-research-rawidx-'), 'index');
  const env = {...gitEnv(), GIT_INDEX_FILE: idx};
  const run = (args, input) => {
    const r = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], {cwd: repo, env, input, encoding: 'utf8'});
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  const parent = run(['rev-parse', 'refs/heads/asc-research']);
  run(['read-tree', parent]);
  for (const p of remove) run(['update-index', '--force-remove', p]);
  for (const [p, content] of Object.entries(files)) {
    const oid = run(['hash-object', '-w', '--stdin'], content);
    run(['update-index', '--add', '--cacheinfo', `100644,${oid},${p}`]);
  }
  const commit = run(['commit-tree', run(['write-tree']), '-p', parent, '-m', 'raw']);
  run(['update-ref', 'refs/heads/asc-research', commit, parent]);
  fs.rmSync(path.dirname(idx), {recursive: true, force: true});
}

const codeOf = (fn) => (e) => e instanceof GitStoreError && e.code === fn;
const fileHash = (p) => (fs.existsSync(p) ? createHash('sha256').update(fs.readFileSync(p)).digest('hex') : null);

test('numbers: R<NNNN> and R<NNNN>.<n>, next is max + 1, tag stamp is compact UTC', () => {
  assert.equal(nextResearch([]), 'R0001');
  assert.equal(nextResearch(['R0001', 'R0012', 'R0003.4']), 'R0013');
  assert.equal(nextExperiment('R0012', ['R0012.1', 'R0012.3', 'R0013.9']), 'R0012.4');
  assert.equal(utcStamp(NOW), '20261227T031500Z');
  assert.equal(freezeTagName('R0012.3', '20261227T031500Z', 'result'), 'research/R0012.3/20261227T031500Z-result');
  assert.deepEqual(parseFreezeTag('research/R0012/20261227T031500Z-plan'), {name: 'research/R0012/20261227T031500Z-plan', number: 'R0012', research: 'R0012', stamp: '20261227T031500Z', kind: 'plan'});
  for (const bad of ['R12', 'R0000', 'R0012.0', 'R0012.03', 'r0012']) assert.throws(() => freezeTagName(bad, '20261227T031500Z', 'plan'), NumberingError);
  assert.throws(() => freezeTagName('R0012', '20261227T031500Z', 'final'), {code: 'INVALID_KIND'});
  assert.throws(() => parseFreezeTag('research/R0012/20261340T031500Z-plan'), {code: 'INVALID_STAMP'});
});

test('every git call hardens objects and refs with fsync (committed alone would leave refs unsynced)', (t) => {
  const s = setup();
  t.after(s.done);
  const get = (k) => git(s.repo, ['config', '--get', k]).stdout.trim();
  assert.deepEqual(get('core.fsync').split(',').sort(), ['committed', 'reference']);
  assert.equal(get('core.fsyncMethod'), 'fsync');
});

test('a tag name with ":" is rejected by the grammar and by git check-ref-format', (t) => {
  const s = setup();
  t.after(s.done);
  const iso = 'research/R0012.3/2026-12-27T03:15:00Z-plan';
  assert.throws(() => parseFreezeTag(iso), {code: 'INVALID_TAG'});
  assert.throws(() => freezeTagName('R0012.3', '2026-12-27T03:15:00Z', 'plan'), {code: 'INVALID_STAMP'});
  assert.throws(() => assertTagName(s.repo, iso), codeOf('INVALID_TAG'));
  assert.equal(assertTagName(s.repo, 'research/R0012.3/20261227T031500Z-plan'), 'research/R0012.3/20261227T031500Z-plan');
});

test('records live on the orphan branch, one file per event; retry_of, derived_from and corrections are recorded', async (t) => {
  const s = setup();
  t.after(s.done);
  const {research, experiment} = seed(s.store);
  assert.equal(research, 'R0001');
  assert.equal(experiment, 'R0001.1');
  const a = startRun(s.store, experiment, {conditions: {variant: 'baseline'}});
  await endRun(s.store, a, {status: 'failed', exitCode: 1});
  const b = startRun(s.store, experiment, {conditions: {variant: 'baseline'}, retryOf: a.runId});
  assert.equal(b.event.retry_of, a.runId);
  const derived = registerResearch(s.store, {title: 'follow-up', derivedFrom: experiment});
  assert.equal(derived.number, 'R0002');
  assert.equal(derived.event.derived_from, experiment);
  const fix = correct(s.store, research, {corrects: a.runId, reason: 'wrong variant label', replacement: {conditions: {variant: 'candidate'}}});

  // orphan: the branch shares no commit with main
  assert.equal(spawnSync('git', ['merge-base', 'main', 'asc-research'], {cwd: s.repo, env: gitEnv()}).status, 1);
  const paths = listPaths(s.store, tip(s.store));
  assert.ok(paths.includes(`records/R0001/R0001.1/runs/${a.runId}/start.json`));
  assert.ok(paths.includes(`records/R0001/R0001.1/runs/${a.runId}/end.json`));
  assert.ok(paths.includes(`records/R0001/corrections/${fix.event.id}.json`));
  // the corrected original stays as it was
  assert.equal(JSON.parse(readText(s.store, tip(s.store), `records/R0001/R0001.1/runs/${a.runId}/start.json`)).conditions.variant, 'baseline');

  // refusals: second end, end without start, retry of nothing, derived_from nothing, correction of nothing
  await assert.rejects(endRun(s.store, a, {status: 'succeeded'}), codeOf('EXISTS'));
  await assert.rejects(endRun(s.store, {experiment, runId: '01890a5d-ac96-774b-bcce-b302099a8057'}, {status: 'failed'}), codeOf('DANGLING'));
  assert.throws(() => startRun(s.store, experiment, {conditions: {}, retryOf: '01890a5d-ac96-774b-bcce-b302099a8057'}), codeOf('DANGLING'));
  assert.throws(() => registerResearch(s.store, {title: 'x', derivedFrom: 'R0099'}), codeOf('DANGLING'));
  assert.throws(() => correct(s.store, research, {corrects: '01890a5d-ac96-774b-bcce-b302099a8057', reason: 'r', replacement: {}}), codeOf('DANGLING'));
  assert.throws(() => startRun(s.store, 'R0001.9', {conditions: {}}), codeOf('DANGLING'));
  await assert.rejects(endRun(s.store, b, {status: 'done'}), codeOf('INVALID_INPUT'));
  // originals are checked before an end record is written: it cannot be edited afterwards
  const art = await putArtifact(s.cas, Buffer.from('five!'));
  const ref = {sha256: art.sha256, size: art.size, source: 'out'};
  await assert.rejects(endRun(s.store, b, {status: 'succeeded', artifacts: [ref]}), codeOf('MISSING_ORIGINAL'));
  await assert.rejects(endRun(s.store, b, {status: 'succeeded', artifacts: [{...ref, size: 6}], casRoot: s.cas}), codeOf('MISSING_ORIGINAL'));
  await assert.rejects(endRun(s.store, b, {status: 'succeeded', artifacts: [ref, ref], casRoot: s.cas}), codeOf('INVALID_INPUT'));
  await endRun(s.store, b, {status: 'succeeded', artifacts: [ref, {...ref, source: 'copy'}], casRoot: s.cas});
});

test('crash between start and end leaves the start record (child killed with SIGKILL)', async (t) => {
  const s = setup();
  t.after(s.done);
  const {experiment} = seed(s.store);
  const code = `
    import {openStore, startRun} from ${JSON.stringify(path.join(LIB, 'record-store.mjs'))};
    const store = openStore({repo: ${JSON.stringify(s.repo)}, executor: ${JSON.stringify(EXECUTOR)}});
    const r = startRun(store, ${JSON.stringify(experiment)}, {conditions: {n: 1}});
    process.stdout.write(r.runId + '\\n', () => process.kill(process.pid, 'SIGKILL'));
    setInterval(() => {}, 1000); // the "run": never reaches endRun
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 30_000});
  assert.equal(r.signal, 'SIGKILL', r.stderr);
  const runId = r.stdout.trim();
  const paths = listPaths(s.store, tip(s.store));
  assert.ok(paths.includes(`records/R0001/R0001.1/runs/${runId}/start.json`), 'start record survives the kill');
  assert.ok(!paths.includes(`records/R0001/R0001.1/runs/${runId}/end.json`));
  const db = path.join(s.root, 'index.db');
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  const run = logicalDump(db).run.map((x) => JSON.parse(x)).find((x) => x.run_id === runId);
  assert.equal(run.status, 'no-end', 'a crashed run is never shown as finished');
  assert.equal(spawnSync('git', ['fsck', '--no-progress', '--no-dangling'], {cwd: s.repo, env: gitEnv()}).status, 0);
});

test('concurrent runs in separate processes do not conflict and lose no event', async (t) => {
  const s = setup();
  t.after(s.done);
  const {experiment} = seed(s.store);
  const WORKERS = 4;
  const RUNS = 3;
  const code = (w) => `
    import {openStore, startRun, endRun, registerResearch} from ${JSON.stringify(path.join(LIB, 'record-store.mjs'))};
    const store = openStore({repo: ${JSON.stringify(s.repo)}, executor: {name: 'w${w}', email: 'w${w}@example.invalid'}});
    const ids = [];
    for (let i = 0; i < ${RUNS}; i++) {
      const r = startRun(store, ${JSON.stringify(experiment)}, {conditions: {worker: ${w}, i}});
      await endRun(store, r, {status: 'succeeded', exitCode: 0});
      ids.push(r.runId);
    }
    const n = registerResearch(store, {title: 'parallel ${w}'}).number;
    process.stdout.write(JSON.stringify({ids, n}));
  `;
  const results = await Promise.all(Array.from({length: WORKERS}, (_, w) => new Promise((res, rej) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', code(w)], {stdio: ['ignore', 'pipe', 'pipe']});
    let o = '';
    let e = '';
    p.stdout.on('data', (d) => (o += d));
    p.stderr.on('data', (d) => (e += d));
    const timer = setTimeout(() => p.kill('SIGKILL'), 120_000);
    p.on('close', (c) => {
      clearTimeout(timer);
      if (c === 0) res(JSON.parse(o));
      else rej(new Error(`worker ${w} exit ${c}: ${e}`));
    });
  })));
  const paths = new Set(listPaths(s.store, tip(s.store)));
  for (const {ids} of results) {
    for (const id of ids) {
      assert.ok(paths.has(`records/R0001/R0001.1/runs/${id}/start.json`), `start of ${id}`);
      assert.ok(paths.has(`records/R0001/R0001.1/runs/${id}/end.json`), `end of ${id}`);
    }
  }
  // concurrent number allocation gives distinct numbers
  const numbers = results.map((x) => x.n).sort();
  assert.deepEqual(numbers, ['R0002', 'R0003', 'R0004', 'R0005']);
  const db = path.join(s.root, 'index.db');
  const built = await rebuildIndex(s.store, db, {casRoot: s.cas});
  assert.equal(built.counts.run, WORKERS * RUNS);
});

test('rebuild fails closed on a dangling reference, a missing original and a rewritten history', async (t) => {
  const s = setup();
  t.after(s.done);
  const {experiment} = seed(s.store);
  const art = await putArtifact(s.cas, Buffer.from('stdout of the run'));
  const a = startRun(s.store, experiment, {conditions: {}});
  await endRun(s.store, a, {status: 'succeeded', artifacts: [{sha256: art.sha256, size: art.size, source: 'stdout'}], casRoot: s.cas});
  const db = path.join(s.root, 'index.db');
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  const before = fileHash(db);

  // no content-hash store given while originals are referenced
  await assert.rejects(rebuildIndex(s.store, db), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'missing-original'));
  // missing original
  const other = tempDir('asc-research-emptycas-');
  t.after(() => fs.rmSync(other, {recursive: true, force: true}));
  await assert.rejects(rebuildIndex(s.store, db, {casRoot: other}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'missing-original' && p.reason === 'missing original'));

  // dangling: an end whose run has no start, written past the API
  const ghost = '01890a5d-ac96-774b-bcce-b302099a8057';
  const end = {schema: 'asc-research-event/v1', id: '01890a5d-ac96-774b-bcce-b302099a8058', type: 'run-end', recorded_at: new Date(NOW).toISOString(),
    run_id: ghost, experiment, research: 'R0001', status: 'succeeded', artifacts: []};
  rawCommit(s.repo, {[`records/R0001/R0001.1/runs/${ghost}/end.json`]: JSON.stringify(end)});
  await assert.rejects(rebuildIndex(s.store, db, {casRoot: s.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'dangling-reference' && p.to === ghost));
  assert.equal(fileHash(db), before, 'the old index is left as it was');
  await assert.rejects(freeze(s.store, experiment, 'result', {codeRepo: s.repo, casRoot: s.cas}), codeOf('INTEGRITY'));

  // a history that edits a record is not append-only
  const s2 = setup();
  t.after(s2.done);
  const x2 = seed(s2.store);
  const r2 = startRun(s2.store, x2.experiment, {conditions: {a: 1}});
  const p = `records/R0001/R0001.1/runs/${r2.runId}/start.json`;
  rawCommit(s2.repo, {[p]: JSON.stringify({...r2.event, conditions: {a: 2}})});
  await assert.rejects(rebuildIndex(s2.store, path.join(s2.root, 'i.db'), {casRoot: s2.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((q) => q.kind === 'not-append-only'));
});

test('deleting the SQLite index and rebuilding gives the same logical result; a moved branch is reported stale', async (t) => {
  const s = setup();
  t.after(s.done);
  const {research, experiment} = seed(s.store);
  const art = await putArtifact(s.cas, Buffer.from('metrics'));
  const a = startRun(s.store, experiment, {conditions: {k: 1}});
  await endRun(s.store, a, {status: 'succeeded', artifacts: [{sha256: art.sha256, size: art.size, source: 'metrics.json', role: 'output'}], casRoot: s.cas});
  const b = startRun(s.store, experiment, {conditions: {k: 2}, retryOf: a.runId});
  correct(s.store, research, {corrects: b.runId, reason: 'r1', replacement: {k: 3}});
  const c2 = correct(s.store, research, {corrects: b.runId, reason: 'r2', replacement: {k: 4}});
  await freeze(s.store, experiment, 'mid', {codeRepo: s.repo, casRoot: s.cas});

  const db = path.join(s.root, 'index.db');
  assert.equal(indexStatus(s.store, db).state, 'missing');
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  assert.equal(indexStatus(s.store, db).state, 'fresh');
  const first = logicalDump(db);
  assert.equal(first.current_correction.length, 1);
  assert.equal(JSON.parse(first.current_correction[0]).correction_id, c2.event.id, 'the newest correction is current');
  assert.equal(first.tag.length, 1);
  fs.rmSync(db);
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  assert.deepEqual(logicalDump(db), first);

  await endRun(s.store, b, {status: 'interrupted'});
  const st = indexStatus(s.store, db);
  assert.equal(st.state, 'stale');
  assert.throws(() => assertIndexFresh(s.store, db), codeOf('INDEX_STALE'));
  // a tag change alone also makes the index stale
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  sh(s.repo, 'tag', '-a', '-m', 'x', 'research/R0001/20261227T040000Z-plan', 'main');
  assert.deepEqual([indexStatus(s.store, db).state, indexStatus(s.store, db).tagsMoved], ['stale', true]);
  // and a tag that points at no freeze record fails the rebuild
  await assert.rejects(rebuildIndex(s.store, db, {casRoot: s.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'dangling-tag'));
});

test('a duplicate tag is refused, locally and on the remote, and nothing is moved', async (t) => {
  const s = setup();
  t.after(s.done);
  const {experiment} = seed(s.store);
  const first = await freeze(s.store, experiment, 'plan', {codeRepo: s.repo, casRoot: s.cas});
  assert.equal(first.tag, 'research/R0001.1/20261227T031500Z-plan');
  const tipBefore = tip(s.store);
  const tagBefore = sh(s.repo, 'rev-parse', `refs/tags/${first.tag}`);
  await assert.rejects(freeze(s.store, experiment, 'plan', {codeRepo: s.repo, casRoot: s.cas}), codeOf('TAG_EXISTS'));
  assert.equal(tip(s.store), tipBefore, 'refused before anything is committed');
  assert.equal(sh(s.repo, 'rev-parse', `refs/tags/${first.tag}`), tagBefore);

  // a name taken only on the remote is refused too (ls-remote, nothing is pushed)
  const remote = path.join(s.root, 'remote.git');
  sh(s.root, 'init', '-q', '--bare', remote);
  sh(s.root, '--git-dir', remote, 'fetch', '-q', s.repo, 'refs/heads/main:refs/tags/research/R0001.1/20261227T031500Z-result');
  await assert.rejects(freeze(s.store, experiment, 'result', {codeRepo: s.repo, casRoot: s.cas, remote}), (e) => e.code === 'TAG_EXISTS' && /remote/.test(e.message));
  assert.equal(tip(s.store), tipBefore);
});

test('freeze contents: records, raw-data list, environment, code SHA and uncommitted patch; checking out the tag reproduces them', async (t) => {
  const s = setup();
  t.after(s.done);
  const {experiment} = seed(s.store);
  const art = await putArtifact(s.cas, Buffer.from('raw measurement\n'));
  const a = startRun(s.store, experiment, {conditions: {seed: 7}});
  await endRun(s.store, a, {status: 'succeeded', exitCode: 0, artifacts: [{sha256: art.sha256, size: art.size, source: 'bench/out.json'}], casRoot: s.cas});
  // dirty code: modified tracked file, new untracked file, ignored raw data
  fs.writeFileSync(path.join(s.repo, 'code.mjs'), 'export const v = 2;\n');
  fs.writeFileSync(path.join(s.repo, 'new.mjs'), 'export const n = 1;\n');
  fs.mkdirSync(path.join(s.repo, 'raw'));
  fs.writeFileSync(path.join(s.repo, 'raw', 'big.bin'), 'ignored raw data');
  const headSha = sh(s.repo, 'rev-parse', 'HEAD');
  sh(s.repo, 'config', 'diff.noprefix', 'true'); // a display setting of the user must not change the patch format
  const open1 = startRun(s.store, experiment, {conditions: {seed: 8}});
  const open2 = startRun(s.store, experiment, {conditions: {seed: 9}});

  const fz = await freeze(s.store, experiment, 'result', {codeRepo: s.repo, casRoot: s.cas, modelId: 'model-x', seed: 7});
  assert.ok(fz.timings.commitMs >= 0 && fz.timings.tagMs >= 0);
  assert.equal(sh(s.repo, 'cat-file', '-t', `refs/tags/${fz.tag}`), 'tag', 'annotated tag');
  assert.equal(sh(s.repo, 'rev-parse', `${fz.tag}^{commit}`), fz.commit);
  const rec = JSON.parse(readText(s.store, fz.commit, `${fz.freezePath}/freeze.json`));
  assert.equal(rec.code.sha, headSha);
  assert.equal(rec.code.dirty, true);
  assert.deepEqual(rec.raw_data, [{sha256: art.sha256, size: art.size, source: 'bench/out.json', role: null}]);
  assert.equal(rec.environment.model_id, 'model-x');
  assert.equal(rec.environment.seed, 7);
  assert.deepEqual(rec.environment.missing, ['image_digest']);
  assert.equal(rec.environment.node, process.version);
  assert.deepEqual(rec.environment.lock_files.map((l) => l.path), ['package-lock.json']);
  // every run in scope is listed, unfinished ones included
  assert.deepEqual(rec.runs.map((r) => r.run_id).sort(), [a.runId, open1.runId, open2.runId].sort());
  assert.deepEqual(rec.runs.filter((r) => r.status === 'no-end').length, 2);

  // a separate clone: the tag's tree equals the recorded commit's tree and holds the records
  const clone = path.join(s.root, 'clone');
  sh(s.root, 'clone', '-q', '--no-local', s.repo, clone);
  sh(clone, 'checkout', '-q', '--detach', fz.tag);
  assert.equal(sh(clone, 'rev-parse', 'HEAD^{tree}'), sh(s.repo, 'rev-parse', `${fz.commit}^{tree}`));
  assert.ok(fs.existsSync(path.join(clone, `records/R0001/R0001.1/runs/${a.runId}/start.json`)));
  assert.ok(fs.existsSync(path.join(clone, `records/R0001/R0001.1/runs/${a.runId}/end.json`)));
  const patchFile = path.join(clone, fz.freezePath, 'uncommitted.patch');
  assert.equal(createHash('sha256').update(fs.readFileSync(patchFile)).digest('hex'), rec.code.patch_sha256);

  // code SHA + patch reproduce the working tree at freeze time (ignored raw data excluded)
  const code = path.join(s.root, 'code');
  sh(s.root, 'clone', '-q', '--no-local', s.repo, code);
  sh(code, 'checkout', '-q', '--detach', rec.code.sha);
  sh(code, 'apply', '--binary', patchFile);
  assert.equal(fs.readFileSync(path.join(code, 'code.mjs'), 'utf8'), 'export const v = 2;\n');
  assert.equal(fs.readFileSync(path.join(code, 'new.mjs'), 'utf8'), 'export const n = 1;\n');
  assert.ok(!fs.existsSync(path.join(code, 'raw', 'big.bin')));
});

test("the user's branch, HEAD, index and working tree are untouched by every operation", async (t) => {
  const s = setup();
  t.after(s.done);
  // a user mid-work: staged, unstaged and untracked changes
  fs.writeFileSync(path.join(s.repo, 'staged.mjs'), 'staged\n');
  sh(s.repo, 'add', 'staged.mjs');
  fs.writeFileSync(path.join(s.repo, 'code.mjs'), 'export const v = 3;\n');
  fs.writeFileSync(path.join(s.repo, 'untracked.txt'), 'u\n');
  const snapshot = () => ({
    head: sh(s.repo, 'rev-parse', 'HEAD'),
    branch: sh(s.repo, 'symbolic-ref', 'HEAD'),
    status: sh(s.repo, 'status', '--porcelain=v2', '-uall'),
    index: fileHash(path.join(s.repo, '.git', 'index')),
    files: ['code.mjs', 'staged.mjs', 'untracked.txt', 'package-lock.json'].map((f) => fileHash(path.join(s.repo, f))),
    heads: sh(s.repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/main'),
    worktrees: sh(s.repo, 'worktree', 'list', '--porcelain'),
    stash: sh(s.repo, 'stash', 'list'),
  });
  const before = snapshot();
  const {research, experiment} = seed(s.store);
  const r = startRun(s.store, experiment, {conditions: {}});
  await endRun(s.store, r, {status: 'succeeded'});
  correct(s.store, research, {corrects: r.runId, reason: 'r', replacement: {}});
  await freeze(s.store, experiment, 'result', {codeRepo: s.repo, casRoot: s.cas});
  await rebuildIndex(s.store, path.join(s.root, 'index.db'), {casRoot: s.cas});
  prePushCheck(s.store);
  assert.deepEqual(snapshot(), before);

  // and the store refuses to run on the branch the user has checked out
  const other = tempDir('asc-research-co-');
  t.after(() => fs.rmSync(other, {recursive: true, force: true}));
  sh(other, 'init', '-q', '-b', 'asc-research');
  assert.throws(() => openStore({repo: other}), codeOf('BRANCH_CHECKED_OUT'));
});

test('secrets: findings name rule, path and line but never the value; freeze refuses; pre-push check scans unpushed blobs', async (t) => {
  const s = setup();
  t.after(s.done);
  const fakeToken = ['gh', 'p_', 'A'.repeat(36)].join(''); // assembled so the test file itself holds no token shape
  const findings = scanText(`ok\nconst t = "${fakeToken}";\n`, 'x.mjs');
  assert.deepEqual(findings, [{rule: 'github-token', path: 'x.mjs', line: 2}]);
  assert.ok(!JSON.stringify(findings).includes(fakeToken));

  const {experiment} = seed(s.store);
  fs.writeFileSync(path.join(s.repo, '.env.local'), `TOKEN=${fakeToken}\n`);
  const tipBefore = tip(s.store);
  await assert.rejects(freeze(s.store, experiment, 'mid', {codeRepo: s.repo, casRoot: s.cas}), (e) => e.code === 'SECRETS_FOUND'
    && e.details.some((f) => f.rule === 'github-token' && f.path.endsWith('uncommitted.patch')) && !JSON.stringify(e.details).includes(fakeToken));
  assert.equal(tip(s.store), tipBefore);
  assert.equal(sh(s.repo, 'tag', '-l', 'research/*'), '');
  fs.rmSync(path.join(s.repo, '.env.local'));

  // a secret recorded in run conditions is caught before a push
  startRun(s.store, experiment, {conditions: {header: `Authorization: ${fakeToken}`}});
  const pre = prePushCheck(s.store, {remote: 'origin'});
  assert.equal(pre.ok, false);
  assert.equal(pre.findings[0].rule, 'github-token');
  // once the remote already has everything (remote-tracking ref at the tip), nothing new is scanned
  sh(s.repo, 'update-ref', 'refs/remotes/origin/asc-research', tip(s.store));
  const after = prePushCheck(s.store, {remote: 'origin'});
  assert.deepEqual([after.ok, after.findings, after.scannedObjects], [true, [], 0]);
});

test('a ref race is retried on the new tip; a path that exists is never overwritten', (t) => {
  const s = setup();
  t.after(s.done);
  seed(s.store);
  let calls = 0;
  const r = commitFiles(s.store, () => {
    calls++;
    if (calls === 1) registerResearch(s.store, {title: 'interleaved writer'}); // moves the branch after we read the tip
    return {files: [{path: `records/R0001/note-${calls}.json`, content: '{}'}], message: 'x'};
  });
  assert.equal(r.attempts, 2);
  const paths = listPaths(s.store, tip(s.store));
  assert.ok(paths.includes('records/R0002/research.json'), 'the interleaved event is kept');
  assert.ok(paths.includes('records/R0001/note-2.json'));
  assert.throws(() => commitFiles(s.store, () => ({files: [{path: 'records/R0001/research.json', content: '{}'}], message: 'x'})), codeOf('EXISTS'));
  assert.throws(() => commitFiles(s.store, () => ({files: [{path: 'records/../x', content: '{}'}], message: 'x'})), codeOf('INVALID_PATH'));
  // the extra note files are not records: the rebuild reports them instead of indexing them silently
  return verifyStore(s.store, {casRoot: s.cas}).then((v) => assert.ok(v.problems.some((p) => p.kind === 'invalid-record')));
});

test('the store works from the repository top even when given a subdirectory; a branch checked out in a linked worktree is refused', async (t) => {
  const s = setup();
  t.after(s.done);
  fs.mkdirSync(path.join(s.repo, 'sub'));
  const sub = openStore({repo: path.join(s.repo, 'sub'), executor: EXECUTOR, now: () => NOW});
  assert.equal(sub.repo, s.repo);
  const {experiment} = seed(sub);
  startRun(sub, experiment, {conditions: {}});
  const db = path.join(s.root, 'index.db');
  assert.equal((await rebuildIndex(sub, db, {casRoot: s.cas})).counts.run, 1, 'records written from a subdirectory are read back');

  const linked = path.join(s.root, 'linked');
  sh(s.repo, 'worktree', 'add', '-q', linked, 'asc-research');
  assert.throws(() => openStore({repo: s.repo}), codeOf('BRANCH_CHECKED_OUT'));
  // and a store opened before the checkout refuses to move the ref under that worktree
  assert.throws(() => startRun(s.store, experiment, {conditions: {}}), codeOf('BRANCH_CHECKED_OUT'));
});

test('index: retry_of may point at a run that sorts later; per-reference size; duplicate end in another experiment; tags off the branch', async (t) => {
  const s = setup();
  t.after(s.done);
  const {research} = seed(s.store);
  const x2 = registerExperiment(s.store, research, {title: 'second'}).number;
  const later = startRun(s.store, x2, {conditions: {}});
  const retry = startRun(s.store, 'R0001.1', {conditions: {}, retryOf: later.runId}); // R0001.1 sorts before R0001.2
  const db = path.join(s.root, 'index.db');
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  assert.equal(JSON.parse(logicalDump(db).run.find((r) => r.includes(retry.runId))).retry_of, later.runId);

  // two references to one original with different recorded sizes: the wrong one fails in either order
  const art = await putArtifact(s.cas, Buffer.from('12345'));
  const endOf = (run, exp, sizes) => ({schema: 'asc-research-event/v1', id: run.runId.replace(/.$/, (c) => (c === '0' ? '1' : '0')), type: 'run-end',
    recorded_at: new Date(NOW).toISOString(), run_id: run.runId, experiment: exp, research, status: 'succeeded',
    artifacts: sizes.map((size, i) => ({sha256: art.sha256, size, source: `s${i}`}))});
  rawCommit(s.repo, {[`records/R0001/R0001.2/runs/${later.runId}/end.json`]: JSON.stringify(endOf(later, x2, [5, 6]))});
  await assert.rejects(rebuildIndex(s.store, db, {casRoot: s.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'missing-original' && /size 5 != recorded 6/.test(p.reason)));

  // a second end for the same run, filed under another experiment
  const s2 = setup();
  t.after(s2.done);
  const r2 = seed(s2.store);
  registerExperiment(s2.store, r2.research, {title: 'b'});
  const run = startRun(s2.store, r2.experiment, {conditions: {}});
  await endRun(s2.store, run, {status: 'succeeded'});
  const end2 = {schema: 'asc-research-event/v1', id: '01890a5d-ac96-774b-bcce-b302099a8059', type: 'run-end', recorded_at: new Date(NOW).toISOString(),
    run_id: run.runId, experiment: 'R0001.2', research: 'R0001', status: 'failed', artifacts: []};
  rawCommit(s2.repo, {[`records/R0001/R0001.2/runs/${run.runId}/end.json`]: JSON.stringify(end2)});
  await assert.rejects(rebuildIndex(s2.store, path.join(s2.root, 'i.db'), {casRoot: s2.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'duplicate-end'));

  // a frozen commit that is no longer in the branch history (branch rewound)
  const s3 = setup();
  t.after(s3.done);
  const r3 = seed(s3.store);
  const before = tip(s3.store);
  await freeze(s3.store, r3.experiment, 'plan', {codeRepo: s3.repo, casRoot: s3.cas});
  sh(s3.repo, 'update-ref', 'refs/heads/asc-research', before);
  await assert.rejects(rebuildIndex(s3.store, path.join(s3.root, 'i.db'), {casRoot: s3.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'dangling-tag' && /history/.test(p.reason)));
});

test('index freshness covers the tag object: an annotated tag replaced by a lightweight one on the same commit is stale', async (t) => {
  const s = setup();
  t.after(s.done);
  const {experiment} = seed(s.store);
  const fz = await freeze(s.store, experiment, 'plan', {codeRepo: s.repo, casRoot: s.cas});
  const db = path.join(s.root, 'index.db');
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  sh(s.repo, 'tag', '-d', fz.tag);
  sh(s.repo, 'tag', fz.tag, fz.commit);
  assert.equal(indexStatus(s.store, db).state, 'stale');
  await assert.rejects(rebuildIndex(s.store, db, {casRoot: s.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'invalid-tag'));
});

test('freeze is atomic: when the tag cannot be created, the branch does not move either', (t) => {
  const s = setup();
  t.after(s.done);
  seed(s.store);
  const before = tip(s.store);
  sh(s.repo, 'tag', 'research/R0001/20261227T031500Z-plan', 'main');
  assert.throws(() => commitFiles(s.store, () => ({files: [{path: 'freezes/R0001/x/freeze.json', content: '{}'}], message: 'x'}), {
    maxAttempts: 1,
    extraRefs: () => [`create refs/tags/research/R0001/20261227T031500Z-plan ${sh(s.repo, 'rev-parse', 'main')}\n`],
    onRefFailure: () => {
      throw new GitStoreError('TAG_EXISTS', 'exists');
    },
  }), codeOf('TAG_EXISTS'));
  assert.equal(tip(s.store), before);
  // an executor that cannot go into a tag header is refused before anything is written
  const bad = openStore({repo: s.repo, executor: {name: 'a\nb', email: 'x@example.invalid'}, now: () => NOW});
  return assert.rejects(freeze(bad, 'R0001.1', 'mid', {codeRepo: s.repo, casRoot: s.cas}), codeOf('INVALID_INPUT')).then(() => assert.equal(tip(s.store), before));
});

test('secrets: binary files, the tag message, older blobs and tag annotations are scanned; remote names cannot become options', async (t) => {
  const s = setup();
  t.after(s.done);
  const fakeToken = ['gh', 'p_', 'B'.repeat(36)].join('');
  const {experiment} = seed(s.store);
  const tipBefore = tip(s.store);
  // a binary untracked file: the patch is base85, the original bytes still hold the token
  fs.writeFileSync(path.join(s.repo, 'blob.bin'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(fakeToken)]));
  await assert.rejects(freeze(s.store, experiment, 'mid', {codeRepo: s.repo, casRoot: s.cas}), (e) => e.code === 'SECRETS_FOUND' && e.details.some((f) => f.path === 'code:blob.bin'));
  fs.rmSync(path.join(s.repo, 'blob.bin'));
  await assert.rejects(freeze(s.store, experiment, 'mid', {codeRepo: s.repo, casRoot: s.cas, message: `note ${fakeToken}`}), (e) => e.code === 'SECRETS_FOUND' && e.details.some((f) => f.path === 'tag-message'));
  assert.equal(tip(s.store), tipBefore);

  // a secret only in an older commit (the file was later replaced past the API) is still found
  rawCommit(s.repo, {'records/R0001/leak.json': `{"t":"${fakeToken}"}`});
  rawCommit(s.repo, {}, {remove: ['records/R0001/leak.json']});
  const pre = prePushCheck(s.store, {remote: 'origin'});
  assert.ok(pre.findings.some((f) => f.path === 'records/R0001/leak.json'));
  assert.ok(pre.refs.some((r) => r.ref === 'refs/heads/asc-research' && r.oid === tip(s.store)), 'the checked object ids are returned');
  // an annotated tag message is scanned too
  sh(s.repo, 'update-ref', 'refs/remotes/origin/asc-research', tip(s.store));
  sh(s.repo, 'tag', '-a', '-m', `msg ${fakeToken}`, 'research/R0001/20261227T050000Z-plan', 'refs/heads/asc-research');
  assert.ok(prePushCheck(s.store, {remote: 'origin'}).findings.some((f) => f.path.startsWith('tag:')));

  // a commit message written past the API is scanned as well
  const tipNow = tip(s.store);
  const leakCommit = sh(s.repo, 'commit-tree', `${tipNow}^{tree}`, '-p', tipNow, '-m', `run ${fakeToken}`);
  sh(s.repo, 'update-ref', 'refs/heads/asc-research', leakCommit, tipNow);
  assert.ok(prePushCheck(s.store, {remote: 'origin'}).findings.some((f) => f.path.startsWith('commit:') && f.rule === 'github-token'));

  assert.throws(() => prePushCheck(s.store, {remote: '*'}), codeOf('INVALID_INPUT'));
  await assert.rejects(freeze(s.store, experiment, 'result', {codeRepo: s.repo, casRoot: s.cas, remote: '--upload-pack=touch /tmp/x'}), codeOf('INVALID_INPUT'));
  await assert.rejects(freeze(s.store, experiment, 'result', {codeRepo: s.repo, casRoot: s.cas, remote: 'not-configured'}), codeOf('INVALID_INPUT'));
});

test('freeze records a moved submodule pointer in the patch and does not read it as a blob', async (t) => {
  const s = setup();
  t.after(s.done);
  const lib = path.join(s.root, 'lib');
  fs.mkdirSync(lib);
  sh(lib, 'init', '-q', '-b', 'main');
  sh(lib, 'commit', '-q', '--allow-empty', '-m', 'one');
  sh(s.repo, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'vendor/lib');
  sh(s.repo, 'commit', '-qm', 'add submodule');
  const sub = path.join(s.repo, 'vendor/lib');
  sh(sub, 'commit', '-q', '--allow-empty', '-m', 'two'); // the checked-out commit now differs from HEAD's pointer
  const moved = sh(sub, 'rev-parse', 'HEAD');
  const {experiment} = seed(s.store);
  const fz = await freeze(s.store, experiment, 'mid', {codeRepo: s.repo, casRoot: s.cas});
  assert.match(readText(s.store, fz.commit, `${fz.freezePath}/uncommitted.patch`), new RegExp(`Subproject commit ${moved}`));
});

test('gitEnv drops repository redirection and config injection but keeps remote transport settings', () => {
  const saved = {...process.env};
  try {
    Object.assign(process.env, {GIT_DIR: '/x', GIT_INDEX_FILE: '/x/index', GIT_CONFIG_PARAMETERS: "'core.fsync'='none'", GIT_SSH_COMMAND: 'ssh -i key', GIT_ASKPASS: '/bin/askpass'});
    const env = gitEnv();
    assert.equal(env.GIT_DIR, undefined);
    assert.equal(env.GIT_INDEX_FILE, undefined);
    assert.equal(env.GIT_CONFIG_PARAMETERS, undefined);
    assert.equal(env.GIT_SSH_COMMAND, 'ssh -i key');
    assert.equal(env.GIT_ASKPASS, '/bin/askpass');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test('index: the current correction is the one added last in history, not the largest UUIDv7; runs must sit under their research', async (t) => {
  const s = setup();
  t.after(s.done);
  const {research, experiment} = seed(s.store);
  const run = startRun(s.store, experiment, {conditions: {}});
  const big = correct(s.store, research, {corrects: run.runId, reason: 'from a writer whose clock runs ahead', replacement: {v: 'big'}});
  // a writer with a slower clock appends later, with a smaller id
  const smallId = '01890a5d-ac96-774b-bcce-b302099a8060';
  assert.ok(smallId < big.event.id);
  const small = {schema: 'asc-research-event/v1', id: smallId, type: 'correction', recorded_at: new Date(NOW).toISOString(), research, corrects: run.runId, reason: 'later', replacement: {v: 'small'}};
  rawCommit(s.repo, {[`records/R0001/corrections/${smallId}.json`]: JSON.stringify(small)});
  const db = path.join(s.root, 'index.db');
  await rebuildIndex(s.store, db, {casRoot: s.cas});
  assert.equal(JSON.parse(logicalDump(db).current_correction[0]).correction_id, smallId);

  // a run filed under another research's directory does not fit its path
  const s2 = setup();
  t.after(s2.done);
  seed(s2.store);
  const r2 = registerResearch(s2.store, {title: 'other'}).number;
  const x2 = registerExperiment(s2.store, r2, {title: 'other'}).number;
  const id = '01890a5d-ac96-774b-bcce-b302099a8061';
  const start = {schema: 'asc-research-event/v1', id, type: 'run-start', recorded_at: new Date(NOW).toISOString(), run_id: id, experiment: x2, research: 'R0001', retry_of: null, conditions: {}};
  rawCommit(s2.repo, {[`records/R0001/${x2}/runs/${id}/start.json`]: JSON.stringify(start)});
  await assert.rejects(rebuildIndex(s2.store, path.join(s2.root, 'i.db'), {casRoot: s2.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'invalid-record' && p.path.includes(`R0001/${x2}/`)));

  // the same for an end record: the start is in place, only the end is filed under another research
  const s3 = setup();
  t.after(s3.done);
  seed(s3.store);
  const r3 = registerResearch(s3.store, {title: 'other'}).number;
  const x3 = registerExperiment(s3.store, r3, {title: 'other'}).number;
  const run3 = startRun(s3.store, x3, {conditions: {}});
  const end3 = {schema: 'asc-research-event/v1', id: '01890a5d-ac96-774b-bcce-b302099a8062', type: 'run-end', recorded_at: new Date(NOW).toISOString(),
    run_id: run3.runId, experiment: x3, research: 'R0001', status: 'succeeded', artifacts: []};
  rawCommit(s3.repo, {[`records/R0001/${x3}/runs/${run3.runId}/end.json`]: JSON.stringify(end3)});
  await assert.rejects(rebuildIndex(s3.store, path.join(s3.root, 'i.db'), {casRoot: s3.cas}), (e) => e.code === 'INTEGRITY' && e.details.some((p) => p.kind === 'invalid-record' && p.path.endsWith('end.json')));
});
