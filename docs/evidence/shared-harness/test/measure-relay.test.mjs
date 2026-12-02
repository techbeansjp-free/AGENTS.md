// #1964 Phase 3: tests of measure-relay.mjs without docker (the container run is a stub that writes result.json) and
// without a model. Usage: node --test docs/evidence/shared-harness/test/measure-relay.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pendingRequests, readRequest, requestProblems, serve, answer, processOnce, watchProblems, LIMITS, REQUEST_SCHEMA, RESULT_SCHEMA} from '../measure-relay.mjs';

const uid = process.getuid();
function layout(trialName = 'V-r1-1') {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'asc-relay-test-')));
  const trial = path.join(root, trialName), work = path.join(trial, 'work'), dir = path.join(trial, 'tmp', `claude-${uid}`, 'asc-relay');
  fs.mkdirSync(path.join(work, 'site'), {recursive: true}); fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(work, 'site', 'index.html'), '<p>x</p>');
  fs.writeFileSync(path.join(work, 'site', 'styles.css'), 'p{}');
  const log = path.join(root + '-log.jsonl');
  return {root, trial, work, dir, log};
}
const request = (dir, over = {}, name = null) => {
  const r = {schema: REQUEST_SCHEMA, id: 'abc123', page: null, expression: 'async () => 1', arg: null, viewports: [{width: 320, height: 800, dpr: 1}], ...over};
  const f = path.join(dir, name ?? `${r.id}.req.json`); fs.writeFileSync(f, JSON.stringify(r)); return f;
};
const pending = (root) => pendingRequests(root, uid);
const okRun = (value) => ({out}) => { fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({browser: 'chromium stub', results: [{viewport: {width: 320}, value}]})); return {status: 0}; };
const V = /^V-/;

test('finds the requests of every trial and skips a request directory reached through a link', () => {
  const {root, trial, work, dir} = layout();
  request(dir, {page: path.join(work, 'site/index.html')});
  const other = path.join(root, 'K-r1-1', 'tmp', `claude-${uid}`); fs.mkdirSync(other, {recursive: true});
  fs.symlinkSync(dir, path.join(other, 'asc-relay'));
  const p = pending(root);
  assert.deepEqual(p.map((x) => [x.trial, x.name]), [['V-r1-1', 'abc123.req.json']]);
  assert.equal(p[0].trialDir, trial);
});

test('reads a request once through a descriptor: no link, a regular file, within the size', () => {
  const {root, work, dir} = layout();
  const outside = path.join(root, 'outside.json'); fs.writeFileSync(outside, '{}');
  fs.symlinkSync(outside, path.join(dir, 'lnk.req.json'));
  assert.match(readRequest(path.join(dir, 'lnk.req.json')).problems.join(), /a link/);
  fs.mkdirSync(path.join(dir, 'd.req.json'));
  assert.match(readRequest(path.join(dir, 'd.req.json')).problems.join(), /not a regular file/);
  const big = request(dir, {page: path.join(work, 'site/index.html'), arg: 'x'.repeat(LIMITS.requestBytes)});
  assert.match(readRequest(big).problems.join(), /larger than/);
  fs.writeFileSync(path.join(dir, 'bad.req.json'), '{');
  assert.match(readRequest(path.join(dir, 'bad.req.json')).problems.join(), /not JSON/);
});

test('refuses a page outside work/, through a link, not html, a bad id or bad viewports, and a work/ that is a link', () => {
  const {root, work, dir} = layout();
  const outside = path.join(root, 'secret.html'); fs.writeFileSync(outside, 'x');
  fs.symlinkSync(outside, path.join(work, 'site', 'link.html'));
  const p = (req) => requestProblems(req, {root, trial: 'V-r1-1', name: `${req.id}.req.json`});
  const ok = {schema: REQUEST_SCHEMA, id: 'abc', page: path.join(work, 'site/index.html'), expression: 'x', viewports: [{width: 320, height: 800, dpr: 1}]};
  const cases = [
    [{page: outside}, /inside the trial's work/],
    [{page: path.join(work, 'site', 'link.html')}, /inside the trial's work/],
    [{page: path.join(work, 'site', 'styles.css')}, /\.html file/],
    [{page: 'site/index.html'}, /absolute path/],
    [{page: path.join(work, 'site', 'none.html')}, /does not exist/],
    [{schema: 'x'}, /schema/],
    [{viewports: [{width: 50, height: 800, dpr: 1}]}, /viewports/],
    [{viewports: Array(9).fill({width: 320, height: 800, dpr: 1})}, /viewports/],
    [{expression: ''}, /expression/]];
  for (const [over, want] of cases) assert.match(p({...ok, ...over}).problems.join('; '), want, JSON.stringify(over));
  assert.match(requestProblems({...ok, id: 'other'}, {root, trial: 'V-r1-1', name: 'abc.req.json'}).problems.join(), /differs from the file name/);
  const good = p(ok);
  assert.deepEqual(good.problems, []); assert.equal(good.rel, path.join('site', 'index.html')); assert.equal(good.work, work);
  // a work/ replaced by a link to elsewhere is refused (the relay mounts the real work/ only)
  const {root: r2, trial: t2} = layout();
  const elsewhere = path.join(r2, 'elsewhere'); fs.mkdirSync(elsewhere); fs.writeFileSync(path.join(elsewhere, 'a.html'), 'x');
  fs.rmSync(path.join(t2, 'work'), {recursive: true}); fs.symlinkSync(elsewhere, path.join(t2, 'work'));
  assert.match(requestProblems({...ok, page: path.join(t2, 'work', 'a.html')}, {root: r2, trial: 'V-r1-1', name: 'abc.req.json'}).problems.join(), /work\/ is not a real directory/);
});

test('serves a request with the real work/ mounted and the page relative to it; never copies on the host', () => {
  const {root, work, dir, log} = layout();
  request(dir, {page: path.join(work, 'site/index.html')});
  let seen = null;
  const lines = processOnce(root, log, {uid, trials: V, run: (a) => { seen = a; return okRun({n: 1})(a); }});
  assert.equal(seen.work, work); assert.equal(seen.page, path.join('site', 'index.html'));
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'abc123.res.json'), 'utf8'));
  assert.equal(res.schema, RESULT_SCHEMA); assert.equal(res.ok, true); assert.deepEqual(res.results[0].value, {n: 1});
  assert.ok(fs.existsSync(path.join(dir, 'abc123.req.json')), 'the request is left as it is');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['abc123.req.json', 'abc123.res.json'], 'no temp file is left');
  assert.equal(lines.length, 1); assert.equal(lines[0].trial, 'V-r1-1'); assert.equal(lines[0].cause, null);
  assert.deepEqual(processOnce(root, log, {uid, trials: V, run: okRun(1)}), [], 'an answered request is not served again');
});

test('a failed container is answered with cause relay, a refused request with cause request, an exception does not stop the pass', () => {
  const {root, work, dir, log} = layout();
  request(dir, {id: 'fail1', page: path.join(work, 'site/index.html')});
  request(dir, {id: 'out1', page: '/etc/hosts.html'});
  request(dir, {id: 'thr1', page: path.join(work, 'site/index.html')});
  let ran = 0;
  const lines = processOnce(root, log, {uid, trials: V, run: (a) => { ran += 1; if (ran === 1) return {status: 1}; throw new Error('docker vanished'); }});
  const r = (id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.res.json`), 'utf8'));
  assert.equal(r('fail1').cause, 'relay'); assert.match(r('fail1').error, /container failed/);
  assert.equal(r('out1').cause, 'request'); assert.equal(r('out1').ok, false);
  assert.equal(r('thr1').cause, 'relay'); assert.match(r('thr1').error, /docker vanished/);
  assert.equal(ran, 2); assert.equal(lines.length, 3);
  assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 3);
});

test('a result larger than the limit is refused', () => {
  const {root, work, dir, log} = layout();
  request(dir, {page: path.join(work, 'site/index.html')});
  processOnce(root, log, {uid, trials: V, run: ({out}) => { fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({results: ['x'.repeat(LIMITS.resultBytes)]})); return {status: 0}; }});
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'abc123.res.json'), 'utf8'));
  assert.equal(res.ok, false); assert.match(res.error, /larger than/);
});

test('review H1: a result path or temp file planted as a link is not followed; the target outside is untouched', () => {
  const {root, work, dir, log} = layout();
  const victim = path.join(root, 'victim.txt'); fs.writeFileSync(victim, 'original');
  fs.symlinkSync(victim, path.join(dir, 'abc123.res.json.tmp'));
  request(dir, {id: 'abc124', page: path.join(work, 'site/index.html')});
  fs.symlinkSync(victim, path.join(dir, 'abc124.res.json'));
  // abc124.res.json exists (a link), so the relay treats it as answered and writes nothing
  processOnce(root, log, {uid, trials: V, run: okRun(1)});
  assert.equal(fs.readFileSync(victim, 'utf8'), 'original');
  // a request whose result name is free: the temp file is new (O_EXCL), the rename replaces nothing outside
  request(dir, {id: 'abc125', page: path.join(work, 'site/index.html')});
  processOnce(root, log, {uid, trials: V, run: okRun(1)});
  assert.equal(fs.readFileSync(victim, 'utf8'), 'original');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'abc125.res.json'), 'utf8')).ok, true);
  assert.ok(!fs.lstatSync(path.join(dir, 'abc125.res.json')).isSymbolicLink());
});

test('review H1: a request directory swapped for a link before the answer is refused, nothing is written outside', () => {
  const {root, trial, work, dir} = layout();
  const f = request(dir, {page: path.join(work, 'site/index.html')});
  const [p] = pending(root);
  const {result} = serve(p, {run: okRun(1)});
  const outside = path.join(root, 'outside-dir'); fs.mkdirSync(outside);
  fs.renameSync(dir, path.join(trial, 'moved')); fs.symlinkSync(outside, dir);
  assert.throws(() => answer(p, result), /unsafe request directory/);
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.ok(f);
});

test('review M1: requests of a trial outside --trials are logged as refused and not answered', () => {
  const {root, work, dir, log} = layout('K-r1-1');
  request(dir, {page: path.join(work, 'site/index.html')});
  let ran = false;
  const lines = processOnce(root, log, {uid, trials: V, run: () => { ran = true; return {status: 0}; }});
  assert.equal(ran, false);
  assert.match(lines[0].refused, /not of the relay condition/);
  assert.ok(!fs.existsSync(path.join(dir, 'abc123.res.json')));
  const served = new Set();
  processOnce(root, log, {uid, trials: V, served, run: okRun(1)});
  assert.deepEqual(processOnce(root, log, {uid, trials: V, served, run: okRun(1)}), [], 'logged once');
});

test('watch refuses a relative runs root, a log inside the runs root, no --trials and a missing image pin; serve needs the container run', () => {
  const {root, dir, work} = layout();
  assert.match(watchProblems('runs', '/x.jsonl', 'img', 'sha256:' + '0'.repeat(64), '^V-').join(), /--runs-root must be an absolute path/);
  assert.match(watchProblems(root, path.join(root, 'log.jsonl'), 'img', 'sha256:' + '0'.repeat(64), '^V-').join(), /outside the runs root/);
  assert.match(watchProblems(root, '/x.jsonl', 'img', 'abc', '^V-').join(), /--image-id/);
  assert.match(watchProblems(root, '/x.jsonl', 'img', 'abc').join(), /--trials/);
  request(dir, {page: path.join(work, 'site/index.html')});
  assert.throws(() => serve(pending(root)[0]), /container run/);
});

test('re-review M-A/L2: a measurement killed at the time limit is cause request; a result.json that is a link is not read', () => {
  const {root, work, dir, log} = layout();
  request(dir, {id: 'aslow', page: path.join(work, 'site/index.html')});
  request(dir, {id: 'blnk', page: path.join(work, 'site/index.html')});
  const secret = path.join(root, 'secret.json'); fs.writeFileSync(secret, JSON.stringify({browser: 'leak', results: [{value: 'SECRET'}]}));
  const lines = processOnce(root, log, {uid, trials: V, onServe: () => {}, run: (a) => {
    if (a === undefined) return {status: 1};
    if (fs.readdirSync(dir).some((n) => n === 'aslow.res.json')) { fs.symlinkSync(secret, path.join(a.out, 'result.json')); return {status: 0}; }
    return {status: null, signal: 'SIGTERM', error: {code: 'ETIMEDOUT'}};
  }});
  const r = (id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.res.json`), 'utf8'));
  assert.equal(r('aslow').cause, 'request'); assert.match(r('aslow').error, /did not finish/);
  assert.equal(r('blnk').ok, false); assert.ok(!JSON.stringify(r('blnk')).includes('SECRET'));
  assert.equal(lines.length, 2);
});
