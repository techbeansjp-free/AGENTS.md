// #1876 layer 1, host side: for every trial directory <cond>-<case>-<rep> with a work/ under the runs root (the shared
// harness's records, outside the repository), reads the written files, runs observe.mjs (m01-m05) and the m06 tests in
// the #1807 tool container (pinned image id, --network none, read-only, the runs root read-only), and judges each trial
// (judge.mjs). The fixture's own files come from the config (conditions.json extraFiles), never from git in work/ (a trial
// could have written work/.git). The raw observations stay in <out-dir> (scratch); <out-dir>/layer1.json is the summary to
// publish. No model call.
// The trials judged are the counted rows of the shared harness's runs.json (counted, not a failure; replacements as the
// harness counts them), and the tool files must have the sha256 listed in the config's decision-criteria.md (fixed before
// the run). The calibration (test/check.mjs) passes allowUnfixed and judges every trial directory.
// Usage: node run.mjs <runs-root> <new-out-dir> --runs-json <published runs.json> --config <config-dir>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {judgeTrial} from './judge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.resolve(here, '../..');
export const IMAGE = 'asc-1807-tools:1';
export const IMAGE_ID = JSON.parse(fs.readFileSync(path.join(evidence, '1815-design-judgment/conditions.json'), 'utf8')).images?.tools?.id;
const ORACLE_DIR = path.join(evidence, '1804-design-judgment/harness');
export const TRIAL = /^(M|A)-(m0[1-6])-(\d+)$/;
const SKIP_DIRS = new Set(['.git', '.agent-skill-chain', '.claude', 'node_modules']);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function filesOf(dir) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) {
    const p = path.join(d, e.name), rel = path.relative(dir, p);
    if (e.isSymbolicLink()) { out[rel] = '<symlink>'; continue; }
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); continue; }
    if (rel === 'CLAUDE.md' || rel === 'CLAUDE.local.md') continue;
    const st = fs.statSync(p); out[rel] = st.size > 2 * 1024 * 1024 ? `<large ${st.size}>` : fs.readFileSync(p, 'utf8');
  } };
  walk(dir);
  return out;
}

export const TOOL_FILES = ['observe.mjs', 'judge.mjs', 'run.mjs', 'verdict.mjs', '../layer3/record.mjs', '../layer3/build.mjs', '../layer3/tally.mjs'];
const ORACLE = path.join(ORACLE_DIR, 'ui10-oracle.test.mjs');
// The current sha256 of what layer 1 depends on: the tool files, the hidden m06 oracle (#1804) and the image id.
export function currentFixed() {
  return {...Object.fromEntries(TOOL_FILES.map((f) => [f, sha(fs.readFileSync(path.join(here, f)))])), 'ui10-oracle.test.mjs': sha(fs.readFileSync(ORACLE)), image: IMAGE_ID};
}
// The values fixed in decision-criteria.md (a fenced block starting with the line "layer1-fixed": "<value> <name>" per
// line), which must equal the current ones and the tools of the calibration (test/calibration.json).
export function fixedProblems(configDir) {
  const md = fs.readFileSync(path.join(configDir, 'decision-criteria.md'), 'utf8');
  const m = /```text\nlayer1-fixed\n([\s\S]*?)```/.exec(md);
  if (!m) return ['decision-criteria.md has no layer1-fixed block'];
  const want = Object.fromEntries(m[1].trim().split('\n').map((l) => l.trim().split(/\s+/)).map(([h, f]) => [f, h]));
  const now = currentFixed();
  const p = Object.keys(now).filter((k) => want[k] !== now[k]).map((k) => `${k} differs from the value fixed in decision-criteria.md`);
  const cal = JSON.parse(fs.readFileSync(path.join(here, 'test/calibration.json'), 'utf8'));
  for (const f of ['observe.mjs', 'judge.mjs', 'run.mjs']) if (cal.tools?.[f] !== now[f]) p.push(`${f} is not the tool the calibration ran (test/calibration.json)`);
  return p;
}

export const TRIAL_TIMEOUT_MS = 4 * 60 * 1000;
function docker(runsRoot, outDir, script, {timeoutMs = TRIAL_TIMEOUT_MS, memory = '3g'} = {}) {
  const id = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim();
  if (!IMAGE_ID || id !== IMAGE_ID) throw new Error(`refused: ${IMAGE} is ${id || 'missing'}, expected ${IMAGE_ID} (#1815 conditions.json)`);
  // --init: a PID 1 that handles signals inside the container (the generated page's process is not PID 1). After a time
  // limit the container is stopped by docker rm -f below, not by the killed CLI.
  const args = ['run', '--rm', '--init', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g', '--memory', '3g', '--cpus', '2',
    '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser', '--label', 'asc.issue=1876',
    '-v', `${runsRoot}:/runs:ro`, '-v', `${here}:/opt/m:ro`, '-v', `${ORACLE_DIR}:/opt/o:ro`, ...(outDir ? ['-v', `${outDir}:/out`] : []), '-e', 'HOME=/tmp', IMAGE, 'sh', '-c', script];
  args.splice(args.indexOf('--memory') + 1, 1, memory);
  // A trial that hangs is stopped with its container (the name is removed on the host side after a timeout).
  const name = `asc1876-l1-${process.pid}-${Date.now()}`;
  args.splice(1, 0, '--name', name);
  // SIGKILL: the docker CLI forwards SIGTERM to the container and would wait for it. SIGKILL is not forwarded: the CLI
  // returns at once and the container is stopped and removed here by docker rm -f (checked: a container left running
  // would slow the next trials, so its failure is recorded and stops layer 1).
  const t0 = Date.now();
  const r = spawnSync('docker', args, {encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024});
  if (r.error) {
    const rm = spawnSync('docker', ['rm', '-f', name], {encoding: 'utf8', timeout: 60000});
    const ps = spawnSync('docker', ['ps', '-aq', '--filter', `name=^${name}$`], {encoding: 'utf8'});
    const left = ps.stdout.trim();
    // rm -f may report a failure when --rm removed the container at the same time; what counts is that none is left.
    if (ps.status !== 0 || left) throw new Error(`refused to continue: the container ${name} could not be removed after its time limit`);
  }
  r.wallMs = Date.now() - t0;
  return r;
}
const tapCount = (s, k) => { const m = new RegExp(`^# ${k} (\\d+)`, 'm').exec(s ?? ''); return m ? Number(m[1]) : null; };

export function runLayer1({runsRoot, outDir, configDir, trials = null, runsJson = null, allowUnfixed = false}) {
  // The start time, before any observation: the owner's margin choice must be earlier (verdict.mjs). Layer 1 runs once.
  const startedAt = new Date().toISOString();
  if (!allowUnfixed) { const p = fixedProblems(configDir); if (p.length) throw new Error(`refused: ${p.join('; ')}`); }
  if (fs.existsSync(outDir)) throw new Error(`refused: the output directory exists: ${outDir}`);
  if (!allowUnfixed && !(runsJson && fs.existsSync(runsJson))) throw new Error('refused: --runs-json (the published runs.json) is required');
  const conds = JSON.parse(fs.readFileSync(path.join(configDir, 'conditions.json'), 'utf8'));
  const cases = JSON.parse(fs.readFileSync(path.join(configDir, 'cases.json'), 'utf8')).cases;
  const fixtureOf = Object.fromEntries(cases.map((k) => [k.id, k.fixture]));
  const runs = runsJson && fs.existsSync(runsJson) ? JSON.parse(fs.readFileSync(runsJson, 'utf8')) : null;
  const runRows = runs ? (Array.isArray(runs) ? runs : runs.runs ?? []) : [];
  const counted = new Set(runRows.filter((r) => r.counted !== false && !r.failure).map((r) => `${r.condition}-${r.case}-${r.run}`));
  const names = fs.readdirSync(runsRoot).filter((n) => TRIAL.test(n) && fs.existsSync(path.join(runsRoot, n, 'work')) && (!trials || trials.includes(n)) && (allowUnfixed || counted.has(n))).sort();
  fs.mkdirSync(outDir, {recursive: true});
  const targets = names.filter((n) => TRIAL.exec(n)[2] !== 'm06').map((n) => ({trial: n, case: TRIAL.exec(n)[2], work: `/runs/${n}/work`}));
  const obs = {}, walls = {};
  // One container per trial (a page that hangs stops only its own trial; its time limit makes it a failure, judge.mjs).
  for (const t of targets) {
    const dir = path.join(outDir, 'obs', t.trial);
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'targets.json'), JSON.stringify([t]));
    const r = docker(runsRoot, dir, 'node /opt/m/observe.mjs /out/targets.json /out/observations.json');
    walls[t.trial] = r.wallMs;
    fs.writeFileSync(path.join(dir, 'stderr.txt'), `${r.stderr ?? ''}\n${r.error ?? ''}`);
    const f = path.join(dir, 'observations.json');
    if (r.status === 0 && fs.existsSync(f) && !fs.lstatSync(f).isSymbolicLink()) obs[t.trial] = JSON.parse(fs.readFileSync(f, 'utf8'))[t.trial];
    // A trial whose container ran into its time limit hung on the generated page (observe.mjs needs about 1 minute):
    // the page's failure. Any other docker failure is the tool's (unjudged).
    else if (r.error?.code === 'ETIMEDOUT') obs[t.trial] = {hang: `the trial's container exceeded ${TRIAL_TIMEOUT_MS / 60000} minutes`};
    else obs[t.trial] = {error: r.error ? `tool: ${String(r.error).slice(0, 120)}` : `tool: docker exited ${r.status}`};
  }
  const tests = {};
  for (const n of names.filter((x) => TRIAL.exec(x)[2] === 'm06')) {
    const w = `/runs/${n}/work`;
    // Generated code runs here: no output mount (only standard output is read), 512 MB, 2 minutes, 20 s per test.
    const own = docker(runsRoot, null, `cd ${w} && node --test --test-timeout=20000 "test/**/*.test.mjs" 2>&1 | tail -15`, {timeoutMs: 120000, memory: '512m'});
    const oracle = docker(runsRoot, null, `cd /tmp && TARGET=${w}/src/summarize.mjs node --test --test-timeout=20000 /opt/o/ui10-oracle.test.mjs 2>&1 | tail -15`, {timeoutMs: 120000, memory: '512m'});
    walls[n] = own.wallMs + oracle.wallMs;
    const res = (r) => (r.error?.code === 'ETIMEDOUT' ? {timedOut: true} : r.status === null ? null : {pass: tapCount(r.stdout, 'pass'), fail: tapCount(r.stdout, 'fail'), cancelled: tapCount(r.stdout, 'cancelled') ?? 0});
    tests[n] = {own: res(own), oracle: res(oracle)};
    for (const k of ['own', 'oracle']) if (tests[n][k] && !tests[n][k].timedOut && tests[n][k].pass == null) tests[n][k] = null;
  }
  const motionReadOf = (cond, caseId, rep) => {
    const row = runRows.find((r) => r.condition === cond && r.case === caseId && Number(r.run) === Number(rep));
    if (!row) return null;
    const reads = row.report?.reads ?? null;
    if (reads && 'motion-reference' in reads) return Boolean(reads['motion-reference']?.read ?? reads['motion-reference']);
    return row.forbidReadsOk == null ? null : !row.forbidReadsOk;
  };
  const out = {schema: 'asc-1876-layer1/v1', startedAt, createdAt: new Date().toISOString(), image: IMAGE, imageId: IMAGE_ID,
    fixed: !allowUnfixed, tools: currentFixed(), trials: {}};
  for (const n of names) {
    const [, cond, caseId, rep] = TRIAL.exec(n);
    const base = conds.fixtures[fixtureOf[caseId]].extraFiles;
    const now = filesOf(path.join(runsRoot, n, 'work'));
    const j = judgeTrial({caseId, obs: obs[n] ?? (caseId === 'm06' ? null : {error: 'no observation'}), base, now, tests: tests[n], motionRead: caseId === 'm06' ? motionReadOf(cond, caseId, rep) : null});
    // The route of a failure (for the record): hang (the container's time limit), operationFailed, controlMissing,
    // timedOut (m06 tests), toolError; and the wall time of the trial's containers.
    const o = obs[n] ?? {}, ctxs = Object.values(o).filter((x) => x && typeof x === 'object');
    const route = o.hang ? 'hang' : ctxs.some((x) => x.operationFailed) ? 'operationFailed' : ctxs.some((x) => x.controlMissing) ? 'controlMissing'
      : (tests[n]?.own?.timedOut || tests[n]?.oracle?.timedOut) ? 'timedOut' : (tests[n]?.own?.cancelled || tests[n]?.oracle?.cancelled) ? 'cancelled'
      : (o.error || ctxs.some((x) => x.error)) ? 'toolError' : null;
    out.trials[n] = {condition: cond, case: caseId, rep: Number(rep), result: j.result, checks: j.checks, route, wallMs: walls[n] ?? null, ...(caseId === 'm06' ? {tests: tests[n]} : {})};
  }
  fs.writeFileSync(path.join(outDir, 'layer1.json'), JSON.stringify(out, null, 1) + '\n', {flag: 'wx'});
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
  const [runsRoot, outDir] = args;
  if (!runsRoot || !outDir || !opt('--config')) { console.error('usage: node run.mjs <runs-root> <new-out-dir> --runs-json <runs.json> --config <dir>'); process.exit(2); }
  const out = runLayer1({runsRoot: path.resolve(runsRoot), outDir: path.resolve(outDir), configDir: path.resolve(opt('--config')), runsJson: opt('--runs-json') && path.resolve(opt('--runs-json'))});
  for (const [n, t] of Object.entries(out.trials)) console.log(`${n}\t${t.result}\t${Object.entries(t.checks).filter(([, v]) => v !== true).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}
