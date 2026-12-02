// Shared harness (#1964 Phase 3, owner decision 2026-12-03 「A案：測定を外で中継」): a measurement relay for a condition in
// which the agent may measure its page while it works (V). A trial's confined sandbox (level X) cannot start a browser
// (Chrome stops at its process-singleton socket; README.md of 1964-evaluator-phase3), and the sandbox is not widened.
// Instead a tool inside the trial writes a request file into a directory of its sandbox TMPDIR (the level's sandbox.env
// gives the path, e.g. ASC_MEASURE_RELAY=<sandbox-tmp>/asc-relay); this relay, outside the sandbox, picks it up and
// renders the page in the evaluation image the config names (#1964: asc-1807-tools:1, pinned by id; --network none,
// read-only, no capabilities, non-root), evaluates the request's function there and writes the result file next to the
// request. The trial's permissions are unchanged.
// What the relay reads and writes on the host (review H1/H2 of the Phase 3 preparation):
// - It reads each request once, through a descriptor opened with O_NOFOLLOW (a regular file, at most requestBytes), and
//   uses exactly what it checked.
// - It never copies the trial's files on the host. It mounts the trial's work/ (its real path; the trial directory above
//   it is not writable from the sandbox) read-only into the container and names the page relative to it, so a link in
//   work/ resolves inside the container (only the image, the page script and work/ are there), never on the host.
// - It writes only the result: a temp file with a random name, created with O_CREAT|O_EXCL|O_NOFOLLOW (it overwrites
//   nothing; the file itself is never a link), then renamed to <id>.res.json. Before and after, every directory from the
//   runs root to the request directory must be a real directory (no link). It never renames or deletes the trial's files.
//   Remaining window (re-review L1): O_NOFOLLOW covers the last path element only, so a trial that swaps its asc-relay/
//   for a link between the check and the open makes the relay create one new randomly named file (the result JSON) in
//   a directory the user can write; nothing is overwritten or read, the check after the write fails and is logged
//   (answerError), and that trial's request is the trial's own doing (cause request in the rules).
// - It answers only the trials whose name matches --trials (the trials of the relay condition, e.g. ^V-); other
//   requests are logged as refused and not answered (review M1).
// - Each request is handled in a try; a failure of the relay is answered and logged with cause 'relay', a request the
//   relay refuses, or a measurement the page or the expression did not let finish (the container's time limit), with
//   cause 'request' (review M2, re-review M-A). The log gets a heartbeat line every 30 s and a 'serving' line before
//   each container, so a judgement can tell whether the relay ran during a trial.
// Not a fixed module of fixation.mjs (like dry-run.mjs); a config that uses it pins its sha256 (e.g. in a fixedExtra file).
// No model call, no network.
// Usage:
//   node measure-relay.mjs watch --runs-root <dir> --log <jsonl outside the runs root> --image <tag> --image-id <sha256:...>
//        --trials <regex of the trial names to answer> [--once] [--poll-ms N]
// (the image and its id come from the config that uses the relay, e.g. its layer1.json; the relay refuses another id)
// Request (<id>.req.json, written by renaming a temp file): {schema: 'asc-measure-relay-request/v1', id, page: <absolute
// path of an .html file in the trial's work/>, expression: <source of a function>, arg, viewports: [{width, height, dpr}]}
// Result (<id>.res.json): {schema: 'asc-measure-relay-result/v1', id, ok, cause?: 'request'|'relay', error?, browser,
// results: [{viewport, value | error, pageErrors}], seconds}.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REQUEST_SCHEMA = 'asc-measure-relay-request/v1';
export const RESULT_SCHEMA = 'asc-measure-relay-result/v1';
export const RELAY_DIR = 'asc-relay';
export const LIMITS = {requestBytes: 256 * 1024, resultBytes: 1024 * 1024, viewports: 8, requestsPerTrial: 200, containerMs: 180000, heartbeatMs: 30000};
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const REQ = /^([A-Za-z0-9_-]{1,64})\.req\.json$/;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const inside = (p, root) => p === root || p.startsWith(root + path.sep);
const {O_RDONLY, O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW, O_NONBLOCK} = fs.constants;

/** Null when every directory from root down through parts is a real directory (no link), else the reason. */
export function chainProblem(root, parts) {
  let p = root;
  for (const part of parts) {
    p = path.join(p, part);
    let st; try { st = fs.lstatSync(p); } catch { return `${p} is gone`; }
    if (st.isSymbolicLink() || !st.isDirectory()) return `${p} is not a real directory`;
  }
  return null;
}
const relayParts = (trial, uid) => [trial, 'tmp', `claude-${uid}`, RELAY_DIR];

/** The request files waiting in <runs-root>/<trial>/tmp/claude-<uid>/asc-relay/ (sorted by trial and name); a request
 * directory reached through a link is skipped. */
export function pendingRequests(runsRoot, uid = process.getuid()) {
  const out = [];
  let root; try { root = fs.realpathSync(runsRoot); } catch { return out; }
  for (const t of fs.readdirSync(root).sort()) {
    if (chainProblem(root, relayParts(t, uid))) continue;
    const dir = path.join(root, ...relayParts(t, uid));
    let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names.sort()) if (REQ.test(n)) out.push({trial: t, root, uid, trialDir: path.join(root, t), dir, name: n, file: path.join(dir, n)});
  }
  return out;
}

/** Reads a request once through a descriptor (no link, a regular file, at most requestBytes). */
export function readRequest(file) {
  let fd; try { fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK); } catch (e) { return {problems: [e.code === 'ELOOP' ? 'the request is a link' : 'the request file is gone']}; }
  try {
    if (!fs.fstatSync(fd).isFile()) return {problems: ['the request is not a regular file']};
    const buf = Buffer.alloc(LIMITS.requestBytes + 1);
    let n = 0, k;
    while (n < buf.length && (k = fs.readSync(fd, buf, n, buf.length - n, null)) > 0) n += k;
    if (n > LIMITS.requestBytes) return {problems: [`the request is larger than ${LIMITS.requestBytes} bytes`]};
    try { return {req: JSON.parse(buf.subarray(0, n).toString('utf8')), problems: []}; } catch { return {problems: ['the request is not JSON']}; }
  } finally { fs.closeSync(fd); }
}

/** Why a request (already read) cannot be served (empty when it can), and the page relative to the real work/. */
export function requestProblems(req, p) {
  const out = [];
  if (req?.schema !== REQUEST_SCHEMA) out.push(`schema is not ${REQUEST_SCHEMA}`);
  if (typeof req?.id !== 'string' || !ID.test(req.id) || p.name !== `${req.id}.req.json`) out.push('id is not [A-Za-z0-9_-]{1,64} or differs from the file name');
  if (typeof req?.expression !== 'string' || !req.expression.trim()) out.push('expression is missing');
  if (!Array.isArray(req?.viewports) || !req.viewports.length || req.viewports.length > LIMITS.viewports
    || req.viewports.some((v) => ![v?.width, v?.height].every((n) => Number.isInteger(n) && n >= 100 && n <= 4000) || !(typeof v.dpr === 'number' && v.dpr >= 1 && v.dpr <= 4))) out.push('viewports must be 1-8 of {width, height: 100-4000, dpr: 1-4}');
  let work = null, rel = null;
  if (chainProblem(p.root, [p.trial, 'work'])) out.push("the trial's work/ is not a real directory");
  else work = path.join(p.root, p.trial, 'work');
  if (typeof req?.page !== 'string' || !path.isAbsolute(req.page) || !/\.html?$/i.test(req.page)) out.push('page is not an absolute path of an .html file');
  else if (work) {
    let real = null; try { real = fs.realpathSync(req.page); } catch { out.push('page does not exist'); }
    if (real) {
      if (!inside(real, work) || real === work || !fs.statSync(real).isFile()) out.push("page is not a file inside the trial's work/");
      else rel = path.relative(work, real);
    }
  }
  return {problems: out, work, rel};
}

/** Serves one request in the evaluation image (the container run is injectable for the tests). */
export function serve(p, {run, now = Date.now} = {}) {
  if (typeof run !== 'function') throw new Error('serve needs the container run (dockerRunWith(image))');
  const t0 = now(), base = {schema: RESULT_SCHEMA};
  const fallbackId = REQ.exec(p.name)?.[1] ?? 'unknown';
  const read = readRequest(p.file);
  if (read.problems.length) return {result: {...base, id: fallbackId, ok: false, cause: 'request', error: read.problems.join('; '), results: [], seconds: 0}, log: {problems: read.problems}};
  const req = read.req, {problems, work, rel} = requestProblems(req, p);
  const id = typeof req?.id === 'string' && ID.test(req.id) && p.name === `${req.id}.req.json` ? req.id : fallbackId;
  if (problems.length) return {result: {...base, id, ok: false, cause: 'request', error: problems.join('; '), results: [], seconds: 0}, log: {problems}};
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-relay-'));
  try {
    const h = path.join(tmp, 'h'), out = path.join(tmp, 'out');
    fs.mkdirSync(h); fs.mkdirSync(out);
    fs.copyFileSync(path.join(HERE, 'measure-relay-page.mjs'), path.join(h, 'measure-relay-page.mjs'));
    fs.writeFileSync(path.join(h, 'request.json'), JSON.stringify({expression: req.expression, arg: req.arg ?? null, viewports: req.viewports}));
    const r = run({h, work, out, page: rel});
    // the result is read through a descriptor (no link; re-review L2), at most resultBytes
    let body = null, tooBig = false;
    try {
      const fd = fs.openSync(path.join(out, 'result.json'), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      try {
        const st = fs.fstatSync(fd);
        if (!st.isFile()) throw new Error('not a file');
        if (st.size > LIMITS.resultBytes) tooBig = true;
        else { const buf = Buffer.alloc(st.size); let n = 0, k; while (n < buf.length && (k = fs.readSync(fd, buf, n, buf.length - n, null)) > 0) n += k; body = JSON.parse(buf.subarray(0, n).toString('utf8')); }
      } finally { fs.closeSync(fd); }
    } catch {}
    const ok = r.status === 0 && !!body;
    // the container's time limit: the page or the expression did not let the measurement finish (the page script has
    // its own limits per viewport and in all, under the container's), the trial's doing, not the relay's (re-review M-A)
    const timedOut = r.status === null && (r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM');
    const cause = tooBig || timedOut ? 'request' : 'relay';
    const error = ok ? null : tooBig ? `the measurement result is larger than ${LIMITS.resultBytes} bytes`
      : timedOut ? `the measurement did not finish within ${LIMITS.containerMs / 1000} s (the page or the expression)` : `the measurement container failed (exit ${r.status})`;
    return {result: {...base, id, ok, ...(ok ? {} : {cause, error}), browser: body?.browser ?? null, results: body?.results ?? [], seconds: (now() - t0) / 1000},
      log: {page: rel, exit: r.status}};
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}

export const dockerRunWith = (image) => function dockerRun({h, work, out, page}) {
  const name = `asc-relay-${crypto.randomBytes(6).toString('hex')}`;
  const r = spawnSync('docker', ['run', '--rm', '--name', name, '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=256m', '--shm-size', '1g',
    '--memory', '2g', '--cpus', '2', '--pids-limit', '256', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser',
    '--label', 'asc.measure-relay=1', '-v', `${h}:/h:ro`, '-v', `${work}:/in:ro`, '-v', `${out}:/out`, '-e', 'HOME=/tmp', image,
    'node', '/h/measure-relay-page.mjs', '/h/request.json', `/in/${page}`, '/out/result.json'], {stdio: ['ignore', 'ignore', 'ignore'], timeout: LIMITS.containerMs});
  // a docker client killed at the time limit leaves the container running: stop it
  if (r.status === null) spawnSync('docker', ['kill', name], {stdio: 'ignore', timeout: 30000});
  return r;
};

/** Writes the result next to the request: a new temp file (random name, O_EXCL|O_NOFOLLOW) renamed to <id>.res.json,
 * with the directory chain checked before and after. Throws when the chain is not real directories. */
export function answer(p, result) {
  const chain = () => { const c = chainProblem(p.root, relayParts(p.trial, p.uid)); if (c) throw new Error(`unsafe request directory: ${c}`); };
  if (!ID.test(result.id)) throw new Error('unsafe result id');
  chain();
  const tmp = path.join(p.dir, `.${result.id}.${crypto.randomBytes(8).toString('hex')}.tmp`), res = path.join(p.dir, `${result.id}.res.json`);
  const fd = fs.openSync(tmp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o644);
  let ino;
  try { ino = fs.fstatSync(fd).ino; fs.writeSync(fd, JSON.stringify(result)); } finally { fs.closeSync(fd); }
  chain();
  if (fs.lstatSync(tmp).ino !== ino) throw new Error('the result temp file changed');
  fs.renameSync(tmp, res);
}

/** One pass over the waiting requests; returns the log lines it appended. opts: {run, uid, now, trials: RegExp, served: Set}. */
export function processOnce(runsRoot, logFile, opts = {}) {
  const lines = [], served = opts.served ?? new Set(), now = opts.now ?? Date.now, trials = opts.trials ?? /^$/;
  const counts = new Map();
  for (const k of served) { const t = k.split('/')[0]; counts.set(t, (counts.get(t) ?? 0) + 1); }
  for (const p of pendingRequests(runsRoot, opts.uid)) {
    const key = `${p.trial}/${p.name}`;
    if (served.has(key)) continue;
    let answered = false; try { answered = fs.existsSync(path.join(p.dir, p.name.replace(/\.req\.json$/, '.res.json'))); } catch {}
    if (answered) { served.add(key); continue; }
    served.add(key);
    counts.set(p.trial, (counts.get(p.trial) ?? 0) + 1);
    const at = () => new Date(now()).toISOString();
    let line;
    if (!trials.test(p.trial)) line = {at: at(), trial: p.trial, request: p.name, refused: 'the trial is not of the relay condition (--trials); not answered'};
    else {
      let result, log;
      try {
        if (counts.get(p.trial) > LIMITS.requestsPerTrial) ({result, log} = {result: {schema: RESULT_SCHEMA, id: REQ.exec(p.name)[1], ok: false, cause: 'request', error: `more than ${LIMITS.requestsPerTrial} requests in the trial`, results: [], seconds: 0}, log: {}});
        else { if (opts.onServe) opts.onServe(p); ({result, log} = serve(p, opts)); }
      } catch (e) {
        result = {schema: RESULT_SCHEMA, id: REQ.exec(p.name)[1], ok: false, cause: 'relay', error: `the relay failed: ${String(e.message).slice(0, 300)}`, results: [], seconds: 0}; log = {};
      }
      let answerError = null;
      try { answer(p, result); } catch (e) { answerError = String(e.message).slice(0, 300); }
      line = {at: at(), trial: p.trial, id: result.id, ok: result.ok, cause: result.cause ?? null, error: result.error ?? null, seconds: result.seconds, viewports: result.results.length, ...log, ...(answerError ? {answerError} : {})};
    }
    fs.appendFileSync(logFile, JSON.stringify(line) + '\n');
    lines.push(line);
  }
  return lines;
}

export function watchProblems(runsRoot, logFile, image, imageId, trials) {
  const p = [];
  if (!runsRoot || !path.isAbsolute(runsRoot)) p.push('--runs-root must be an absolute path');
  if (!logFile || !path.isAbsolute(logFile)) p.push('--log must be an absolute path');
  else if (runsRoot && inside(path.resolve(logFile), path.resolve(runsRoot))) p.push('--log must lie outside the runs root (a trial could read it)');
  if (!trials) p.push('--trials <regex of the trial names to answer> is required');
  else { try { new RegExp(trials); } catch { p.push('--trials is not a regular expression'); } }
  if (!image || !/^sha256:[0-9a-f]{64}$/.test(imageId ?? '')) { p.push('--image and --image-id sha256:<64 hex> are required'); return p; }
  const id = spawnSync('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout?.trim();
  if (id !== imageId) p.push(`${image} is ${id || 'missing'}, expected ${imageId}`);
  return p;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  if (process.argv[2] !== 'watch') { console.error('usage: node measure-relay.mjs watch --runs-root <dir> --log <jsonl> --image <tag> --image-id <sha256:...> --trials <regex> [--once] [--poll-ms N]'); process.exit(2); }
  const runsRoot = arg('--runs-root'), logFile = arg('--log'), poll = Number(arg('--poll-ms') ?? 500), image = arg('--image'), imageId = arg('--image-id'), trialsArg = arg('--trials');
  const problems = watchProblems(runsRoot, logFile, image, imageId, trialsArg);
  if (problems.length) { console.error(`refused: ${problems.join('; ')}`); process.exit(2); }
  const log = (o) => fs.appendFileSync(logFile, JSON.stringify({at: new Date().toISOString(), ...o}) + '\n');
  log({start: true, runsRoot, image, imageId, trials: trialsArg, relaySha256: sha(fs.readFileSync(fileURLToPath(import.meta.url))), pageSha256: sha(fs.readFileSync(path.join(HERE, 'measure-relay-page.mjs')))});
  const opts = {run: dockerRunWith(image), trials: new RegExp(trialsArg), served: new Set(), onServe: (p) => log({serving: true, trial: p.trial, request: p.name})};
  const pass = () => { try { processOnce(runsRoot, logFile, opts); } catch (e) { log({passError: String(e.message).slice(0, 300)}); } };
  if (process.argv.includes('--once')) { pass(); process.exit(0); }
  let stop = false, beat = Date.now();
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { stop = true; });
  while (!stop) {
    pass();
    if (Date.now() - beat >= LIMITS.heartbeatMs) { log({alive: true}); beat = Date.now(); }
    await new Promise((r) => setTimeout(r, poll));
  }
  log({stop: true});
}
