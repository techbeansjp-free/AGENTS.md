// #2056: the fixation of the plan before the B commit is known. results/plan-fixation.json holds the sha256 of the plan,
// the cases, the decision rule, the scorers, the runners and the fixtures, and of release.json without B's run-time
// fields (packedFromCommit, assetSha256, reproduced: prepare-b.mjs writes them from the coordinator's commit). `check`
// is the first step of the paid-run procedure (../README.md): a difference refuses the run. The shared harness's own
// fixation (fixation.mjs init, results/fixation.json) is made after prepare-b.mjs, as that harness requires the pinned
// tarballs. No model call.
// Usage: node plan-fixation.mjs record|check
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const record = path.join(here, 'results', 'plan-fixation.json');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const B_RUNTIME_FIELDS = ['packedFromCommit', 'assetSha256', 'reproduced'];
const walk = (d) => fs.readdirSync(d, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
// The fixed files, relative to the evidence record directory (..).
export function fixedFiles() {
  const rel = (p) => path.relative(path.join(here, '..'), p);
  return ['README.md', 'config/decision-criteria.md', 'config/cases.json', 'config/conditions.json', 'config/run-order.json', 'config/release.json',
    'config/guarded-run.mjs', 'config/prepare-b.mjs', 'config/plan-fixation.mjs', 'config/run-paid.sh.txt', 'config/hook-check.mjs', 'config/codex/plan.json', 'config/codex/run-codex.mjs',
    ...walk(path.join(here, 'score')).map(rel), ...walk(path.join(here, 'fixtures')).map(rel)].sort();
}
export function digestOf(file) {
  const p = path.join(here, '..', file);
  if (file !== 'config/release.json') return sha(fs.readFileSync(p));
  const r = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const k of B_RUNTIME_FIELDS) delete r.B[k];
  return sha(JSON.stringify(r));
}
// The shared harness: every file its own fixation fixes for this config (fixation.mjs digests: the five config files
// and fixedExtra, the base configs of the extends chain (#2039, #1932: fixture C0, N2/N3, the tool level), the harness
// modules), without config/release.json (hashed above without B's run-time fields), plus the modules it does not fix
// that this plan runs (dry-run.mjs, and the base's own release.json is fixed as it is) (#2056 review: the plan was not
// fixed for the bases and some modules between record and prepare).
const UNFIXED_MODULES = ['dry-run.mjs'];
export async function current() {
  const files = Object.fromEntries(fixedFiles().map((f) => [f, digestOf(f)]));
  const {digests} = await import('../../shared-harness/fixation.mjs');
  const fixed = Object.fromEntries(Object.entries(digests(here)).filter(([f]) => f !== 'config/release.json').map(([f, d]) => [`fixation:${f}`, d]));
  const extra = Object.fromEntries(UNFIXED_MODULES.map((f) => [`shared-harness/${f}`, sha(fs.readFileSync(path.join(here, '..', '..', 'shared-harness', f)))]));
  return {files, harness: {...fixed, ...extra}};
}
async function main() {
  const cmd = process.argv[2];
  if (cmd === 'record') {
    const now = await current();
    const head = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: here, encoding: 'utf8'}).stdout.trim();
    fs.mkdirSync(path.dirname(record), {recursive: true});
    fs.writeFileSync(record, JSON.stringify({schema: 'asc-2056-plan-fixation/v1', recordedOnCommit: head, note: 'The plan of #2056 confirmation, fixed before any paid run. release.json is hashed without B.packedFromCommit, B.assetSha256 and B.reproduced (the run-time input). harness: the files the shared harness fixation fixes for this config (fixation:<name>, the base configs included) and dry-run.mjs. recordedOnCommit is the HEAD the files were hashed on (the files themselves are committed in the next commit).', ...now}, null, 1) + '\n');
    console.log(JSON.stringify({recorded: Object.keys(now.files).length + Object.keys(now.harness).length}));
    return;
  }
  if (cmd === 'check') {
    const want = JSON.parse(fs.readFileSync(record, 'utf8')), now = await current();
    const diff = [...new Set([...Object.keys(want.files), ...Object.keys(now.files)])].filter((f) => want.files[f] !== now.files[f])
      .concat([...new Set([...Object.keys(want.harness), ...Object.keys(now.harness)])].filter((f) => want.harness[f] !== now.harness[f]));
    if (diff.length) { console.error(`refused: the plan differs from results/plan-fixation.json: ${diff.join(', ')}`); process.exit(3); }
    console.log(JSON.stringify({ok: true, files: Object.keys(now.files).length + Object.keys(now.harness).length}));
    return;
  }
  console.error('usage: node plan-fixation.mjs record|check'); process.exit(2);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
