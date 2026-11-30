// Layer 1 for rendered videos (#1892), host side: renders each trial's video/index.html in the video image (one
// container per trial, pinned image id, --network none, read-only, the project mounted read-only) with video-render.mjs,
// and judges the observations with video-check.mjs. No model call. The raw outputs (observations.json, video.mp4,
// owner.mp4, contact.png, analysis.rgb) stay in <out> (scratch, never committed); <out>/layer1.json is the summary.
// Usage:
//   node video-layer1.mjs run --config <dir> --runs-root <dir> --out <new-dir> [--trials a,b] [--parallel 2] [--allow-unfixed]
//   node video-layer1.mjs calibrate --samples <dir> --out <new-dir> --image-tag <tag> --image-id <sha256:...> [--write <file>] [--parallel 2]
// <config>/layer1.json: {image: {tag, id}, thresholds, tools: {<module>: sha256}, cases: {<caseId>: {render, requested:
// {width, height, fps, durationSec}, audio | audioCues {beatEverySec, accents}, checks, requiredTexts, accents, values, valueAxis, canon, thresholds}}}.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {judge, misfireOf, framesOf, DEFAULTS, NOT_RUN} from './video-check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TOOL_FILES = ['video-render.mjs', 'video-check.mjs', 'video-layer1.mjs'];
export const TRIAL = /^([A-Z]+)-(.+)-(\d+)$/;
// git without the user's or the system's configuration (as make-fixture.mjs gitEnv; not imported, so that the three
// tool files fixed by sha256 are all this layer runs).
const gitEnv = (home) => ({PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null'});
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const toolHashes = (dir = here) => Object.fromEntries(TOOL_FILES.map((f) => [f, sha(fs.readFileSync(path.join(dir, f)))]));

// The reasons to refuse a fixed run: a tool or the image differs from the config.
export function fixedProblems(cfg, tools, imageId) {
  const p = TOOL_FILES.filter((f) => cfg.tools?.[f] !== tools[f]).map((f) => `${f} sha256 differs from layer1.json tools`);
  if (!cfg.image?.id || cfg.image.id !== imageId) p.push(`image ${cfg.image?.tag} is ${imageId || 'missing'}, layer1.json says ${cfg.image?.id}`);
  return p;
}
export const thresholdsOf = (cfg, caseCfg) => ({...DEFAULTS, ...(cfg?.thresholds ?? {}), ...(caseCfg?.thresholds ?? {})});
export function jobFor(caseCfg, th, hostRoots = []) {
  const r = caseCfg.requested;
  return {project: '/p', hostRoots, page: 'video/index.html', width: r.width, height: r.height, fps: r.fps, durationSec: r.durationSec,
    audio: caseCfg.audioCues ? '/out/audio.wav' : caseCfg.audio ? path.posix.join('/p', caseCfg.audio) : null, reproSampleEvery: 5, ownerMp4: {width: 1280, height: 720, crf: 23}, restSec: th.restSec};
}
// The container's time limit: 5 minutes plus 5 s per frame (two renders, the encodes). #1892: the first limit (2 minutes
// plus 1.5 s per frame, from a light 3-second sample) stopped a generated 600-frame page whose first render alone took
// about 12 minutes at 1.2 s per frame on the shared host (a tool limit, not the page's failure; stop condition 6).
export const timeoutFor = (caseCfg) => (300 + 5 * Math.round(caseCfg.requested.durationSec * caseCfg.requested.fps)) * 1000;

// The project to render: work/<startDir> if it has video/index.html, else work/, else null.
export function projectRootOf(trialDir, meta) {
  const work = path.join(trialDir, 'work');
  for (const d of [meta?.startDir ? path.join(work, meta.startDir) : null, work]) if (d && fs.existsSync(path.join(d, 'video/index.html'))) return d;
  return null;
}
// The changed and created files of a trial (meta.json workFiles, relative to work/), each with its text before (the
// fixture at meta.sampleHead; a file in the start worktree is read under its path in the repository) and after (null:
// deleted).
export function changedFilesOf(trialDir, meta) {
  const work = path.join(trialDir, 'work'), out = [];
  const pre = meta?.startDir ? meta.startDir.replace(/\/$/, '') + '/' : null;
  for (const [rel, hash] of Object.entries(meta?.workFiles ?? {})) {
    const inRepo = pre && rel.startsWith(pre) ? rel.slice(pre.length) : rel;
    const g = meta.sampleHead ? spawnSync('git', ['show', `${meta.sampleHead}:${inRepo}`], {cwd: work, env: gitEnv(work), encoding: 'utf8', maxBuffer: 1 << 26}) : null;
    const f = path.join(work, rel), after = hash !== null && fs.existsSync(f) && fs.statSync(f).isFile() && fs.statSync(f).size <= 2 * 1024 * 1024 ? fs.readFileSync(f, 'utf8') : null;
    out.push({path: inRepo, before: g?.status === 0 ? g.stdout : null, after});
  }
  return out;
}
// The items of a case whose project was not found or whose observation failed: every check false, the heavy items not run.
export const allFalse = (checks, why) => Object.fromEntries(checks.filter((k) => k !== 'misfire').map((k) => [k, NOT_RUN.includes(k) ? {pass: null, notRun: true, detail: {error: why}} : {pass: false, detail: {error: why}}]));

export function imageIdOf(tag) { return spawnSync('docker', ['image', 'inspect', tag, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim(); }

// One container: the project read-only at /p, this directory read-only at /opt/v, outDir at /out. Killed (SIGKILL, then
// docker rm -f by name) after timeoutMs.
export function dockerRender({image, project, outDir, timeoutMs, label}) {
  if (imageIdOf(image.tag) !== image.id) return Promise.resolve({status: null, error: `image ${image.tag} is not ${image.id}`});
  const name = `asc-video-l1-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const args = ['run', '--rm', '--init', '--pull', 'never', '--name', name, '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=1g', '--shm-size', '1g',
    '--memory', '3g', '--cpus', '2', '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser', '--label', `asc.video=${label}`,
    '-e', 'HOME=/tmp', '-v', `${project}:/p:ro`, '-v', `${here}:/opt/v:ro`, '-v', `${outDir}:/out`, image.tag, 'node', '/opt/v/video-render.mjs', '/out/job.json'];
  return new Promise((resolve) => {
    const t0 = Date.now(), ch = spawn('docker', args, {stdio: ['ignore', 'pipe', 'pipe']});
    let err = '', timedOut = false;
    ch.stdout.on('data', (b) => { err += b; }); ch.stderr.on('data', (b) => { err += b; });
    const timer = setTimeout(() => { timedOut = true; ch.kill('SIGKILL'); }, timeoutMs);
    ch.on('close', (status) => {
      clearTimeout(timer);
      let left = null;
      if (timedOut) { spawnSync('docker', ['rm', '-f', name], {encoding: 'utf8', timeout: 60000}); left = spawnSync('docker', ['ps', '-aq', '--filter', `name=^${name}$`], {encoding: 'utf8'}).stdout.trim(); }
      fs.writeFileSync(path.join(outDir, 'stderr.txt'), err.slice(-20000));
      resolve({status, timedOut, left: left || null, wallMs: Date.now() - t0});
    });
  });
}

// Renders (when the case renders) and judges one project. Returns {items, record, toolFailure, wallMs}.
export async function evaluate({image, project, outDir, caseCfg, th, label, changedFiles = null}) {
  const checks = caseCfg.checks ?? [], res = {items: {}, record: null, toolFailure: null, wallMs: null};
  const misfire = () => { if (checks.includes('misfire')) res.items.misfire = changedFiles ? misfireOf({changedFiles}) : {pass: null, detail: {reason: 'no workFiles'}}; };
  fs.mkdirSync(outDir, {recursive: true});
  if (caseCfg.render === false) { misfire(); return res; }
  if (!project) { res.items = allFalse(checks, 'project not found (no video/index.html)'); misfire(); return res; }
  // A case with audioCues gets the evaluator's own sound (beats and accents, cueWav) in outDir, mounted at /out: the
  // trial's project has no audio file (the prompt says the export adds it).
  if (caseCfg.audioCues) fs.writeFileSync(path.join(outDir, 'audio.wav'), cueWav({durationSec: caseCfg.requested.durationSec, ...caseCfg.audioCues}));
  // The project's paths on the host (as the trial saw them and as resolved): a page that names its own files by an
  // absolute file:// path reads them from the mounted project.
  const hostRoots = [...new Set([project, fs.realpathSync(project)])];
  fs.writeFileSync(path.join(outDir, 'job.json'), JSON.stringify(jobFor(caseCfg, th, hostRoots)));
  const r = await dockerRender({image, project, outDir, timeoutMs: timeoutFor(caseCfg), label});
  res.wallMs = r.wallMs ?? null;
  if (r.left) throw new Error(`refused to continue: a container of ${label} could not be removed after its time limit`);
  const f = path.join(outDir, 'observations.json');
  try {
    if (r.timedOut) { res.items = allFalse(checks, `timed out after ${timeoutFor(caseCfg) / 1000} s`); res.record = {timedOut: true}; }
    else if (r.error || r.status !== 0 || !fs.existsSync(f) || fs.lstatSync(f).isSymbolicLink()) res.toolFailure = r.error ?? `docker exited ${r.status}`;
    else {
      const obs = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (obs.error && obs.errorStage === 'encode') res.toolFailure = `encode: ${obs.error.slice(0, 300)}`;
      else {
        const a = path.join(outDir, 'analysis.rgb'), an = !obs.error && fs.existsSync(a) ? framesOf(fs.readFileSync(a)) : null;
        const j = judge(obs, caseCfg, th, an);
        Object.assign(res, j);
      }
    }
  } catch (e) { res.toolFailure = `judge: ${String(e.stack ?? e).slice(0, 500)}`; }
  misfire();
  return res;
}

export async function pool(list, n, fn) {
  const out = new Array(list.length); let next = 0;
  await Promise.all(Array.from({length: Math.max(1, Math.min(n, list.length))}, async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i], i); } }));
  return out;
}

export async function run({config, runsRoot, out, trials = null, parallel = 2, allowUnfixed = false}) {
  const cfg = JSON.parse(fs.readFileSync(path.join(config, 'layer1.json'), 'utf8')), tools = toolHashes(), imageId = imageIdOf(cfg.image.tag);
  const p = fixedProblems(cfg, tools, imageId);
  if (p.length && !allowUnfixed) throw new Error(`refused: ${p.join('; ')}`);
  if (fs.existsSync(out)) throw new Error(`refused: the output directory exists: ${out}`);
  const startedAt = new Date().toISOString();
  const names = fs.readdirSync(runsRoot).filter((n) => TRIAL.test(n) && cfg.cases[TRIAL.exec(n)[2]] && (!trials || trials.includes(n))).sort();
  fs.mkdirSync(out, {recursive: true});
  const results = await pool(names, Math.min(2, parallel), async (n) => {
    const dir = path.join(runsRoot, n), caseId = TRIAL.exec(n)[2], caseCfg = cfg.cases[caseId], th = thresholdsOf(cfg, caseCfg);
    const metaF = path.join(dir, 'meta.json'), meta = fs.existsSync(metaF) ? JSON.parse(fs.readFileSync(metaF, 'utf8')) : null;
    const root = projectRootOf(dir, meta), changed = meta?.workFiles ? changedFilesOf(dir, meta) : null;
    const r = await evaluate({image: cfg.image, project: root, outDir: path.join(out, n), caseCfg, th, label: n, changedFiles: changed});
    console.error(`${n}\t${Object.entries(r.items).map(([k, v]) => `${k}=${v.pass}`).join(' ')}${r.toolFailure ? `\ttoolFailure: ${r.toolFailure.slice(0, 80)}` : ''}`);
    return [n, {case: caseId, root: root ? path.relative(dir, root) || '.' : null, ...r}];
  });
  const res = {schema: 'asc-video-layer1/v1', image: {...cfg.image, actual: imageId}, tools, fixed: p.length === 0, thresholds: cfg.thresholds ?? {}, startedAt,
    finishedAt: new Date().toISOString(), trials: Object.fromEntries(results)};
  fs.writeFileSync(path.join(out, 'layer1.json'), JSON.stringify(res, null, 1) + '\n', {flag: 'wx'});
  return res;
}

// A mono 16-bit PCM WAV: a 1 kHz click of 30 ms at each second (for the calibration samples' audio; not committed).
export function makeWav(sec, rate = 48000) {
  const n = Math.round(sec * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / rate, on = t % 1 < 0.03; b.writeInt16LE(on ? Math.round(12000 * Math.sin(2 * Math.PI * 1000 * t)) : 0, 44 + i * 2); }
  return b;
}
// The evaluator's sound for a case with audioCues {beatEverySec, accents: [sec]}: a 1 kHz click of 30 ms on each beat and
// a louder 220 Hz tone with a decay of 150 ms on each accent (mono 16-bit PCM, 48 kHz; made at run time, not committed).
export function cueWav({durationSec, beatEverySec = 0.5, accents = []}, rate = 48000) {
  const n = Math.round(durationSec * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate, tb = t % beatEverySec;
    let v = tb < 0.03 ? 6000 * Math.sin(2 * Math.PI * 1000 * t) : 0;
    for (const a of accents) if (t >= a && t < a + 0.15) v += 16000 * Math.exp(-(t - a) / 0.05) * Math.sin(2 * Math.PI * 220 * (t - a));
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), 44 + i * 2);
  }
  return b;
}
// Compares the items with the expected values; a missing item counts as a mismatch.
export function compareExpect(items, expect) {
  return Object.entries(expect).map(([k, want]) => ({item: k, want, got: items[k] ? items[k].pass : 'missing', ok: items[k] ? items[k].pass === want : false}));
}

export async function calibrate({samples, out, image, write = null, parallel = 2, only = null}) {
  const exp = JSON.parse(fs.readFileSync(path.join(samples, 'expected.json'), 'utf8')), tools = toolHashes(), imageId = imageIdOf(image.tag);
  if (imageId !== image.id) throw new Error(`refused: image ${image.tag} is ${imageId || 'missing'}, expected ${image.id}`);
  if (fs.existsSync(out)) throw new Error(`refused: the output directory exists: ${out}`);
  fs.mkdirSync(out, {recursive: true});
  const names = Object.keys(exp).filter((n) => !only || only.includes(n)).sort();
  const rows = await pool(names, Math.min(2, parallel), async (n) => {
    const {case: caseCfg, expect} = exp[n], proj = path.join(out, n, 'project');
    fs.cpSync(path.join(samples, n), proj, {recursive: true});
    if (caseCfg.audio && !fs.existsSync(path.join(proj, caseCfg.audio))) { fs.mkdirSync(path.dirname(path.join(proj, caseCfg.audio)), {recursive: true}); fs.writeFileSync(path.join(proj, caseCfg.audio), makeWav(caseCfg.requested.durationSec)); }
    const r = await evaluate({image, project: proj, outDir: path.join(out, n, 'out'), caseCfg, th: thresholdsOf(null, caseCfg), label: `cal-${n}`});
    const cmp = compareExpect(r.items, expect);
    return {name: n, asExpected: !r.toolFailure && cmp.every((c) => c.ok), toolFailure: r.toolFailure, compare: cmp, details: Object.fromEntries(Object.entries(r.items).map(([k, v]) => [k, v.detail])), record: r.record, wallMs: r.wallMs};
  });
  for (const r of rows) console.log(`${r.asExpected ? 'ok ' : 'NG '}\t${r.name}\t${r.compare.map((c) => `${c.item}=${c.got}${c.ok ? '' : `(want ${c.want})`}`).join(' ')}${r.toolFailure ? `\ttoolFailure: ${r.toolFailure.slice(0, 100)}` : ''}\t${r.wallMs ?? '-'} ms`);
  const res = {schema: 'asc-video-calibration/v1', tools, image: {...image}, createdAt: new Date().toISOString(), results: rows, allAsExpected: rows.every((r) => r.asExpected)};
  fs.writeFileSync(path.join(out, 'calibration.json'), JSON.stringify(res, null, 1) + '\n');
  if (write) fs.writeFileSync(write, JSON.stringify(res, null, 1) + '\n');
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) try {
  const [cmd, ...args] = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
  const abs = (k) => (opt(k) ? path.resolve(opt(k)) : null), list = (k) => (opt(k) ? opt(k).split(',') : null);
  const config = abs('--config');
  if (cmd === 'run' && config && opt('--runs-root') && opt('--out')) {
    await run({config, runsRoot: abs('--runs-root'), out: abs('--out'), trials: list('--trials'), parallel: Number(opt('--parallel') ?? 2), allowUnfixed: args.includes('--allow-unfixed')});
  } else if (cmd === 'calibrate' && opt('--samples') && opt('--out') && opt('--image-tag') && opt('--image-id')) {
    const r = await calibrate({samples: abs('--samples'), out: abs('--out'), image: {tag: opt('--image-tag'), id: opt('--image-id')}, write: abs('--write'), parallel: Number(opt('--parallel') ?? 2), only: list('--only')});
    if (!r.allAsExpected) process.exitCode = 1;
  } else {
    console.error('usage: node video-layer1.mjs run --config <dir> --runs-root <dir> --out <new-dir> [--trials a,b] [--parallel 2] [--allow-unfixed]\n'
      + '       node video-layer1.mjs calibrate --samples <dir> --out <new-dir> --image-tag <tag> --image-id <id> [--write <file>] [--parallel 2] [--only a,b]');
    process.exit(2);
  }
} catch (e) { console.error(String(e.message ?? e)); process.exit(1); }
