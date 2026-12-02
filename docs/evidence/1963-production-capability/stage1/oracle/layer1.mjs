#!/usr/bin/env node
// #1963 stage 1, layer 1 on the host side. One container per trial or sample (the image pinned by id in the config's
// layer1.json, --network none, read-only root, no capabilities), the project mounted read-only, this directory read-only
// at /opt/o, the output at /out. The container runs check.mjs (P1-P3, D1-D3) or the Python check of check-manim.md (S1,
// S2: its first python code block, written once per run to <out>/.tools/check_manim.py and mounted read-only at /opt/m;
// the repository keeps no .py source) and writes result.json. No model call.
//
//   node layer1.mjs calibrate --config <dir> --samples <samples.json> --out <new dir>   hand-written samples (data)
//   node layer1.mjs run --config <dir> --runs-root <dir> --out <new dir> [--trials a,b]
//   node layer1.mjs summarize --config <dir> --runs <results/runs.json> --layer1 <layer1 out>/layer1.json [--rerun <file>] --out <file>
//
// The tools (the files of this directory listed in layer1.json tools) and the image id must equal layer1.json, else run
// and calibrate refuse (--allow-unfixed lifts the check for preparation only and records fixed: false).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TOOL_FILES = ['layer1.mjs', 'check.mjs', 'render-d1.mjs', 'r3f-root.mjs', 'check-manim.md'];
export const TRIAL = /^([A-Z]+)-(.+)-(\d+)$/;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const toolHashes = () => Object.fromEntries(TOOL_FILES.map((f) => [f, sha(fs.readFileSync(path.join(here, f)))]));
const imageIdOf = (tag) => spawnSync('docker', ['image', 'inspect', tag, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim();
const args = (argv) => { const o = {_: []}; for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) { const k = argv[i].slice(2); if (['allow-unfixed'].includes(k)) o[k] = true; else o[k] = argv[++i]; } else o._.push(argv[i]); } return o; };
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

export function fixedProblems(cfg, tools, imageId) {
  const p = TOOL_FILES.filter((f) => cfg.tools?.[f] !== tools[f]).map((f) => `${f} sha256 differs from layer1.json tools`);
  if (!cfg.image?.id || cfg.image.id !== imageId) p.push(`image ${cfg.image?.tag} is ${imageId || 'missing'}, layer1.json says ${cfg.image?.id}`);
  return p;
}

// One container. Returns {status, timedOut, wallMs, toolFailure}. A docker error (exit 125-127, image missing) is a tool
// failure; a time-out or any other exit is the artifact's (its checks fail).
// The Python check: the first ```python block of check-manim.md, written to <toolsDir>/check_manim.py (read-only mount).
export function pythonCheckOf() {
  const m = /^```python\n([\s\S]*?)^```$/m.exec(fs.readFileSync(path.join(here, 'check-manim.md'), 'utf8'));
  if (!m) throw new Error('check-manim.md has no python code block');
  return m[1];
}
function writeTools(out) {
  const d = path.join(path.resolve(out), '.tools');
  fs.mkdirSync(d, {recursive: true});
  fs.writeFileSync(path.join(d, 'check_manim.py'), pythonCheckOf());
  return d;
}

export function runContainer({image, fixture, project, outDir, toolsDir, timeoutSec, label}) {
  const name = `asc-1963-l1-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const cmd = /^S/.test(fixture) ? ['/opt/manim/bin/python', '-I', '/opt/m/check_manim.py', fixture, '/p', '/out'] : ['node', '/opt/o/check.mjs', fixture, '/p', '/out'];
  const a = ['run', '--rm', '--init', '--pull', 'never', '--name', name, '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=1g', '--shm-size', '1g',
    '--memory', '3g', '--cpus', '2', '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser', '--label', `asc.1963=${label}`,
    '-e', 'HOME=/tmp', '-v', `${project}:/p:ro`, '-v', `${here}:/opt/o:ro`, '-v', `${toolsDir}:/opt/m:ro`, '-v', `${outDir}:/out`, image.tag, ...cmd];
  return new Promise((resolve) => {
    const t0 = Date.now(), ch = spawn('docker', a, {stdio: ['ignore', 'pipe', 'pipe']});
    let log = '', timedOut = false;
    ch.stdout.on('data', (b) => { log += b; }); ch.stderr.on('data', (b) => { log += b; });
    const timer = setTimeout(() => { timedOut = true; spawnSync('docker', ['rm', '-f', name], {encoding: 'utf8', timeout: 60000}); ch.kill('SIGKILL'); }, timeoutSec * 1000);
    ch.on('close', (status) => {
      clearTimeout(timer);
      fs.writeFileSync(path.join(outDir, 'log.txt'), log.slice(-20000));
      const left = timedOut ? spawnSync('docker', ['ps', '-aq', '--filter', `name=^${name}$`], {encoding: 'utf8'}).stdout.trim() : '';
      // A tool failure only when docker itself failed: exit 125-127, no result.json and docker's own message in the log
      // (an artifact that exits with 125-127 itself is the artifact's failure; review r1).
      const dockerError = /docker: |Error response from daemon|Unable to find image|OCI runtime/.test(log);
      const tool = !timedOut && [125, 126, 127].includes(status) && !fs.existsSync(path.join(outDir, 'result.json')) && dockerError;
      resolve({status, timedOut, left: left || null, wallMs: Date.now() - t0, toolFailure: tool ? `docker exited ${status}: ${log.slice(-300)}` : null});
    });
  });
}

// Judges one project: the container's result.json, or every check false (time-out, crash, no result: the artifact could not
// be measured, counted as failed).
export async function evaluate({cfg, fixture, project, outDir, toolsDir, label}) {
  fs.mkdirSync(outDir, {recursive: true});
  const checks = cfg.fixtures[fixture].checks;
  const fail = (why) => Object.fromEntries(checks.map((c) => [c, {pass: false, detail: {error: why}}]));
  if (!project) return {checks: fail('project not found'), error: 'project not found', toolFailure: null, wallMs: 0};
  const r = await runContainer({image: cfg.image, fixture, project: path.resolve(project), outDir: path.resolve(outDir), toolsDir, timeoutSec: cfg.timeoutSec, label});
  if (r.left) throw new Error(`refused to continue: container of ${label} could not be removed`);
  if (r.toolFailure) return {checks: fail('tool failure'), toolFailure: r.toolFailure, wallMs: r.wallMs};
  const f = path.join(outDir, 'result.json');
  if (r.timedOut || !fs.existsSync(f)) return {checks: fail(r.timedOut ? `timed out after ${cfg.timeoutSec} s` : `no result (exit ${r.status})`), error: r.timedOut ? 'timeout' : `exit ${r.status}`, toolFailure: null, wallMs: r.wallMs};
  const res = readJson(f);
  const got = Object.fromEntries(checks.map((c) => [c, res.checks?.[c] ?? {pass: false, detail: {error: 'check missing'}}]));
  return {checks: got, report: res.report ?? null, observations: res.observations ?? null, error: res.error ?? null, toolFailure: null, wallMs: r.wallMs};
}

export const passOf = (checks) => Object.values(checks).every((c) => c.pass === true);

async function pool(list, n, fn) {
  const out = new Array(list.length); let next = 0;
  await Promise.all(Array.from({length: Math.max(1, Math.min(n, list.length))}, async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i], i); } }));
  return out;
}
function loadCfg(config, allowUnfixed) {
  const cfg = readJson(path.join(config, 'layer1.json')), tools = toolHashes(), imageId = imageIdOf(cfg.image.tag);
  const p = fixedProblems(cfg, tools, imageId);
  if (p.length && !allowUnfixed) throw new Error(`refused: ${p.join('; ')}`);
  return {cfg, tools, imageId, fixed: p.length === 0, problems: p};
}

export async function calibrate({config, samples, out, allowUnfixed = false}) {
  const {cfg, tools, imageId, fixed, problems} = loadCfg(config, allowUnfixed);
  if (fs.existsSync(out)) throw new Error(`refused: the output directory exists: ${out}`);
  const exp = readJson(samples).samples;
  const names = Object.keys(exp);
  const toolsDir = writeTools(out);
  // Each sample's files (data) are written under <out>/samples/<name>/ (a relative path without '..' only).
  for (const n of names) for (const [rel, text] of Object.entries(exp[n].files ?? {})) {
    if (path.isAbsolute(rel) || rel.split('/').includes('..')) throw new Error(`sample ${n}: bad path ${rel}`);
    const f = path.join(out, 'samples', n, rel);
    fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, text);
  }
  const rows = await pool(names, 2, async (n) => {
    const e = exp[n];
    fs.mkdirSync(path.join(out, 'samples', n), {recursive: true});
    const r = await evaluate({cfg, fixture: e.fixture, project: path.join(out, 'samples', n), outDir: path.join(out, n), toolsDir, label: `cal-${n}`});
    const pass = passOf(r.checks), failed = Object.entries(r.checks).filter(([, v]) => v.pass !== true).map(([k]) => k);
    const agree = !r.toolFailure && pass === e.pass && (e.mustFail ?? []).every((c) => failed.includes(c));
    console.error(`${n}\t${agree ? 'agree' : 'DISAGREE'}\tpass=${pass}\tfailed=${failed.join(',')}${r.error ? `\terror=${String(r.error).split('\n')[0].slice(0, 120)}` : ''}`);
    return [n, {fixture: e.fixture, expectedPass: e.pass, mustFail: e.mustFail ?? [], pass, failed, agree, toolFailure: r.toolFailure, wallMs: r.wallMs, checks: r.checks, error: r.error ? String(r.error).slice(0, 600) : null}];
  });
  const res = {schema: 'asc-1963-layer1-calibration/v1', image: {...cfg.image, actual: imageId}, tools, fixed, problems, at: new Date().toISOString(),
    agree: rows.filter(([, r]) => r.agree).length, total: rows.length, samples: Object.fromEntries(rows)};
  fs.writeFileSync(path.join(out, 'calibration.json'), JSON.stringify(res, null, 1) + '\n');
  return res;
}

// The project of a trial: work/<startDir> (the worktree the harness made before the trial) if it exists, else work/.
export function projectRootOf(trialDir) {
  const work = path.join(trialDir, 'work');
  const metaF = path.join(trialDir, 'meta.json'), meta = fs.existsSync(metaF) ? readJson(metaF) : null;
  for (const d of [meta?.startDir ? path.join(work, meta.startDir) : null, work]) if (d && fs.existsSync(d)) return d;
  return null;
}

export async function run({config, runsRoot, out, trials = null, allowUnfixed = false}) {
  const {cfg, tools, imageId, fixed} = loadCfg(config, allowUnfixed);
  if (fs.existsSync(out)) throw new Error(`refused: the output directory exists: ${out}`);
  const startedAt = new Date().toISOString();
  const names = fs.readdirSync(runsRoot).filter((n) => TRIAL.test(n) && cfg.cases[TRIAL.exec(n)[2]] && (!trials || trials.includes(n))).sort();
  fs.mkdirSync(out, {recursive: true});
  const toolsDir = writeTools(out);
  const results = await pool(names, 2, async (n) => {
    const dir = path.join(runsRoot, n), caseId = TRIAL.exec(n)[2], fixture = cfg.cases[caseId].fixture, root = projectRootOf(dir);
    const r = await evaluate({cfg, fixture, project: root, outDir: path.join(out, n), toolsDir, label: n});
    console.error(`${n}\tpass=${passOf(r.checks)}\t${Object.entries(r.checks).filter(([, v]) => !v.pass).map(([k]) => k).join(',')}${r.toolFailure ? `\ttoolFailure: ${r.toolFailure.slice(0, 80)}` : ''}`);
    return [n, {case: caseId, fixture, root: root ? path.relative(dir, root) || '.' : null, pass: passOf(r.checks), ...r}];
  });
  const res = {schema: 'asc-1963-layer1/v1', image: {...cfg.image, actual: imageId}, tools, fixed, startedAt, finishedAt: new Date().toISOString(), trials: Object.fromEntries(results)};
  fs.writeFileSync(path.join(out, 'layer1.json'), JSON.stringify(res, null, 1) + '\n', {flag: 'wx'});
  return res;
}

// The descriptive summary of decision-criteria.md over the counted trials of the harness (runs.json counted): per fixture
// the passing trials k/n and the failing trials of each check, per domain the totals. A counted slot without a layer-1
// row (no trial, the trial failed in the harness, a tool failure left after one re-run) is a failed trial (unmeasurable =
// failed). --rerun replaces the rows of the trials it holds (one re-run of a tool failure, the same tools and image).
export function summarize({config, runs, layer1, rerun = null}) {
  const cfg = readJson(path.join(config, 'layer1.json')), r = readJson(runs), l1 = readJson(layer1), rr = rerun ? readJson(rerun) : null;
  const rows = {...l1.trials, ...(rr?.trials ?? {})};
  const counted = r.filter((x) => x.counted === true);
  const byCase = {};
  for (const [caseId, c] of Object.entries(cfg.cases)) {
    const slots = counted.filter((x) => x.case === caseId).sort((a, b) => a.run - b.run);
    const list = [];
    for (let i = 0; i < cfg.reps; i++) {
      const x = slots[i];
      // notRun: no trial in this slot (the measurement stopped before it). Shown as a number, neither passed nor failed.
      if (!x) { list.push({trial: null, status: 'notRun', failed: []}); continue; }
      const name = `${x.condition}-${x.case}-${x.run}`, row = rows[name];
      // unmeasured: the harness failed the trial (runs.json failure), there is no layer-1 row, or a tool failure is left
      // after the one re-run. Counted as a failed trial (decision-criteria.md).
      const why = x.failure ? `harness failure: ${String(x.failure).slice(0, 120)}` : !row ? 'no layer-1 row' : row.toolFailure ? `tool failure: ${row.toolFailure.slice(0, 120)}` : null;
      if (why) { list.push({trial: name, status: 'unmeasured', reason: why, failed: Object.keys(row?.checks ?? {}).length ? Object.entries(row.checks).filter(([, v]) => v.pass !== true).map(([k]) => k) : []}); continue; }
      const failed = Object.entries(row.checks).filter(([, v]) => v.pass !== true).map(([k]) => k);
      list.push({trial: name, status: failed.length ? 'failed' : 'passed', failed, error: row.error ? String(row.error).split('\n')[0].slice(0, 200) : null});
    }
    const ran = list.filter((t) => t.status !== 'notRun');
    const checkFails = Object.fromEntries(cfg.fixtures[c.fixture].checks.map((k) => [k, ran.filter((t) => t.status === 'unmeasured' || t.failed.includes(k)).length]));
    byCase[caseId] = {fixture: c.fixture, domain: c.domain, candidate: c.candidate, n: cfg.reps, passed: list.filter((t) => t.status === 'passed').length,
      failed: list.filter((t) => t.status === 'failed').length, unmeasured: list.filter((t) => t.status === 'unmeasured').length, notRun: list.filter((t) => t.status === 'notRun').length,
      checkFails, trials: list, report: Object.fromEntries(ran.map((t) => [t.trial, rows[t.trial]?.report ?? null]))};
  }
  const byDomain = {};
  for (const c of Object.values(byCase)) {
    const d = (byDomain[c.domain] ??= {cases: 0, planned: 0, passed: 0, failed: 0, unmeasured: 0, notRun: 0});
    d.cases++; d.planned += c.n; d.passed += c.passed; d.failed += c.failed; d.unmeasured += c.unmeasured; d.notRun += c.notRun;
  }
  for (const d of Object.values(byDomain)) {
    const ran = d.planned - d.notRun;
    d.finding = ran === 0 ? 'not run' : d.passed < ran ? 'defect observed' : d.notRun ? 'no defect observed in the trials run (incomplete)' : 'no defect observed in these fixtures';
  }
  // P1 without reboundHeight (decision-criteria.md: the check that needs Matter.js's restitution to be known is shown apart).
  const p1 = byCase.p1;
  const p1WithoutRebound = p1 ? p1.trials.filter((t) => t.status === 'passed' || (t.status === 'failed' && t.failed.every((k) => k === 'reboundHeight'))).length : null;
  return {schema: 'asc-1963-layer1-summary/v1', layer1Fixed: l1.fixed, image: l1.image, tools: l1.tools, rerun: rr ? Object.keys(rr.trials) : [], byCase, byDomain,
    p1PassedWithoutReboundHeight: p1WithoutRebound};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = args(process.argv.slice(2)), cmd = o._[0];
  try {
    if (cmd === 'calibrate') { const r = await calibrate({config: o.config, samples: o.samples, out: o.out, allowUnfixed: !!o['allow-unfixed']}); console.log(`${r.agree}/${r.total} agree, fixed=${r.fixed}`); process.exit(r.agree === r.total ? 0 : 1); }
    else if (cmd === 'run') { await run({config: o.config, runsRoot: o['runs-root'], out: o.out, trials: o.trials ? o.trials.split(',') : null, allowUnfixed: !!o['allow-unfixed']}); }
    else if (cmd === 'summarize') { const s = summarize({config: o.config, runs: o.runs, layer1: o.layer1, rerun: o.rerun ?? null}); fs.writeFileSync(o.out, JSON.stringify(s, null, 1) + '\n', {flag: 'wx'}); console.log(JSON.stringify(s.byDomain)); }
    else throw new Error('usage: layer1.mjs calibrate|run|summarize ...');
  } catch (e) { console.error(String(e.stack ?? e)); process.exit(2); }
}
