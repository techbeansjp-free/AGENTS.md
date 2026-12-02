// #1964 Phase 3: tests of measure-relay.mjs without docker (the container run is a stub that writes result.json) and
// without a model. Usage: node --test docs/evidence/shared-harness/test/measure-relay.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pendingRequests, requestProblems, stageDir, serve, answer, processOnce, watchProblems, LIMITS, REQUEST_SCHEMA, RESULT_SCHEMA} from '../measure-relay.mjs';

const uid = process.getuid();
function layout() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'asc-relay-test-')));
  const trial = path.join(root, 'V-r1-1'), work = path.join(trial, 'work'), dir = path.join(trial, 'tmp', `claude-${uid}`, 'asc-relay');
  fs.mkdirSync(path.join(work, 'site'), {recursive: true}); fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(work, 'site', 'index.html'), '<p>x</p>');
  fs.writeFileSync(path.join(work, 'site', 'styles.css'), 'p{}');
  return {root, trial, work, dir};
}
const request = (dir, over = {}) => {
  const r = {schema: REQUEST_SCHEMA, id: 'abc123', page: null, expression: 'async () => 1', arg: null, viewports: [{width: 320, height: 800, dpr: 1}], ...over};
  const f = path.join(dir, `${r.id}.req.json`); fs.writeFileSync(f, JSON.stringify(r)); return f;
};
const okRun = (value) => ({out}) => { fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({browser: 'chromium stub', results: [{viewport: {width: 320}, value}]})); return {status: 0}; };

test('finds the requests of every trial and skips a request directory that is a link', () => {
  const {root, trial, work, dir} = layout();
  request(dir, {page: path.join(work, 'site/index.html')});
  const other = path.join(root, 'K-r1-1', 'tmp', `claude-${uid}`); fs.mkdirSync(other, {recursive: true});
  fs.symlinkSync(dir, path.join(other, 'asc-relay'));
  const p = pendingRequests(root, uid);
  assert.deepEqual(p.map((x) => [x.trial, path.basename(x.file)]), [['V-r1-1', 'abc123.req.json']]);
  assert.equal(p[0].trialDir, trial);
});

test('refuses a page outside work/, through a link, not html, a bad id or bad viewports', () => {
  const {root, work, dir} = layout();
  const outside = path.join(root, 'secret.html'); fs.writeFileSync(outside, 'x');
  fs.symlinkSync(outside, path.join(work, 'site', 'link.html'));
  const cases = [
    [{page: outside}, /inside the trial's work/],
    [{page: path.join(work, 'site', 'link.html')}, /inside the trial's work/],
    [{page: path.join(work, 'site', 'styles.css')}, /\.html file/],
    [{page: 'site/index.html'}, /absolute path/],
    [{page: path.join(work, 'site', 'none.html')}, /does not exist/],
    [{page: path.join(work, 'site/index.html'), schema: 'x'}, /schema/],
    [{page: path.join(work, 'site/index.html'), viewports: [{width: 50, height: 800, dpr: 1}]}, /viewports/],
    [{page: path.join(work, 'site/index.html'), viewports: Array(9).fill({width: 320, height: 800, dpr: 1})}, /viewports/],
    [{page: path.join(work, 'site/index.html'), expression: ''}, /expression/]];
  for (const [over, want] of cases) {
    const f = request(dir, over);
    assert.match(requestProblems({file: f}, path.dirname(path.dirname(path.dirname(dir)))).join('; '), want, JSON.stringify(over));
    fs.rmSync(f);
  }
  const f = path.join(dir, 'zz.req.json'); fs.writeFileSync(f, JSON.stringify({schema: REQUEST_SCHEMA, id: 'other', page: path.join(work, 'site/index.html'), expression: 'x', viewports: [{width: 320, height: 800, dpr: 1}]}));
  assert.match(requestProblems({file: f}, path.join(root, 'V-r1-1')).join(), /differs from the file name/);
  const big = request(dir, {page: path.join(work, 'site/index.html'), arg: 'x'.repeat(LIMITS.requestBytes)});
  assert.match(requestProblems({file: big}, path.join(root, 'V-r1-1')).join(), /larger than/);
  assert.deepEqual(requestProblems({file: request(dir, {page: path.join(work, 'site/index.html')})}, path.join(root, 'V-r1-1')), []);
});

test('stages regular files only, without .git, node_modules and links', () => {
  const {root, work} = layout();
  fs.mkdirSync(path.join(work, 'site', '.git')); fs.writeFileSync(path.join(work, 'site', '.git', 'HEAD'), 'x');
  fs.mkdirSync(path.join(work, 'site', 'node_modules')); fs.writeFileSync(path.join(work, 'site', 'node_modules', 'a.js'), 'x');
  fs.mkdirSync(path.join(work, 'site', 'img')); fs.writeFileSync(path.join(work, 'site', 'img', 'i.svg'), '<svg/>');
  fs.symlinkSync('/etc/hosts', path.join(work, 'site', 'hosts'));
  const dst = path.join(root, 'staged'), s = stageDir(path.join(work, 'site'), dst);
  assert.equal(s.files, 3);
  assert.deepEqual(fs.readdirSync(dst, {recursive: true}).map(String).sort(), ['img', 'img/i.svg', 'index.html', 'styles.css']);
});

test('serves a request, answers next to it and logs; a failed container or a refused request answers ok false', () => {
  const {root, work, dir} = layout(), log = path.join(os.tmpdir(), `asc-relay-log-${process.pid}.jsonl`);
  request(dir, {page: path.join(work, 'site/index.html')});
  let seen = null;
  const lines = processOnce(root, log, {uid, run: (a) => { seen = fs.readdirSync(a.inDir).sort(); assert.equal(a.page, 'index.html'); return okRun({n: 1})(a); }});
  assert.deepEqual(seen, ['index.html', 'styles.css']);
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'abc123.res.json'), 'utf8'));
  assert.equal(res.schema, RESULT_SCHEMA); assert.equal(res.ok, true); assert.deepEqual(res.results[0].value, {n: 1});
  assert.ok(fs.existsSync(path.join(dir, 'abc123.req.done')) && !fs.existsSync(path.join(dir, 'abc123.req.json')));
  assert.equal(lines.length, 1); assert.equal(lines[0].trial, 'V-r1-1'); assert.equal(lines[0].staged.files, 2);
  assert.deepEqual(processOnce(root, log, {uid, run: okRun(1)}), []);
  request(dir, {id: 'fail1', page: path.join(work, 'site/index.html')});
  processOnce(root, log, {uid, run: () => ({status: 1})});
  assert.match(JSON.parse(fs.readFileSync(path.join(dir, 'fail1.res.json'), 'utf8')).error, /container failed/);
  request(dir, {id: 'out1', page: '/etc/hosts.html'});
  let ran = false;
  processOnce(root, log, {uid, run: () => { ran = true; return {status: 0}; }});
  assert.equal(ran, false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'out1.res.json'), 'utf8')).ok, false);
  assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 3);
  fs.rmSync(log);
});

test('a request whose page directory is over the limits is answered with the reason', () => {
  const {work, dir, trial} = layout();
  for (let i = 0; i < LIMITS.files + 1; i++) fs.writeFileSync(path.join(work, 'site', `f${i}.txt`), '');
  const f = request(dir, {page: path.join(work, 'site/index.html')});
  const {result} = serve({file: f, dir, trialDir: trial}, {run: okRun(1)});
  assert.equal(result.ok, false); assert.match(result.error, /larger than/);
  answer({file: f, dir}, result);
  assert.ok(fs.existsSync(path.join(dir, 'abc123.res.json')));
});

test('watch refuses a relative runs root, a log inside the runs root and a missing image pin; serve needs the container run', () => {
  const {root, dir, trial, work} = layout();
  assert.match(watchProblems('runs', '/x.jsonl', 'img', 'sha256:' + '0'.repeat(64)).join(), /--runs-root must be an absolute path/);
  assert.match(watchProblems(root, path.join(root, 'log.jsonl'), 'img', 'sha256:' + '0'.repeat(64)).join(), /outside the runs root/);
  assert.match(watchProblems(root, '/x.jsonl', 'img', 'abc').join(), /--image-id/);
  const f = request(dir, {page: path.join(work, 'site/index.html')});
  assert.throws(() => serve({file: f, dir, trialDir: trial}), /container run/);
});
