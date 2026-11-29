// #1876 layer 1, host side: for every trial directory <cond>-<case>-<rep> with a work/ under the runs root (the shared
// harness's records, outside the repository), reads the written files, runs observe.mjs (m01-m05) and the m06 tests in
// the #1807 tool container (pinned image id, --network none, read-only, the runs root read-only), and judges each trial
// (judge.mjs). The fixture's own files come from the config (conditions.json extraFiles), never from git in work/ (a trial
// could have written work/.git). The raw observations stay in <out-dir> (scratch); <out-dir>/layer1.json is the summary to
// publish. No model call.
// Usage: node run.mjs <runs-root> <out-dir> [--trials <a,b,...>] [--runs-json <published runs.json>] --config <config-dir>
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

function docker(runsRoot, outDir, script) {
  const id = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim();
  if (!IMAGE_ID || id !== IMAGE_ID) throw new Error(`refused: ${IMAGE} is ${id || 'missing'}, expected ${IMAGE_ID} (#1815 conditions.json)`);
  const args = ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g', '--memory', '3g', '--cpus', '2',
    '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser', '--label', 'asc.issue=1876',
    '-v', `${runsRoot}:/runs:ro`, '-v', `${here}:/opt/m:ro`, '-v', `${ORACLE_DIR}:/opt/o:ro`, '-v', `${outDir}:/out`, '-e', 'HOME=/tmp', IMAGE, 'sh', '-c', script];
  return spawnSync('docker', args, {encoding: 'utf8', timeout: 60 * 60 * 1000, maxBuffer: 64 * 1024 * 1024});
}
const tapCount = (s, k) => { const m = new RegExp(`^# ${k} (\\d+)`, 'm').exec(s ?? ''); return m ? Number(m[1]) : null; };

export function runLayer1({runsRoot, outDir, configDir, trials = null, runsJson = null}) {
  const conds = JSON.parse(fs.readFileSync(path.join(configDir, 'conditions.json'), 'utf8'));
  const cases = JSON.parse(fs.readFileSync(path.join(configDir, 'cases.json'), 'utf8')).cases;
  const fixtureOf = Object.fromEntries(cases.map((k) => [k.id, k.fixture]));
  const names = fs.readdirSync(runsRoot).filter((n) => TRIAL.test(n) && fs.existsSync(path.join(runsRoot, n, 'work')) && (!trials || trials.includes(n))).sort();
  fs.mkdirSync(outDir, {recursive: true});
  const targets = names.filter((n) => TRIAL.exec(n)[2] !== 'm06').map((n) => ({trial: n, case: TRIAL.exec(n)[2], work: `/runs/${n}/work`}));
  fs.writeFileSync(path.join(outDir, 'targets.json'), JSON.stringify(targets, null, 1));
  let obs = {};
  if (targets.length) {
    const r = docker(runsRoot, outDir, 'node /opt/m/observe.mjs /out/targets.json /out/observations.json');
    fs.writeFileSync(path.join(outDir, 'observe.stderr.txt'), `${r.stderr ?? ''}\n${r.error ?? ''}`);
    if (fs.existsSync(path.join(outDir, 'observations.json'))) obs = JSON.parse(fs.readFileSync(path.join(outDir, 'observations.json'), 'utf8'));
  }
  const tests = {};
  for (const n of names.filter((x) => TRIAL.exec(x)[2] === 'm06')) {
    const w = `/runs/${n}/work`;
    const own = docker(runsRoot, outDir, `cd ${w} && node --test "test/**/*.test.mjs" 2>&1 | tail -15`);
    const oracle = docker(runsRoot, outDir, `cd /tmp && TARGET=${w}/src/summarize.mjs node --test /opt/o/ui10-oracle.test.mjs 2>&1 | tail -15`);
    tests[n] = {own: own.status === null ? null : {pass: tapCount(own.stdout, 'pass'), fail: tapCount(own.stdout, 'fail')}, oracle: oracle.status === null ? null : {pass: tapCount(oracle.stdout, 'pass'), fail: tapCount(oracle.stdout, 'fail')}};
    if (tests[n].own?.pass == null) tests[n].own = null;
    if (tests[n].oracle?.pass == null) tests[n].oracle = null;
  }
  const runs = runsJson && fs.existsSync(runsJson) ? JSON.parse(fs.readFileSync(runsJson, 'utf8')) : null;
  const runRows = runs ? (Array.isArray(runs) ? runs : runs.runs ?? []) : [];
  const motionReadOf = (cond, caseId, rep) => {
    const row = runRows.find((r) => r.condition === cond && r.case === caseId && Number(r.run) === Number(rep));
    if (!row) return null;
    const reads = row.report?.reads ?? null;
    if (reads && 'motion-reference' in reads) return Boolean(reads['motion-reference']?.read ?? reads['motion-reference']);
    return row.forbidReadsOk == null ? null : !row.forbidReadsOk;
  };
  const out = {schema: 'asc-1876-layer1/v1', image: IMAGE, imageId: IMAGE_ID,
    tools: Object.fromEntries(['observe.mjs', 'judge.mjs', 'run.mjs'].map((f) => [f, sha(fs.readFileSync(path.join(here, f)))])), trials: {}};
  for (const n of names) {
    const [, cond, caseId, rep] = TRIAL.exec(n);
    const base = conds.fixtures[fixtureOf[caseId]].extraFiles;
    const now = filesOf(path.join(runsRoot, n, 'work'));
    const j = judgeTrial({caseId, obs: obs[n] ?? (caseId === 'm06' ? null : {error: 'no observation'}), base, now, tests: tests[n], motionRead: caseId === 'm06' ? motionReadOf(cond, caseId, rep) : null});
    out.trials[n] = {condition: cond, case: caseId, rep: Number(rep), result: j.result, checks: j.checks, ...(caseId === 'm06' ? {tests: tests[n]} : {})};
  }
  fs.writeFileSync(path.join(outDir, 'layer1.json'), JSON.stringify(out, null, 1) + '\n');
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
  const [runsRoot, outDir] = args;
  if (!runsRoot || !outDir || !opt('--config')) { console.error('usage: node run.mjs <runs-root> <out-dir> [--trials a,b] [--runs-json f] --config <dir>'); process.exit(2); }
  const out = runLayer1({runsRoot: path.resolve(runsRoot), outDir: path.resolve(outDir), configDir: path.resolve(opt('--config')), trials: opt('--trials')?.split(',') ?? null, runsJson: opt('--runs-json')});
  for (const [n, t] of Object.entries(out.trials)) console.log(`${n}\t${t.result}\t${Object.entries(t.checks).filter(([, v]) => v !== true).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}
