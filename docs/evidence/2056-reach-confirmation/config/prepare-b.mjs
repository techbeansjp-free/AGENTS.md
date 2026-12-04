// #2056: builds the candidate B from the final HEAD of PR #2057 (the run's input) and pins it in release.json, before
// fixation.mjs init. Two builds into two new directories must give the same sha256 (as #2039's Q). The commit must be a
// full 40-hex SHA that this repository has (fetch it first); the pack is `git archive <sha>` into a new directory, then
// scripts/pack-candidate.mjs with A's version (0.5.244), as release.json B.packCommand says. It writes only release.json's
// B.packedFromCommit, B.assetSha256, B.reproduced, and prints the tarball path. No model call, no network.
// Usage: node prepare-b.mjs <full-sha-of-PR-2057-HEAD> <new-empty-work-dir>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const run = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts}); if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || r.stdout).slice(0, 400)}`); return r.stdout; };
export const VERSION = '0.5.244';
export function build(commit, dir) {
  fs.mkdirSync(path.join(dir, 'src'), {recursive: true});
  fs.mkdirSync(path.join(dir, 'pkg'), {recursive: true});
  const tar = spawnSync('git', ['archive', '--format=tar', commit], {cwd: repo, maxBuffer: 256 * 1024 * 1024});
  if (tar.status !== 0) throw new Error(`git archive ${commit} failed`);
  run('tar', ['-x', '-C', path.join(dir, 'src')], {input: tar.stdout});
  run(process.execPath, ['scripts/pack-candidate.mjs', path.join(dir, 'pkg'), `--version=${VERSION}`], {cwd: path.join(dir, 'src')});
  const tgz = path.join(dir, 'pkg', `agent-skill-chain-${VERSION}.tgz`);
  return {tgz, sha256: sha(fs.readFileSync(tgz))};
}
function main() {
  const [commit, workArg] = process.argv.slice(2);
  if (!/^[0-9a-f]{40}$/.test(commit ?? '') || !workArg) { console.error('usage: node prepare-b.mjs <full-sha-of-PR-2057-HEAD> <new-empty-work-dir>'); process.exit(2); }
  const work = path.resolve(workArg);
  if (fs.existsSync(work) && fs.readdirSync(work).length) throw new Error(`${work} is not empty`);
  run('git', ['cat-file', '-e', `${commit}^{commit}`], {cwd: repo});
  const one = build(commit, path.join(work, 'candB-1')), two = build(commit, path.join(work, 'candB-2'));
  if (one.sha256 !== two.sha256) throw new Error(`the two builds differ: ${one.sha256} != ${two.sha256}`);
  const file = path.join(here, 'release.json');
  const rel = JSON.parse(fs.readFileSync(file, 'utf8'));
  rel.B.packedFromCommit = commit;
  rel.B.assetSha256 = one.sha256;
  rel.B.reproduced = `Two builds into two new directories (candB-1, candB-2) gave the same sha256 (${new Date().toISOString().slice(0, 10)}).`;
  fs.writeFileSync(file, JSON.stringify(rel, null, 1) + '\n');
  console.log(JSON.stringify({commit, tarball: one.tgz, sha256: one.sha256}, null, 1));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
