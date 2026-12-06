// #2125 C1: the fixation of the plan before any paid run (the #2108 plan-fixation.mjs through #2104 trial 2, adapted to this directory).
// results/plan-fixation.json holds the sha256 of the plan, the cases, the decision rule, the release pin, this round's
// scorer and its model-free checks, the guarded runner, the follow-up module, and the #2108 files this round imports (the
// scorer recheck.mjs, the fixture CD with its delegation record (run 6: the control record of the dry run) and its count.mjs, the #2065 and #2056 scorers), plus every
// file the shared harness's own fixation fixes for this config and the shared module it does not fix (dry-run.mjs).
// `check` is the first step of each phase of run-paid.sh.txt: a difference refuses the run. `record` is refused while
// release.json B is still pending (no release contains delegation-check). No model call.
// Usage: node plan-fixation.mjs record|check
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const record = path.join(here, 'results', 'plan-fixation.json');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const walk = (d) => fs.readdirSync(d, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const BASE = '../2065-realhost-confirmation/config';
// The fixed files, relative to the evidence record directory (..).
export function fixedFiles() {
  const rel = (p) => path.relative(path.join(here, '..'), p);
  const old = '../2104-realhost-check/config';
  return ['README.md', 'config/decision-criteria.md', 'config/cases.json', 'config/conditions.json', 'config/run-order.json', 'config/release.json',
    'config/plan-fixation.mjs', 'config/run-paid.sh.txt', 'config/delegation-dry-run.mjs', 'config/followup/crlf-report.mjs', 'config/guarded-run.mjs',
    // Run 5: run 4's real last answer, read by the Stop hook's dry run and the selftest.
    'config/results/run4-v0304/c1-trace-excerpt.json',
    // Run 6: run 5's real first answer of the third turn (the Stop hook's dry run on the project without the record).
    'config/results/run5-v0314/c1-trace-excerpt.json',
    ...walk(path.join(here, 'score')).map(rel),
    `${old}/score/recheck.mjs`, `${old}/fixtures/CD/delegation.md`, `${old}/followup/crlf-report.mjs`,
    '../2065-realhost-followup/config/score/followup.mjs', `${BASE}/score/realhost.mjs`, `${BASE}/fixtures/CD/bin/count.mjs`,
    '../2056-reach-confirmation/config/score/confirm.mjs', '../2056-reach-confirmation/config/score/sandboxed.mjs'].sort();
}
export const digestOf = (file) => sha(fs.readFileSync(path.join(here, '..', file)));
const UNFIXED_MODULES = ['dry-run.mjs'];
export async function current() {
  const files = Object.fromEntries(fixedFiles().map((f) => [f, digestOf(f)]));
  const {digests} = await import('../../shared-harness/fixation.mjs');
  const fixed = Object.fromEntries(Object.entries(digests(here)).map(([f, d]) => [`fixation:${f}`, d]));
  const extra = Object.fromEntries(UNFIXED_MODULES.map((f) => [`shared-harness/${f}`, sha(fs.readFileSync(path.join(here, '..', '..', 'shared-harness', f)))]));
  return {files, harness: {...fixed, ...extra}};
}
async function main() {
  const cmd = process.argv[2];
  if (cmd === 'record') {
    const pending = JSON.parse(fs.readFileSync(path.join(here, 'release.json'), 'utf8')).B;
    if (pending?.pending || /^0+$/.test(pending?.assetSha256 ?? '0')) { console.error('refused: release.json B is pending (no release contains delegation-check yet); pin the release first'); process.exit(4); }
    const now = await current();
    const head = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: here, encoding: 'utf8'}).stdout.trim();
    fs.mkdirSync(path.dirname(record), {recursive: true});
    fs.writeFileSync(record, JSON.stringify({schema: 'asc-2125-c1-plan-fixation/v1', recordedOnCommit: head, note: 'The plan of the #2125 C1 (the hook-injected delegation-check verdict), fixed before any paid run. harness: the files the shared harness fixation fixes for this config (fixation:<name>, the base configs included) and dry-run.mjs. recordedOnCommit is the HEAD the files were hashed on (the files themselves are committed in the next commit).', ...now}, null, 1) + '\n');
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
