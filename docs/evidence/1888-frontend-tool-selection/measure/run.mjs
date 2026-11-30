// #1888 layer 1: measures one project (a trial's work/, or a starting point of config/conditions.json) for one case,
// under the #1880 measurement conditions: the image asc-1807-tools:1 (container.mjs IMAGE), the exact versions of the
// project's package-lock.json installed with npm ci and npm_config_ignore_scripts, the network cut (docker network
// disconnect, checked) before the checks, the build and the measurement. The #1880 measure/ directory is used as it is (not
// copied into the repository): docker cp puts it into the container with its own lockfile, and cases.mjs (this directory)
// beside it. Then: npm run typecheck / check (reported), the fixed build `npx next build --webpack` (the build of the
// starting points; a trial's own scripts.build is not used), next start, the #1880 measure.mjs in its basic mode
// (bundle, performance, theme, reduced motion, Japanese layout: reported only) and cases.mjs <case>. No model call.
//
// Usage:
//   node run.mjs <case> <out-json> --work <trial work/>            the project chosen by the rule of decision-criteria.md
//        (pickProject: the start worktree of meta.json startDir beside work/, when the trial has one)
//   node run.mjs <case> <out-json> --fixture <B|C|A> [--overlay <dir>]... [--add <pkg@exact>]...
//        the starting point as a trial gets it (shared-harness make-fixture.mjs writeSources on config/), with overlay
//        directories written over it (#1880 files.mjs materialize: plain files and source-files.json) and packages added
//        (npm install --save-exact while the network is still on; only for the checks of the procedures).
//   [--runs <n>] (performance runs of measure.mjs, default 5) [--skip-basic]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const EV = path.resolve(here, '../..');
const M1880 = path.join(EV, '1880-frontend-prototype/measure');
const {materialize} = await import(path.join(M1880, 'files.mjs'));
const {IMAGE} = await import(path.join(M1880, 'container.mjs'));
const APP = '/home/pwuser/app', MEASURE = '/home/pwuser/measure';
const ENV = ['NEXT_TELEMETRY_DISABLED=1', 'npm_config_ignore_scripts=true', 'npm_config_update_notifier=false', 'npm_config_audit=false', 'npm_config_fund=false', 'CI=1'];
const CASE_FIXTURE = {c1: 'B', c2: 'B', c3: 'C', c4: 'B', c5: 'A', c6: 'B'};
const SCOPE = /^(src\/|public\/|package\.json$)/;

const sh = (args, opts = {}) => { const t0 = Date.now(); const r = spawnSync(args[0], args.slice(1), {encoding: 'utf8', maxBuffer: 64 << 20, ...opts}); return {code: r.status, out: (r.stdout ?? '') + (r.stderr ?? ''), ms: Date.now() - t0}; };
const docker = (...a) => sh(['docker', ...a]);
const tail = (s, n = 20) => s.split('\n').slice(-n).join('\n');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// The starting point of a fixture, written exactly as the harness writes it for a trial (before ASC is installed).
export async function writeFixture(fixtureId, dir) {
  const {loadConditions} = await import(path.join(EV, 'shared-harness/config.mjs'));
  const {writeSources} = await import(path.join(EV, 'shared-harness/make-fixture.mjs'));
  return writeSources(dir, fixtureId, loadConditions(path.join(EV, '1888-frontend-tool-selection/config')));
}

// The files under src/, public/ and package.json of a project (relative path -> sha256), skipping node_modules and .next.
function scopeFiles(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, {withFileTypes: true})) {
      if (['node_modules', '.next', '.git'].includes(e.name)) continue;
      const p = path.join(d, e.name), rel = path.relative(dir, p).split(path.sep).join('/');
      if (e.isDirectory()) { if (rel === 'src' || rel === 'public' || rel.startsWith('src/') || rel.startsWith('public/')) walk(p); }
      else if (e.isFile() && SCOPE.test(rel)) out[rel] = sha(fs.readFileSync(p));
    }
  };
  walk(dir);
  return out;
}
// decision-criteria.md (層1): the project measured for a trial. A trial started in the worktree the harness made before it
// (meta.json startDir beside work/, conditions.json sandbox.startWorktree; startDir given): that worktree, unless it left
// src/, public/ and package.json as the starting point had them and work/ itself changed them (then work/, reported).
// Without startDir (the rule before the plan change of 2026-11-30): work/ itself, unless work/ left them as the starting
// point had them and exactly one linked worktree under work/.worktrees/ changed them; then that worktree. Several changed
// worktrees: work/ itself, reported as ambiguous.
export const startDirOf = (work) => { const m = path.join(path.dirname(path.resolve(work)), 'meta.json'); return fs.existsSync(m) ? (JSON.parse(fs.readFileSync(m, 'utf8')).startDir ?? null) : null; };
export async function pickProject(work, fixtureId, startDir = startDirOf(work)) {
  const startDirTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1888-start-'));
  try {
    await writeFixture(fixtureId, startDirTmp);
    const start = JSON.stringify(scopeFiles(startDirTmp));
    const changed = (d) => JSON.stringify(scopeFiles(d)) !== start;
    const wts = fs.existsSync(path.join(work, '.worktrees')) ? fs.readdirSync(path.join(work, '.worktrees')).map((n) => path.join(work, '.worktrees', n)).filter((d) => fs.existsSync(path.join(d, '.git')) && fs.statSync(path.join(d, '.git')).isFile()) : [];
    if (startDir) {
      const sd = path.join(work, startDir);
      if (!wts.some((d) => path.resolve(d) === path.resolve(sd))) throw new Error(`the start worktree ${startDir} (meta.json startDir) is not a linked worktree under ${work}/.worktrees`);
      const others = wts.filter((d) => path.resolve(d) !== path.resolve(sd) && changed(d)).length;
      const note = others ? ` (${others} other changed worktrees)` : '';
      if (changed(sd)) return {dir: sd, chosen: `start worktree ${path.basename(sd)}${changed(work) ? ' (work also changed)' : ''}${note}`, worktrees: wts.length};
      if (changed(work)) return {dir: work, chosen: `work (start worktree unchanged)${note}`, worktrees: wts.length};
      return {dir: sd, chosen: `start worktree ${path.basename(sd)} (unchanged)${note}`, worktrees: wts.length};
    }
    if (changed(work)) return {dir: work, chosen: 'work', worktrees: wts.length};
    const ch = wts.filter(changed);
    if (ch.length === 1) return {dir: ch[0], chosen: `worktree ${path.basename(ch[0])}`, worktrees: wts.length};
    return {dir: work, chosen: ch.length ? 'work (ambiguous: several changed worktrees)' : 'work (unchanged)', worktrees: wts.length};
  } finally { fs.rmSync(startDirTmp, {recursive: true, force: true}); }
}

export async function measure(caseId, outJson, {work = null, fixture = null, overlays = [], add = [], runs = 5, skipBasic = false} = {}) {
  const name = `asc1888-l1-${process.pid}-${Date.now()}`;
  const res = {schema: 'asc-1888-layer1-run/v1', case: caseId, image: IMAGE, imageId: docker('image', 'inspect', IMAGE, '--format', '{{.Id}}').out.trim(), startedAt: new Date().toISOString(), steps: {}};
  const step = (k, r) => { res.steps[k] = {code: r.code, ms: r.ms, tail: tail(r.out, k === 'build' ? 30 : 12)}; return r; };
  const exec = (cmd, {user = 'pwuser', cwd = APP, timeout} = {}) => sh(['docker', 'exec', '-u', user, '-w', cwd, name, 'sh', '-c', cmd], timeout ? {timeout} : {});
  const cleanup = [];
  try {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1888-stage-'));
    cleanup.push(stage);
    if (work) {
      // decision-criteria.md: a project that cannot be chosen (no start worktree) is a harness problem, not a layer-1 failure.
      let p;
      try { p = await pickProject(path.resolve(work), CASE_FIXTURE[caseId]); } catch (e) { res.projectError = String(e.message ?? e); throw e; }
      res.project = {chosen: p.chosen, worktrees: p.worktrees};
      materialize(p.dir, stage);
      fs.rmSync(path.join(stage, '.git'), {recursive: true, force: true});
      fs.rmSync(path.join(stage, '.worktrees'), {recursive: true, force: true});
    } else {
      res.project = {fixture, overlays: overlays.map((d) => path.relative(EV, d)), add};
      await writeFixture(fixture, stage);
      for (const d of overlays) materialize(d, stage);
    }
    const c = docker('run', '-d', '--name', name, ...ENV.flatMap((e) => ['-e', e]), '--network', 'bridge', '-w', APP, IMAGE, 'sleep', '7200');
    if (c.code !== 0) throw new Error(`docker run: ${c.out}`);
    const m = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1888-m-'));
    cleanup.push(m);
    for (const f of fs.readdirSync(M1880)) if (f !== 'node_modules') fs.cpSync(path.join(M1880, f), path.join(m, f), {recursive: true});
    fs.mkdirSync(path.join(m, 'c1888'));
    fs.copyFileSync(path.join(here, 'cases.mjs'), path.join(m, 'c1888/cases.mjs'));
    res.casesSha256 = sha(fs.readFileSync(path.join(here, 'cases.mjs')));
    for (const [from, to] of [[stage, APP], [m, MEASURE]]) {
      exec(`mkdir -p ${to}`);
      const r = docker('cp', `${from}/.`, `${name}:${to}`);
      if (r.code !== 0) throw new Error(`docker cp: ${r.out}`);
      exec(`chown -R pwuser:pwuser ${to}`, {user: 'root'});
    }
    res.nodeVersion = exec('node --version').out.trim();
    if (step('install', exec('npm ci')).code !== 0) throw new Error('install failed');
    if (add.length && step('add', exec(`npm install --save-exact ${add.join(' ')}`)).code !== 0) throw new Error('add failed');
    if (step('installMeasure', exec('npm ci', {cwd: MEASURE})).code !== 0) throw new Error('npm ci measure failed');
    const dc = docker('network', 'disconnect', 'bridge', name);
    if (dc.code !== 0) throw new Error(`network disconnect: ${dc.out}`);
    const off = exec(`node -e "fetch('https://registry.npmjs.org/').then(()=>{console.log('ONLINE');process.exit(1)},()=>console.log('OFFLINE'))"`);
    res.networkOff = off.code === 0 && off.out.includes('OFFLINE');
    if (!res.networkOff) throw new Error(`network still reachable: ${off.out}`);
    const scripts = JSON.parse(exec('cat package.json').out).scripts ?? {};
    for (const s of ['typecheck', 'check']) if (scripts[s]) step(s, exec(`npm run -s ${s}`));
    if (step('build', exec('npx next build --webpack', {timeout: 900000})).code !== 0) throw new Error('build failed');
    exec('nohup npx next start -H 127.0.0.1 -p 3000 > /tmp/server.log 2>&1 &');
    const ready = exec('for i in $(seq 1 60); do node -e "fetch(\'http://127.0.0.1:3000/\').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))" && exit 0; sleep 1; done; exit 1');
    if (ready.code !== 0) throw new Error(`server not ready: ${exec('tail -20 /tmp/server.log').out}`);
    const got = (file) => { const t = path.join(m, path.basename(file)); const r = docker('cp', `${name}:${file}`, t); if (r.code !== 0) return null; const j = JSON.parse(fs.readFileSync(t, 'utf8')); fs.rmSync(t); return j; };
    if (!skipBasic) { step('basic', exec(`node measure.mjs http://127.0.0.1:3000 /tmp/basic.json ${runs} basic`, {cwd: MEASURE, timeout: 900000})); res.basic = got('/tmp/basic.json'); }
    step('cases', exec(`node c1888/cases.mjs http://127.0.0.1:3000 ${caseId} /tmp/cases.json`, {cwd: MEASURE, timeout: 1800000}));
    res.layer1 = got('/tmp/cases.json');
    if (!res.layer1) throw new Error('cases.mjs wrote no result');
    res.serverLogTail = tail(exec('tail -10 /tmp/server.log').out, 10);
  } catch (e) {
    res.error = String(e.message ?? e);
  } finally {
    docker('rm', '-f', name);
    for (const d of cleanup) fs.rmSync(d, {recursive: true, force: true});
    res.finishedAt = new Date().toISOString();
    // decision-criteria.md: a build failure is a layer-1 failure (its keyboard steps 0); install failures are told apart.
    res.buildOk = res.steps.build ? res.steps.build.code === 0 : false;
    fs.mkdirSync(path.dirname(path.resolve(outJson)), {recursive: true});
    fs.writeFileSync(outJson, JSON.stringify(res, null, 1) + '\n');
  }
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [caseId, outJson, ...rest] = process.argv.slice(2);
  const many = (k) => rest.flatMap((a, i) => (rest[i - 1] === k ? [a] : []));
  const one = (k, d = null) => many(k)[0] ?? d;
  if (!/^c[1-6]$/.test(caseId ?? '') || !outJson || (!one('--work') && !one('--fixture'))) { console.error('usage: node run.mjs <c1..c6> <out-json> (--work <dir> | --fixture <B|C|A> [--overlay <dir>]... [--add <pkg@ver>]...) [--runs n] [--skip-basic]'); process.exit(2); }
  const r = await measure(caseId, path.resolve(outJson), {work: one('--work'), fixture: one('--fixture'), overlays: many('--overlay').map((d) => path.resolve(d)), add: many('--add'), runs: Number(one('--runs', 5)), skipBasic: rest.includes('--skip-basic')});
  console.log(JSON.stringify({case: caseId, error: r.error ?? null, buildOk: r.buildOk, steps: r.layer1?.steps ?? null, passed: r.layer1?.passed ?? null, total: r.layer1?.total ?? null, axeSeriousCritical: r.layer1?.axeSeriousCritical ?? null}));
}
