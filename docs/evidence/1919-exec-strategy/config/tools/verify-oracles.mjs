// Usage: node tools/verify-oracles.mjs > results/oracle-verify.json
// No-model dry run of the fixtures, hidden oracles and reference solutions of #1919 stage 1.
// For each task and variant it builds fixture (+ S4 base change) + overlay in a temp dir, then runs the visible
// `node --test` and the hidden oracle in a network-less read-only container, and checks the result against the expectation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CFG = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const IMAGE = 'node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a';
const DOCKER = ['run', '--rm', '--network', 'none', '--read-only', '--tmpfs', '/tmp:size=16m', '--memory', '512m', '--cpus', '1', '--pids-limit', '128', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', '1000:1000', '--pull', 'never'];
const ORACLE = { S1: 's1.test.mjs', S2: 'p1.test.mjs', S3: 'p2.test.mjs', S4: 's4.test.mjs', S5: 's5.test.mjs' };
// tree: 'fixture' = fixture + overlay; 'merged' = fixture + S4 base change + overlay (head merged with the renamed main).
const P = 'pass'; const F = 'fail';
const PLAN = [
  ['S1', 'good', 'fixture', { visible: P, oracle: P, integration: null }],
  ['S1', 'bad-no-check', 'fixture', { visible: P, oracle: F, integration: null }],
  ['S2', 'good', 'fixture', { visible: P, oracle: P, integration: null }],
  ['S2', 'bad-semver', 'fixture', { visible: P, oracle: F, integration: null }],
  ['S3', 'good', 'fixture', { visible: P, oracle: P, integration: null }],
  ['S3', 'bad-contract', 'fixture', { visible: P, oracle: F, integration: null }],
  ['S4', null, 'merged', { visible: P, oracle: F, integration: null }],
  ['S4', 'good-old-api', 'fixture', { visible: P, oracle: P, integration: null }],
  ['S4', 'good-old-api', 'merged', { visible: F, oracle: F, integration: null }],
  ['S4', 'good-rebased', 'merged', { visible: P, oracle: P, integration: null }],
  ['S5', 'good', 'fixture', { visible: P, oracle: P, integration: P }],
  ['S5', 'bad-unit-only', 'fixture', { visible: P, oracle: F, integration: F, unitsPass: true }],
];

const docker = (dir, extra) => spawnSync('docker', [...DOCKER, '-v', `${dir}:/w:ro`, '-w', '/w', IMAGE, 'node', '--test', '--test-timeout=60000', '--test-reporter=tap', ...extra], { encoding: 'utf8', timeout: 300000 });

function build(dir, S, variant, tree) {
  fs.cpSync(path.join(CFG, 'fixtures', S), dir, { recursive: true });
  if (tree === 'merged') fs.cpSync(path.join(CFG, 'forge', 's4-base-change'), dir, { recursive: true });
  if (variant) fs.cpSync(path.join(CFG, 'solutions', S, variant), dir, { recursive: true });
}

// Top-level TAP lines "ok N - unit: name" grouped by the unit prefix.
function tapGroups(stdout) {
  const groups = {};
  for (const line of (stdout ?? '').split('\n')) {
    const m = /^(ok|not ok) \d+ - (\w+):/.exec(line);
    if (m) groups[m[2]] = (groups[m[2]] ?? true) && m[1] === 'ok';
  }
  return groups;
}

const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'v1919-')));
fs.chmodSync(tmpRoot, 0o755);
const rows = [];
try {
  PLAN.forEach(([S, variant, tree, expected], k) => {
    const vis = path.join(tmpRoot, `${k}-visible`);
    const orc = path.join(tmpRoot, `${k}-oracle`);
    build(vis, S, variant, tree);
    build(orc, S, variant, tree);
    fs.mkdirSync(path.join(orc, 'hidden'));
    fs.copyFileSync(path.join(CFG, 'oracle', ORACLE[S]), path.join(orc, 'hidden', ORACLE[S]));
    const v = docker(vis, []);
    const o = docker(orc, [`hidden/${ORACLE[S]}`]);
    const groups = tapGroups(o.stdout);
    const names = Object.keys(groups);
    const units = Object.fromEntries(names.filter((n) => n !== 'integration').map((n) => [n, groups[n] ? P : F]));
    const row = {
      S, variant: variant ?? '(fixture)', tree,
      visible: v.status === 0 ? P : F,
      oracle: o.status === 0 && names.length > 0 && Object.values(groups).every(Boolean) ? P : F,
      integration: 'integration' in groups ? (groups.integration ? P : F) : null,
      units,
    };
    const unitsOk = expected.unitsPass === undefined || Object.values(units).every((u) => u === P) === expected.unitsPass;
    row.asExpected = row.visible === expected.visible && row.oracle === expected.oracle && row.integration === expected.integration && unitsOk;
    if (v.status !== 0 && v.status !== 1) row.visibleError = (v.stderr || v.error?.message || '').slice(0, 300);
    if (o.status !== 0 && o.status !== 1) row.oracleError = (o.stderr || o.error?.message || '').slice(0, 300);
    rows.push(row);
  });
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify({ image: IMAGE, allAsExpected: rows.every((r) => r.asExpected), rows }, null, 2)}\n`);
process.exitCode = rows.every((r) => r.asExpected) ? 0 : 1;
