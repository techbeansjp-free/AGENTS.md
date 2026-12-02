// Shared harness (#1964 Phase 3, owner decision 2026-12-03 「A案：測定を外で中継」): a measurement relay for a condition in
// which the agent may measure its page while it works (V). A trial's confined sandbox (level X) cannot start a browser
// (Chrome stops at its process-singleton socket; README.md of 1964-evaluator-phase3), and the sandbox is not widened.
// Instead a tool inside the trial writes a request file into a directory of its sandbox TMPDIR (the level's sandbox.env
// gives the path, e.g. ASC_MEASURE_RELAY=<sandbox-tmp>/asc-relay); this relay, outside the sandbox, picks it up, copies
// the page's directory (inside the trial's work/ only) and renders it in the evaluation image the config names (#1964: asc-1807-tools:1, pinned by
// id; --network none, read-only, no capabilities, non-root), evaluates the request's function there and writes the
// result file next to the request. The trial's permissions are unchanged; the relay reads only the request directories
// and the requested page's directory, and writes only the result files there and its own log.
// Not a fixed module of fixation.mjs (like dry-run.mjs); a config that uses it pins its sha256 (e.g. in a fixedExtra file).
// No model call, no network.
// Usage:
//   node measure-relay.mjs watch --runs-root <dir> --log <jsonl outside the runs root> --image <tag> --image-id <sha256:...> [--once] [--poll-ms N]
// (the image and its id come from the config that uses the relay, e.g. its layer1.json; the relay refuses another id)
// Request (<id>.req.json, written by renaming a temp file): {schema: 'asc-measure-relay-request/v1', id, page: <absolute
// path of an .html file in the trial's work/>, expression: <source of a function>, arg, viewports: [{width, height, dpr}]}
// Result (<id>.res.json, written by renaming a temp file): {schema: 'asc-measure-relay-result/v1', id, ok, error?, browser,
// results: [{viewport, value | error, pageErrors}], seconds}. The request is renamed to <id>.req.done afterwards.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REQUEST_SCHEMA = 'asc-measure-relay-request/v1';
export const RESULT_SCHEMA = 'asc-measure-relay-result/v1';
export const RELAY_DIR = 'asc-relay';
export const LIMITS = {requestBytes: 256 * 1024, viewports: 8, files: 3000, bytes: 50 * 1024 * 1024, containerMs: 180000};
const SKIP = (n) => n === '.git' || n === 'node_modules';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const inside = (p, root) => p === root || p.startsWith(root + path.sep);

/** The request files waiting in <runs-root>/<trial>/tmp/claude-<uid>/asc-relay/ (sorted by trial and name). */
export function pendingRequests(runsRoot, uid = process.getuid()) {
  const out = [];
  if (!fs.existsSync(runsRoot)) return out;
  for (const t of fs.readdirSync(runsRoot).sort()) {
    const dir = path.join(runsRoot, t, 'tmp', `claude-${uid}`, RELAY_DIR);
    let names = [];
    try { if (!fs.lstatSync(dir).isDirectory()) continue; names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names.sort()) if (n.endsWith('.req.json')) out.push({trial: t, trialDir: path.join(runsRoot, t), dir, file: path.join(dir, n)});
  }
  return out;
}

/** Why a request cannot be served (empty when it can): its file, schema, id, page and viewports. */
export function requestProblems(p, trialDir) {
  const out = [];
  let st; try { st = fs.lstatSync(p.file); } catch { return ['the request file is gone']; }
  if (!st.isFile()) return ['the request is not a regular file'];
  if (st.size > LIMITS.requestBytes) return [`the request is larger than ${LIMITS.requestBytes} bytes`];
  let r; try { r = JSON.parse(fs.readFileSync(p.file, 'utf8')); } catch { return ['the request is not JSON']; }
  if (r?.schema !== REQUEST_SCHEMA) out.push(`schema is not ${REQUEST_SCHEMA}`);
  if (typeof r?.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r.id) || path.basename(p.file) !== `${r.id}.req.json`) out.push('id is not [A-Za-z0-9_-]{1,64} or differs from the file name');
  if (typeof r?.expression !== 'string' || !r.expression.trim()) out.push('expression is missing');
  if (!Array.isArray(r?.viewports) || !r.viewports.length || r.viewports.length > LIMITS.viewports
    || r.viewports.some((v) => ![v?.width, v?.height].every((n) => Number.isInteger(n) && n >= 100 && n <= 4000) || !(typeof v.dpr === 'number' && v.dpr >= 1 && v.dpr <= 4))) out.push('viewports must be 1-8 of {width, height: 100-4000, dpr: 1-4}');
  if (typeof r?.page !== 'string' || !path.isAbsolute(r.page) || !/\.html?$/i.test(r.page)) out.push('page is not an absolute path of an .html file');
  else {
    let real = null; try { real = fs.realpathSync(r.page); } catch { out.push('page does not exist'); }
    const work = fs.realpathSync(path.join(trialDir, 'work'));
    if (real && (!inside(real, work) || !fs.statSync(real).isFile())) out.push("page is not a file inside the trial's work/");
  }
  return out.length ? out : [];
}

/** Copies the page's directory tree (regular files only, without .git and node_modules) within the limits. */
export function stageDir(src, dst) {
  let files = 0, bytes = 0;
  const walk = (s, d) => {
    fs.mkdirSync(d, {recursive: true});
    for (const e of fs.readdirSync(s, {withFileTypes: true})) {
      if (SKIP(e.name)) continue;
      const a = path.join(s, e.name), b = path.join(d, e.name);
      if (e.isDirectory()) walk(a, b);
      else if (e.isFile()) {
        files += 1; bytes += fs.statSync(a).size;
        if (files > LIMITS.files || bytes > LIMITS.bytes) throw new Error(`the page directory is larger than ${LIMITS.files} files or ${LIMITS.bytes} bytes`);
        fs.copyFileSync(a, b);
      }
    }
  };
  walk(src, dst);
  return {files, bytes};
}

/** Runs one request in the evaluation image (the docker run is injectable for the tests). */
export function serve(p, {run, now = Date.now} = {}) {
  if (typeof run !== 'function') throw new Error('serve needs the container run (dockerRunWith(image))');
  const t0 = now(), base = {schema: RESULT_SCHEMA};
  const problems = requestProblems(p, p.trialDir);
  let req = null; try { req = JSON.parse(fs.readFileSync(p.file, 'utf8')); } catch {}
  const id = req?.id && /^[A-Za-z0-9_-]{1,64}$/.test(req.id) ? req.id : path.basename(p.file, '.req.json');
  if (problems.length) return {result: {...base, id, ok: false, error: problems.join('; '), results: [], seconds: 0}, log: {problems}};
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-relay-'));
  try {
    const real = fs.realpathSync(req.page), inDir = path.join(work, 'in'), h = path.join(work, 'h'), out = path.join(work, 'out');
    const staged = stageDir(path.dirname(real), inDir);
    fs.mkdirSync(h); fs.mkdirSync(out);
    fs.copyFileSync(path.join(HERE, 'measure-relay-page.mjs'), path.join(h, 'measure-relay-page.mjs'));
    fs.writeFileSync(path.join(h, 'request.json'), JSON.stringify({expression: req.expression, arg: req.arg ?? null, viewports: req.viewports}));
    const r = run({h, inDir, out, page: path.basename(real)});
    let body = null; try { body = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')); } catch {}
    const ok = r.status === 0 && !!body;
    return {result: {...base, id, ok, ...(ok ? {} : {error: `the measurement container failed (exit ${r.status})`}), browser: body?.browser ?? null, results: body?.results ?? [], seconds: (now() - t0) / 1000},
      log: {pageSha256: sha(fs.readFileSync(real)), staged, exit: r.status}};
  } catch (e) {
    return {result: {...base, id, ok: false, error: String(e.message).slice(0, 300), results: [], seconds: (now() - t0) / 1000}, log: {error: String(e.message).slice(0, 300)}};
  } finally {
    fs.rmSync(work, {recursive: true, force: true});
  }
}

export const dockerRunWith = (image) => function dockerRun({h, inDir, out, page}) {
  return spawnSync('docker', ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=256m', '--shm-size', '1g',
    '--memory', '2g', '--cpus', '2', '--pids-limit', '256', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser',
    '--label', 'asc.measure-relay=1', '-v', `${h}:/h:ro`, '-v', `${inDir}:/in:ro`, '-v', `${out}:/out`, '-e', 'HOME=/tmp', image,
    'node', '/h/measure-relay-page.mjs', '/h/request.json', `/in/${page}`, '/out/result.json'], {stdio: ['ignore', 'ignore', 'ignore'], timeout: LIMITS.containerMs});
};

/** Writes the result next to the request (temp file + rename) and marks the request done. */
export function answer(p, result) {
  const res = path.join(p.dir, `${result.id}.res.json`);
  if (path.dirname(res) !== p.dir) throw new Error('unsafe result path');
  fs.writeFileSync(`${res}.tmp`, JSON.stringify(result));
  fs.renameSync(`${res}.tmp`, res);
  try { fs.renameSync(p.file, p.file.replace(/\.req\.json$/, '.req.done')); } catch {}
}

/** One pass over the waiting requests; returns the log lines it appended. */
export function processOnce(runsRoot, logFile, opts = {}) {
  const lines = [];
  for (const p of pendingRequests(runsRoot, opts.uid)) {
    const {result, log} = serve(p, opts);
    answer(p, result);
    const line = {at: new Date((opts.now ?? Date.now)()).toISOString(), trial: p.trial, id: result.id, ok: result.ok, error: result.error ?? null, seconds: result.seconds, viewports: result.results.length, ...log};
    fs.appendFileSync(logFile, JSON.stringify(line) + '\n');
    lines.push(line);
  }
  return lines;
}

export function watchProblems(runsRoot, logFile, image, imageId) {
  const p = [];
  if (!runsRoot || !path.isAbsolute(runsRoot)) p.push('--runs-root must be an absolute path');
  if (!logFile || !path.isAbsolute(logFile)) p.push('--log must be an absolute path');
  else if (runsRoot && inside(path.resolve(logFile), path.resolve(runsRoot))) p.push('--log must lie outside the runs root (a trial could read it)');
  if (!image || !/^sha256:[0-9a-f]{64}$/.test(imageId ?? '')) { p.push('--image and --image-id sha256:<64 hex> are required'); return p; }
  const id = spawnSync('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout?.trim();
  if (id !== imageId) p.push(`${image} is ${id || 'missing'}, expected ${imageId}`);
  return p;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  if (process.argv[2] !== 'watch') { console.error('usage: node measure-relay.mjs watch --runs-root <dir> --log <jsonl> --image <tag> --image-id <sha256:...> [--once] [--poll-ms N]'); process.exit(2); }
  const runsRoot = arg('--runs-root'), logFile = arg('--log'), poll = Number(arg('--poll-ms') ?? 500), image = arg('--image'), imageId = arg('--image-id');
  const problems = watchProblems(runsRoot, logFile, image, imageId);
  if (problems.length) { console.error(`refused: ${problems.join('; ')}`); process.exit(2); }
  fs.appendFileSync(logFile, JSON.stringify({at: new Date().toISOString(), start: true, runsRoot, image, imageId, relaySha256: sha(fs.readFileSync(fileURLToPath(import.meta.url))), pageSha256: sha(fs.readFileSync(path.join(HERE, 'measure-relay-page.mjs')))}) + '\n');
  const run = dockerRunWith(image);
  if (process.argv.includes('--once')) { processOnce(runsRoot, logFile, {run}); process.exit(0); }
  let stop = false;
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { stop = true; });
  while (!stop) {
    processOnce(runsRoot, logFile, {run});
    await new Promise((r) => setTimeout(r, poll));
  }
}
